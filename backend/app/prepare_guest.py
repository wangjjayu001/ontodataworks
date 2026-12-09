"""Offline administrative copy of the synthetic ecommerce demo; never run by visitors.

Run in the API image with --backup-dir bound to ignored local storage. The live
source workspace is only read. The copied warehouse is never registered as a
runtime Datasource and visitors have no database identity or execution endpoint.
"""
from __future__ import annotations

import argparse
import copy
import hashlib
import json
import re
import secrets
from pathlib import Path

import psycopg
from psycopg import sql
from sqlalchemy import select, func
from sqlalchemy.orm.attributes import flag_modified
from sqlalchemy.engine import make_url
from fastapi.encoders import jsonable_encoder
from .main import row_dict, overview, assets as catalog_assets
from .db import Base, engine, SessionLocal, User, Workspace, Membership, Resource, ResourceRevision, Datasource, Asset, Lineage, CatalogMetadata, CatalogMetadataRevision, now
from .guest_models import GuestSnapshot
from .security import hash_password
from .semantic_models import SemanticRevision, SemanticGovernance
from .pipeline_models import Definition, GovernanceItem

# Rows are copied in full only to the private backup. The public projection has
# explicit fields and a final secret/PII redaction pass, and contains no connector.
SENSITIVE_KEY = re.compile(r'(password|secret|token|credential|authorization|api.?key|private.?key|host|username|email|phone|address|actor|owner|steward|principal|executor|created_by|updated_by|session|endpoint|base_url|file_path|absolute_path)', re.I)
SENSITIVE_COLUMN = re.compile(r'(email|phone|mobile|address|zip|postal|name|customer|buyer|seller|user|ip_address|latitude|longitude|password|secret|token|cpf|cnpj)', re.I)
SAFE_TEXT_COLUMN = re.compile(r'(^|_)(status|state|category|type|currency|channel|region|country|city|level|flag)($|_)', re.I)


def canonical(value):
    return json.dumps(jsonable_encoder(value), sort_keys=True, ensure_ascii=False, separators=(',', ':'), allow_nan=False)


def public_clean(value, source_wid, target_wid):
    if isinstance(value, dict):
        return {key: (target_wid if key == 'workspace_id' else public_clean(item, source_wid, target_wid))
                for key, item in value.items() if not SENSITIVE_KEY.search(key)}
    if isinstance(value, list):
        return [public_clean(item, source_wid, target_wid) for item in value]
    if isinstance(value, str):
        value = re.sub(r'https?://[^\s"<>]+', '[外部地址已隐藏]', value)
        value = re.sub(r'(?i)bearer\s+\S+|\b(?:sk-|ghp_|github_pat_)[A-Za-z0-9_-]{8,}', '[凭据已隐藏]', value)
        value = re.sub(r'(?i)(password|secret|token|api[_-]?key)\s*[:=]\s*[^\s,;]+', '[凭据已隐藏]', value)
        value = re.sub(r'[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}', '[联系方式已隐藏]', value)
        value = re.sub(r'(?<!\d)(?:\d{1,3}\.){3}\d{1,3}(?!\d)|(?<!\d)1[3-9]\d{9}(?!\d)', '[地址或电话已隐藏]', value)
        value = re.sub(r'(?:[A-Za-z]:[\\/]|/(?:home|Users|run|var)/)[^\s"<>]+', '[本机路径已隐藏]', value)
        return value
    return value


def safe_column(column):
    name = column.get('name', '')
    definition = column.get('business_metadata') or {}
    if (SENSITIVE_COLUMN.search(name) or name.lower() == 'id' or name.lower().endswith('_id')
            or str(definition.get('classification') or '').lower() in {'confidential', 'restricted', 'personal', 'sensitive'}):
        return False
    data_type = column.get('type', '').lower()
    return (any(t in data_type for t in ('int', 'numeric', 'decimal', 'double', 'real', 'float', 'bool', 'date', 'timestamp'))
            or bool(SAFE_TEXT_COLUMN.search(name)))


