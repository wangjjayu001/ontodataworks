"""Generate questions from actual catalog fields, execute them, then judge 20 sessions.

Uses the existing authorized local synthetic warehouse. Keeps secrets/raw receipts in
ignored local/. Golden SQL is computed independently and never given to the model.
"""
import argparse
from datetime import datetime, timedelta, timezone
from decimal import Decimal
import json
from pathlib import Path
import subprocess
import time
import uuid
import httpx

ROOT=Path(__file__).resolve().parent.parent
LOCAL=ROOT/'local/automatic-evaluation'


def authenticate():
    info=json.loads(subprocess.check_output(['docker','inspect','independent-workbench-api-1'],encoding='utf-8'))[0]
    env=dict(v.split('=',1) for v in info['Config']['Env'] if '=' in v)
    h=httpx.Client(base_url='https://localhost',verify=str(ROOT/'local/tls/root-ca.pem') if (ROOT/'local/tls/root-ca.pem').exists() else False,trust_env=False,timeout=60)
    r=h.post('/api/auth/login',json={'username':'admin','password':env['INITIAL_ADMIN_PASSWORD']});r.raise_for_status();h.headers['X-CSRF-Token']=r.json()['csrf']
    return h


def main():
    parser=argparse.ArgumentParser();parser.add_argument('--workspace',type=int,default=3);parser.add_argument('--limit',type=int,default=20);parser.add_argument('--generate-only',action='store_true');parser.add_argument('--judge-only',action='store_true');parser.add_argument('--execute-only',action='store_true');parser.add_argument('--report',type=Path,default=LOCAL/'live-20.json');args=parser.parse_args()
    LOCAL.mkdir(parents=True,exist_ok=True);out=args.report
    report=json.loads(out.read_text('utf-8')) if out.exists() else {'date':datetime.now(timezone.utc).isoformat(),'workspace_id':args.workspace,'scope':'existing local synthetic warehouse; actual physical tables and fields','cases':[]}
    h=authenticate();prefix=f'/api/workspaces/{args.workspace}'
    def call(path,body=None,status=200):
        for retry in range(6):
            r=h.get(prefix+path) if body is None else h.post(prefix+path,json=body,headers={'Idempotency-Key':uuid.uuid4().hex})
            if body is not None or r.status_code not in {502,503,504} or retry==5:break
            time.sleep(2)
        if r.status_code!=status:raise RuntimeError(f'{path}: HTTP {r.status_code}: {r.text[:700]}')
        j=r.json();return j.get('data',j) if isinstance(j,dict) else j
    def save():out.write_text(json.dumps(report,ensure_ascii=False,indent=2,default=str),'utf-8')
    if not report['cases']:
        catalog=call('/assets');by_name={a['namespace']+'.'+a['table_name']:a for a in catalog}
        configs=[('dwd.dwd_fct_orders','purchased_at','order_id','COUNT(DISTINCT "order_id")','订单数，按order_id去重计数',4),
                 ('dwd.dwd_fct_sessions','started_at','session_id','COUNT(DISTINCT "session_id")','访问会话数，按session_id去重计数',4),
                 ('dwd.dwd_fct_shipments','shipped_at','shipment_id','COUNT(DISTINCT "shipment_id")','发货运单数，按shipment_id去重计数',4),
                 ('dwd.dwd_reviews','reviewed_at','review_score','AVG("review_score")','平均评价分，对review_score求平均，单位为分',4),
                 ('dwd.dwd_fct_inventory_daily','snapshot_date','on_hand_qty','SUM("on_hand_qty")','库存现货数量，对on_hand_qty求和，单位为件，仅统计指定单日快照',2),
                 ('dwd.dwd_reviews','reviewed_at','review_id','COUNT(*)','评价记录数，按表记录行数COUNT_ROWS统计',2)]
        for table,field,measure,expr,label,n in configs:
            asset=by_name[table];names={c['name'] for c in asset['columns']};assert {field,measure}<=names
            profile=call('/queries',{'datasource_id':asset['datasource_id'],'sql':f'SELECT MIN("{field}") AS first_at, MAX("{field}") AS last_at, COUNT(*) AS row_count FROM {table}'})
            first,last,count=profile['rows'][0];assert first and count>0,(table,profile)
            start=datetime.fromisoformat(str(first)).replace(day=1,hour=0,minute=0,second=0,microsecond=0)
            for idx in range(n):
                if 'inventory' in table:
                    begin=datetime.fromisoformat(str(first)).replace(hour=0,minute=0,second=0,microsecond=0)+timedelta(days=idx);end=begin+timedelta(days=1)
                else:
                    month=start.month+idx;year=start.year+(month-1)//12;month=(month-1)%12+1;begin=datetime(year,month,1);end=datetime(year+int(month==12),month%12+1,1)
                    begin=max(begin,datetime.fromisoformat(str(first)).replace(hour=0,minute=0,second=0,microsecond=0))
                begin_s,end_s=begin.date().isoformat(),end.date().isoformat();display_end=(end-timedelta(days=1)).date().isoformat()
                question=f'{begin_s}至{display_end}的{label}是多少？按{table}表的{field}筛选日期，不分组、不增加其他筛选条件。'
                sql=f'SELECT {expr} AS metric_value FROM {table} WHERE "{field}">=\'{begin_s}\' AND "{field}"<\'{end_s}\''
                gold=call('/queries',{'datasource_id':asset['datasource_id'],'sql':sql})
                report['cases'].append({'case_id':f'Q{len(report["cases"])+1:02}','question':question,'table':table,'fields':[field,measure],
                    'source_asset_id':asset['id'],'datasource_id':asset['datasource_id'],'profile':{'first_at':first,'last_at':last,'row_count':count},
                    'start':begin_s,'end_exclusive':end_s,'gold_sql':sql,'gold':gold['rows'],'steps':[]})
        save();print('Generated',len(report['cases']),'questions from actual catalog fields and observed date coverage.',flush=True)
    if args.generate_only:return
    models=call('/agent/models');model=next(m for m in models['models'] if m.get('model')=='gpt-6.2-sol')
    selection={'model':model['model'],'reasoningEffort':'low','serviceTier':None,'catalog_version':models['catalog_version']}
    def get(run):return call('/agent/runs/'+run['id'])['run']
    def command(run,req,action,**fields):
        body={'expected_run_version':run['run_version'],'expected_requirement_version':req['requirement_version'],**fields}
        return call('/agent/runs/'+run['id']+'/requirements/'+req['id']+'/'+action,body)['run']
    if not args.judge_only:
        for case in report['cases'][:args.limit]:
            if case.get('completed'):continue
            run=get({'id':case['run_id']}) if case.get('run_id') else call('/agent/runs',{'message':{'text':case['question']},'interaction_mode':'CONVERSATION','execution_mode':'local_validation','model_selection':selection},202)['run']
            case['run_id']=run['id'];save();print(case['case_id'],run['id'],'started',flush=True)
            deadline=time.monotonic()+540;rounds=0
            while time.monotonic()<deadline:
                run=get(run);reqs=run.get('requirements',[])
                if run['state']=='MODEL_FAILED':case['outcome']='MODEL_FAILED';break
                if not reqs:time.sleep(2);continue
                req=reqs[0];state=req['state']
                if not case['steps'] or case['steps'][-1]['state']!=state:
                    case['steps'].append({'state':state,'at':datetime.now(timezone.utc).isoformat()});save();print(case['case_id'],state,flush=True)
                if state in {'DRAFT','EXECUTING','VALIDATING','RETRIEVING'}:time.sleep(2);continue
                if state in {'DELIVERED','MODEL_FAILED','EXECUTION_FAILED','CANCELLED','BLOCKED_EVIDENCE','GOVERNANCE_REQUIRED'}:
                    case['outcome']=state;case['result']=req.get('result');case['error']=req.get('error');break
                rounds+=1
                if rounds>18:
                    case['outcome']='NEEDS_INTERACTION';break
                if state=='TARGET_CONFIRMATION':run=command(run,req,'confirm-intent',intent_frame_hash=req['intent_frame_hash'])
                elif state=='NEED_CONFIRMATION':run=command(run,req,'confirm-metric',bundle_content_hash=req['bundle_content_hash'],metric_card_hash=req['metric_card_hash'])
                elif state=='PREVIEW_READY':run=command(run,req,'gate',query_frame_ref=req['query_frame_ref'],sql_hash=req['preview']['sql_hash'])
                elif state=='GATE_PASSED':run=command(run,req,'authorize',query_frame_ref=req['query_frame_ref'],gate_result_ref=req['gate_result_ref'],sql_hash=req['preview']['sql_hash'],acknowledgement=True)
                elif state=='AUTHORIZED':run=command(run,req,'execute',query_frame_ref=req['query_frame_ref'],authorization_id=req['authorization']['id'],sql_hash=req['preview']['sql_hash'])
                elif state=='NEED_CLARIFICATION':
                    c=req['clarifications'][0]
                    if c['slot'] in {'time','time_periods'}:run=command(run,req,'time-periods',periods=[{'label':'测试统计区间','start':case['start'],'end_exclusive':case['end_exclusive']}])
                    else:
                        answer=f'本次测试的明确需求仍为：{case["question"]}。时间字段为{case["fields"][0]}，按该字段在源表中的实际存储日期筛选；统计字段为{case["fields"][1]}。采用原问句明确的统计方式、单位、日期范围，无其他筛选、不分组，不替换指标。'
                        run=command(run,req,'clarifications',clarification_id=c['id'],answer=answer)
                else:
                    case['outcome']=state;case['error']=req.get('error');break
            else:case['outcome']='TIMEOUT'
            if case['outcome'] in {'NEEDS_INTERACTION','TIMEOUT'}:
                # Preserve the failed test's actual trace; stop rather than invent confirmations.
                r=h.post(prefix+'/agent/runs/'+run['id']+'/cancel',json={'expected_run_version':run['run_version']},headers={'Idempotency-Key':uuid.uuid4().hex})
                case['cancel_status']=r.status_code
            case['completed']=True;save();print(case['case_id'],'finished',case['outcome'],flush=True)
    for case in report['cases'][:args.limit]:
        actual=(case.get('result') or {}).get('rows')
        gold=case['gold']
        # Numeric aggregation permits only a documented decimal rounding tolerance.
        case['gold_check']={'matched': bool(actual is not None and len(actual)==len(gold) and all(
            len(a)==len(g) and all((v==w) or (v is not None and w is not None and abs(Decimal(str(v))-Decimal(str(w)))<=Decimal('0.000000001'))
                                  for v,w in zip(a,g)) for a,g in zip(actual,gold))), 'absolute_tolerance':'1e-9'}
    save()
    if args.execute_only:return
    completed=[c for c in report['cases'] if c.get('completed')]
    if len(completed)<args.limit:raise RuntimeError('Not enough completed sessions')
    ids=[c['run_id'] for c in completed[:args.limit]]
    candidates=call('/evaluation/automatic/candidates',{'source_ids':ids});print('Judge candidates:',candidates['total'],flush=True)
    if candidates['total']!=args.limit:raise RuntimeError('Some sessions are not at a scoreable terminal state')
    if not report.get('task_id'):
        task=call('/evaluation/automatic/tasks',{'name':'真实表字段生成问句 · 20条会话自动评测','description':'来自当前电商测试数仓实际字段与时间覆盖；真实问数模型运行后，由独立裁判评价完整会话证据。',
            'judge_model':'codex/gpt-6.2-sol','mode':'LOG_REVIEW','filters':{'source_ids':ids},'pass_score':75,'max_cases':20,'skip_evaluated':True,'trigger':'manual','enabled':False},201)
        report['task_id']=task['id'];save()
    if not report.get('batch_id'):
        batch=call('/evaluation/automatic/tasks/'+report['task_id']+'/run',{});report['batch_id']=batch['id'];save()
    print('Automatic task:',report['task_id'],'batch:',report['batch_id'],flush=True)
    deadline=time.monotonic()+2400;previous=None
    while time.monotonic()<deadline:
        task=call('/evaluation/automatic/tasks/'+report['task_id']);report['evaluation']=task;save()
        batch=next(v for v in task['runs'] if v['id']==report['batch_id']);state=(batch['done'],batch['failed'],batch['status'])
        if state!=previous:print('Judge progress:',state,'/',batch['total'],flush=True);previous=state
        if batch['status']!='running':
            if batch['done']!=args.limit:raise RuntimeError('Judge results incomplete: '+str(state))
            print('PASS: all',args.limit,'real model judge results persisted.',flush=True);return
        time.sleep(8)
    raise RuntimeError('Judge timeout')


if __name__=='__main__':main()
