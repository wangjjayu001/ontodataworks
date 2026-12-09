import {Segmented} from 'antd';
import {UiDetails} from './UiControls.jsx';
import {UiSelect,UiInput,UiTextarea,UiButton} from './UiControls.jsx';
import React, {useEffect, useState} from 'react';
import {ArrowLeft, ClipboardCheck, MessagesSquare, Play, Plus, RefreshCw, TableProperties} from 'lucide-react';
import {Badge, Button, DataTable, Field} from './WorkspaceUi.jsx';
import {CodexModelPicker, defaultModelSelection} from './CodexModelPicker.jsx';
import {EvaluationReview, reviewLabel, ScoreBadge, ScoreResult} from './EvaluationReview.jsx';
import {formatWorkspaceDate, WorkspaceDialog, WorkspaceSearch, WorkspaceTitle} from './KnowledgeEvaluationUi.jsx';

const states = {DRAFT:'识别中', PREVIEW_READY:'查询预览就绪', BLOCKED_POLICY:'检查未通过', BLOCKED_PERMISSION:'权限受限', SOURCE_STALE:'来源已变化', TARGET_CONFIRMATION:'待确认目标', EXECUTING:'执行中', VALIDATING:'核验中', QUEUED: '等待评分', RUNNING: '评分中', FAILED: '评分失败', SUCCEEDED: '评分完成', INTERRUPTED: '评分中断',
 DELIVERED: '已交付', CANCELLED: '已取消', MODEL_FAILED: '模型处理失败', EXECUTION_FAILED: '执行失败',
 NEED_CLARIFICATION: '需要澄清', NEED_CONFIRMATION: '待确认口径', BLOCKED_EVIDENCE: '证据不足', GOVERNANCE_REQUIRED: '待补齐语义资产'};
const terminal = new Set(['DELIVERED', 'CANCELLED', 'MODEL_FAILED', 'EXECUTION_FAILED', 'BLOCKED_EVIDENCE', 'GOVERNANCE_REQUIRED']);
const modes = [['eval', '模型评测标注', ClipboardCheck], ['session', '会话标注', MessagesSquare], ['table', '人工审核表', TableProperties]];
const stateName = state => states[state] || state;
const modelName = run => run.model_selection?.model || (run.interaction_mode === 'KNOWLEDGE' ? '知识检索' : '—');
const CaseEmpty = ({children}) => <p className="v13-empty">{children}</p>;

