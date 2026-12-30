import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {
  Alert, Button, Collapse, Drawer, Form, Input, InputNumber, Modal, Popconfirm,
  Segmented, Select, Slider, Space, Spin, Switch, Table, Tabs, Tag, Tooltip
} from 'antd';
import {
  Activity, ArrowLeft, CheckCircle2, ClipboardCheck, Download, FlaskConical,
  MessagesSquare, Pause, Play, Plus, RefreshCw, Square, ThumbsDown, ThumbsUp, Trash2
} from 'lucide-react';
import {ModelPicker, defaultModelSelection} from '../components/ModelPicker.jsx';
import {evaluationStatus, filterEvaluationResults, taskDraft} from '../../automaticEvaluationModel.js';
import {
  CodeBlock, EmptyState, ErrorBanner, KeyValue, Mono, NameCell, PageHeader,
  Panel, StatCard, StatusTag, fmtNum, fmtTime, tableProps, useWorkspace
} from '../ui.jsx';

const RUN_STATES = {
  DRAFT: '识别中', PREVIEW_READY: '查询预览就绪', BLOCKED_POLICY: '检查未通过', BLOCKED_PERMISSION: '权限受限',
  SOURCE_STALE: '来源已变化', TARGET_CONFIRMATION: '待确认目标', EXECUTING: '执行中', VALIDATING: '核验中',
  QUEUED: '等待评分', RUNNING: '评分中', FAILED: '评分失败', SUCCEEDED: '评分完成', INTERRUPTED: '评分中断',
  DELIVERED: '已交付', CANCELLED: '已取消', MODEL_FAILED: '模型失败', EXECUTION_FAILED: '执行失败',
  NEED_CLARIFICATION: '需要澄清', NEED_CONFIRMATION: '待确认口径', BLOCKED_EVIDENCE: '证据不足', GOVERNANCE_REQUIRED: '待补齐语义'
};
const TERMINAL = new Set(['DELIVERED', 'CANCELLED', 'MODEL_FAILED', 'EXECUTION_FAILED', 'BLOCKED_EVIDENCE', 'GOVERNANCE_REQUIRED']);
const GRADES = {good: '优秀', acceptable: '合格', bad: '不合格'};
const LEGACY_LABEL = {good: 'correct', acceptable: 'undetermined', bad: 'incorrect'};
const ISSUE_TAGS = ['答非所问', '事实错误/幻觉', '工具使用不当', '未遵循指令', '回复不完整', '格式问题', '冗长啰嗦', '安全合规风险', '拒答不当'];
const EVAL_MODES = {LOG_REVIEW: '直接评测原会话日志', REPLAY: '指定模型重放后评测'};
const TRIGGERS = {manual: '手动执行', schedule: '定时执行', realtime: '实时执行'};

export function ScoreTag({score}) {
  if (typeof score !== 'number' || !Number.isFinite(score)) return <span style={{color: 'var(--text-muted)'}}>—</span>;
  const color = score >= 85 ? 'success' : score >= 60 ? 'blue' : 'error';
  return <Tag bordered={false} color={color}>{Number(score.toFixed(1))} 分</Tag>;
}

function ScoreResultCard({attempt}) {
  const r = attempt?.result;
  if (!r) return null;
  return (
    <Space direction="vertical" style={{width: '100%'}} size={10}>
      <Space><ScoreTag score={r.score}/><strong>{r.summary || r.message}</strong></Space>
      {r.dimensions?.length > 0 && (
        <div style={{display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 8}}>
          {r.dimensions.map((d, i) => (
            <div key={d.key || i} style={{padding: '8px 10px', borderRadius: 8, background: 'var(--surface-subtle)', border: '1px solid var(--border)', fontSize: 12}}>
              <div style={{display: 'flex', justifyContent: 'space-between', marginBottom: 4}}>
                <strong>{d.name || d.key}</strong>
                <ScoreTag score={d.score}/>
              </div>
              <div style={{color: 'var(--text-muted)'}}>{d.comment}</div>
            </div>
          ))}
        </div>
      )}
      {r.issues?.length > 0 && (
        <div>
          <div style={{fontSize: 12, fontWeight: 600, marginBottom: 4}}>发现的问题</div>
          {r.issues.map((it, i) => (
            <div key={i} style={{fontSize: 12.5, marginBottom: 4}}>
              <Tag bordered={false} color={it.severity === 'high' ? 'error' : 'warning'}>{it.severity}</Tag>
              <span>{it.step}：{it.description}</span>
            </div>
          ))}
        </div>
      )}
      {r.suggestions?.length > 0 && (
        <div>
          <div style={{fontSize: 12, fontWeight: 600, marginBottom: 4}}>改进建议</div>
          <ol style={{margin: 0, paddingLeft: 18, fontSize: 12.5, color: 'var(--text-secondary)'}}>
            {r.suggestions.map((s, i) => <li key={i}>{s}</li>)}
          </ol>
        </div>
      )}
    </Space>
  );
}

