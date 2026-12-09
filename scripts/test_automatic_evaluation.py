"""Task BFF authorization, evidence isolation and immutable source identities."""
import json
import unittest
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import patch
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool
from app import evaluation_tasks as tasks
from app.agent_models import AgentRun
from app.db import Base, User, Workspace
from app.security import identity, db_session


class AutomaticEvaluationTests(unittest.TestCase):
    def setUp(self):
        self.engine=create_engine('sqlite://',connect_args={'check_same_thread':False},poolclass=StaticPool)
        Base.metadata.create_all(self.engine)
        self.db=Session(self.engine,expire_on_commit=False)
        self.user=User(id=1,username='tester',display_name='Tester',password_hash='test',role='admin')
        self.db.add_all([self.user,Workspace(id=1,name='Fixture')]);self.db.commit()
        app=FastAPI();app.include_router(tasks.router)
        app.dependency_overrides[identity]=lambda:self.user;app.dependency_overrides[db_session]=lambda:self.db
        self.client=TestClient(app);self.base='/api/workspaces/1/evaluation/automatic'

    def tearDown(self):
        self.db.close();self.engine.dispose()

    def row(self):
        row=AgentRun(id='run_test',workspace_id=1,actor_id=1,conversation_id='test',state='DELIVERED',created_at=datetime.now(timezone.utc),updated_at=datetime.now(timezone.utc),payload={
            'message':{'text':'按实际表字段统计记录数'},'execution_mode':'local_validation','state':'DELIVERED',
            'secret':'must-not-leak','model_thinking':'must-not-leak','requirements':[{'state':'DELIVERED','result':{'columns':['metric_value'],'rows':[[0]],'no_data':False}}]})
        self.db.add(row);self.db.commit();return row

    def test_evidence_contains_question_and_zero_but_not_payload_secrets(self):
        row=self.row();s=tasks.evidence_snapshot(row);e=json.loads(s['judge_input'])
        self.assertIn('实际表字段',e['question']);self.assertEqual(e['requirements'][0]['result']['rows'],[[0]])
        self.assertIs(e['requirements'][0]['result']['no_data'],False);self.assertNotIn('must-not-leak',s['judge_input'])
        old=s['version'];row.payload={**row.payload,'message':{'text':'new'}}
        self.assertNotEqual(old,tasks.evidence_snapshot(row)['version'])

    def test_candidates_are_permission_checked_and_eval_runs_excluded(self):
        row=self.row()
        other=AgentRun(id='run_evaluation',workspace_id=1,actor_id=1,conversation_id='other',state='DELIVERED',payload={**row.payload,'evaluation':{'source_run_id':row.id}})
        self.db.add(other);self.db.commit()
        with patch.object(tasks,'check_run_access'),patch.object(tasks,'meridian',return_value={'count':1}) as remote:
            r=self.client.post(self.base+'/candidates',json={})
            self.assertEqual(r.status_code,200,r.text)
            sync=remote.call_args_list[0].args[2]['sources'];self.assertEqual([s['source_id'] for s in sync],['run_test'])
        self.assertIsNotNone(self.db.get(tasks.EvaluationBinding,tasks.scope_for(1,self.user)))

    def test_readonly_and_cross_workspace_writes_rejected(self):
        self.user.role='viewer';self.db.commit()
        self.assertEqual(self.client.post(self.base+'/sync',json={}).status_code,403)
        self.assertEqual(self.client.get('/api/workspaces/2/evaluation/automatic/tasks').status_code,404)

    def test_task_input_rejects_untrusted_scope_unknown_mode_and_threshold(self):
        body={'name':'test','judge_model':'provider/model','mode':'LOG_REVIEW','scope':'fake'}
        self.assertEqual(self.client.post(self.base+'/tasks',json=body).status_code,422)
        body.pop('scope');body['pass_score']=101
        self.assertEqual(self.client.post(self.base+'/tasks',json=body).status_code,422)
        self.assertNotEqual(tasks.scope_for(1,self.user),tasks.scope_for(2,self.user))

    def test_candidate_range_alias_and_order_are_validated(self):
        f=tasks.Filters.model_validate({'time_mode':'range','from':'2026-01-01T00:00:00Z','to':'2026-02-01T00:00:00Z'})
        self.assertIn('2026-01-01',f.model_dump(mode='json',by_alias=True)['from'])
        self.assertEqual(self.client.post(self.base+'/candidates',json={'time_mode':'range','from':'2026-02-01T00:00:00Z','to':'2026-01-01T00:00:00Z'}).status_code,422)

    def test_task_read_rechecks_source_access(self):
        self.row()
        with patch.object(tasks,'meridian',return_value={'results':[{'source_id':'run_missing'}]}):
            r=self.client.get(self.base+'/tasks/'+'a'*32)
            self.assertEqual(r.status_code,404)


if __name__=='__main__':unittest.main()
