"""Prepare the existing verified guest warehouse for real, read-only model runs."""
from __future__ import annotations

import os
import secrets
import psycopg
from sqlalchemy.engine import make_url
from sqlalchemy import select, text
from psycopg import sql

from .db import SessionLocal, Datasource, User
from .guest_models import GuestSnapshot
from .semantic_models import SemanticSnapshot, SemanticRevision, SemanticReference, SemanticGovernance, SemanticDeployment, SemanticRelease, SemanticIndex
from .guest import GUEST_DATABASE_PATTERN, GUEST_DATABASE_ROLE, guest_preview_columns, verified_guest_snapshot
from .semantic import sha, create_release, build_index, activate, dependency_hash, resolve_physical, walk_refs
from .warehouse import cipher


def enable():
    with SessionLocal() as db:
        snapshot = db.get(GuestSnapshot, 1, with_for_update=True)
        if not snapshot:
            raise RuntimeError('Guest snapshot is not prepared.')
        user = db.get(User, snapshot.user_id)
        if not verified_guest_snapshot(db, user, snapshot.workspace_id):
            raise RuntimeError('Guest snapshot is not verified.')
        source = db.scalars(select(Datasource).where(Datasource.workspace_id == snapshot.workspace_id)).one_or_none()
        if not source or source.host != 'db' or source.port != 5432 or not GUEST_DATABASE_PATTERN.fullmatch(source.database or ''):
            raise RuntimeError('Guest datasource is not an expected private database.')
        allowed_by_table = guest_preview_columns(snapshot)
        if {schema for schema, _ in allowed_by_table} != set(source.schemas):
            raise RuntimeError('The guest datasource schemas differ from the audited snapshot.')
        admin = db.scalar(select(User).where(User.role == 'admin', User.enabled == 1).order_by(User.id))
        if not admin:
            raise RuntimeError('An enabled administrator is required to rebuild the guest technical manifest.')
        repair_guest_semantics(db, snapshot.workspace_id, admin, source.id)
        # Keep the configured credential on reruns so the two databases can
        # commit independently without invalidating an existing connection.
        password = (cipher.decrypt(source.secret.encode()).decode() if source.username == GUEST_DATABASE_ROLE
                    else secrets.token_urlsafe(32))
        with admin_connect(source) as connection:
            role_exists = connection.execute('SELECT 1 FROM pg_roles WHERE rolname = %s',
                                             (GUEST_DATABASE_ROLE,)).fetchone()
            role_command = 'ALTER ROLE' if role_exists else 'CREATE ROLE'
            connection.execute(sql.SQL('{} {} WITH LOGIN PASSWORD {} '
                'NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS').format(
                sql.SQL(role_command), sql.Identifier(GUEST_DATABASE_ROLE), sql.Literal(password)))
            connection.execute(sql.SQL('REVOKE ALL ON DATABASE {} FROM PUBLIC').format(sql.Identifier(source.database)))
            connection.execute(sql.SQL('GRANT CONNECT ON DATABASE {} TO {}').format(
                sql.Identifier(source.database), sql.Identifier(GUEST_DATABASE_ROLE)))
            for schema in source.schemas:
                connection.execute(sql.SQL('REVOKE ALL ON SCHEMA {} FROM PUBLIC').format(sql.Identifier(schema)))
                connection.execute(sql.SQL('GRANT USAGE ON SCHEMA {} TO {}').format(
                    sql.Identifier(schema), sql.Identifier(GUEST_DATABASE_ROLE)))
                rows = connection.execute(sql.SQL(
                    'SELECT table_name, column_name FROM information_schema.columns '
                    'WHERE table_schema = {} ORDER BY table_name, ordinal_position').format(sql.Literal(schema))).fetchall()
                tables = {}
                for table_name, column_name in rows:
                    tables.setdefault(table_name, []).append(column_name)
                for table_name, columns in tables.items():
                    relation = sql.Identifier(schema, table_name)
                    connection.execute(sql.SQL('REVOKE ALL PRIVILEGES ON TABLE {} FROM PUBLIC').format(relation))
                    column_list = sql.SQL(', ').join(map(sql.Identifier, columns))
                    connection.execute(sql.SQL('REVOKE ALL PRIVILEGES ({}) ON TABLE {} FROM PUBLIC, {}').format(
                        column_list, relation, sql.Identifier(GUEST_DATABASE_ROLE)))
                    connection.execute(sql.SQL('REVOKE ALL PRIVILEGES ON TABLE {} FROM {}').format(
                        relation, sql.Identifier(GUEST_DATABASE_ROLE)))
                    allowed = [column for column in columns if column in allowed_by_table.get((schema, table_name), ())]
                    if allowed:
                        connection.execute(sql.SQL('GRANT SELECT ({}) ON TABLE {} TO {}').format(
                            sql.SQL(', ').join(sql.Identifier(column) for column in allowed),
                            relation, sql.Identifier(GUEST_DATABASE_ROLE)))
            connection.commit()
        if source.username != GUEST_DATABASE_ROLE:
            source.username = GUEST_DATABASE_ROLE
            source.secret = cipher.encrypt(password.encode()).decode()
            source.last_tested_at = None
            source.last_collected_at = None
        db.commit()
        print({'workspace_id': snapshot.workspace_id, 'database': source.database,
               'role': GUEST_DATABASE_ROLE, 'tables': len(allowed_by_table)})