/* ==================== 人工标注与审核 (#evaluation) ==================== */
export function EvaluationPage({view = ''}) {
  const {request, go, refresh, message} = useWorkspace();
  const [sources, setSources] = useState([]);
  const [capabilities, setCapabilities] = useState(null);
  const [serviceErr, setServiceErr] = useState('');
  const [caseData, setCaseData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [tab, setTab] = useState('eval');
  const [replayOpen, setReplayOpen] = useState(false);
  const [scoreModal, setScoreModal] = useState(null);
  const [reviewDrawer, setReviewDrawer] = useState(null);
  const [busy, setBusy] = useState(false);

  const path = view ? '/evaluation/sources/' + encodeURIComponent(view) : '';

  const loadList = useCallback(async () => {
    setLoading(true);
    try {
      const [convs, cap] = await Promise.all([
        request('/agent/conversations'),
        request('/evaluation/capabilities').catch(e => { setServiceErr(e.message); return null; })
      ]);
      const runs = (convs?.data?.conversations || []).flatMap(c => (c.runs || []).map(r => ({...r, title: c.title})));
      setSources(runs.filter(r => !r.is_evaluation).sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)));
      if (cap) { setCapabilities(cap); setServiceErr(''); }
    } catch (e) { message.error(e.message); }
    finally { setLoading(false); }
  }, [request, message]);

  const loadCase = useCallback(async () => {
    if (!path) { setCaseData(null); return; }
    try { setCaseData(await request(path)); }
    catch (e) { message.error(e.message); }
  }, [path, request, message]);

  useEffect(() => { loadList(); }, [loadList, refresh]);
  useEffect(() => { loadCase(); }, [loadCase, refresh]);

  const source = caseData?.source?.id === view ? caseData.source : null;
  const attempts = caseData?.case?.attempts || [];
  const annotations = caseData?.case?.annotations || [];
  const replays = caseData?.replays || [];

  const filteredSources = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sources.filter(s => !q || `${s.run_id} ${s.title || ''} ${s.message?.text || ''}`.toLowerCase().includes(q));
  }, [sources, search]);

  async function saveCaseAction(suffix, body) {
    setBusy(true);
    try {
      const res = await request(path + suffix, 'POST', body, {headers: {'Idempotency-Key': crypto.randomUUID()}});
      setCaseData(prev => prev ? {...prev, case: res} : prev);
      setScoreModal(null);
      setReviewDrawer(null);
      message.success(suffix === '/score' ? '评分任务已提交' : '人工标注已保存');
    } catch (e) { message.error(e.message); }
    finally { setBusy(false); }
  }

  const prevAnnotation = (target, attempt) => annotations.find(
    a => (a.annotation.replay_run_id || source?.id) === target.id && (a.annotation.attempt_id || null) === (attempt?.id || null)
  )?.annotation;

  return (
    <>
      <PageHeader
        title="人工标注与审核"
        description="对历史问数会话进行模型重放、Meridian 自动评分核验以及人工打分与问题标签标注。"
        extra={
          <Space>
            {view && <Button icon={<ArrowLeft size={14}/>} onClick={() => go('evaluation')}>返回会话列表</Button>}
            <Button icon={<RefreshCw size={14}/>} loading={loading} onClick={() => { loadList(); loadCase(); }}>刷新</Button>
            <Button type="primary" icon={<Play size={14}/>} disabled={!capabilities || (!source && !sources.length)} onClick={() => setReplayOpen(true)}>
              重放问数会话
            </Button>
          </Space>
        }
      />

      {serviceErr && <Alert type="warning" showIcon message={serviceErr} style={{marginBottom: 14}}/>}
      {capabilities && !capabilities.judge_available && (
        <Alert type="info" showIcon message="Meridian 评测空间尚未配置裁判模型；仍可直接重放会话并进行人工打标。" style={{marginBottom: 14}}/>
      )}

      {!view ? (
        <Panel flush>
          <div className="toolbar">
            <div className="toolbar-left">
              <Input.Search allowClear placeholder="搜索会话 ID、标题或提问内容…" style={{width: 300}} value={search} onChange={e => setSearch(e.target.value)}/>
            </div>
            <div className="toolbar-right"><span className="toolbar-count">共 {filteredSources.length} 条会话</span></div>
          </div>
          {!loading && filteredSources.length === 0 ? (
            <EmptyState icon={ClipboardCheck} title="暂无可评测的问数会话" description="在「智能问数」中完成对话后，会话会出现在这里供重放、评分和人工审核。"/>
          ) : (
            <Table {...tableProps(filteredSources, {
              loading,
              rowKey: 'run_id',
              columns: [
                {title: '问数会话', width: 280, render: (_, item) => <NameCell icon={MessagesSquare} title={item.title || '问数会话'} sub={item.run_id} onClick={() => go('evaluation/' + item.run_id)}/>},
                {title: '用户输入', render: (_, item) => <span style={{fontSize: 13}}>{item.message?.text || '—'}</span>},
                {title: '状态', width: 120, render: (_, item) => <Tag bordered={false}>{RUN_STATES[item.state] || item.state}</Tag>},
                {title: '会话时间', width: 165, render: (_, item) => fmtTime(item.created_at)},
                {title: '操作', width: 110, fixed: 'right', render: (_, item) => <Button size="small" type="primary" ghost onClick={() => go('evaluation/' + item.run_id)}>进入评测</Button>}
              ]
            })}/>
          )}
        </Panel>
      ) : !source ? (
        <Panel><div style={{padding: 40, textAlign: 'center'}}><Spin/></div></Panel>
      ) : (
        <Space direction="vertical" style={{width: '100%'}} size={16}>
          <Panel
            title={source.message?.text}
            extra={<Button size="small" onClick={() => go('agent/' + source.id)}>打开原问数会话</Button>}
          >
            <Space size={10} wrap>
              <Mono max={360}>{source.id}</Mono>
              <Tag bordered={false}>{RUN_STATES[source.state] || source.state}</Tag>
              <Tag bordered={false} color="blue">重放 {replays.length} 次</Tag>
              <Tag bordered={false} color="green">人工标注 {annotations.length} 条</Tag>
            </Space>
          </Panel>

          <Panel flush>
            <div style={{padding: '0 16px', borderBottom: '1px solid var(--border)'}}>
              <Tabs
                activeKey={tab}
                onChange={setTab}
                items={[
                  {key: 'eval', label: `重放与模型评分（${replays.length}）`},
                  {key: 'session', label: `直接会话打标（${replays.length + 1}）`},
                  {key: 'table', label: `人工审核表（${annotations.length}）`}
                ]}
              />
            </div>

            {tab === 'eval' && (
              <div style={{padding: 16}}>
                <Table {...tableProps(replays, {
                  rowKey: 'id',
                  columns: [
                    {title: '重放模型', render: (_, run) => <NameCell icon={Play} title={run.model_selection?.model || '知识检索'} sub={run.id}/>},
                    {title: '问数状态', width: 120, render: (_, run) => <Tag bordered={false}>{RUN_STATES[run.state] || run.state}</Tag>},
                    {
                      title: '评分状态',
                      width: 120,
                      render: (_, run) => {
                        const att = attempts.find(a => a.replay_run_id === run.id);
                        return att ? <ScoreTag score={att.result?.score}/> : <span style={{color: 'var(--text-muted)'}}>未评分</span>;
                      }
                    },
                    {
                      title: '操作',
                      width: 240,
                      render: (_, run) => {
                        const eligible = run.requirements?.length ? run.requirements.every(r => TERMINAL.has(r.state)) : TERMINAL.has(run.state);
                        const latest = attempts.find(a => a.replay_run_id === run.id);
                        return (
                          <Space size={4}>
                            <Button size="small" type="text" onClick={() => go('agent/' + run.id)}>查看结果</Button>
                            {(!latest || ['FAILED', 'INTERRUPTED'].includes(latest.state)) && (
                              <Button size="small" type="primary" ghost disabled={!eligible || !capabilities?.judge_available} onClick={() => setScoreModal({run, retry: !!latest})}>
                                {latest ? '重新评分' : '提交评分'}
                              </Button>
                            )}
                            {latest?.state === 'SUCCEEDED' && (
                              <Button size="small" onClick={() => setReviewDrawer({target: run, attempt: latest, previous: prevAnnotation(run, latest)})}>人工复核</Button>
                            )}
                          </Space>
                        );
                      }
                    }
                  ]
                })}/>
              </div>
            )}

            {tab === 'session' && (
              <div style={{padding: 16}}>
                <Table {...tableProps([source, ...replays], {
                  rowKey: 'id',
                  columns: [
                    {title: '会话', render: (_, item) => <NameCell icon={MessagesSquare} title={item.id === source.id ? '原会话' : '重放会话'} sub={item.id}/>},
                    {title: '执行模型', render: (_, item) => item.model_selection?.model || '—'},
                    {title: '我的标注', render: (_, item) => { const p = prevAnnotation(item); return p ? <Tag color="success" bordered={false}>{GRADES[p.grade] || p.label}</Tag> : '待标注'; }},
                    {
                      title: '操作',
                      width: 190,
                      render: (_, item) => (
                        <Space size={4}>
                          <Button size="small" type="text" onClick={() => go('agent/' + item.id)}>查看</Button>
                          <Button size="small" type="primary" ghost disabled={!capabilities} onClick={() => setReviewDrawer({target: item, attempt: null, previous: prevAnnotation(item)})}>
                            {prevAnnotation(item) ? '修改标注' : '打标'}
                          </Button>
                        </Space>
                      )
                    }
                  ]
                })}/>
              </div>
            )}

            {tab === 'table' && (
              <div style={{padding: 16}}>
                <Table {...tableProps(annotations, {
                  rowKey: (a, i) => a.id || i,
                  columns: [
                    {title: '来源', render: (_, a) => a.annotation.attempt_id ? '模型评测复核' : '直接会话打标'},
                    {title: '人工分', width: 95, render: (_, a) => <ScoreTag score={a.annotation.score}/>},
                    {title: '结论', width: 110, render: (_, a) => <Tag bordered={false}>{GRADES[a.annotation.grade] || a.annotation.label || '—'}</Tag>},
                    {title: '问题标签', render: (_, a) => <Space wrap size={4}>{(a.annotation.tags || []).map(t => <Tag key={t} bordered={false}>{t}</Tag>)}</Space>},
                    {title: '人工意见', render: (_, a) => a.annotation.reason || '—'},
                    {title: '时间', width: 160, render: (_, a) => fmtTime(a.created_at)}
                  ]
                })}/>
              </div>
            )}
          </Panel>
        </Space>
      )}

      {replayOpen && (
        <ReplayModal
          sources={sources}
          initial={source}
          request={request}
          onClose={() => setReplayOpen(false)}
          onReplayed={runId => { setReplayOpen(false); go('agent/' + runId); }}
        />
      )}

      {scoreModal && (
        <ScoreSubmitModal
          run={scoreModal.run}
          retry={scoreModal.retry}
          knowledge={source?.interaction_mode === 'KNOWLEDGE'}
          busy={busy}
          onClose={() => setScoreModal(null)}
          onSubmit={body => saveCaseAction('/score', body)}
        />
      )}

      {reviewDrawer && source && (
        <ReviewDrawer
          source={source}
          target={reviewDrawer.target}
          attempt={reviewDrawer.attempt}
          previous={reviewDrawer.previous}
          busy={busy}
          onClose={() => setReviewDrawer(null)}
          onSave={body => saveCaseAction('/annotations', body)}
        />
      )}
    </>
  );
}

