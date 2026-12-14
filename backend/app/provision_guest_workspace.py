"""Create an editable tenant-scoped copy of an approved workspace."""
from __future__ import annotations

import json
import re
import uuid
from collections import defaultdict

from sqlalchemy import insert, select, func, text, Integer

from . import main as _main  # register all workspace and semantic models
from .db import Base, SessionLocal, Workspace, Datasource, Resource, Asset, engine
from .guest_models import GuestSnapshot
from .warehouse import cipher
from .semantic_models import SemanticDeployment

SKIP = {'wb_workspace', 'wb_membership', 'wb_session', 'wb_schema_version',
        'wb_guest_snapshot', 'wb_audit'}
AGENT_HISTORY = {'wb_agent_conversation', 'wb_agent_run', 'wb_agent_event'}
SENSITIVE_RESULT_COLUMN = re.compile(r'(email|phone|mobile|address|postal|zip|customer|buyer|seller|user|ip_address|latitude|longitude|password|secret|token|cpf|cnpj|full_name|first_name|last_name)', re.I)


def _skip(name):
    return name in SKIP or (name.startswith('wb_agent_') and name not in AGENT_HISTORY)


def _rewrite_json(value, key, wid, guest_id, resource_ids, asset_ids, id_maps):
    if isinstance(value, dict):
        return {k: _rewrite_json(v, k, wid, guest_id, resource_ids, asset_ids, id_maps) for k, v in value.items()}
    if isinstance(value, list):
        if key in {'user_ids', 'allowed_user_ids'}:
            return [guest_id]
        return [_rewrite_json(v, key, wid, guest_id, resource_ids, asset_ids, id_maps) for v in value]
    if key == 'workspace_id':
        return wid
    if key in {'actor_id', 'user_id', 'owner_id'} and isinstance(value, int):
        return guest_id
    if key == 'conversation_id':
        return id_maps['wb_agent_conversation'].get(value, value)
    if key == 'run_id':
        return id_maps['wb_agent_run'].get(value, value)
    related_ids = {
        'catalog_snapshot_id': 'wb_semantic_catalog_snapshot',
        'release_id': 'wb_semantic_release',
        'index_snapshot_id': 'wb_semantic_index_snapshot',
        'datasource_id': 'wb_datasource',
    }
    parent = related_ids.get(key)
    if parent:
        if key == 'datasource_id' and isinstance(value, str) and value.isascii() and value.isdecimal():
            return str(id_maps[parent].get(int(value), value))
        return id_maps[parent].get(value, value)
    if key in {'domain_id', 'atomic_metric_id'} and isinstance(value, int):
        return resource_ids.get(value, value)
    if key == 'dimension_ids' and isinstance(value, list):
        return [resource_ids.get(v, v) for v in value]
    if key in {'asset_id', 'source_asset_id', 'target_asset_id'} and isinstance(value, int):
        return asset_ids.get(value, value)
    return value


def _sanitize_history(value, target_id):
    """Keep the full copied dialog while redacting credentials and sensitive result columns."""
    from .prepare_guest import public_clean

    def clean(item):
        if isinstance(item, dict):
            columns = item.get('columns')
            names = [column.get('name') if isinstance(column, dict) else column for column in columns] if isinstance(columns, list) else []
            result = {}
            for key, raw in item.items():
                if key == 'rows' and isinstance(raw, list) and names:
                    safe_rows = []
                    for row in raw:
                        if isinstance(row, dict):
                            safe_rows.append({column: ('[敏感字段已隐藏]' if SENSITIVE_RESULT_COLUMN.search(str(column)) else clean(value)) for column, value in row.items()})
                        elif isinstance(row, list):
                            safe_rows.append(['[敏感字段已隐藏]' if index < len(names) and SENSITIVE_RESULT_COLUMN.search(str(names[index])) else clean(value) for index, value in enumerate(row)])
                        else:
                            safe_rows.append(clean(row))
                    result[key] = safe_rows
                else:
                    result[key] = clean(raw)
            return result
        if isinstance(item, list):
            return [clean(element) for element in item]
        if isinstance(item, str):
            return public_clean(item, 3, target_id)
        return item

    return clean(public_clean(value, 3, target_id))


