"""Isolated guest API for the verified snapshot and read-only model runs."""
from __future__ import annotations

import hashlib
import json
import os
import re
import secrets
from datetime import timedelta, timezone
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from sqlalchemy import select, func, delete, inspect
from .db import LoginSession, Membership, User, Workspace, now
from .guest_models import GuestSnapshot
from .security import db_session, identity

router = APIRouter()
GUEST_DATABASE_ROLE = 'odw_guest_reader'
GUEST_DATABASE_PATTERN = re.compile(r'^odw_guest_ecommerce_\d{14}$')
GUEST_GLOBAL_ALLOWED = {('GET', '/api/auth/me'), ('POST', '/api/auth/logout'),
                        ('POST', '/api/auth/guest'),
                        ('GET', '/api/guest/snapshot'), ('GET', '/api/guest/status'),
                        ('GET', '/api/health')}
GUEST_AGENT_READ = tuple(re.compile(pattern) for pattern in (
    r'^/api/workspaces/\d+/agent/conversations$',
    r'^/api/workspaces/\d+/agent/runs/[^/]+$',
    r'^/api/workspaces/\d+/agent/runs/[^/]+/events$',
    r'^/api/workspaces/\d+/agent/runs/[^/]+/requirements/[^/]+/result$',
))

GUEST_AGENT_MUTATIONS = frozenset({'retry-retrieval', 'time-periods', 'clarifications',
                                   'confirm-intent', 'confirm-metric', 'preview', 'gate',
                                   'authorize', 'execute', 'cancel'})


def guest_path_allowed(method, path, workspace_id=None):
    if (method, path) in GUEST_GLOBAL_ALLOWED:
        return True
    match = re.fullmatch(r'/api/workspaces/(\d+)/.+', path)
    if not match or workspace_id is None or int(match.group(1)) != int(workspace_id):
        return False
    base = f"/api/workspaces/{match.group(1)}"
    if '/agent/' in path:
        if method == 'GET':
            return path == f"/api/workspaces/{match.group(1)}/agent/models" or any(pattern.fullmatch(path) for pattern in GUEST_AGENT_READ)
        if method == 'DELETE':
            return bool(re.fullmatch(r'/api/workspaces/\d+/agent/conversations/[^/]+', path))
        if method == 'POST':
            if path in {base + '/agent/conversations', base + '/agent/runs'} or re.fullmatch(
                    r'/api/workspaces/\d+/agent/runs/[^/]+/cancel', path):
                return True
            action = re.fullmatch(r'/api/workspaces/\d+/agent/runs/[^/]+/requirements/[^/]+/([^/]+)', path)
            return bool(action and action.group(1) in GUEST_AGENT_MUTATIONS)
        return False
    if re.match(r'^/api/workspaces/\d+/(?:semantic/users|pipeline/actors)(?:/|$)', path):
        return False
    return True


def verified_guest_snapshot(db, user, wid):
    if not user or user.role != 'guest':
        return None
    snapshot = ready_snapshot(db)
    if not snapshot or snapshot.workspace_id != wid or snapshot.user_id != user.id:
        return None
    encoded = json.dumps(snapshot.content, sort_keys=True, ensure_ascii=False, separators=(',', ':'), allow_nan=False)
    if (snapshot.content.get('summary', {}).get('copy_verified') is not True
            or snapshot.content_hash != hashlib.sha256(encoded.encode()).hexdigest()):
        return None
    return snapshot


def guest_source_for(db, user, wid, datasource_id=None):
    from .db import Datasource
    snapshot = verified_guest_snapshot(db, user, wid)
    if not snapshot:
        return None
    sources = list(db.scalars(select(Datasource).where(Datasource.workspace_id == wid)))
    if len(sources) != 1:
        return None
    source = sources[0]
    if datasource_id is not None:
        try:
            if source.id != int(datasource_id):
                return None
        except (TypeError, ValueError):
            return None
    if (source.host != 'db' or source.port != 5432
            or not GUEST_DATABASE_PATTERN.fullmatch(source.database or '')
            or source.username != GUEST_DATABASE_ROLE or not source.secret
            or not source.schemas or any(not re.fullmatch(r'[a-z][a-z0-9_]{0,62}', name) for name in source.schemas)):
        return None
    assets = snapshot.content.get('assets', [])
    if not assets or not any(item.get('preview', {}).get('columns') for item in assets):
        return None
    return source