/* ==================== 自动评测 (#autoeval) ==================== */
export function AutomaticEvaluationPage({view = ''}) {
  const {request, go, refresh, message} = useWorkspace();
  const taskId = view?.startsWith('task_') ? view.slice(5) : '';
  const base = '/evaluation/automatic';
  const post = (p, body = {}) => request(base + p, 'POST', body, {headers: {'Idempotency-Key': crypto.randomUUID()}});

  const [tasks, setTasks] = useState([]);
  const [task, setTask] = useState(null);
  const [options, setOptions] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [tab, setTab] = useState('results');
  const [filter, setFilter] = useState({status: '', score: '', annotated: '', run_id: ''});
  const [drawerTask, setDrawerTask] = useState(null);
  const [detailItem, setDetailItem] = useState(null);
  const [caseData, setCaseData] = useState(null);
  const [reviewOpen, setReviewOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [list, opt] = await Promise.all([request(base + '/tasks'), request(base + '/options')]);
      setTasks(list?.records || []);
      setOptions(opt);
      if (taskId) setTask(await request(base + '/tasks/' + taskId));
      else setTask(null);
      setError('');
    } catch (e) { setError(e.message); }
    finally { setLoading(false); }
  }, [request, taskId]);

  useEffect(() => { load(); }, [load, refresh]);

  const running = tasks.some(t => t.running) || task?.running;
  useEffect(() => {
    if (!running) return;
    const t = setInterval(load, 4000);
    return () => clearInterval(t);
  }, [running, load]);

  async function doAction(p, body = {}) {
    setBusy(true);
    try {
      const r = await post(p, body);
      message.success(r?.status === 'skipped' ? '没有符合条件的未评测会话' : '操作已受理');
      await load();
    } catch (e) { message.error(e.message); }
    finally { setBusy(false); }
  }

  async function openResult(item) {
    setDetailItem(item);
    setCaseData(null);
    setReviewOpen(false);
    try { setCaseData(await request('/evaluation/sources/' + encodeURIComponent(item.source_id))); }
    catch (e) { message.error(e.message); }
  }

  const filteredTasks = tasks.filter(t => !search.trim() || `${t.name} ${t.description || ''}`.toLowerCase().includes(search.trim().toLowerCase()));
  const filteredResults = filterEvaluationResults(task?.results || [], {...filter, keyword: search});

  return (
    <>
      <PageHeader
        title={task ? task.name : '自动评测'}
        description={task ? (task.description || '查看自动评测任务批次、得分分布与单条会话复核结果。') : '配置手动、定时或实时自动评测任务，批量回放并量化评估智能问数质量。'}
        extra={
          <Space>
            {taskId && <Button icon={<ArrowLeft size={14}/>} onClick={() => go('autoeval')}>返回任务列表</Button>}
            <Button icon={<RefreshCw size={14}/>} loading={loading} onClick={load}>刷新</Button>
            {task ? (
              <>
                {task.trigger !== 'manual' && (
                  <Button icon={<Pause size={14}/>} onClick={() => doAction('/tasks/' + taskId + '/enabled', {enabled: !task.enabled})}>
                    {task.enabled ? '暂停调度' : '启用调度'}
                  </Button>
                )}
                <Button onClick={() => setDrawerTask(task)}>编辑任务</Button>
                <Button type="primary" icon={<Play size={14}/>} loading={busy} disabled={task.running} onClick={() => doAction('/tasks/' + taskId + '/run')}>立即执行</Button>
              </>
            ) : (
              <Button type="primary" icon={<Plus size={15}/>} disabled={!options?.models?.length} onClick={() => setDrawerTask({})}>
                新建评测任务
              </Button>
            )}
          </Space>
        }
      />

      <ErrorBanner error={error} onRetry={load}/>
      {options && !options.models?.length && (
        <Alert type="warning" showIcon message="评测空间尚未配置裁判模型。需先连接可用模型后才可新建自动评测任务。" style={{marginBottom: 14}}/>
      )}

      {!taskId ? (
        <Panel flush>
          <div className="toolbar">
            <div className="toolbar-left">
              <Input.Search allowClear placeholder="搜索评测任务名称或描述…" style={{width: 280}} value={search} onChange={e => setSearch(e.target.value)}/>
            </div>
            <div className="toolbar-right"><span className="toolbar-count">共 {filteredTasks.length} 个任务</span></div>
          </div>
          {!loading && filteredTasks.length === 0 ? (
            <EmptyState
              icon={FlaskConical}
              title="暂无自动评测任务"
              description="配置裁判模型、会话筛选条件与触发策略，持续追踪问数准确率与回归表现。"
              action={options?.models?.length > 0 && <Button type="primary" icon={<Plus size={14}/>} onClick={() => setDrawerTask({})}>新建评测任务</Button>}
            />
          ) : (
            <Table {...tableProps(filteredTasks, {
              loading,
              rowKey: 'id',
              columns: [
                {title: '评测任务', width: 260, render: (_, t) => <NameCell icon={FlaskConical} title={t.name} sub={t.description || t.id} onClick={() => go('autoeval/task_' + t.id)}/>},
                {title: '裁判模型 / 方式', width: 240, render: (_, t) => <div><div>{t.judge_model}</div><div style={{fontSize: 12, color: 'var(--text-muted)'}}>{EVAL_MODES[t.mode] || t.mode}</div></div>},
                {title: '触发方式', width: 150, render: (_, t) => <Tag bordered={false}>{TRIGGERS[t.trigger] || t.trigger}{t.trigger !== 'manual' && !t.enabled ? ' · 已暂停' : ''}</Tag>},
                {title: '已评会话', dataIndex: 'session_count', width: 95},
                {title: '平均分', width: 100, render: (_, t) => <ScoreTag score={t.avg_score}/>},
                {title: '通过率', width: 95, render: (_, t) => t.pass_rate == null ? '—' : `${t.pass_rate}%`},
                {
                  title: '操作',
                  width: 195,
                  fixed: 'right',
                  render: (_, t) => (
                    <div className="table-actions">
                      <Button size="small" type="text" icon={<Play size={13}/>} disabled={busy || t.running} onClick={() => doAction('/tasks/' + t.id + '/run')}>执行</Button>
                      <Button size="small" type="text" onClick={() => setDrawerTask(t)}>编辑</Button>
                      <Popconfirm title={`确认归档评测任务「${t.name}」？`} onConfirm={() => doAction('/tasks/' + t.id + '/archive')}>
                        <Button size="small" type="text" danger icon={<Trash2 size={13}/>}/>
                      </Popconfirm>
                    </div>
                  )
                }
              ]
            })}/>
          )}
        </Panel>
      ) : task && (
        <>
          <div className="stats-grid">
            <StatCard icon={ClipboardCheck} label="已评会话" value={fmtNum(task.session_count)} hint={`共 ${task.run_count} 个执行批次`} tone="blue"/>
            <StatCard icon={Activity} label="平均得分" value={task.avg_score ?? '—'} hint={`及格线 ${task.pass_score} 分`} tone="purple"/>
            <StatCard icon={CheckCircle2} label="通过率" value={task.pass_rate == null ? '—' : `${task.pass_rate}%`} hint={`裁判模型 ${task.judge_model}`} tone="green"/>
            <StatCard icon={FlaskConical} label="人工复核数" value={fmtNum(task.annotated_count)} hint={TRIGGERS[task.trigger]} tone="amber"/>
          </div>

          <Panel flush>
            <div style={{padding: '0 16px', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap'}}>
              <Tabs activeKey={tab} onChange={setTab} items={[{key: 'results', label: `评测结果（${filteredResults.length}）`}, {key: 'runs', label: `执行批次（${task.runs?.length || 0}）`}]}/>
              <Button
                size="small"
                icon={<Download size={13}/>}
                onClick={async () => {
                  try {
                    const res = await request(base + '/tasks/' + taskId + '/export', 'GET', undefined, {rawResponse: true});
                    const u = URL.createObjectURL(await res.blob());
                    const a = document.createElement('a'); a.href = u; a.download = 'evaluation-results.csv'; a.click();
                    setTimeout(() => URL.revokeObjectURL(u), 1000);
                  } catch (e) { message.error(e.message); }
                }}
              >
                导出 CSV
              </Button>
            </div>

            {tab === 'results' ? (
              <>
                <div className="toolbar">
                  <div className="toolbar-left">
                    <Input.Search allowClear placeholder="搜索会话 ID 或问题…" style={{width: 240}} value={search} onChange={e => setSearch(e.target.value)}/>
                    <Select allowClear placeholder="分数区间" style={{width: 120}} value={filter.score || undefined} onChange={v => setFilter(f => ({...f, score: v || ''}))} options={[{value: 'pass', label: '及格'}, {value: 'fail', label: '不及格'}, {value: '85', label: '85分以上'}, {value: 'lt60', label: '60分以下'}]}/>
                    <Select allowClear placeholder="评测状态" style={{width: 130}} value={filter.status || undefined} onChange={v => setFilter(f => ({...f, status: v || ''}))} options={['pending', 'running', 'success', 'failed', 'cancelled', 'needs_interaction'].map(s => ({value: s, label: evaluationStatus(s)}))}/>
                  </div>
                </div>
                <Table {...tableProps(filteredResults, {
                  rowKey: 'id',
                  columns: [
                    {title: '问数会话', width: 320, render: (_, i) => <NameCell icon={MessagesSquare} title={i.source?.title || '问数会话'} sub={i.source_id} onClick={() => openResult(i)}/>},
                    {title: '状态', width: 110, render: (_, i) => <Tag bordered={false} color={i.status === 'success' ? 'success' : i.status === 'failed' ? 'error' : 'processing'}>{evaluationStatus(i.status)}</Tag>},
                    {title: '模型评分', width: 110, render: (_, i) => <ScoreTag score={i.attempt?.result?.score}/>},
                    {title: '评测摘要', render: (_, i) => <span style={{fontSize: 12.5, color: 'var(--text-secondary)'}}>{i.attempt?.result?.summary || i.error || '—'}</span>},
                    {title: '操作', width: 120, fixed: 'right', render: (_, i) => <Button size="small" type="text" onClick={() => openResult(i)}>详情 / 复核</Button>}
                  ]
                })}/>
              </>
            ) : (
              <Table {...tableProps(task.runs || [], {
                rowKey: 'id',
                columns: [
                  {title: '批次', render: (_, b) => <Mono max={160}>{b.id.slice(0, 12)}</Mono>},
                  {title: '触发方式', render: (_, b) => TRIGGERS[b.trigger] || b.trigger},
                  {title: '状态', render: (_, b) => <Tag bordered={false}>{evaluationStatus(b.status)}</Tag>},
                  {title: '进度', render: (_, b) => `${b.done + b.failed + b.cancelled} / ${b.total}（失败 ${b.failed}）`},
                  {title: '平均分', render: (_, b) => <ScoreTag score={b.avg_score}/>},
                  {title: '开始时间', render: (_, b) => fmtTime(b.started_at)},
                  {
                    title: '操作',
                    render: (_, b) => (
                      <Space size={4}>
                        {b.status === 'running' && <Button size="small" danger icon={<Square size={12}/>} onClick={() => doAction('/runs/' + b.id + '/stop')}>停止</Button>}
                        <Button size="small" onClick={() => { setFilter(f => ({...f, run_id: b.id})); setTab('results'); }}>查看结果</Button>
                      </Space>
                    )
                  }
                ]
              })}/>
            )}
          </Panel>
        </>
      )}

      {drawerTask && (
        <AutoEvalTaskDrawer
          initial={drawerTask.id ? drawerTask : null}
          options={options || {}}
          request={request}
          onClose={() => setDrawerTask(null)}
          onSaved={tid => { setDrawerTask(null); go('autoeval/task_' + tid); load(); }}
        />
      )}

      <Drawer title="评测结果详情" open={!!detailItem && !reviewOpen} onClose={() => setDetailItem(null)} width={760}>
        {detailItem && (
          <Space direction="vertical" style={{width: '100%'}} size={14}>
            <Space wrap>
              <Tag bordered={false} color="blue">{EVAL_MODES[task?.mode] || task?.mode}</Tag>
              <Tag bordered={false}>{evaluationStatus(detailItem.status)}</Tag>
              <Mono max={320}>{detailItem.source_id}</Mono>
            </Space>
            <Panel title="用户问题"><p style={{margin: 0}}>{detailItem.source?.question}</p></Panel>
            {detailItem.attempt?.result ? <Panel title="模型评分结果"><ScoreResultCard attempt={detailItem.attempt}/></Panel> : <Alert type="info" showIcon message={detailItem.error || '等待模型评分完成'}/>}
            <Space>
              <Button onClick={() => go('agent/' + (detailItem.replay_run_id || detailItem.attempt?.replay_run_id || detailItem.source_id))}>打开问数会话</Button>
              {detailItem.attempt?.result && caseData?.source && <Button type="primary" onClick={() => setReviewOpen(true)}>人工复核打标</Button>}
              {!['running', 'pending', 'waiting_replay'].includes(detailItem.status) && (
                <Button onClick={async () => { await doAction('/items/' + detailItem.id + '/rerun'); setDetailItem(null); }}>重新评测</Button>
              )}
            </Space>
          </Space>
        )}
      </Drawer>

      {reviewOpen && caseData?.source && detailItem && (
        <ReviewDrawer
          source={caseData.source}
          target={caseData.replays?.find(x => x.id === (detailItem.replay_run_id || detailItem.attempt?.replay_run_id)) || caseData.source}
          attempt={detailItem.attempt}
          previous={null}
          busy={busy}
          onClose={() => setReviewOpen(false)}
          onSave={async body => {
            setBusy(true);
            try {
              await request('/evaluation/sources/' + caseData.source.id + '/annotations', 'POST', body, {headers: {'Idempotency-Key': crypto.randomUUID()}});
              message.success('人工标注已保存');
              setReviewOpen(false);
              load();
            } catch (e) { message.error(e.message); }
            finally { setBusy(false); }
          }}
        />
      )}
    </>
  );
}

function ReplayModal({sources, initial, request, onClose, onReplayed}) {
  const {message} = useWorkspace();
  const [id, setId] = useState(initial?.id || '');
  const [catalog, setCatalog] = useState(null);
  const [model, setModel] = useState(null);
  const [modelLoading, setModelLoading] = useState(false);
  const [modelError, setModelError] = useState('');
  const [busy, setBusy] = useState(false);

  const loadModels = useCallback(async () => {
    setModelLoading(true); setModelError('');
    try {
      const res = await request('/agent/models');
      const c = res?.data || res;
      setCatalog(c);
      setModel(defaultModelSelection(c));
    } catch (e) { setModelError(e.message); }
    finally { setModelLoading(false); }
  }, [request]);

  useEffect(() => { loadModels(); }, [loadModels]);

  async function submit() {
    if (!id) return;
    setBusy(true);
    try {
      const res = await request('/evaluation/sources/' + encodeURIComponent(id) + '/replay', 'POST', {
        model_selection: model ? {...model, catalog_version: catalog?.catalog_version || catalog?.version} : null
      }, {headers: {'Idempotency-Key': crypto.randomUUID()}});
      onReplayed(res.data.run.id);
    } catch (e) { message.error(e.message); }
    finally { setBusy(false); }
  }

  return (
    <Modal title="重放问数会话" open onCancel={onClose} confirmLoading={busy} okText="开始重放" okButtonProps={{disabled: !id || !model}} onOk={submit}>
      <Form layout="vertical">
        <Form.Item label="选择原会话" required>
          <Select showSearch optionFilterProp="label" value={id || undefined} onChange={setId} options={sources.map(s => ({value: s.run_id, label: `${s.message?.text || s.title || s.run_id}`}))}/>
        </Form.Item>
        <Form.Item label="重放执行模型" required>
          <ModelPicker value={model} onChange={setModel} catalog={catalog} loading={modelLoading} error={modelError} onRefresh={loadModels}/>
        </Form.Item>
      </Form>
    </Modal>
  );
}

function ScoreSubmitModal({run, retry, knowledge, busy, onClose, onSubmit}) {
  const [expectedSource, setExpectedSource] = useState('');
  const [expectedText, setExpectedText] = useState('');
  const [expectedValue, setExpectedValue] = useState('');
  const needsPair = Boolean(expectedSource.trim()) !== Boolean(expectedText.trim());

  return (
    <Modal
      title="提交 Meridian 模型评分"
      open onCancel={onClose} confirmLoading={busy} okText="提交评分"
      okButtonProps={{disabled: needsPair}}
      onOk={() => onSubmit({
        replay_run_id: run.id, retry,
        knowledge_expected_source: expectedSource.trim() || null,
        knowledge_expected_text: expectedText.trim() || null,
        expected_metric_value: expectedValue.trim() || null
      })}
    >
      <Form layout="vertical">
        <div style={{marginBottom: 12}}><Tag color="blue" bordered={false}>{run.model_selection?.model || '知识检索'}</Tag> <Mono max={260}>{run.id}</Mono></div>
        {knowledge ? (
          <>
            <Form.Item label="预期来源编号"><Input value={expectedSource} onChange={e => setExpectedSource(e.target.value)}/></Form.Item>
            <Form.Item label="预期原文片段"><Input.TextArea rows={3} value={expectedText} onChange={e => setExpectedText(e.target.value)}/></Form.Item>
          </>
        ) : (
          <Form.Item label="预期指标数值（可选）" extra="用于单行单指标结果的精确数值对账。">
            <Input value={expectedValue} onChange={e => setExpectedValue(e.target.value)}/>
          </Form.Item>
        )}
      </Form>
    </Modal>
  );
}

function ReviewDrawer({source, target, attempt, previous, busy, onClose, onSave}) {
  const [grade, setGrade] = useState(previous?.grade || '');
  const [score, setScore] = useState(previous?.score ?? 80);
  const [agree, setAgree] = useState(previous?.agree_with_model ?? null);
  const [tags, setTags] = useState(previous?.tags || []);
  const [reason, setReason] = useState(previous?.reason || '');
  const [correction, setCorrection] = useState(previous?.correction || '');

  const toggleTag = t => setTags(cur => cur.includes(t) ? cur.filter(x => x !== t) : [...cur, t]);

  return (
    <Drawer
      title="人工复核与打标"
      open onClose={onClose} width={760}
      extra={
        <Space>
          <Button onClick={onClose}>取消</Button>
          <Button type="primary" loading={busy} disabled={!reason.trim()} onClick={() => onSave({
            label: LEGACY_LABEL[grade] || previous?.label || 'undetermined',
            grade: grade || null,
            score: Number(score),
            tags,
            reason: reason.trim(),
            correction: correction.trim(),
            requirement_id: null,
            replay_run_id: target.id === source.id ? null : target.id,
            attempt_id: attempt?.id || null,
            agree_with_model: attempt ? agree : null
          })}>
            保存标注
          </Button>
        </Space>
      }
    >
      <Space direction="vertical" style={{width: '100%'}} size={16}>
        <Panel title="原会话问题"><p style={{margin: 0}}>{source.message?.text}</p></Panel>
        {attempt && <Panel title="模型评测结论"><ScoreResultCard attempt={attempt}/></Panel>}

        <Form layout="vertical">
          {attempt && (
            <Form.Item label="是否认可模型评分结论">
              <Space>
                <Button type={agree === true ? 'primary' : 'default'} icon={<ThumbsUp size={14}/>} onClick={() => setAgree(agree === true ? null : true)}>认可</Button>
                <Button danger={agree === false} type={agree === false ? 'primary' : 'default'} icon={<ThumbsDown size={14}/>} onClick={() => setAgree(agree === false ? null : false)}>不认可</Button>
              </Space>
            </Form.Item>
          )}
          <Form.Item label={`人工评分：${score} 分`}>
            <div style={{display: 'grid', gridTemplateColumns: '1fr 90px', gap: 12, alignItems: 'center'}}>
              <Slider min={0} max={100} value={Number(score)} onChange={setScore}/>
              <InputNumber min={0} max={100} value={Number(score)} onChange={v => setScore(v ?? 0)}/>
            </div>
          </Form.Item>
          <Form.Item label="总体结论">
            <Segmented value={grade} onChange={setGrade} options={Object.entries(GRADES).map(([v, l]) => ({value: v, label: l}))}/>
          </Form.Item>
          <Form.Item label="问题标签">
            <Space wrap size={[6, 6]}>
              {ISSUE_TAGS.map(t => (
                <Tag.CheckableTag key={t} checked={tags.includes(t)} onChange={() => toggleTag(t)} style={{border: '1px solid var(--border)', padding: '2px 10px', borderRadius: 99}}>
                  {t}
                </Tag.CheckableTag>
              ))}
            </Space>
          </Form.Item>
          <Form.Item label="人工意见" required>
            <Input.TextArea rows={3} value={reason} onChange={e => setReason(e.target.value)} placeholder="说明打分依据、问题所在或期望改进方向…"/>
          </Form.Item>
          <Form.Item label="修正后的参考回复（可选）">
            <Input.TextArea rows={4} value={correction} onChange={e => setCorrection(e.target.value)}/>
          </Form.Item>
        </Form>
      </Space>
    </Drawer>
  );
}

function AutoEvalTaskDrawer({initial, options, request, onClose, onSaved}) {
  const {message} = useWorkspace();
  const [form, setForm] = useState(() => taskDraft(initial, options.default_judge));
  const [busy, setBusy] = useState(false);
  const set = (k, v) => setForm(f => ({...f, [k]: v}));

  async function save() {
    setBusy(true);
    try {
      const url = '/evaluation/automatic/tasks' + (initial ? '/' + initial.id : '');
      const res = await request(url, initial ? 'PUT' : 'POST', form, {headers: {'Idempotency-Key': crypto.randomUUID()}});
      message.success('评测任务已保存');
      onSaved(res.id);
    } catch (e) { message.error(e.message); }
    finally { setBusy(false); }
  }

  return (
    <Drawer
      title={initial ? '编辑自动评测任务' : '新建自动评测任务'}
      open onClose={onClose} width={640}
      extra={<Space><Button onClick={onClose}>取消</Button><Button type="primary" loading={busy} disabled={!form.name.trim() || !form.judge_model} onClick={save}>保存任务</Button></Space>}
    >
      <Form layout="vertical">
        <div style={{display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 12}}>
          <Form.Item label="任务名称" required><Input value={form.name} onChange={e => set('name', e.target.value)}/></Form.Item>
          <Form.Item label="最多评测会话" required><InputNumber min={1} max={100} style={{width: '100%'}} value={form.max_cases} onChange={v => set('max_cases', v)}/></Form.Item>
        </div>
        <Form.Item label="任务描述"><Input value={form.description} onChange={e => set('description', e.target.value)}/></Form.Item>
        <Form.Item label="裁判模型" required>
          <Select value={form.judge_model || undefined} onChange={v => set('judge_model', v)} options={(options.models || []).map(m => ({value: m.ref, label: `${m.name} · ${m.ref}`}))}/>
        </Form.Item>
        <Form.Item label="评测方式">
          <Segmented value={form.mode} onChange={v => set('mode', v)} options={Object.entries(EVAL_MODES).map(([v, l]) => ({value: v, label: l}))}/>
        </Form.Item>
        <div style={{display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12}}>
          <Form.Item label="及格线（0–100）"><InputNumber min={0} max={100} style={{width: '100%'}} value={form.pass_score} onChange={v => set('pass_score', v)}/></Form.Item>
          <Form.Item label="跳过已评测会话"><Switch checked={form.skip_evaluated} onChange={v => set('skip_evaluated', v)}/></Form.Item>
        </div>
        <Form.Item label="评测标准"><Input.TextArea rows={3} value={form.criteria} onChange={e => set('criteria', e.target.value)}/></Form.Item>
        <Form.Item label="触发方式">
          <Segmented value={form.trigger} onChange={v => set('trigger', v)} options={Object.entries(TRIGGERS).map(([v, l]) => ({value: v, label: l}))}/>
        </Form.Item>
        {form.trigger === 'schedule' && (
          <div style={{display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12}}>
            <Form.Item label="Cron 表达式"><Input value={form.cron} onChange={e => set('cron', e.target.value)}/></Form.Item>
            <Form.Item label="时区"><Input value={form.timezone} onChange={e => set('timezone', e.target.value)}/></Form.Item>
          </div>
        )}
        {form.trigger !== 'manual' && (
          <Form.Item label="启用自动触发"><Switch checked={form.enabled} onChange={v => set('enabled', v)}/></Form.Item>
        )}
      </Form>
    </Drawer>
  );
}
