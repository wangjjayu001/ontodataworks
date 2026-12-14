"""Exercise real HTTP guest boundaries against disposable SQLite; no live data/model."""
from contextlib import closing
import hashlib
import json
import os
from pathlib import Path
import sys
from datetime import timedelta
from unittest import TestCase, main
from unittest.mock import patch

from cryptography.fernet import Fernet
os.environ.setdefault('DATABASE_URL', 'sqlite://')
os.environ.setdefault('ENCRYPTION_KEY', Fernet.generate_key().decode())
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'backend'))
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select, func
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool
from app.main import app
from app.db import Base, User, Workspace, Membership, LoginSession, SchemaVersion, Audit, Datasource, now
from app.guest_models import GuestSnapshot
from app.agent_models import AgentConversation, AgentRun, AgentEvent
from app.security import db_session, workspace_access
from app.prepare_guest import mock_value, public_clean, safe_column
from app.guest import guest_path_allowed
from app.provision_guest_workspace import _sanitize_history


class GuestAccess(TestCase):
    def setUp(self):
        self.engine = create_engine('sqlite://', poolclass=StaticPool, connect_args={'check_same_thread': False})
        Base.metadata.create_all(self.engine)
        self.factory = sessionmaker(self.engine, expire_on_commit=False)
        def session():
            with self.factory() as db:
                yield db
        app.dependency_overrides[db_session] = session
        self.patch_db = patch('app.db.SessionLocal', self.factory)
        self.patch_db.start()
        self.patch_env = patch.dict(os.environ, COOKIE_SECURE='true', ALLOWED_ORIGINS='https://testserver')
        self.patch_env.start()
        self.client = TestClient(app, base_url='https://testserver')
        with self.factory() as db:
            db.add_all([Workspace(id=3, name='原始业务空间'), Workspace(id=19, name='访客独立空间'),
                        User(id=1, username='admin', display_name='管理员', role='admin', password_hash='unused'),
                        User(id=2, username='odw_public_guest', display_name='访客', role='guest', password_hash='unused'),
                        SchemaVersion(version=6)])
            db.flush()
            db.add(Membership(user_id=2, workspace_id=19))
            db.add(Datasource(id=32,workspace_id=19,name='访客验证副本',host='db',port=5432,
                database='odw_guest_ecommerce_20261209000000',username='odw_guest_reader',secret='encrypted',schemas=['ods']))
            guest_content={'summary': {'tables': 42, 'copy_verified': True},
                'workspace': {'id': 19, 'name': '访客独立空间'},
                'assets':[{'namespace':'ods','table_name':'orders','preview':{'columns':['status']}}],
                'query_demo': {'model': '模拟演示模型'}}
            db.add(GuestSnapshot(id=1, workspace_id=19, user_id=2, content=guest_content,
                content_hash=hashlib.sha256(json.dumps(guest_content, sort_keys=True, ensure_ascii=False, separators=(',', ':')).encode()).hexdigest()))
            db.add(AgentConversation(id='source-conversation', workspace_id=3, actor_id=1,
                                     title='订单量历史会话', created_at=now(), updated_at=now()))
            db.add(AgentRun(id='source-run', workspace_id=3, actor_id=1, conversation_id='source-conversation',
                            state='DELIVERED', run_version=1, payload={'message': {'text': '查询一月订单量'},
                            'state': 'DELIVERED', 'requirements': [], 'event_seq': 1}))
            db.add(AgentEvent(id=1, workspace_id=3, run_id='source-run', event_id=1,
                              event_type='run.delivered', payload={'state': 'DELIVERED'}))
            db.add(AgentConversation(id='guest-conversation', workspace_id=19, actor_id=2,
                                     title='订单量历史会话', created_at=now(), updated_at=now()))
            db.add(AgentRun(id='guest-run', workspace_id=19, actor_id=2, conversation_id='guest-conversation',
                            state='DELIVERED', run_version=1, payload={'message': {'text': '查询一月订单量'},
                            'state': 'DELIVERED', 'requirements': [], 'event_seq': 1}))
            db.add(AgentEvent(id=2, workspace_id=19, run_id='guest-run', event_id=1,
                              event_type='run.delivered', payload={'state': 'DELIVERED'}))
            db.commit()

    def tearDown(self):
        self.client.close()
        app.dependency_overrides.clear()
        self.patch_db.stop()
        self.patch_env.stop()
        self.engine.dispose()

    def enter(self):
        response = self.client.post('/api/auth/guest', json={'workspace_id': 3, 'role': 'admin'}, headers={'Origin': 'https://testserver'})
        self.assertEqual(response.status_code, 200, response.text)
        self.csrf = response.json()['csrf']
        return response

    def test_anonymous_cannot_read_snapshot_and_status_discloses_no_data(self):
        self.assertEqual(self.client.get('/api/guest/status').json(), {'available': True})
        self.assertEqual(self.client.get('/api/guest/snapshot').status_code, 401)

    def test_entry_reports_unavailable_before_guest_migration(self):
        GuestSnapshot.__table__.drop(self.engine)
        self.assertEqual(self.client.get('/api/guest/status').json(), {'available': False})
        response = self.client.post('/api/auth/guest')
        self.assertEqual(response.status_code, 503)
        self.assertNotIn('set-cookie', response.headers)

    def test_entry_has_secure_cookie_and_only_one_independent_workspace(self):
        response = self.enter()
        for flag in ('Secure', 'HttpOnly', 'SameSite=strict'):
            self.assertIn(flag, response.headers['set-cookie'])
        me = self.client.get('/api/auth/me')
        self.assertEqual(me.status_code, 200)
        self.assertEqual([row['id'] for row in me.json()['workspaces']], [19])
        self.assertFalse(me.json()['capabilities']['create_workspace'])
        self.assertFalse(me.json()['capabilities']['read_only'])
        self.assertTrue(me.json()['capabilities']['workspace_edit'])
        self.assertTrue(me.json()['capabilities']['smart_query_input'])
        source = self.client.get('/api/workspaces/19/datasources').json()[0]
        self.assertEqual(source['name'], '访客验证副本')
        self.assertTrue({'host', 'port', 'database', 'username', 'secret'}.isdisjoint(source))
        self.assertEqual(me.json()['user']['role'], 'guest')
        snapshot = self.client.get('/api/guest/snapshot')
        self.assertEqual(snapshot.json()['workspace_id'], 19)
        self.assertEqual(snapshot.headers['cache-control'], 'no-store')

    def test_guest_can_edit_only_the_independent_workspace(self):
        self.enter()
        headers={'X-CSRF-Token': self.csrf, 'Origin':'https://testserver'}
        created=self.client.post('/api/workspaces/19/documents/domain',json={'code':'guest_demo','name':'访客编辑测试'},headers=headers)
        self.assertEqual(created.status_code,200,created.text)
        self.assertEqual(self.client.get('/api/workspaces/19/documents/domain').json()[0]['name'],'访客编辑测试')
        self.assertEqual(self.client.post('/api/workspaces',json={'name':'越权空间'},headers=headers).status_code,403)
        self.assertEqual(self.client.get('/api/workspaces/3/overview').status_code,403)
        self.assertEqual(self.client.put('/api/workspaces/3/documents/domain/1',json={},headers=headers).status_code,403)

    def test_guest_smart_query_is_scoped_and_external_execution_is_denied(self):
        self.enter()
        with patch('app.model_runtime.list_models', return_value={'models': [], 'catalog_version': 'guest-test'}):
            for method, path in [('GET', '/api/workspaces/19/agent/models'), ('POST', '/api/workspaces/19/agent/runs'),
                    ('POST', '/api/workspaces/19/agent/conversations'),
                    ('GET', '/api/data-services/1/invoke'), ('GET', '/api/workspaces/19/semantic/users'),
                    ('GET', '/api/workspaces/19/pipeline/actors'),
                    ('POST', '/api/auth/login'), ('HEAD', '/api/guest/snapshot')]:
                with self.subTest(path=path,method=method):
                    request_headers={'X-CSRF-Token':self.csrf,'Origin':'https://testserver'}
                    if method == 'POST' and '/agent/' in path:
                        request_headers['Idempotency-Key'] = f'test-{method}-{path}'
                    response=self.client.request(method,path,json={},headers=request_headers)
                    expected = {400, 403, 409, 422} if path == '/api/workspaces/19/agent/runs' else ({200, 201, 403} if path.endswith('/agent/conversations') else {200, 403})
                    self.assertIn(response.status_code,expected,response.text)

    def test_guest_can_browse_cloned_agent_history_but_cannot_start_or_mutate_runs(self):
        self.enter()
        headers={'X-CSRF-Token':self.csrf,'Origin':'https://testserver'}
        history=self.client.get('/api/workspaces/19/agent/conversations')
        self.assertEqual(history.status_code,200,history.text)
        self.assertEqual(history.json()['data']['conversations'][0]['title'],'订单量历史会话')
        run_id=history.json()['data']['conversations'][0]['runs'][0]['run_id']
        self.assertEqual(self.client.get(f'/api/workspaces/19/agent/runs/{run_id}').status_code,200)
        self.assertEqual(self.client.get(f'/api/workspaces/19/agent/runs/source-run').status_code,404)
        with patch('app.model_runtime.list_models', return_value={'models': [], 'catalog_version': 'guest-test'}):
            self.assertEqual(self.client.get('/api/workspaces/19/agent/models').status_code,200)
        headers['Idempotency-Key'] = 'test-new-run'
        self.assertEqual(self.client.post('/api/workspaces/19/agent/runs',json={'message':{'text':'新问题'}},headers=headers).status_code,409)
        headers['Idempotency-Key'] = 'test-cancel'
        self.assertEqual(self.client.post(f'/api/workspaces/19/agent/runs/{run_id}/cancel',json={'expected_run_version': 1},headers=headers).status_code,403)

    def test_guest_deletes_shared_history_only_from_its_own_session(self):
        self.enter()
        path = '/api/workspaces/19/agent/conversations'
        headers = {'X-CSRF-Token': self.csrf, 'Origin': 'https://testserver'}
        self.assertEqual(self.client.delete(path + '/guest-conversation').status_code, 403)
        self.assertEqual(self.client.delete(path + '/source-conversation', headers=headers).status_code, 404)
        for _ in range(2):
            response = self.client.delete(path + '/guest-conversation', headers=headers)
            self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(self.client.get(path).json()['data']['conversations'], [])
        self.assertEqual(self.client.get('/api/workspaces/19/agent/runs/guest-run').status_code, 200)

        with closing(TestClient(app, base_url='https://testserver')) as other_session:
            self.assertEqual(other_session.post('/api/auth/guest').status_code, 200)
            history = other_session.get(path).json()['data']['conversations']
            self.assertEqual([item['id'] for item in history], ['guest-conversation'])

    def test_guest_cannot_delete_another_visitors_private_conversation(self):
        self.enter()
        path = '/api/workspaces/19/agent/conversations'
        headers = {'X-CSRF-Token': self.csrf, 'Idempotency-Key': 'test-conversation'}
        response = self.client.post(path, json={'title': '访客测试对话'}, headers=headers)
        self.assertEqual(response.status_code, 201, response.text)
        conversation_id = response.json()['data']['conversation']['id']

        with closing(TestClient(app, base_url='https://testserver')) as other_session:
            csrf = other_session.post('/api/auth/guest').json()['csrf']
            response = other_session.delete(path + '/' + conversation_id, headers={'X-CSRF-Token': csrf})
            self.assertEqual(response.status_code, 404)
        self.assertEqual(self.client.delete(path + '/' + conversation_id, headers=headers).status_code, 200)
        self.assertNotIn(conversation_id, [item['id'] for item in self.client.get(path).json()['data']['conversations']])

    def test_account_deletion_persists_and_preserves_runs(self):
        path = '/api/workspaces/3/agent/conversations'
        with self.factory() as db:
            for token in ('admin-session', 'another-admin-session'):
                db.add(LoginSession(token_hash=hashlib.sha256(token.encode()).hexdigest(), user_id=1,
                                    csrf='admin', expires_at=now() + timedelta(hours=1)))
            run = db.get(AgentRun, 'source-run')
            run.state = 'EXECUTING'
            db.commit()

        self.client.cookies.set('wb_session', 'admin-session')
        headers = {'X-CSRF-Token': 'admin'}
        response = self.client.delete(path + '/source-conversation', headers=headers)
        self.assertEqual(response.status_code, 409, response.text)
        with self.factory() as db:
            db.get(AgentRun, 'source-run').state = 'DELIVERED'
            db.commit()
        self.assertEqual(self.client.delete(path + '/source-conversation', headers=headers).status_code, 200)

        self.client.cookies.set('wb_session', 'another-admin-session')
        self.assertEqual(self.client.get(path).json()['data']['conversations'], [])
        with self.factory() as db:
            self.assertIsNotNone(db.get(AgentRun, 'source-run'))

    def test_guest_can_read_only_agent_history_without_model_or_mutations(self):
        self.assertTrue(guest_path_allowed('GET','/api/workspaces/19/agent/conversations',19))
        self.assertTrue(guest_path_allowed('GET','/api/workspaces/19/agent/runs/demo-run',19))
        self.assertTrue(guest_path_allowed('GET','/api/workspaces/19/agent/runs/demo-run/events',19))
        self.assertTrue(guest_path_allowed('GET','/api/workspaces/19/agent/models',19))
        self.assertTrue(guest_path_allowed('POST','/api/workspaces/19/agent/runs',19))
        self.assertTrue(guest_path_allowed('POST','/api/workspaces/19/agent/runs/demo-run/requirements/demo-item/confirm-metric',19))
        self.assertTrue(guest_path_allowed('POST','/api/workspaces/19/agent/runs/demo-run/cancel',19))
        self.assertFalse(guest_path_allowed('POST','/api/workspaces/19/agent/runs/demo-run/requirements/demo-item/execute-production',19))

    def test_guest_snapshot_rejects_cross_origin_even_for_safe_get(self):
        self.enter()
        self.assertEqual(self.client.get('/api/guest/snapshot', headers={'Origin':'https://evil.example'}).status_code, 403)
        self.assertEqual(self.client.get('/api/guest/snapshot', headers={'Sec-Fetch-Site':'cross-site'}).status_code, 403)

    def test_cross_site_entry_is_denied_and_logout_needs_csrf(self):
        self.assertEqual(self.client.post('/api/auth/guest', headers={'Origin': 'https://evil.example'}).status_code, 403)
        self.assertEqual(self.client.post('/api/auth/guest', headers={'Sec-Fetch-Site': 'cross-site'}).status_code, 403)
        self.enter()
        self.assertEqual(self.client.post('/api/auth/logout', json={}).status_code, 403)
        self.assertEqual(self.client.post('/api/auth/logout', json={}, headers={'X-CSRF-Token': self.csrf, 'Origin': 'https://evil.example'}).status_code, 403)
        self.assertEqual(self.client.post('/api/auth/logout', json={}, headers={'X-CSRF-Token': self.csrf, 'Origin': 'https://testserver'}).status_code, 200)
        self.assertEqual(self.client.get('/api/guest/snapshot').status_code, 401)

    def test_session_reuse_cap_expiry_and_membership_fail_closed(self):
        self.enter()
        self.assertEqual(self.client.post('/api/auth/guest').status_code, 200)
        with self.factory() as db:
            self.assertEqual(db.scalar(select(func.count()).select_from(LoginSession)), 1)
            session = db.scalar(select(LoginSession))
            session.expires_at = now() - timedelta(seconds=1)
            db.commit()
        self.assertEqual(self.client.get('/api/guest/snapshot').status_code, 401)
        # Expired guest cookies must not prevent a later administrator login.
        response = self.client.post('/api/auth/login', json={'username':'missing','password':'wrong'})
        self.assertEqual(response.status_code, 401)
        self.client.cookies.clear()
        with self.factory() as db:
            for index in range(30):
                db.add(LoginSession(token_hash=hashlib.sha256(str(index).encode()).hexdigest(), user_id=2,
                                    csrf='rate', expires_at=now() + timedelta(hours=1)))
            db.commit()
        self.assertEqual(self.client.post('/api/auth/guest').status_code, 429)
        with self.factory() as db:
            db.add(Membership(user_id=2, workspace_id=3)); db.commit()
        self.assertEqual(self.client.get('/api/guest/status').json(), {'available': False})
        self.assertEqual(self.client.post('/api/auth/guest').status_code, 503)

    def test_admin_identity_cannot_be_replaced_by_guest_entry(self):
        with self.factory() as db:
            db.add(LoginSession(token_hash=hashlib.sha256(b'admin-session').hexdigest(), user_id=1,
                                csrf='admin', expires_at=now()+timedelta(hours=1))); db.commit()
        self.client.cookies.set('wb_session', 'admin-session')
        self.assertEqual(self.client.post('/api/auth/guest').status_code, 409)
        self.assertEqual(self.client.get('/api/users').status_code, 200)

    def test_fifth_bad_password_is_allowed_but_sixth_waits_thirty_minutes(self):
        from app.security import hash_password
        with self.factory() as db:
            admin = db.get(User, 1)
            admin.password_hash = hash_password('Correct-Admin-Password-2026!')
            db.commit()
        for attempt in range(5):
            response = self.client.post('/api/auth/login', json={'username': 'admin', 'password': 'wrong'})
            self.assertEqual(response.status_code, 401, f'attempt {attempt + 1}')
        locked = self.client.post('/api/auth/login', json={'username': 'admin', 'password': 'Correct-Admin-Password-2026!'})
        self.assertEqual(locked.status_code, 429)
        self.assertIn('30 分钟', locked.json()['detail'])
        with self.factory() as db:
            for audit in db.scalars(select(Audit).where(Audit.actor == 'admin', Audit.action.in_(['login.failed', 'login.locked']))):
                audit.created_at = now() - timedelta(minutes=30, seconds=1)
            db.commit()
        resumed = self.client.post('/api/auth/login', json={'username': 'admin', 'password': 'Correct-Admin-Password-2026!'})
        self.assertEqual(resumed.status_code, 200)

    def test_success_resets_failures_and_lock_starts_at_fifth_failure(self):
        from app.security import hash_password
        password = 'Correct-Admin-Password-2026!'
        with self.factory() as db:
            db.get(User, 1).password_hash = hash_password(password)
            # Failures remain consecutive even when more than 30 minutes apart.
            db.add_all([Audit(actor='admin', action='login.failed', created_at=now()-timedelta(hours=2))
                        for _ in range(4)])
            db.commit()
        self.assertEqual(self.client.post('/api/auth/login', json={'username':'admin', 'password':password}).status_code, 200)
        for _ in range(4):
            self.assertEqual(self.client.post('/api/auth/login', json={'username':'admin', 'password':'wrong'}).status_code, 401)
        with self.factory() as db:
            # The fifth failure happens long after the first four.
            for audit in db.scalars(select(Audit).where(Audit.action.in_(['login.failed', 'login.success']))):
                audit.created_at -= timedelta(hours=1)
            db.commit()
        self.assertEqual(self.client.post('/api/auth/login', json={'username':'admin', 'password':'wrong'}).status_code, 401)
        locked = self.client.post('/api/auth/login', json={'username':'admin', 'password':password})
        self.assertEqual(locked.status_code, 429)
        self.assertGreaterEqual(int(locked.headers['Retry-After']), 1790)
        # Rejected attempts do not extend the lock; expiry starts a fresh count.
        with self.factory() as db:
            self.assertEqual(db.scalar(select(func.count()).select_from(Audit).where(Audit.action=='login.locked')), 1)
            for audit in db.scalars(select(Audit)):
                audit.created_at -= timedelta(minutes=31)
            db.commit()
        self.assertEqual(self.client.post('/api/auth/login', json={'username':'admin', 'password':'wrong'}).status_code, 401)
        self.assertEqual(self.client.post('/api/auth/login', json={'username':'admin', 'password':password}).status_code, 200)

    def test_public_projection_redacts_nested_secrets_and_pii_previews(self):
        payload = public_clean({'workspace_id': 3, 'nested': {'secret': 'do-not-leak', 'host': '10.1.2.3',
            'owner_ids': [1], 'definition': 'password=do-not-leak mail person@example.com http://private.local/x'},
            'data': [{'workspace_id': 3, 'metric': '订单量'}]}, 3, 19)
        self.assertEqual(payload['workspace_id'], 19)
        self.assertEqual(payload['data'][0]['workspace_id'], 19)
        text = str(payload)
        for forbidden in ('do-not-leak', 'person@example.com', '10.1.2.3', 'private.local'):
            self.assertNotIn(forbidden, text)
        for name in ('customer_id', 'buyer_name', 'email', 'phone', 'address', 'latitude', 'seller_id', 'free_text'):
            self.assertFalse(safe_column({'name': name, 'type': 'text'}))
        self.assertTrue(safe_column({'name': 'order_amount', 'type': 'numeric(22,2)'}))
        self.assertFalse(safe_column({'name': 'order_id', 'type': 'bigint'}))
        self.assertEqual(mock_value({'name': 'email', 'type': 'text'}), '示例分类')
        self.assertEqual(mock_value({'name': 'order_amount', 'type': 'numeric'}), 25600)
        self.assertFalse(safe_column({'name': 'amount', 'type': 'numeric', 'business_metadata': {'classification': 'confidential'}}))
        history = _sanitize_history({'message': {'text': '联系 buyer@example.com'}, 'result': {
            'columns': ['order_id', 'buyer_email', 'sales'], 'rows': [[1, 'buyer@example.com', 8]]}}, 19)
        self.assertNotIn('buyer@example.com', str(history))
        self.assertEqual(history['result']['rows'][0][1], '[敏感字段已隐藏]')


if __name__ == '__main__':
    main()