def mock_value(column):
    """Never copy real row values into the public snapshot."""
    name = column.get('name', '').lower()
    data_type = str(column.get('type', '')).lower()
    if 'bool' in data_type:
        return False
    if any(part in data_type for part in ('timestamp', 'date')):
        return '2025-01-01'
    if any(part in data_type for part in ('int', 'numeric', 'decimal', 'double', 'real', 'float')):
        return 1200 if any(part in name for part in ('count', 'qty', 'quantity')) else 25600
    if 'status' in name or 'state' in name or name.endswith('_flag'):
        return '示例状态'
    if 'region' in name or 'country' in name or 'city' in name:
        return '示例地区'
    return '示例分类'


def warehouse_connection(database, autocommit=False):
    url = make_url(str(engine.url.render_as_string(hide_password=False)))
    return psycopg.connect(host=url.host, port=url.port or 5432, dbname=database,
                           user=url.username, password=url.password, autocommit=autocommit,
                           connect_timeout=10, options='-c statement_timeout=300000')


def backup_workspace(db, wid, directory):
    """Save all workspace rows and descendant revisions without exporting other users."""
    rows_by_table = {}
    # Workspace-scoped rows plus child tables reached by their actual foreign keys.
    tables = list(Base.metadata.sorted_tables)
    for table in tables:
        if 'workspace_id' in table.c and table.name not in {'wb_guest_snapshot', 'wb_membership'}:
            rows_by_table[table.name] = [dict(row) for row in db.execute(select(table).where(table.c.workspace_id == wid)).mappings()]
    for _ in range(4):
        changed = False
        for table in tables:
            if table.name in rows_by_table or table.name in {'wb_user', 'wb_session', 'wb_membership', 'wb_guest_snapshot', 'wb_workspace'}:
                continue
            predicates = []
            for fk in table.foreign_keys:
                parent_rows = rows_by_table.get(fk.column.table.name, [])
                ids = {r[fk.column.name] for r in parent_rows if r.get(fk.column.name) is not None}
                if ids:
                    predicates.append(fk.parent.in_(ids))
            if predicates:
                from sqlalchemy import or_
                records = [dict(row) for row in db.execute(select(table).where(or_(*predicates))).mappings()]
                if records:
                    rows_by_table[table.name] = records
                    changed = True
        if not changed:
            break
    rows_by_table['wb_workspace'] = [row_dict(db.get(Workspace, wid))]
    archive = canonical({'source_workspace_id': wid, 'captured_at': now(), 'tables': rows_by_table})
    path = directory / 'source-workspace-private-backup.json'
    path.write_text(archive, encoding='utf-8')
    return {name: len(rows) for name, rows in rows_by_table.items()}, hashlib.sha256(archive.encode()).hexdigest()


