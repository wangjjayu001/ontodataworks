import React, {useEffect, useState} from 'react';
import {Alert, Drawer, Pagination, Segmented, Switch} from 'antd';
import {Activity, ArrowLeft, Edit3, Pause, Play, Plus, RefreshCw, Square, Trash2} from 'lucide-react';
import {Badge, Button, DataTable, Field} from './WorkspaceUi.jsx';
import {UiInput, UiSelect, UiTextarea, UiTabs, UiDetails} from './UiControls.jsx';
import {WorkspaceDialog, WorkspaceSearch, WorkspaceTitle, formatWorkspaceDate} from './KnowledgeEvaluationUi.jsx';
import {ScoreBadge, ScoreResult, EvaluationReview} from './EvaluationReview.jsx';
import {CodexModelPicker, defaultModelSelection} from './CodexModelPicker.jsx';
import {filterEvaluationResults, evaluationStatus, taskDraft} from './automaticEvaluationModel.js';

const base = '/evaluation/automatic';
const modes = {LOG_REVIEW: '直接评测原会话日志', REPLAY: '指定模型重放后评测'};
const triggers = {manual: '手动执行', schedule: '定时执行', realtime: '实时执行'};
const post = (request, path, body = {}) => request(base + path, 'POST', body, {headers: {'Idempotency-Key': crypto.randomUUID()}});

