import hashlib
import hmac
import os
import secrets
from datetime import timedelta, timezone
from fastapi import Request, HTTPException, Depends
from sqlalchemy import select, func, text
from .db import SessionLocal, User, LoginSession, Workspace, Membership, Audit, now


def hash_password(password):
    salt = secrets.token_hex(16)
    value = hashlib.pbkdf2_hmac("sha256", password.encode(), bytes.fromhex(salt), 310000)
    return f"pbkdf2-sha256$310000${salt}${value.hex()}"


def verify_password(password, encoded):
    try:
        _, rounds, salt, target = encoded.split("$")
        value = hashlib.pbkdf2_hmac("sha256", password.encode(), bytes.fromhex(salt), int(rounds)).hex()
        return hmac.compare_digest(value, target)
    except (ValueError, TypeError):
        return False


def db_session():
    with SessionLocal() as db:
        yield db


def login_failure_count(db, username):
    """Serialize attempts and count consecutive failures since success/lock expiry."""
    if db.bind.dialect.name == 'postgresql':
        key = int.from_bytes(hashlib.sha256(('login:' + username).encode()).digest()[:8], 'big', signed=True)
        db.execute(text('SELECT pg_advisory_xact_lock(:key)'), {'key': key})
    checked_at = now()
    locked_at = db.scalar(select(func.max(Audit.created_at)).where(
        Audit.actor == username, Audit.action == 'login.locked'))
    reset_at = db.scalar(select(func.max(Audit.created_at)).where(
        Audit.actor == username, Audit.action == 'login.success'))
    reset_at = reset_at.replace(tzinfo=timezone.utc) if reset_at else None
    if locked_at:
        unlock_at = locked_at.replace(tzinfo=timezone.utc) + timedelta(minutes=30)
        if checked_at < unlock_at:
            import math
            raise HTTPException(429, '密码连续错误 5 次，账号登录已锁定，请 30 分钟后重试',
                                headers={'Retry-After': str(math.ceil((unlock_at - checked_at).total_seconds()))})
        reset_at = max(reset_at, unlock_at) if reset_at else unlock_at
    query = select(func.count(Audit.id)).where(Audit.actor == username, Audit.action == 'login.failed')
    if reset_at:
        query = query.where(Audit.created_at > reset_at)
    return db.scalar(query)


def identity(request: Request, db=Depends(db_session)):
    token = request.cookies.get("wb_session", "")
    session = db.get(LoginSession, hashlib.sha256(token.encode()).hexdigest()) if token else None
    if not session or session.expires_at.replace(tzinfo=timezone.utc) <= now():
        raise HTTPException(401, "请先登录工作空间")
    user = db.get(User, session.user_id)
    if not user or not user.enabled:
        raise HTTPException(401, "账号不可用")
    if user.role == 'guest':
        from .guest import guest_path_allowed, ready_snapshot
        snapshot = ready_snapshot(db)
        if not snapshot or snapshot.user_id != user.id or not guest_path_allowed(request.method, request.url.path, snapshot.workspace_id):
            raise HTTPException(403, '访客仅可编辑独立电商空间；该功能当前不可用')
    if request.method not in {"GET", "HEAD", "OPTIONS"}:
        if not hmac.compare_digest(request.headers.get("X-CSRF-Token", ""), session.csrf):
            raise HTTPException(403, "请求校验失败，请刷新后重试")
        origin = request.headers.get("origin")
        if origin and origin not in os.environ.get("ALLOWED_ORIGINS", "http://127.0.0.1:19090").split(","):
            raise HTTPException(403, "来源不允许")
    request.state.session = session
    return user


def workspace_access(db, user, wid, write=False):
    if user.role == 'guest':
        from .guest import ready_snapshot
        snapshot = ready_snapshot(db)
        if not snapshot or snapshot.user_id != user.id or snapshot.workspace_id != wid:
            raise HTTPException(403, '访客不能访问其他工作空间')
        return db.get(Workspace, wid)
    ws = db.get(Workspace, wid)
    if not ws:
        raise HTTPException(404, "工作空间不存在")
    if user.role != "admin" and not db.scalar(select(Membership.id).where(Membership.user_id == user.id, Membership.workspace_id == wid)):
        raise HTTPException(403, "没有此工作空间的权限")
    if write and user.role not in {"admin", "developer"}:
        raise HTTPException(403, "只读角色不能修改资源")
    return ws