def prepare(source_wid, backup_dir):
    from .migrate_guest import main as migrate_guest
    migrate_guest()
    backup_dir.mkdir(parents=True, exist_ok=False)
    with SessionLocal() as db:
        from sqlalchemy import text
        db.execute(text('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ'))
        if db.get(GuestSnapshot, 1):
            raise RuntimeError('A guest snapshot already exists. Explicitly archive/retire it before replacing; no overwrite was performed.')
        source_ws = db.get(Workspace, source_wid)
        if not source_ws or source_ws.name != '电商数仓验证':
            raise RuntimeError('Only the explicitly named synthetic ecommerce validation workspace can be copied.')
        sources = list(db.scalars(select(Datasource).where(Datasource.workspace_id == source_wid)))
        if len(sources) != 1 or sources[0].database != 'ecommerce_validation':
            raise RuntimeError('Unexpected source connector: manual synthetic-data review is required.')
        admin = db.scalar(select(User).where(User.role == 'admin', User.enabled == 1).order_by(User.id))
        if admin is None:
            raise RuntimeError('No administrator exists.')
        # Freeze the platform metadata view during export. The source warehouse
        # template itself requires no active source connections and is copied by PG.
        counts, archive_hash = backup_workspace(db, source_wid, backup_dir)
        # The private offline archive also excludes connector credentials.
        private_archive_path = backup_dir / 'source-workspace-private-backup.json'
        private_archive = json.loads(private_archive_path.read_text(encoding='utf-8'))
        for datasource in private_archive['tables'].get('wb_datasource', []):
            datasource['secret'] = '[excluded from offline backup]'
        private_encoded = canonical(private_archive)
        private_archive_path.write_text(private_encoded, encoding='utf-8')
        archive_hash = hashlib.sha256(private_encoded.encode()).hexdigest()
        copied_database = 'odw_guest_ecommerce_' + now().strftime('%Y%m%d%H%M%S')
        with warehouse_connection(engine.url.database, autocommit=True) as connection:
            connection.execute(sql.SQL('CREATE DATABASE {} TEMPLATE {}').format(sql.Identifier(copied_database), sql.Identifier(sources[0].database)))
            connection.execute(sql.SQL('REVOKE ALL ON DATABASE {} FROM PUBLIC').format(sql.Identifier(copied_database)))
            # Source read-only accounts must not be able to connect to the private copy.
            for (role,) in connection.execute('SELECT rolname FROM pg_roles WHERE NOT rolsuper AND rolname NOT LIKE %s', ('pg_%',)):
                connection.execute(sql.SQL('REVOKE CONNECT ON DATABASE {} FROM {}').format(sql.Identifier(copied_database), sql.Identifier(role)))
        target = Workspace(name='电商数据验证 · 访客独立空间', description='电商验证库的独立只读快照；智能问数为模拟展示')
        db.add(target)
        db.flush()
        guest = User(username='odw_public_guest', display_name='访客', role='guest', enabled=1,
                     password_hash=hash_password(secrets.token_urlsafe(64)))
        db.add(guest)
        db.flush()
        db.add(Membership(user_id=guest.id, workspace_id=target.id))
        documents = [row_dict(row) for row in db.scalars(select(Resource).where(Resource.workspace_id == source_wid).order_by(Resource.id))]
        assets = catalog_assets(source_wid, admin, db)
        semantic = []
        for row in db.scalars(select(SemanticRevision).where(SemanticRevision.workspace_id == source_wid)):
            gov = db.get(SemanticGovernance, (source_wid, row.asset_id))
            semantic.append({'asset_id': row.asset_id, 'asset_type': row.asset_type, 'revision': row.revision,
                             'content': row.content, 'is_current': bool(gov and gov.revision == row.revision),
                             'workflow_state': gov.workflow_state if gov else 'DRAFT'})
        lineage = [row_dict(row) for row in db.scalars(select(Lineage).where(Lineage.workspace_id == source_wid))]
        definitions = [{key: getattr(row, key) for key in ('id', 'kind', 'name', 'config', 'enabled', 'revision')}
                       for row in db.scalars(select(Definition).where(Definition.workspace_id == source_wid))]
        governance = [{key: getattr(row, key) for key in ('id', 'kind', 'name', 'content', 'status', 'revision')}
                      for row in db.scalars(select(GovernanceItem).where(GovernanceItem.workspace_id == source_wid, GovernanceItem.kind.in_(['quality', 'standard', 'quality_rule']))) ]
        verification = []
        # Freeze only approved safe previews: no guest request ever connects to a DB.
        with warehouse_connection(sources[0].database) as original, warehouse_connection(copied_database) as cloned:
            original.execute('SET TRANSACTION READ ONLY')
            cloned.execute('SET TRANSACTION READ ONLY')
            for asset in assets:
                relation = sql.Identifier(asset['namespace'], asset['table_name'])
                query = sql.SQL('SELECT count(*) FROM {}').format(relation)
                source_count = original.execute(query).fetchone()[0]
                clone_count = cloned.execute(query).fetchone()[0]
                if source_count != clone_count:
                    raise RuntimeError('Warehouse row count mismatch; guest snapshot was not published.')
                # Hash all copied rows, independent of storage order, not just samples.
                checksum = sql.SQL("SELECT coalesce(sum(hashtextextended(row_to_json(t)::text, 0)::numeric),0)::text FROM {} t").format(relation)
                source_digest = original.execute(checksum).fetchone()[0]
                clone_digest = cloned.execute(checksum).fetchone()[0]
                if source_digest != clone_digest:
                    raise RuntimeError('Warehouse full-row checksum mismatch; guest snapshot was not published.')
                allowed = [column['name'] for column in asset['columns'] if safe_column(column)]
                metadata_by_name = {column['name']: column for column in (asset.get('governance') or {}).get('spec', {}).get('columns', [])}
                safe_columns = [column for column in asset['columns'] if column['name'] in allowed
                                and str(metadata_by_name.get(column['name'], {}).get('classification', '')).lower() not in {'restricted','confidential','personal','sensitive'}]
                mock = [{column['name']: mock_value(column) for column in safe_columns}] if safe_columns else []
                asset['preview'] = {'columns': allowed, 'rows': mock, 'row_count': clone_count,
                                    'hidden_columns': [c['name'] for c in asset['columns'] if c['name'] not in allowed],
                                    'mode': 'synthetic_preview_only', 'notice': '样例值为模拟数据；仅记录数量来自副本'}
                verification.append({'table': asset['namespace'] + '.' + asset['table_name'], 'rows': clone_count,
                                     'row_checksum_equal': True})
        content = public_clean({'workspace': {'id': target.id, 'name': target.name, 'description': target.description},
                                'documents': documents, 'assets': assets, 'semantic': semantic, 'lineage': lineage,
                                'definitions': definitions, 'governance': governance,
                                'summary': {'tables': len(assets), 'documents': len(documents), 'semantic_revisions': len(semantic),
                                            'copied_rows': sum(row['rows'] for row in verification),
                                            'copy_verified': True, 'sensitive_columns_hidden': True},
                                'query_demo': {'model': '模拟演示模型', 'question': '按月份查看订单量与销售额',
                                               'notice': '以下为界面模拟数据，不代表源库真实查询结果；访客无法发起对话',
                                               'rows': [{'月份': '2025-01', '订单量': 1280, '销售额': 256000},
                                                        {'月份': '2025-02', '订单量': 1420, '销售额': 284000},
                                                        {'月份': '2025-03', '订单量': 1560, '销售额': 312000}]}}, source_wid, target.id)
        encoded = canonical(content)
        db.add(GuestSnapshot(id=1, workspace_id=target.id, user_id=guest.id, content=json.loads(encoded),
                             content_hash=hashlib.sha256(encoded.encode()).hexdigest()))
        manifest = {'source_workspace_id': source_wid, 'guest_workspace_id': target.id, 'guest_user_id': guest.id,
                    'private_warehouse_copy': copied_database, 'private_archive_sha256': archive_hash,
                    'workspace_table_counts': counts, 'warehouse_verification': verification,
                    'snapshot_sha256': hashlib.sha256(encoded.encode()).hexdigest(),
                    'security_exclusions': ['credentials', 'accounts', 'historical_dialogues', 'audit_details', 'sensitive_preview_columns']}
        (backup_dir / 'copy-manifest.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding='utf-8')
        db.commit()
        print(json.dumps({'guest_workspace_id': target.id, 'tables': len(verification), 'copied_rows': content['summary']['copied_rows'],
                          'verified': True, 'snapshot_bytes': len(encoded.encode())}, ensure_ascii=False), flush=True)


def regenerate_preview_samples():
    """Replace previously safe real value samples with strictly synthetic samples."""
    with SessionLocal() as db:
        snapshot = db.get(GuestSnapshot, 1)
        if not snapshot or snapshot.content.get('summary', {}).get('copy_verified') is not True:
            raise RuntimeError('A verified guest snapshot is required before preview sanitization.')
        for asset in snapshot.content.get('assets', []):
            preview = asset.get('preview') or {}
            # Keep only columns already approved by the original allowlist, and
            # rebuild the sample from schema types, never from source row values.
            columns = [column for column in asset.get('columns', [])
                       if column.get('name') in preview.get('columns', []) and safe_column(column)]
            preview['columns'] = [column['name'] for column in columns]
            preview['rows'] = [{column['name']: mock_value(column) for column in columns}] if columns else []
            preview['hidden_columns'] = [column['name'] for column in asset.get('columns', [])
                                         if column.get('name') not in preview['columns']]
            preview['mode'] = 'synthetic_preview_only'
            preview['notice'] = '样例值为模拟数据；仅记录数量来自副本'
            asset['preview'] = preview
        snapshot.content_hash = hashlib.sha256(canonical(snapshot.content).encode()).hexdigest()
        flag_modified(snapshot, 'content')
        db.commit()
        return {'tables': len(snapshot.content.get('assets', [])),
                'snapshot_hash': snapshot.content_hash, 'samples_synthetic': True}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source-workspace', type=int, required=True)
    parser.add_argument('--backup-dir', type=Path, required=True)
    parser.add_argument('--sanitize-preview-samples', action='store_true')
    options = parser.parse_args()
    if options.sanitize_preview_samples:
        print(json.dumps(regenerate_preview_samples(), ensure_ascii=False), flush=True)
    else:
        prepare(options.source_workspace, options.backup_dir)