function ReplayDialog({sources, initial, request, onClose, onReplay}) {
 const [id, setId] = useState(initial?.id || '');
 const [catalog, setCatalog] = useState(null);
 const [model, setModel] = useState(null);
 const [modelLoading, setModelLoading] = useState(false);
 const [modelError, setModelError] = useState('');
 const [chosen, setChosen] = useState(initial);
 const [busy, setBusy] = useState(false);
 const [error, setError] = useState('');
 const knowledge = chosen?.interaction_mode === 'KNOWLEDGE';
 async function loadModels() {
  setModelLoading(true); setModelError('');
  try {
   const result = await request('/agent/models');
   const next = result.data || result;
   setCatalog(next); setModel(defaultModelSelection(next));
  } catch (err) {setModelError(err.message);}
  finally {setModelLoading(false);}
 }
 useEffect(() => {
  if (!id || initial?.id === id) return;
  let active = true;
  request('/evaluation/sources/' + encodeURIComponent(id)).then(result => {if (active) setChosen(result.source);})
   .catch(err => {if (active) setError(err.message);});
  return () => {active = false;};
 }, [id, initial, request]);
 useEffect(() => {
  if (chosen && !knowledge && !catalog) loadModels();
 }, [chosen, knowledge]);
 async function replay() {
  setBusy(true); setError('');
  try {
   const result = await request('/evaluation/sources/' + encodeURIComponent(id) + '/replay', 'POST',
    {model_selection: knowledge ? null : {...model, catalog_version: catalog.catalog_version || catalog.version}},
    {headers: {'Idempotency-Key': crypto.randomUUID()}});
   onReplay(result.data.run.id);
  } catch (err) {setError(err.message);}
  finally {setBusy(false);}
 }
 return <WorkspaceDialog title="重放问数会话" variant="evaluation" busy={busy} onClose={onClose} footer={<>
  <Button disabled={busy} onClick={onClose}>取消</Button>
  <Button primary icon={Play} disabled={busy || !chosen || (!knowledge && !model)} onClick={replay}>开始重放</Button>
 </>}>
  <Field label="评测会话" required><UiSelect value={id} disabled={busy} onChange={event => {
   const next = event.target.value;
   setError(''); setChosen(initial?.id === next ? initial : null); setId(next);
  }}>
   <option value="">选择问数会话</option>
   {initial && !sources.some(item => item.run_id === initial.id) && <option value={initial.id}>{initial.message.text}</option>}
   {sources.map(item => <option value={item.run_id} key={item.run_id}>{item.message?.text || item.title}</option>)}
  </UiSelect></Field>
  {chosen && <p className="v13-question">{chosen.message.text}</p>}
  {chosen && <div className="v13-section"><h3>重放执行模型</h3>
   {knowledge ? <Badge>知识检索</Badge> : <CodexModelPicker catalog={catalog} value={model} onChange={setModel}
    loading={modelLoading} error={modelError} onRefresh={loadModels} />}
   {modelError && <p className="form-error" role="alert">{modelError}</p>}
  </div>}
  {error && <p role="alert" className="form-error">{error}</p>}
 </WorkspaceDialog>;
}

function ScoreDialog({run, retry, knowledge, busy, error, onClose, onSubmit}) {
 const [expectedSource, setExpectedSource] = useState('');
 const [expectedText, setExpectedText] = useState('');
 const [expectedValue, setExpectedValue] = useState('');
 const needsPair = Boolean(expectedSource.trim()) !== Boolean(expectedText.trim());
 return <WorkspaceDialog title="提交 Meridian 评分" variant="knowledge" busy={busy} onClose={onClose} footer={<>
  <Button disabled={busy} onClick={onClose}>取消</Button>
  <Button primary form="v13-score-form" type="submit" disabled={busy || needsPair}>提交评分</Button>
 </>}>
  <form id="v13-score-form" onSubmit={event => {
   event.preventDefault();
   if (busy || needsPair) return;
   onSubmit({replay_run_id: run.id, retry,
    knowledge_expected_source: expectedSource.trim() || null, knowledge_expected_text: expectedText.trim() || null,
    expected_metric_value: expectedValue.trim() || null});
  }}>
   <div className="v13-toolbar v13-score-model"><Badge>{modelName(run)}</Badge><code>{run.id}</code></div>
   {knowledge ? <>
    <Field label="预期来源编号"><UiInput value={expectedSource} onChange={event => setExpectedSource(event.target.value)} maxLength={120} /></Field>
    <Field label="预期原文"><UiTextarea value={expectedText} onChange={event => setExpectedText(event.target.value)} maxLength={4000} rows={3} /></Field>
    {needsPair && <p className="form-error">请同时填写预期来源编号和原文。</p>}
   </> : <Field label="预期数值" hint="适用于独立对账后的单行、单指标结果。">
    <UiInput inputMode="decimal" maxLength={80} value={expectedValue} onChange={event => setExpectedValue(event.target.value)} />
   </Field>}
   {error && <p role="alert" className="form-error">{error}</p>}
  </form>
 </WorkspaceDialog>;
}