def verify_guest_readonly_source(conn, source, snapshot):
    if (source.username != GUEST_DATABASE_ROLE
            or not GUEST_DATABASE_PATTERN.fullmatch(source.database or '')
            or conn.info.dbname != source.database
            or conn.info.user != GUEST_DATABASE_ROLE):
        raise HTTPException(403, '访客数据源身份或数据库未通过隔离校验')
    role = conn.execute('''SELECT rolsuper, rolinherit, rolcreaterole, rolcreatedb,
        rolreplication, rolbypassrls FROM pg_roles WHERE rolname = current_user''').fetchone()
    if not role or any(role):
        raise HTTPException(403, '访客数据库角色权限超出只读范围')
    allowed_by_table = {
        (asset.get('namespace'), asset.get('table_name')): set(asset.get('preview', {}).get('columns', []))
        for asset in snapshot.content.get('assets', [])
    }
    actual_tables = conn.execute('''SELECT n.nspname, c.relname, a.attname,
        has_table_privilege(c.oid, 'SELECT'), has_column_privilege(c.oid, a.attnum, 'SELECT'),
        pg_get_userbyid(c.relowner), has_table_privilege(c.oid, 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
        FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        JOIN pg_attribute a ON a.attrelid = c.oid
        WHERE n.nspname = ANY(%s) AND c.relkind IN ('r','p','v','m')
          AND a.attnum > 0 AND NOT a.attisdropped''', (source.schemas,)).fetchall()
    observed = {}
    for namespace, table_name, column_name, table_select, column_select, owner, writable in actual_tables:
        key = (namespace, table_name)
        observed.setdefault(key, set())
        if table_select or column_name in allowed_by_table.get(key, set()) and column_select:
            observed[key].add(column_name)
        if owner == GUEST_DATABASE_ROLE or column_name not in allowed_by_table.get(key, set()) and column_select or writable:
            raise HTTPException(403, '访客数据库角色包含演示空间未获准字段')
    for table, columns in allowed_by_table.items():
        if not columns or observed.get(table, set()) != columns:
            raise HTTPException(403, '访客数据库列权限与已审核演示快照不一致')
    if conn.execute('SELECT count(*) FROM pg_namespace WHERE nspname = ANY(%s) AND has_schema_privilege(oid, %s)',
                    (source.schemas, 'CREATE')).fetchone()[0]:
        raise HTTPException(403, '访客数据库角色包含 Schema 写权限')


def guest_preview_columns(snapshot):
    return {(asset['namespace'], asset['table_name']): frozenset(asset['preview']['columns'])
            for asset in snapshot.content['assets']}


def check_entry_origin(request):
    origin = request.headers.get('origin')
    allowed = os.environ.get('ALLOWED_ORIGINS', 'https://localhost,https://127.0.0.1').split(',')
    if request.headers.get('sec-fetch-site') == 'cross-site' or (origin and origin not in allowed):
        raise HTTPException(403, '访客入口不允许跨站请求')


def ready_snapshot(db):
    snapshot = db.get(GuestSnapshot, 1)
    if not snapshot:
        return None
    user = db.get(User, snapshot.user_id)
    if not user or not user.enabled or user.role != 'guest':
        return None
    memberships = list(db.scalars(select(Membership.workspace_id).where(Membership.user_id == user.id)))
    if memberships != [snapshot.workspace_id] or not db.get(Workspace, snapshot.workspace_id):
        return None
    return snapshot


@router.get('/api/guest/status')
def status(response: Response, db=Depends(db_session)):
    response.headers['Cache-Control'] = 'no-store'
    if not inspect(db.connection()).has_table(GuestSnapshot.__tablename__):
        return {'available': False}
    snapshot = ready_snapshot(db)
    user = db.get(User, snapshot.user_id) if snapshot else None
    available = bool(snapshot and user and verified_guest_snapshot(db,user,snapshot.workspace_id)
                     and guest_source_for(db,user,snapshot.workspace_id))
    return {'available': available}