function TaskDialog({initial, options, request, onClose, onSaved}) {
 const [form, setForm] = useState(() => taskDraft(initial, options.default_judge));
 const [busy, setBusy] = useState(false), [error, setError] = useState(''), [preview, setPreview] = useState(null), [nextFire, setNextFire] = useState('');
 const [catalog, setCatalog] = useState(null);
 const [previewPage,setPreviewPage]=useState(1);
 const set = (key, value) => setForm(old => ({...old, [key]: value}));
 const filter = (key, value) => {setForm(old => ({...old, filters: {...old.filters, [key]: value}})); setPreview(null);};
 useEffect(() => {
  if (form.mode !== 'REPLAY') return;
  let active = true;
  request('/agent/models').then(value => {if(active){const c=value.data||value;setCatalog(c);setForm(f=>({...f,replay_model_selection:f.replay_model_selection||defaultModelSelection(c)}));}}).catch(e=>setError(e.message));
  return () => {active=false;};
 }, [form.mode, request]);
 async function save(event) {
  event.preventDefault(); setBusy(true);setError('');
  try {
   const result = initial ? await request(base + '/tasks/' + initial.id, 'PUT', form) : await post(request, '/tasks', form);
   onSaved(result.id);
  } catch(e){setError(e.message);} finally{setBusy(false);}
 }
 async function checkCandidates() {
  setBusy(true);setError('');
  try{setPreview(await post(request,'/candidates',form.filters));setPreviewPage(1);}catch(e){setError(e.message);}finally{setBusy(false);}
 }
 async function cronPreview() {
  try{const r=await post(request,'/cron-preview',{cron:form.cron,timezone:form.timezone});setNextFire(r.next_fire_at);setError('');}catch(e){setError(e.message);}
 }
 return <WorkspaceDialog title={initial?'编辑自动评测任务':'新建自动评测任务'} variant="evaluation" busy={busy} onClose={onClose}
  footer={<><Button type="button" disabled={busy} onClick={onClose}>取消</Button><Button primary form="automatic-task-form" disabled={busy}>保存任务</Button></>}>
  <form id="automatic-task-form" onSubmit={save}>
   <div className="v13-form-grid"><Field label="任务名称" required><UiInput value={form.name} maxLength={160} onChange={e=>set('name',e.target.value)}/></Field>
    <Field label="最多评测会话" required><UiInput type="number" min="1" max="100" value={form.max_cases} onChange={e=>set('max_cases',Number(e.target.value))}/></Field></div>
   <Field label="描述"><UiInput value={form.description} maxLength={1000} onChange={e=>set('description',e.target.value)}/></Field>
   <Field label="评测模型" required><UiSelect value={form.judge_model} onChange={e=>set('judge_model',e.target.value)}><option value="">选择裁判模型</option>{options.models?.map(m=><option key={m.ref} value={m.ref}>{m.name} · {m.ref}</option>)}</UiSelect></Field>
   <Field label="评测方式"><Segmented value={form.mode} onChange={value=>set('mode',value)} options={Object.entries(modes).map(([value,label])=>({value,label}))}/></Field>
   {form.mode==='REPLAY'&&<Field label="重放执行模型"><CodexModelPicker catalog={catalog} loading={!catalog} value={form.replay_model_selection} onChange={v=>set('replay_model_selection',v)}/></Field>}
   <h3 className="auto-eval-section">执行记录</h3>
   <div className="v13-form-grid"><Field label="内容关键词"><UiInput value={form.filters.keyword} onChange={e=>filter('keyword',e.target.value)}/></Field>
    <Field label="问数类型"><UiSelect multiple value={form.filters.interaction_modes} onChange={e=>filter('interaction_modes',Array.from(e.target.selectedOptions,x=>x.value))}><option value="CONVERSATION">数据查询</option><option value="KNOWLEDGE">知识查询</option></UiSelect></Field></div>
   <Field label="会话ID" hint="多个ID以空格、逗号或换行分隔；不填则使用当前身份可见的已结束会话。"><UiTextarea rows={2} value={form.filters.source_ids.join('\n')} onChange={e=>filter('source_ids',e.target.value.split(/[\s,，]+/).filter(Boolean))}/></Field>
   <div className="v13-form-grid"><Field label="时间范围"><UiSelect value={form.filters.time_mode} onChange={e=>filter('time_mode',e.target.value)}><option value="all">全部时间</option><option value="recent">最近N小时</option><option value="range">指定范围</option></UiSelect></Field>
    <Field label="会话状态"><UiSelect multiple value={form.filters.statuses} onChange={e=>filter('statuses',Array.from(e.target.selectedOptions,x=>x.value))}>{['DELIVERED','MODEL_FAILED','EXECUTION_FAILED','CANCELLED','BLOCKED_EVIDENCE','GOVERNANCE_REQUIRED'].map(s=><option key={s} value={s}>{evaluationStatus(s)}</option>)}</UiSelect></Field></div>
   {form.filters.time_mode==='recent'&&<Field label="最近小时数"><UiInput type="number" min="1" max="87600" value={form.filters.recent_hours} onChange={e=>filter('recent_hours',Number(e.target.value))}/></Field>}
   {form.filters.time_mode==='range'&&<div className="v13-form-grid">{[['from','起始时间'],['to','截止时间']].map(([key,label])=><Field key={key} label={label}><UiInput type="datetime-local" required value={form.filters[key]?new Date(new Date(form.filters[key]).getTime()-new Date(form.filters[key]).getTimezoneOffset()*60000).toISOString().slice(0,16):''} onChange={e=>filter(key,e.target.value?new Date(e.target.value).toISOString():null)}/></Field>)}</div>}
   <div className="v13-toolbar"><Button type="button" disabled={busy} onClick={checkCandidates}>预览匹配会话</Button>{preview&&<span>匹配 {preview.total} 条；本批最多 {form.max_cases} 条</span>}</div>
   {preview&&<div className="auto-eval-preview">{preview.records.slice((previewPage-1)*10,previewPage*10).map(r=><p key={r.source_id}>{r.title} <Badge>{evaluationStatus(r.state)}</Badge></p>)}<Pagination current={previewPage} total={preview.records.length} pageSize={10} showSizeChanger={false} onChange={setPreviewPage}/></div>}
   <h3 className="auto-eval-section">评分规则</h3>
   <div className="v13-form-grid"><Field label="及格分（0–100）"><UiInput type="number" min="0" max="100" value={form.pass_score} onChange={e=>set('pass_score',Number(e.target.value))}/></Field>
    <Field label="跳过已评测且未变化的会话"><Switch checked={form.skip_evaluated} onChange={v=>set('skip_evaluated',v)}/></Field></div>
   <Field label="自定义评测标准"><UiTextarea value={form.criteria} rows={3} maxLength={4000} onChange={e=>set('criteria',e.target.value)}/></Field>
   <p className="muted">任务完成度30% · 准确性25% · 工具使用15% · 指令遵循15% · 回复质量15%</p>
   <h3 className="auto-eval-section">触发方式</h3>
   <Field label="执行方式"><Segmented value={form.trigger} onChange={v=>set('trigger',v)} options={Object.entries(triggers).map(([value,label])=>({value,label}))}/></Field>
   {form.trigger==='schedule'&&<><div className="v13-form-grid"><Field label="Cron表达式"><UiInput value={form.cron} onChange={e=>set('cron',e.target.value)}/></Field><Field label="时区"><UiInput value={form.timezone} onChange={e=>set('timezone',e.target.value)}/></Field></div>
    <div className="v13-toolbar"><Button type="button" onClick={cronPreview}>查看下次执行时间</Button>{nextFire&&<span>{formatWorkspaceDate(nextFire)}</span>}</div></>}
   {form.trigger!=='manual'&&<Field label="启用自动触发"><Switch checked={form.enabled} onChange={v=>set('enabled',v)}/></Field>}
   {form.trigger==='realtime'&&<p className="muted">启用后，新会话到达结束状态即按任务条件评测；评测运行不会再次触发。</p>}
   {error&&<Alert type="error" showIcon message={error}/>}
  </form>
 </WorkspaceDialog>;
}