def repair_guest_semantics(db, workspace_id, user, guest_datasource_id):
    """Rehash workspace-scoped copies and publish a fresh verified local manifest."""
    deployment = db.get(SemanticDeployment, (workspace_id, 'local_validation'))
    if not deployment:
        raise RuntimeError('The guest semantic deployment is missing.')
    previous = db.get(SemanticRelease, deployment.release_id)
    if not previous or previous.workspace_id != workspace_id:
        raise RuntimeError('The guest semantic manifest is missing.')
    member_refs = [item['asset_ref'] for item in previous.content.get('items', [])]
    if not member_refs:
        raise RuntimeError('The guest semantic manifest has no members to verify.')

    # Repair legacy archived copies whose JSON references retained the source
    # IDs. Snapshot identities come from each copy's embedded original ID.
    guest_snapshots = list(db.scalars(select(SemanticSnapshot).where(SemanticSnapshot.workspace_id == workspace_id)))
    snapshot_ids = {item.content["catalog_snapshot_id"]: item.id for item in guest_snapshots}

    def rewrite_datasource_refs(value):
        if isinstance(value, dict):
            result = {key: rewrite_datasource_refs(item) for key, item in value.items()}
            if 'datasource_id' in result and str(result['datasource_id']).isdigit():
                result['datasource_id'] = str(guest_datasource_id)
            if 'catalog_snapshot_id' in result:
                original_id = result['catalog_snapshot_id']
                result['catalog_snapshot_id'] = snapshot_ids.get(original_id, original_id)
            return result
        if isinstance(value, list):
            return [rewrite_datasource_refs(item) for item in value]
        return value

    revisions = list(db.scalars(select(SemanticRevision).where(SemanticRevision.workspace_id == workspace_id)))
    current_index = db.get(SemanticIndex, deployment.index_snapshot_id)
    if not guest_snapshots or not revisions or not current_index or current_index.workspace_id != workspace_id:
        raise RuntimeError('Guest catalog, semantic revisions, or index missing.')
    release_hash = sha(previous.content)
    index_content = {**current_index.content, 'release_id': previous.id, 'release_hash': release_hash}
    index_hash = sha(index_content)
    changed = False
    for table, rows in ((SemanticSnapshot, guest_snapshots), (SemanticRevision, revisions),
                        (SemanticRelease, [previous]), (SemanticIndex, [current_index])):
        updates = []
        for row in rows:
            content = index_content if table is SemanticIndex else row.content
            if table in (SemanticSnapshot, SemanticRevision):
                content = rewrite_datasource_refs(content)
            content_hash = sha(content)
            if content != row.content or content_hash != row.content_hash or (table is SemanticIndex and row.release_hash != release_hash):
                updates.append((row, content, content_hash))
        if not updates:
            continue
        changed = True
        name = table.__tablename__
        db.execute(text(f'ALTER TABLE {name} DISABLE TRIGGER immutable_content'))
        for row, content, content_hash in updates:
            row.content = content
            row.content_hash = content_hash
            if table is SemanticIndex:
                row.release_id = previous.id
                row.release_hash = release_hash
        db.flush()
        db.execute(text(f'ALTER TABLE {name} ENABLE TRIGGER immutable_content'))

    for ref_row in db.scalars(select(SemanticReference).where(SemanticReference.workspace_id == workspace_id)):
        ref_row.target = rewrite_datasource_refs(ref_row.target)

    # Verify the exact references of the pinned release before activation.
    cache = {}
    for member in member_refs:
        revision = db.get(SemanticRevision, (workspace_id, member['asset_id'], member['revision']))
        for _, kind, target in walk_refs(revision.content):
            if kind in ('FIELD', 'DATASET'):
                resolve_physical(db, workspace_id, target, cache)
    if not changed and all(item['content_hash'] == db.get(SemanticRevision,
            (workspace_id, item['asset_ref']['asset_id'], item['asset_ref']['revision'])).content_hash
            for item in previous.content['items']):
        return
    deployment.release_hash = release_hash
    deployment.index_snapshot_hash = index_hash

    for governance in db.scalars(select(SemanticGovernance).where(
            SemanticGovernance.workspace_id == workspace_id)):
        revision = db.get(SemanticRevision,
                          (workspace_id, governance.asset_id, governance.revision))
        if revision:
            governance.content_hash = revision.content_hash
            governance.dependency_hash = dependency_hash(revision.content)
    db.flush()

    rebuilt_release = create_release(db, workspace_id, user,
                                    {'scope': 'local_validation', 'asset_refs': member_refs})
    db.flush()
    rebuilt_index = build_index(db, workspace_id, user, rebuilt_release['release_ref'])
    db.flush()
    activated = activate(db, workspace_id, user, 'local_validation', {
        'release_ref': rebuilt_release['release_ref'],
        'index_snapshot_ref': rebuilt_index['index_snapshot_ref'],
        'expected_pointer_version': deployment.pointer_version,
    })
    return activated


def admin_connect(source):
    """Connect to the private copy with the deployment database administrator."""
    database_url = os.environ.get('DATABASE_URL')
    if not database_url:
        raise RuntimeError('DATABASE_URL is required to prepare the guest database.')
    url = make_url(database_url)
    return psycopg.connect(host=source.host, port=source.port, dbname=source.database,
                           user=url.username, password=url.password, connect_timeout=5,
                           options='-c statement_timeout=10000 -c lock_timeout=2000',
                           application_name='independent_workbench_guest_setup')


if __name__ == '__main__':
    enable()