@router.post('/api/auth/guest')
def enter_guest(request: Request, response: Response, db=Depends(db_session)):
    check_entry_origin(request)
    if not inspect(db.connection()).has_table(GuestSnapshot.__tablename__):
        raise HTTPException(503, '访客演示空间尚未准备好，请稍后再试')
    snapshot = ready_snapshot(db)
    if snapshot is None:
        raise HTTPException(503, '访客演示空间尚未准备好，请稍后再试')
    guest_user = db.get(User, snapshot.user_id)
    if (not guest_user or guest_user.role != 'guest' or not guest_user.enabled
            or not verified_guest_snapshot(db,guest_user,snapshot.workspace_id)
            or not guest_source_for(db,guest_user,snapshot.workspace_id)):
        raise HTTPException(503, '访客只读副本或问数语义未完成安全配置')
    # Serialize issuance on PostgreSQL; the row lock prevents concurrent cap bypass.
    db.execute(select(GuestSnapshot).where(GuestSnapshot.id == 1).with_for_update())
    cutoff = now()
    db.execute(delete(LoginSession).where(LoginSession.user_id == snapshot.user_id,
                                         LoginSession.expires_at <= cutoff))
    active = db.scalar(select(func.count()).select_from(LoginSession).where(LoginSession.user_id == snapshot.user_id))
    recent = db.scalar(select(func.count()).select_from(LoginSession).where(
        LoginSession.user_id == snapshot.user_id, LoginSession.expires_at > cutoff + timedelta(minutes=59)))
    # Reuse only an existing valid guest session; do not replace an administrator's identity.
    previous = request.cookies.get('wb_session', '')
    previous_session = db.get(LoginSession, hashlib.sha256(previous.encode()).hexdigest()) if previous else None
    if previous_session and previous_session.expires_at.replace(tzinfo=timezone.utc) > cutoff:
        if previous_session.user_id != snapshot.user_id:
            raise HTTPException(409, '请先退出当前账号，再进入访客体验')
        return {'role': 'guest', 'csrf': previous_session.csrf}
    if active >= 128 or recent >= 30:
        raise HTTPException(429, '访客体验人数较多，请稍后重试')
    token, csrf = secrets.token_urlsafe(48), secrets.token_urlsafe(32)
    db.add(LoginSession(token_hash=hashlib.sha256(token.encode()).hexdigest(), user_id=snapshot.user_id,
                        csrf=csrf, expires_at=cutoff + timedelta(hours=1)))
    db.commit()
    response.headers['Cache-Control'] = 'no-store'
    response.set_cookie('wb_session', token, httponly=True, secure=os.environ.get('COOKIE_SECURE') == 'true',
                        samesite='strict', max_age=3600)
    return {'role': 'guest', 'csrf': csrf}


@router.get('/api/guest/snapshot')
def public_snapshot(response: Response, user=Depends(identity), db=Depends(db_session)):
    if user.role != 'guest':
        raise HTTPException(403, '此接口仅用于访客演示会话')
    snapshot = ready_snapshot(db)
    if snapshot is None or snapshot.user_id != user.id:
        raise HTTPException(403, '访客空间当前不可用')
    response.headers['Cache-Control'] = 'private, no-store'
    return {'workspace_id': snapshot.workspace_id, 'snapshot_at': snapshot.created_at,
            'content_hash': snapshot.content_hash, 'mode': 'guest_editable_isolated', 'data': snapshot.content}


def install_guard(app):
    @app.middleware('http')
    async def guest_boundary(request: Request, call_next):
        # Every guest-cookie request is checked before *any* business route runs,
        # including endpoints which do not use identity (e.g. consumer services).
        token = request.cookies.get('wb_session', '')
        if token and request.url.path.startswith('/api/'):
            from .db import SessionLocal
            from fastapi.responses import JSONResponse
            with SessionLocal() as db:
                session = db.get(LoginSession, hashlib.sha256(token.encode()).hexdigest())
                user = db.get(User, session.user_id) if session else None
                expired = bool(session and session.expires_at.replace(tzinfo=timezone.utc) <= now())
                origin = request.headers.get('origin')
                allowed_origins = os.environ.get('ALLOWED_ORIGINS', 'https://localhost,https://127.0.0.1').split(',')
                if user and user.role == 'guest' and not expired and (
                        request.headers.get('sec-fetch-site') == 'cross-site' or (origin and origin not in allowed_origins)):
                    return JSONResponse(status_code=403, content={'detail': '访客演示不允许跨站访问'},
                                        headers={'Cache-Control': 'no-store'})
                if user and user.role == 'guest' and not expired:
                    snapshot = ready_snapshot(db)
                    workspace_id = snapshot.workspace_id if snapshot and snapshot.user_id == user.id else None
                    if not guest_path_allowed(request.method, request.url.path, workspace_id):
                        return JSONResponse(status_code=403, content={'detail': '访客仅可编辑独立电商空间并使用其只读智能问数'},
                                            headers={'Cache-Control': 'no-store'})
        response = await call_next(request)
        if request.url.path.startswith(('/api/auth/', '/api/guest/')):
            response.headers['Cache-Control'] = 'no-store'
        return response