export function AutomaticEvaluation({request,go,view,notify,refresh}) {
 const id=view?.startsWith('task_')?view.slice(5):'';
 const [tasks,setTasks]=useState([]),[task,setTask]=useState(null),[options,setOptions]=useState(null);
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[dialog,setDialog]=useState(null),[selected,setSelected]=useState(null),[caseData,setCaseData]=useState(null),[review,setReview]=useState(false);
 const [tab,setTab]=useState('results'),[search,setSearch]=useState(''),[filter,setFilter]=useState({status:'',score:'',annotated:'',run_id:''}),[page,setPage]=useState(1);
 async function load(){
  try{
   const [list,opt]=await Promise.all([request(base+'/tasks'),request(base+'/options')]);setTasks(list.records);setOptions(opt);
   if(id)setTask(await request(base+'/tasks/'+id));else setTask(null);
   setError('');
  }catch(e){setError(e.message);}
 }
 useEffect(()=>{setTask(null);setSelected(null);setSearch('');setPage(1);load();},[id,request,refresh]);
 const running=tasks.some(t=>t.running)||task?.running;
 useEffect(()=>{if(!running)return;const t=setInterval(load,4000);return()=>clearInterval(t);},[running,id,request]);
 async function action(path,body={}){setBusy(true);try{const r=await post(request,path,body);notify?.(r.status==='skipped'?'没有符合条件的未评测会话':'操作已受理');await load();}catch(e){setError(e.message);}finally{setBusy(false);}}
 async function openItem(item){
  setSelected(item);setCaseData(null);setReview(false);
  try{setCaseData(await request('/evaluation/sources/'+encodeURIComponent(item.source_id)));}catch(e){setError(e.message);}
 }
 const rows=filterEvaluationResults(task?.results||[],{...filter,keyword:search});
 const shown=rows.slice((page-1)*20,page*20);
 const a=selected?.attempt,r=a?.result;
 const source=caseData?.source;
 const target=caseData?.replays?.find(x=>x.id===(selected?.replay_run_id||a?.replay_run_id))||source;
 const nextReview=selected?rows.slice(rows.findIndex(i=>i.id===selected.id)+1).find(i=>i.status==='success'):null;
 return <div className="v13-workspace v13-evaluation">
  <WorkspaceTitle title="自动评测" icon={Activity}><Button type="button" icon={RefreshCw} onClick={load}>刷新</Button><Button type="button" primary icon={Plus} disabled={!options?.models?.length} onClick={()=>setDialog({})}>新建评测任务</Button></WorkspaceTitle>
  {error&&<Alert type="error" showIcon message={error} closable onClose={()=>setError('')}/>}
  {options&&!options.models?.length&&<Alert type="warning" message="评测空间尚未配置裁判模型。任务配置需先连接实际模型。"/>}
  {!id&&<><WorkspaceSearch value={search} onChange={setSearch} placeholder="搜索任务名称或描述"/><section className="panel v13-table"><DataTable rows={tasks.filter(t=>(t.name+' '+t.description).includes(search))} columns={[
   {title:'评测任务',width:250,render:t=><Button type="button" className="text-link" onClick={()=>go('autoeval/task_'+t.id)}>{t.name}</Button>},
   {title:'模型与方式',width:250,render:t=><><strong>{t.judge_model}</strong><small>{modes[t.mode]}</small></>},
   {title:'触发方式',render:t=><><Badge>{triggers[t.trigger]}{t.trigger!=='manual'&&!t.enabled?' · 已暂停':''}</Badge>{t.next_fire_at&&<small>下次 {formatWorkspaceDate(t.next_fire_at)}</small>}</>},
   {title:'已评会话',render:t=>t.session_count}, {title:'平均分',render:t=><ScoreBadge score={t.avg_score}/>},{title:'通过率',render:t=>t.pass_rate==null?'—':t.pass_rate+'%'},
   {title:'操作',width:210,render:t=><div className="v13-toolbar"><Button type="button" icon={Play} disabled={busy||t.running} onClick={()=>action('/tasks/'+t.id+'/run')}>执行</Button><Button type="button" icon={Edit3} onClick={()=>setDialog(t)}>编辑</Button><Button type="button" danger icon={Trash2} onClick={()=>setDialog({archive:t})}/></div>}
  ]}/></section></>}
  {id&&<><Button type="button" icon={ArrowLeft} onClick={()=>go('autoeval')}>评测任务列表</Button>
   {task&&<><div className="v13-case-head"><div><h2>{task.name}</h2><p>{task.description}</p></div><div className="v13-toolbar">
    {task.trigger!=='manual'&&<Button type="button" icon={Pause} onClick={()=>action('/tasks/'+id+'/enabled',{enabled:!task.enabled})}>{task.enabled?'暂停':'启用'}</Button>}
    <Button type="button" icon={Edit3} onClick={()=>setDialog(task)}>编辑</Button><Button type="button" primary icon={Play} disabled={busy||task.running} onClick={()=>action('/tasks/'+id+'/run')}>立即执行</Button></div></div>
    <div className="auto-eval-stats">{[['已评会话',task.session_count],['平均分',task.avg_score??'—'],['通过率',task.pass_rate==null?'—':task.pass_rate+'%'],['人工标注',task.annotated_count],['执行批次',task.run_count]].map(([label,value])=><div className="panel" key={label}><small>{label}</small><strong>{value}</strong></div>)}</div>
    <section className="panel auto-eval-config"><span>裁判模型：{task.judge_model}</span><span>评测方式：{modes[task.mode]}</span><span>及格线：{task.pass_score}分</span><span>触发方式：{triggers[task.trigger]}</span>{task.next_fire_at&&<span>下次：{formatWorkspaceDate(task.next_fire_at)}</span>}<p>{task.criteria}</p></section>
    <UiTabs label="自动评测详情" value={tab} onChange={setTab} items={[{value:'results',label:'评测结果'},{value:'runs',label:'执行批次'}]}/>
    {tab==='results'?<><div className="auto-eval-filters"><WorkspaceSearch value={search} onChange={v=>{setSearch(v);setPage(1);}} placeholder="会话ID或问题"/>
     <UiSelect aria-label="分数筛选" value={filter.score} onChange={e=>{setFilter(f=>({...f,score:e.target.value}));setPage(1);}}><option value="">全部分数</option><option value="pass">及格</option><option value="fail">不及格</option><option value="85">85分以上</option><option value="lt60">60分以下</option></UiSelect>
     <UiInput aria-label="最低分" type="number" min="0" max="100" placeholder="最低分" value={filter.min??''} onChange={e=>{setFilter(f=>({...f,min:e.target.value}));setPage(1);}}/><UiInput aria-label="最高分" type="number" min="0" max="100" placeholder="最高分" value={filter.max??''} onChange={e=>{setFilter(f=>({...f,max:e.target.value}));setPage(1);}}/>
     <UiSelect aria-label="评测状态" value={filter.status} onChange={e=>{setFilter(f=>({...f,status:e.target.value}));setPage(1);}}>{['','pending','running','success','failed','cancelled','needs_interaction'].map(s=><option key={s} value={s}>{s?evaluationStatus(s):'全部状态'}</option>)}</UiSelect>
     <UiSelect aria-label="人工标注筛选" value={filter.annotated} onChange={e=>{setFilter(f=>({...f,annotated:e.target.value}));setPage(1);}}><option value="">全部标注</option><option value="yes">已人工标注</option><option value="no">未人工标注</option></UiSelect>
     <UiSelect aria-label="批次筛选" value={filter.run_id} onChange={e=>{setFilter(f=>({...f,run_id:e.target.value}));setPage(1);}}><option value="">全部批次</option>{task.runs.map(b=><option key={b.id} value={b.id}>{formatWorkspaceDate(b.started_at)} · {b.id.slice(0,8)}</option>)}</UiSelect>
     <Button type="button" onClick={async()=>{try{const res=await request(base+'/tasks/'+id+'/export','GET',undefined,{rawResponse:true});const u=URL.createObjectURL(await res.blob());const el=document.createElement('a');el.href=u;el.download='evaluation-results.csv';el.click();URL.revokeObjectURL(u);}catch(e){setError(e.message);}}}>导出结果</Button></div>
     <section className="panel v13-table"><DataTable rows={shown} columns={[
      {title:'问数会话',width:340,render:i=><><strong>{i.source.title}</strong><small>{i.source_id}</small></>},
      {title:'评测状态',render:i=><Badge tone={i.status==='success'?'green':i.status==='failed'?'red':'blue'}>{evaluationStatus(i.status)}</Badge>},
      {title:'模型评分',render:i=><><ScoreBadge score={i.attempt?.result?.score}/>{i.attempt?.result?.score!=null&&<small>{i.attempt.result.score>=task.pass_score?'及格':'不及格'}</small>}</>},
      {title:'结论',width:300,render:i=><span className="ui-cell-title" title={i.attempt?.result?.summary||i.error}>{i.attempt?.result?.summary||i.error||'—'}</span>},
      {title:'操作',width:100,render:i=><Button type="button" onClick={()=>openItem(i)}>详情 / 打标</Button>}
     ]}/></section><Pagination current={page} total={rows.length} pageSize={20} showSizeChanger={false} onChange={setPage} showTotal={n=>`共 ${n} 条`}/></>:
     <section className="panel v13-table"><DataTable rows={task.runs} columns={[
      {title:'批次',render:b=><code>{b.id.slice(0,12)}</code>},{title:'触发',render:b=>triggers[b.trigger]}, {title:'状态',render:b=><Badge>{evaluationStatus(b.status)}</Badge>},
      {title:'进度',render:b=>`${b.done+b.failed+b.cancelled} / ${b.total}；失败 ${b.failed}`},{title:'平均分',render:b=><ScoreBadge score={b.avg_score}/>},
      {title:'开始时间',render:b=>formatWorkspaceDate(b.started_at)},{title:'操作',render:b=><div className="v13-toolbar">{b.status==='running'&&<Button type="button" icon={Square} onClick={()=>action('/runs/'+b.id+'/stop')}>停止</Button>}<Button type="button" onClick={()=>{setFilter(f=>({...f,run_id:b.id}));setTab('results');}}>查看结果</Button></div>}
     ]}/></section>}
   </>}
  </>}
  {dialog&&!dialog.archive&&<TaskDialog initial={dialog.id?dialog:null} options={options||{}} request={request} onClose={()=>setDialog(null)} onSaved={tid=>{setDialog(null);go('autoeval/task_'+tid);load();}}/>}
  {dialog?.archive&&<WorkspaceDialog title="归档评测任务" onClose={()=>setDialog(null)} footer={<><Button type="button" onClick={()=>setDialog(null)}>取消</Button><Button type="button" danger onClick={async()=>{await action('/tasks/'+dialog.archive.id+'/archive');setDialog(null);}}>归档</Button></>}><p>归档「{dialog.archive.name}」并停止后续自动触发。已有批次、评分和标注保留。</p></WorkspaceDialog>}
  <Drawer title="评测详情" width="min(1160px,96vw)" open={Boolean(selected)&&!review} onClose={()=>setSelected(null)}>
   {selected&&<><div className="v13-toolbar"><Badge>{modes[task?.mode]}</Badge><Badge>{evaluationStatus(selected.status)}</Badge><code>{selected.source_id}</code></div>
    <h3 className="auto-eval-section">用户问题</h3><p className="v13-question">{selected.source.question}</p>
    {r?<><ScoreResult attempt={a}/><div className="muted">裁判：{a.judge_model} · 耗时 {r._runtime?.duration_ms==null?'未知':(r._runtime.duration_ms/1000).toFixed(1)+'秒'} · 输入 {r._usage?.input_tokens??'未知'} tokens · 输出 {r._usage?.output_tokens??'未知'} tokens</div></>:<Alert message={selected.error||'等待模型评测结果'} type="info"/>}
    {[source,...(target&&target.id!==source?.id?[target]:[])].filter(Boolean).map(evidence=><section key={evidence.id}><h3 className="auto-eval-section">{evidence.id===source.id?'原会话证据':'重放会话证据'}</h3><p>{evidence.message_text}</p>{evidence.requirements?.map(req=><UiDetails key={req.id}><summary>{req.intent_frame?.question||req.id} · {evaluationStatus(req.state)}</summary><pre className="auto-eval-json">{JSON.stringify({口径:req.intent_frame,结果:req.result,错误:req.error},null,2)}</pre></UiDetails>)}</section>)}
    <div className="v13-toolbar auto-eval-section"><Button type="button" onClick={()=>go('agent/'+(selected.replay_run_id||a?.replay_run_id||selected.source_id))}>打开问数会话</Button><Button type="button" onClick={()=>go('evaluation/'+selected.source_id)}>查看人工审核表</Button>
     {r&&source&&<Button type="button" primary onClick={()=>setReview(true)}>人工复核打标</Button>}{!['running','pending','waiting_replay','needs_interaction'].includes(selected.status)&&<Button type="button" onClick={async()=>{await action('/items/'+selected.id+'/rerun');setSelected(null);}}>重新评测</Button>}</div>
   </>}
  </Drawer>
  {review&&source&&target&&<EvaluationReview key={selected.id} source={source} target={target} attempt={a} previous={null} busy={busy} error={error} hasNext={Boolean(nextReview)} onClose={()=>setReview(false)} onSave={async (body,options)=>{
   setBusy(true);try{await request('/evaluation/sources/'+source.id+'/annotations','POST',body,{headers:{'Idempotency-Key':crypto.randomUUID()}});setReview(false);notify?.('人工标注已保存');await load();if(options?.next&&nextReview){await openItem(nextReview);setReview(true);}}catch(e){setError(e.message);}finally{setBusy(false);}
  }}/>}
 </div>;
}
