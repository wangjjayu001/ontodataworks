"""Exercise durable task controls in an isolated synthetic scope of the dedicated service.

No business sessions are inserted. Fixture judge material deliberately lacks a
classification, so the real executor rejects it before any model call. This tests
schedule/realtime/stop/failure/retry controls, not scoring quality (see live-20).
"""
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import time
import uuid
import httpx

ROOT=Path(__file__).resolve().parent.parent
LOCAL=ROOT/'local/automatic-evaluation'


def main():
    keys=json.loads((LOCAL/'secrets.json').read_text('utf-8'))
    scope=hashlib.sha256(('control-fixture:'+uuid.uuid4().hex).encode()).hexdigest()
    h=httpx.Client(base_url='http://127.0.0.1:38580/api/internal/ontodataworks/v1/scopes/'+scope,
                   headers={'X-Internal-Token':keys['internal_token'],'X-OntoDataWorks-Token':keys['integration_token']},trust_env=False,timeout=20)
    report={'scope':scope,'fixture':'invalid evidence rejected before model invocation','checks':[],'tasks':[]}
    def call(path,body=None,method=None,code=200):
        r=h.request(method or ('GET' if body is None else 'POST'),path,json=body)
        data=r.json();actual=data.get('code',r.status_code)
        if actual==0:actual=200
        assert actual==code,(path,r.status_code,actual)
        return data.get('data')
    def check(label,condition):
        assert condition,label
        report['checks'].append(label);print('PASS',label,flush=True)
    def source(version):
        return {'source_id':'control-fixture','version':hashlib.sha256(version.encode()).hexdigest(),'case_id':hashlib.sha256(scope.encode()).hexdigest(),
                'context':{'source_run_id':'control-fixture','actor':'control-fixture'},'title':'隔离调度控制夹具','question':'此记录仅测试控制流程，不是问数验收样本',
                'state':'DELIVERED','interaction_mode':'CONVERSATION','updated_at':datetime.now(timezone.utc).isoformat(),'judge_input':'{}','checks':{}}
    current=source('v1')
    def sync():call('/sources',{'sources':[current]},'PUT')
    def create(**fields):
        b={'name':'隔离控制验收','judge_model':judge,'mode':'LOG_REVIEW','criteria':'控制流程夹具，不评价业务',
           'pass_score':75,'max_cases':1,'skip_evaluated':True,'trigger':'manual','enabled':False,'filters':{},'timezone':'UTC','cron':'* * * * *',
           'command_key':uuid.uuid4().hex,**fields}
        t=call('/tasks',b);report['tasks'].append(t['id']);return t,b
    def wait(t,predicate,timeout=85):
        deadline=time.monotonic()+timeout
        while time.monotonic()<deadline:
            sync();d=call('/tasks/'+t['id'])
            if predicate(d):return d
            time.sleep(2)
        raise AssertionError('Control fixture timed out')
    judge=call('/options')['default_judge'];sync()
    try:
        t,b=create();same=call('/tasks',b);check('create idempotency',same['id']==t['id'])
        c=call('/candidates',{'filters':{'source_ids':['control-fixture']}});check('candidate preview',c['total']==1)
        check('status filter',call('/candidates',{'filters':{'statuses':['EXECUTION_FAILED']}})['total']==0)
        update={**b,'revision':1,'name':'隔离控制验收 · 修订2'};t=call('/tasks/'+t['id'],update,'PUT')
        check('task revision update',t['revision']==2)
        call('/tasks/'+t['id'],update,'PUT',409);check('stale revision rejected',True)
        check('cron preview',bool(call('/cron-preview',{'cron':'* * * * *','timezone':'UTC'})['next_fire_at']))
        run=call('/tasks/'+t['id']+'/run',{'command_key':uuid.uuid4().hex});stopped=call('/runs/'+run['id']+'/stop',{})
        check('batch stop persists cancellation',stopped['status']=='stopped' and stopped['cancelled']==1)
        d=call('/tasks/'+t['id']);item=d['results'][0];retry=call('/items/'+item['id']+'/rerun',{})
        check('explicit retry appends native attempt',bool(retry['attempt_id']))
        d=wait(t,lambda d:d['results'][0]['status']=='failed')
        check('invalid evidence produces visible failure',d['results'][0]['attempt']['state']=='FAILED')
        rt,_=create(trigger='realtime',enabled=True)
        # Existing versions predate activation; no replay of the old source.
        time.sleep(6);check('realtime ignores earlier sources',call('/tasks/'+rt['id'])['run_count']==0)
        current=source('v2');sync();d=wait(rt,lambda d:d['run_count']==1 and d['results'][0]['status']=='failed')
        time.sleep(7);check('realtime triggers and deduplicates failed versions',call('/tasks/'+rt['id'])['run_count']==1)
        call('/tasks/'+rt['id']+'/enabled',{'enabled':False});current=source('v3');sync();time.sleep(6)
        check('pause suppresses new realtime work',call('/tasks/'+rt['id'])['run_count']==1)
        scheduled,_=create(trigger='schedule',enabled=True)
        d=wait(scheduled,lambda d:d['run_count']>=1)
        check('schedule fires with page closed',d['runs'][0]['trigger']=='schedule')
        call('/runs/'+d['runs'][0]['id']+'/stop',{})
    finally:
        for tid in report['tasks']:call('/tasks/'+tid+'/archive',{})
        report['finished_at']=datetime.now(timezone.utc).isoformat()
        (LOCAL/'control-acceptance.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),'utf-8')
    print('All task control checks passed; fixture tasks archived.',flush=True)


if __name__=='__main__':main()