def provision(source_id: int = 3):
    with SessionLocal() as db:
        snapshot = db.get(GuestSnapshot, 1)
        if not snapshot:
            raise RuntimeError('Guest snapshot must be prepared first.')
        target_id = snapshot.workspace_id
        guest_id = snapshot.user_id
        target = db.get(Workspace, target_id)
        if not target:
            raise RuntimeError('The independent guest workspace is unavailable.')
        source = db.get(Workspace, source_id)
        source_ds = db.scalar(select(Datasource).where(Datasource.workspace_id == source_id))
        if not source or not source_ds or source_ds.database != 'ecommerce_validation':
            raise RuntimeError('The configured synthetic ecommerce source workspace is unavailable.')
        private_db = db.scalar(text("SELECT datname FROM pg_database WHERE datname LIKE 'odw_guest_ecommerce_%' ORDER BY datname DESC LIMIT 1"))
        if not private_db:
            raise RuntimeError('The verified private ecommerce database copy was not found.')
        # The database clone was initially private. Re-open it only to the app's
        # dedicated connection role; guest SQL is forced to read-only transactions.
        if not private_db.replace('_', '').isalnum():
            raise RuntimeError('Unexpected private copy database name.')
        with engine.begin() as connection:
            connection.exec_driver_sql(f'GRANT CONNECT ON DATABASE "{private_db}" TO workbench')

        tables = [table for table in Base.metadata.sorted_tables if not _skip(table.name)]
        rows_by_table = {}
        existing_tables = set()
        for table in tables:
            if 'workspace_id' in table.c:
                rows_by_table[table.name] = [dict(row) for row in db.execute(
                    select(table).where(table.c.workspace_id == source_id)).mappings()]
                if db.scalar(select(func.count()).select_from(table).where(table.c.workspace_id == target_id)):
                    existing_tables.add(table.name)
        # Earlier safe preview deployments already populated the core modeling,
        # catalog, lineage, and execution-history tables. Preserve those rows and
        # extend the copy with semantic/governance/other workspace models.
        existing_tables.update({'wb_modeling_revision', 'wb_catalog_metadata_revision',
                                'wb_lineage_evidence', 'wb_transform_edge'})
        # Include revision/history tables that have no workspace column but are
        # reachable through an already selected workspace-owned row.
        changed = True
        while changed:
            changed = False
            for table in tables:
                if table.name in rows_by_table:
                    continue
                for fk in table.foreign_keys:
                    parents = rows_by_table.get(fk.column.table.name, [])
                    values = {row.get(fk.column.name) for row in parents if row.get(fk.column.name) is not None}
                    if not values:
                        continue
                    found = [dict(row) for row in db.execute(select(table).where(fk.parent.in_(values))).mappings()]
                    if found:
                        rows_by_table[table.name] = found
                        changed = True
                        break

        # Assign new global integer IDs before rewriting foreign keys.
        id_maps = defaultdict(dict)
        guest_ds = db.scalar(select(Datasource).where(Datasource.workspace_id == target_id).limit(1))
        if guest_ds:
            id_maps['wb_datasource'][source_ds.id] = guest_ds.id
        guest_resources = {(row.kind, row.code): row.id for row in db.scalars(select(Resource).where(Resource.workspace_id == target_id))}
        for row in db.scalars(select(Resource).where(Resource.workspace_id == source_id)):
            if (row.kind, row.code) in guest_resources:
                id_maps['wb_modeling_document'][row.id] = guest_resources[(row.kind, row.code)]
        guest_assets = {(row.namespace, row.table_name): row.id for row in db.scalars(select(Asset).where(Asset.workspace_id == target_id))}
        for row in db.scalars(select(Asset).where(Asset.workspace_id == source_id)):
            if (row.namespace, row.table_name) in guest_assets:
                id_maps['wb_catalog_asset'][row.id] = guest_assets[(row.namespace, row.table_name)]
        for table_name in ('wb_semantic_catalog_snapshot', 'wb_semantic_release', 'wb_semantic_index_snapshot'):
            table = Base.metadata.tables.get(table_name)
            if table is None:
                continue
            source_rows = list(db.execute(select(table).where(table.c.workspace_id == source_id)).mappings())
            target_rows = list(db.execute(select(table).where(table.c.workspace_id == target_id)).mappings())
            target_by_hash = {row.get('content_hash'): row for row in target_rows if row.get('content_hash')}
            for row in source_rows:
                match = target_by_hash.get(row.get('content_hash'))
                if match:
                    id_maps[table_name][row.get('id')] = match.get('id')
        deployment_table = Base.metadata.tables.get('wb_semantic_deployment')
        if deployment_table is not None:
            for deployment in db.execute(select(deployment_table).where(deployment_table.c.workspace_id == target_id)).mappings():
                db.execute(deployment_table.update().where(deployment_table.c.workspace_id == target_id,
                    deployment_table.c.environment == deployment['environment']).values(
                        release_id=id_maps['wb_semantic_release'].get(deployment['release_id'], deployment['release_id']),
                        index_snapshot_id=id_maps['wb_semantic_index_snapshot'].get(deployment['index_snapshot_id'], deployment['index_snapshot_id']),
                        actor_id=guest_id))
        for table in tables:
            rows = rows_by_table.get(table.name, [])
            if table.name in existing_tables:
                continue
            pk = list(table.primary_key.columns)
            if len(pk) != 1 or pk[0].name != 'id' or not rows:
                continue
            column = pk[0]
            if isinstance(rows[0]['id'], int):
                next_id = db.scalar(select(func.max(column)).select_from(table)) or 0
                for offset, row in enumerate(rows, 1):
                    id_maps[table.name][row['id']] = next_id + offset
            else:
                for row in rows:
                    id_maps[table.name][row['id']] = f"guest-{target_id}-{uuid.uuid4().hex}"

        resource_ids = id_maps['wb_modeling_document']
        asset_ids = id_maps['wb_catalog_asset']
        if not guest_ds:
            ds_id = db.scalar(select(func.max(Datasource.id))) or 0
            id_maps['wb_datasource'][source_ds.id] = ds_id + 1

        # These logical references predate the SQL foreign-key constraints and
        # must still point at the guest-scoped release/index rows.
        deployment_table = Base.metadata.tables.get('wb_semantic_deployment')
        if deployment_table is not None:
            for row in db.execute(select(deployment_table).where(deployment_table.c.workspace_id == target_id)).mappings():
                deployment = db.get(SemanticDeployment, (target_id, row['environment']))
                if deployment:
                    deployment.release_id = id_maps['wb_semantic_release'].get(deployment.release_id, deployment.release_id)
                    deployment.index_snapshot_id = id_maps['wb_semantic_index_snapshot'].get(deployment.index_snapshot_id, deployment.index_snapshot_id)
                    deployment.actor_id = guest_id

        copied = {}
        for table in tables:
            rows = rows_by_table.get(table.name, [])
            if not rows or table.name in existing_tables:
                continue
            fks = list(table.foreign_keys)
            values_to_insert = []
            for row in rows:
                value = dict(row)
                for fk in fks:
                    col = fk.parent.name
                    old = value.get(col)
                    if old is None:
                        continue
                    parent = fk.column.table.name
                    if parent == 'wb_workspace':
                        value[col] = target_id
                    elif parent == 'wb_user':
                        value[col] = guest_id
                    elif old in id_maps[parent]:
                        value[col] = id_maps[parent][old]
                for key in ('actor_id', 'user_id', 'owner_id'):
                    if key in table.c and value.get(key) is not None:
                        value[key] = guest_id
                if 'conversation_id' in table.c and value.get('conversation_id') in id_maps['wb_agent_conversation']:
                    value['conversation_id'] = id_maps['wb_agent_conversation'][value['conversation_id']]
                if 'run_id' in table.c and value.get('run_id') in id_maps['wb_agent_run']:
                    value['run_id'] = id_maps['wb_agent_run'][value['run_id']]
                for key, parent in (('release_id', 'wb_semantic_release'), ('index_snapshot_id', 'wb_semantic_index_snapshot')):
                    if key in table.c and value.get(key) in id_maps[parent]:
                        value[key] = id_maps[parent][value[key]]
                if 'workspace_id' in table.c:
                    value['workspace_id'] = target_id
                if 'id' in table.c and table.c.id.primary_key:
                    value['id'] = id_maps[table.name].get(row.get('id'), row.get('id'))
                for key in ('actor', 'created_by', 'updated_by', 'steward'):
                    if key in table.c and value.get(key) is not None:
                        try:
                            is_text = table.c[key].type.python_type is str
                        except (AttributeError, NotImplementedError):
                            is_text = False
                        if is_text:
                            value[key] = '访客'
                if table.name == 'wb_datasource':
                    value.update(workspace_id=target_id, host='db', database=private_db,
                                 username=engine.url.username or 'workbench',
                                 secret=cipher.encrypt((engine.url.password or '').encode()).decode(),
                                 last_tested_at=None, last_collected_at=None)
                for column in table.c:
                    if column.type.__class__.__name__ == 'JSON' and value.get(column.name) is not None:
                        value[column.name] = _rewrite_json(value[column.name], column.name, target_id, guest_id, resource_ids, asset_ids, id_maps)
                values_to_insert.append(value)
            db.execute(insert(table), values_to_insert)
            copied[table.name] = len(values_to_insert)
        for table in tables:
            if ('id' in table.c and isinstance(table.c.id.type, Integer)
                    and table.name in copied and engine.dialect.name == 'postgresql'):
                db.execute(text("SELECT setval(pg_get_serial_sequence(:table, 'id'), (SELECT max(id) FROM \"" + table.name + "\"))"), {'table': table.name})
        # The source history is read-only in the guest workspace; sanitize copied
        # prompts and redact sensitive result columns on both initial and reruns.
        from .agent_models import AgentConversation, AgentRun, AgentEvent
        for conversation in db.scalars(select(AgentConversation).where(AgentConversation.workspace_id == target_id)):
            conversation.actor_id = guest_id
            conversation.title = _sanitize_history(conversation.title, target_id)
        for run in db.scalars(select(AgentRun).where(AgentRun.workspace_id == target_id)):
            run.actor_id = guest_id
            run.payload = _sanitize_history(run.payload, target_id)
        for event in db.scalars(select(AgentEvent).where(AgentEvent.workspace_id == target_id)):
            event.payload = _sanitize_history(event.payload, target_id)
        verified_counts = {}
        for table in Base.metadata.sorted_tables:
            if 'workspace_id' not in table.c or _skip(table.name):
                continue
            if table.name in existing_tables:
                continue
            source_count = db.scalar(select(func.count()).select_from(table).where(table.c.workspace_id == source_id))
            target_count = db.scalar(select(func.count()).select_from(table).where(table.c.workspace_id == target_id))
            if source_count != target_count:
                raise RuntimeError(f"Workspace copy row-count mismatch for {table.name}: {source_count} != {target_count}")
            verified_counts[table.name] = target_count
        db.commit()
        return {'workspace_id': target_id, 'copied_tables': len(copied),
                'copied_rows': sum(copied.values()), 'counts': copied,
                'verified_workspace_tables': len(verified_counts),
                'verified_workspace_rows': sum(verified_counts.values())}


if __name__ == '__main__':
    print(json.dumps(provision(), ensure_ascii=False), flush=True)