export function EvaluationWorkspace({request, go, view, refresh, notify}) {
 const [sources, setSources] = useState([]);
 const [data, setData] = useState(null);
 const [capabilities, setCapabilities] = useState(null);
 const [serviceError, setServiceError] = useState('');
 const [error, setError] = useState('');
 const [dialogError, setDialogError] = useState('');
 const [loading, setLoading] = useState(true);
 const [busy, setBusy] = useState(false);
 const [search, setSearch] = useState('');
 const [mode, setMode] = useState('eval');
 const [dialog, setDialog] = useState(null);
 const [revision, setRevision] = useState(0);
 const path = view && '/evaluation/sources/' + encodeURIComponent(view);
 const reload = () => setRevision(value => value + 1);
 const closeDialog = () => {setDialog(null); setDialogError('');};
 const caseData = data?.source?.id === view ? data : null;
 const source = caseData?.source;
 const attempts = caseData?.case?.attempts || [];
 const annotations = caseData?.case?.annotations || [];
 const replays = caseData?.replays || [];
 const scoreWaiting = attempts.some(item => item.state === 'QUEUED' || item.state === 'RUNNING');
 const replayWaiting = replays.some(run => ['DRAFT', 'EXECUTING', 'VALIDATING', 'RETRIEVING'].includes(run.state));

 useEffect(() => {
  let active = true;
  setLoading(true); setError('');
  request('/agent/conversations').then(result => {
   if (!active) return;
   const runs = (result.data?.conversations || []).flatMap(item => (item.runs || []).map(run => ({...run, title: item.title})));
   setSources(runs.filter(run => !run.is_evaluation).sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)));
  }).catch(err => {if (active) setError(err.message);}).finally(() => {if (active) setLoading(false);});
  request('/evaluation/capabilities').then(result => {
   if (active) {setCapabilities(result); setServiceError('');}
  }).catch(err => {if (active) {setCapabilities(null); setServiceError(err.message);}});
  return () => {active = false;};
 }, [request, refresh, revision]);

 useEffect(() => {
  closeDialog();
  if (!path) {setData(null); return;}
  let active = true;
  request(path).then(result => {if (active) {setData(result); setError('');}})
   .catch(err => {if (active) setError(err.message);});
  return () => {active = false;};
 }, [request, path, refresh, revision]);

 useEffect(() => {
  if (!path || busy || (!scoreWaiting && !replayWaiting)) return;
  let active = true;
  let running = false;
  const timer = setInterval(async () => {
   if (running) return;
   running = true;
   try {
    const result = await request(path);
    if (active) setData(result);
   } catch (err) {if (active) setError(err.message);}
   finally {running = false;}
  }, 3000);
  return () => {active = false; clearInterval(timer);};
 }, [request, path, scoreWaiting, replayWaiting, busy]);

 async function save(suffix, body) {
  setBusy(true); setDialogError('');
  try {
   const result = await request(path + suffix, 'POST', body, {headers: {'Idempotency-Key': crypto.randomUUID()}});
   setData(previous => previous?.source?.id === view ? {...previous, case: result} : previous);
   closeDialog();
   notify?.(suffix === '/score' ? '评测已提交' : '标注已保存');
  } catch (err) {setDialogError(err.message);}
  finally {setBusy(false);}
 }

 function previousFor(target, attempt) {
  return annotations.find(item => (item.annotation.replay_run_id || source.id) === target.id &&
   (item.annotation.attempt_id || null) === (attempt?.id || null))?.annotation;
 }
 function annotationButton(target, attempt) {
  const previous = previousFor(target, attempt);
  return <Button className="v13-btn-small" primary={!previous} disabled={!capabilities}
   onClick={() => setDialog({type: 'review', target, attempt, previous})}>{previous ? '查看 / 修改' : '打标'}</Button>;
 }
 const availableSources = sources.filter(item => `${item.run_id} ${item.title} ${item.message?.text || ''}`.toLowerCase().includes(search.trim().toLowerCase()));
 const attemptRows = attempts.filter(item => item.state === 'SUCCEEDED').map(item => ({...item, target: replays.find(run => run.id === item.replay_run_id)}));

 return <div className="v13-workspace v13-evaluation">
  <WorkspaceTitle title="人工标注与审核" icon={ClipboardCheck}>
   <Button icon={RefreshCw} onClick={reload}>刷新</Button>
   <Button primary icon={Plus} disabled={!capabilities || (!source && !sources.length)} onClick={() => setDialog({type: 'replay'})}>重放问数会话</Button>
  </WorkspaceTitle>
  {serviceError && <p role="status" className="v13-status">{serviceError}</p>}
  {capabilities && !capabilities.judge_available && <p role="status" className="v13-status">Meridian 评测空间尚未配置裁判模型。可重放问数，并直接基于会话打标。</p>}
  {error && <p role="alert" className="form-error">{error}</p>}
  {!view && <>
   <WorkspaceSearch value={search} onChange={setSearch} placeholder="会话 ID / 标题 / 内容" />
   <section className="panel v13-table" aria-label="问数会话"><DataTable rows={availableSources}
    empty={<CaseEmpty>{loading ? '正在读取会话…' : '暂无会话'}</CaseEmpty>} columns={[
     {title: '会话', width: 260, render: item => <><strong className="ui-cell-title" title={item.title}>{item.title || '问数会话'}</strong><small className="ui-cell-id" title={item.run_id}>{item.run_id}</small></>},
     {title: '用户输入', width: 300, render: item => <span className="ui-cell-title" title={item.message?.text}>{item.message?.text || '—'}</span>},
     {title: '状态', width: 100, render: item => <Badge>{stateName(item.state)}</Badge>},
     {title: '会话时间', width: 165, render: item => formatWorkspaceDate(item.created_at)},
     {title: '操作', width: 110, render: item => <Button className="v13-btn-small" onClick={() => go('evaluation/' + item.run_id)}>进入评测</Button>}
    ]} /></section>
  </>}
  {view && <UiButton className="text-link v13-back" onClick={() => {setMode('eval'); go('evaluation');}}><ArrowLeft size={14} />问数会话</UiButton>}
  {view && !source && !error && <CaseEmpty>正在读取会话…</CaseEmpty>}
  {source && <>
   <section className="v13-case-head">
    <div><h2>{source.message.text}</h2><code>{source.id}</code></div>
    <Button onClick={() => go('agent/' + source.id)}>打开原会话</Button>
   </section>
   <Segmented className="ui-segments" aria-label="打标模式" value={mode} onChange={setMode} options={modes.map(([value,label,Icon])=>({value,label,icon:<Icon size={14}/>}))}/>
   {mode === 'eval' && <>
    <section className="panel v13-table" aria-label="重放记录">
     <h3>重放与模型评测</h3>
     <DataTable rows={replays} empty={<CaseEmpty>暂无重放记录</CaseEmpty>} columns={[
      {title: '重放执行模型', render: run => <><strong>{modelName(run)}</strong><small>{run.id}</small></>},
      {title: '问数状态', render: run => <Badge>{stateName(run.state)}</Badge>},
      {title: '评测状态', render: run => {
       const attempt = attempts.find(item => item.replay_run_id === run.id);
       return attempt ? <Badge tone={attempt.state === 'SUCCEEDED' ? 'green' : 'blue'}>{stateName(attempt.state)}</Badge> : '—';
      }},
      {title: '操作', render: run => {
       const eligible = run.requirements?.length ? run.requirements.every(item => terminal.has(item.state)) : terminal.has(run.state);
       const history = attempts.filter(item => item.replay_run_id === run.id);
       const latest = history[0];
       return <div className="v13-toolbar">
        <Button className="v13-btn-small" onClick={() => go('agent/' + run.id)}>{eligible ? '查看问数结果' : '继续本次问数'}</Button>
        {(!latest || ['FAILED', 'INTERRUPTED'].includes(latest.state)) && <Button className="v13-btn-small" primary disabled={!eligible || !capabilities?.judge_available}
         onClick={() => setDialog({type: 'score', run, retry: history.length > 0})}>{latest ? '重新评分' : '提交评分'}</Button>}
        {latest?.result && latest.state !== 'SUCCEEDED' && <span className="v13-cell-text">{latest.result.message}</span>}
       </div>;
      }}
     ]} />
    </section>
    <section className="panel v13-table" aria-label="模型评测结果">
     <h3>模型评测结果</h3>
     <DataTable rows={attemptRows} empty={<CaseEmpty>暂无评测结果</CaseEmpty>} columns={[
      {title: '评测模型', render: item => item.judge_model || '—'},
      {title: '模型评分', render: item => <ScoreBadge score={item.result?.score} />},
      {title: '模型评测结论', render: item => <ScoreResult attempt={item} />},
      {title: '业务核验', render: item => ({PASS: '通过', FAIL: '未通过', UNKNOWN: '待独立核验'})[item.checks?.business_correctness] || '—'},
      {title: '操作', render: item => item.target ? annotationButton(item.target, item) : '—'}
     ]} />
    </section>
   </>}
   {mode === 'session' && <section className="panel v13-table" aria-label="会话打标"><DataTable rows={[source, ...replays]} columns={[
    {title: '会话', render: item => <><strong>{item.id === source.id ? '原会话' : '重放会话'}</strong><small>{item.id}</small></>},
    {title: '执行模型', render: modelName},
    {title: '我的标注', render: item => previousFor(item) ? <Badge tone="green">{reviewLabel(previousFor(item))}</Badge> : '待标注'},
    {title: '操作', render: item => <div className="v13-toolbar"><Button className="v13-btn-small" onClick={() => go('agent/' + item.id)}>查看会话</Button>{annotationButton(item)}</div>}
   ]} /></section>}
   {mode === 'table' && <section className="panel v13-table" aria-label="人工审核表"><DataTable rows={annotations}
    empty={<CaseEmpty>人工审核表为空</CaseEmpty>} columns={[
     {title: '会话', render: item => <><strong>{item.annotation.attempt_id ? '模型评测' : '直接基于会话'}</strong><small>{item.annotation.replay_run_id || source.id}</small></>},
     {title: '模型分', render: item => <ScoreBadge score={attempts.find(attempt => attempt.id === item.annotation.attempt_id)?.result?.score} />},
     {title: '人工分', render: item => <ScoreBadge score={item.annotation.score} />},
     {title: '结论', render: item => <>{reviewLabel(item.annotation)}{item.annotation.agree_with_model != null && <small>{item.annotation.agree_with_model ? '认可模型' : '不认可模型'}</small>}</>},
     {title: '问题标签', render: item => <div className="v13-toolbar">{item.annotation.tags?.map(tag => <Badge key={tag}>{tag}</Badge>)}</div>},
     {title: '人工意见', render: item => <><p className="v13-cell-text">{item.annotation.reason}</p>{item.annotation.correction && <UiDetails><summary>修正后的回复</summary><p className="v13-cell-text">{item.annotation.correction}</p></UiDetails>}</>},
     {title: '时间', render: item => formatWorkspaceDate(item.created_at)}
    ]} /></section>}
  </>}
  {dialog?.type === 'replay' && <ReplayDialog sources={sources} initial={source} request={request} onClose={closeDialog} onReplay={id => go('agent/' + id)} />}
  {dialog?.type === 'score' && <ScoreDialog run={dialog.run} retry={dialog.retry} knowledge={source.interaction_mode === 'KNOWLEDGE'} busy={busy}
   error={dialogError} onClose={closeDialog} onSubmit={body => save('/score', body)} />}
  {dialog?.type === 'review' && <EvaluationReview source={source} {...dialog} busy={busy} error={dialogError} onClose={closeDialog} onSave={body => save('/annotations', body)} />}
 </div>;
}
