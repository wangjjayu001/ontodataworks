import {csvCell as esc} from '../tableTools.js';
import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  Alert, Button, Collapse, Drawer, Input, Popconfirm, Select, Space, Spin, Table, Tag, Tooltip
} from 'antd';
import {
  Activity, ArrowUp, BookOpen, Check, ChevronDown, ChevronRight, Code2, Copy, Download,
  FileSearch, History, MessageSquarePlus, PanelLeft, PanelRight, Plus, RefreshCw, Search,
  ShieldCheck, Sparkles, Table2, ThumbsDown, Trash2
} from 'lucide-react';
import {requirementCommand} from '../../queryCommand.js';
import dayjs from 'dayjs';
import {ModelPicker, defaultModelSelection} from '../components/ModelPicker.jsx';
import {clarificationChoice, periodAnswer, periodDrafts, periodsText, timeRangeAnswer} from '../../queryInput.js';
import {buildPinnedContext, requirementSemanticView, semanticReferenceList, snapshotIds} from '../../querySemanticModel.js';
import {assetLabel, datasetLabel, expressionLabel, fieldLabel, showValue} from '../../semanticUiModel.js';
import {CodeBlock, EmptyState, KeyValue, Mono, fmtTime, fromNow, useWorkspace} from '../ui.jsx';

const STATES = {
  DRAFT: ['识别问题中', 'running', 0],
  NEED_CLARIFICATION: ['需要澄清', 'warn', 0],
  TARGET_CONFIRMATION: ['待确认目标', 'warn', 0],
  TARGET_CONFIRMED: ['目标已确认', 'running', 1],
  RETRIEVING: ['查找语义中', 'running', 1],
  EVIDENCE_REVIEW: ['核验证据中', 'running', 1],
  NEED_CONFIRMATION: ['待确认口径', 'warn', 1],
  VERIFIED: ['口径已确认', 'running', 2],
  PREVIEW_READY: ['查询预览就绪', 'info', 2],
  GATE_PASSED: ['安全检查通过', 'ok', 3],
  AUTHORIZED: ['已授权本次查询', 'running', 3],
  EXECUTING: ['执行查询中', 'running', 4],
  VALIDATING: ['核验结果中', 'running', 4],
  DELIVERED: ['已交付结果', 'ok', 5],
  BLOCKED_PERMISSION: ['权限受限', 'err', 3],
  BLOCKED_EVIDENCE: ['待完善语义证据', 'err', 1],
  BLOCKED_JOIN: ['关联尚未核验', 'err', 1],
  SOURCE_STALE: ['来源已变化', 'err', 3],
  BLOCKED_POLICY: ['未通过安全检查', 'err', 3],
  EXECUTION_FAILED: ['执行失败', 'err', 4],
  CANCEL_REQUESTED: ['正在取消', 'muted', 0],
  CANCELLED: ['已取消', 'muted', 0],
  MODEL_FAILED: ['模型处理失败', 'err', 0],
  FAILED: ['处理失败', 'err', 0],
  EXECUTION_UNKNOWN: ['执行状态待核实', 'warn', 4]
};

const PIPELINE_STEPS = ['理解意图', '语义口径', 'SQL 预览', '安全检查', '结果交付'];

const COVERAGE_LABELS = {
  metric_definition: '业务指标定义', binding: '可用物理映射', dimension_mapping: '分组实现',
  dependency_closure: '必要依赖', grain: '统计粒度', unit_currency: '单位与币种',
  time: '统计时间与覆盖', technical_verification: '真实来源核验', business_evidence: '业务审批证据',
  permission: '当前访问权限', source_evidence: '来源证据', source_validity: '来源有效期',
  physical_mapping: '真实字段映射', negative_constraints: '排除条件'
};
const ROUTE_LABELS = {
  NEED_CLARIFICATION: '补充业务含义', NEED_CONFIRMATION: '确认本次计算口径',
  GOVERNANCE_REQUIRED: '补齐语义资产', BLOCKED_PERMISSION: '检查访问授权',
  BLOCKED_EVIDENCE: '完善口径与证据', PREVIEW_ONLY: '查看查询预览'
};
const ROLE_LABELS = {
  metric: '业务指标', binding: '物理映射', dimension: '分析维度', entity: '业务实体',
  term: '业务术语', relation: '业务关系', domain: '业务域', claim: '业务主张',
  evidence: '证据', source: '来源材料', field: '目录字段', table: '数据表', dataset: '数据表'
};

const unwrap = d => d?.data ?? d;
const idOf = r => r?.run_id || r?.id;
const ridOf = r => r?.requirement_id || r?.id;
const runOf = d => { const v = unwrap(d); return v?.run || v?.run_view || v; };
const printable = v => v === null || v === undefined ? '未确认' : typeof v === 'object' ? JSON.stringify(v) : String(v);
const refText = r => r ? `${r.asset_id || r.dataset_id || r.id || ''}${r.field_id ? '.' + r.field_id : ''}${r.revision ? ' @r' + r.revision : ''}` : '未选择';
const actionList = r => Array.isArray(r?.allowed_actions) ? r.allowed_actions : Object.keys(r?.allowed_actions || {}).filter(k => r.allowed_actions[k]);
const canAct = (r, a) => actionList(r).some(v => (typeof v === 'string' ? v : v?.action || v?.id || '').replaceAll('_', '-') === a);
const uniqueKey = () => globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
const referenceLabel = (ref, ctx) => ref?.asset_id ? assetLabel(ref, ctx) : ref?.field_id ? fieldLabel(ref, ctx) : ref?.dataset_id ? datasetLabel(ref, ctx) : refText(ref);
const unitLabel = unit => typeof unit === 'object' && unit
  ? `${({count: '数量', account: '账户', score: '分'})[unit.code] || unit.currency || unit.code || showValue(unit.kind)} · ${showValue(unit.authority)}`
  : ({count: '数量', account: '账户', score: '分'})[unit] || unit || '未确认';

function groupConversations(items) {
  const now = dayjs();
  const buckets = {today: [], week: [], month: [], older: []};
  items.forEach(c => {
    const t = c.updated_at ? dayjs(c.updated_at) : null;
    if (!t || !t.isValid()) { buckets.older.push(c); return; }
    const diff = now.diff(t, 'day');
    if (t.isSame(now, 'day')) buckets.today.push(c);
    else if (diff < 7) buckets.week.push(c);
    else if (diff < 30) buckets.month.push(c);
    else buckets.older.push(c);
  });
  return [
    ['今天', buckets.today],
    ['近 7 天', buckets.week],
    ['近 30 天', buckets.month],
    ['更早', buckets.older]
  ].filter(([, list]) => list.length > 0);
}

function CalmStateBadge({state}) {
  const [label, tone] = STATES[state] || [state || '未知', 'muted'];
  return <span className={`sq-state-chip tone-${tone}`}><i/>{label}</span>;
}

export function SmartQueryPage({initialRunId = ''}) {
  const {request, wid, workspace, role, go, refresh, message} = useWorkspace();
  const guestDemo = role === 'guest';

  const [historyOpen, setHistoryOpen] = useState(() => !globalThis.matchMedia?.('(max-width: 768px)').matches);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [questionMode, setQuestionMode] = useState('CONVERSATION');
  const [executionMode, setExecutionMode] = useState('local_validation');
  const [catalog, setCatalog] = useState(null);
  const [modelConfig, setModelConfig] = useState(null);
  const [modelLoading, setModelLoading] = useState(false);
  const [modelError, setModelError] = useState('');
  const [conversations, setConversations] = useState([]);
  const [conversationId, setConversationId] = useState(null);
  const [run, setRun] = useState(null);
  const [selectedReq, setSelectedReq] = useState(null);
  const [search, setSearch] = useState('');
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [semanticCtx, setSemanticCtx] = useState({assets: [], snapshots: [], status: 'idle', errors: []});
  const [suggestedMetrics, setSuggestedMetrics] = useState([]);

  const selectionRef = useRef(0);
  const busyRef = useRef(false);
  const reqRef = useRef(request);
  const inputRef = useRef(null);
  reqRef.current = request;

  const guestHistoryOnly = guestDemo && run && !run.guest_model_run;

  const command = useCallback((path, body, version) => reqRef.current(path, 'POST', body, {
    headers: {'Idempotency-Key': uniqueKey(), ...(version !== undefined ? {'If-Match': String(version)} : {})}
  }), []);

  const loadCatalog = useCallback(async () => {
    setModelLoading(true);
    setModelError('');
    try {
      const data = unwrap(await reqRef.current('/agent/models'));
      if (!data?.models?.length) throw new Error('暂无可用模型，请刷新模型目录或联系管理员');
      setCatalog(data);
      setModelConfig(prev => data.models.some(m => (m.id || m.model) === prev?.model) ? prev : defaultModelSelection(data));
    } catch (e) {
      setModelError(e.message);
      setCatalog(null);
      setModelConfig(null);
    } finally {
      setModelLoading(false);
    }
  }, []);

  const loadConversations = useCallback(async () => {
    try {
      const data = unwrap(await reqRef.current('/agent/conversations'));
      const items = data?.conversations || data?.items || [];
      setConversations(items);
      return items;
    } catch (e) {
      setError(e.message);
      return [];
    }
  }, []);

  const storeRun = useCallback(value => {
    if (!value || !idOf(value)) return;
    setRun(value);
    localStorage.setItem(`wb.agent.run.${wid}`, idOf(value));
    setConversationId(value.conversation_id || null);
    setSelectedReq(prev => value.requirements?.some(r => ridOf(r) === prev) ? prev : ridOf(value.requirements?.[0]));
  }, [wid]);

  const loadRun = useCallback(async id => {
    if (!id || busyRef.current) return;
    const ticket = ++selectionRef.current;
    setLoading(true);
    setError('');
    try {
      const res = runOf(await reqRef.current('/agent/runs/' + encodeURIComponent(id)));
      if (ticket === selectionRef.current) storeRun(res);
    } catch (e) {
      if (ticket === selectionRef.current) setError(e.message);
    } finally {
      if (ticket === selectionRef.current) setLoading(false);
    }
  }, [storeRun]);

  useEffect(() => {
    loadCatalog();
    const ticket = selectionRef.current;
    let active = true;
    (async () => {
      const items = await loadConversations();
      if (!active || ticket !== selectionRef.current) return;
      const allRunIds = items.flatMap(c => (c.runs || []).map(r => r.run_id || r.id)).filter(Boolean);
      const last = localStorage.getItem(`wb.agent.run.${wid}`);
      const target = initialRunId || last;
      if (target && (initialRunId || allRunIds.includes(target))) loadRun(target);
    })();
    return () => { active = false; };
  }, [wid, refresh, initialRunId, loadCatalog, loadConversations, loadRun]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const assets = unwrap(await reqRef.current('/semantic/assets?type=metric'))?.items || [];
        if (active) setSuggestedMetrics(assets.map(i => i.asset_revision).filter(Boolean).slice(0, 6));
      } catch {}
    })();
    return () => { active = false; };
  }, [wid, refresh]);

  const semSig = useMemo(() => JSON.stringify([idOf(run), semanticReferenceList(run), snapshotIds(run)]), [run]);
  useEffect(() => {
    let active = true;
    const refs = semanticReferenceList(run);
    const ids = snapshotIds(run);
    setSemanticCtx({assets: [], snapshots: [], status: refs.length ? 'loading' : 'idle', errors: []});
    if (!refs.length) return () => { active = false; };
    Promise.all([
      Promise.allSettled(refs.map(ref => reqRef.current(`/semantic/assets/${encodeURIComponent(ref.asset_id)}?revision=${ref.revision}`))),
      ids.length ? reqRef.current('/semantic/catalog-snapshots').then(unwrap).then(v => v.items || []).catch(() => []) : Promise.resolve([])
    ]).then(([assetRes, snaps]) => {
      if (!active) return;
      const ctx = buildPinnedContext(run, assetRes.filter(r => r.status === 'fulfilled').map(r => unwrap(r.value)), snaps);
      setSemanticCtx({...ctx, status: 'ready', errors: assetRes.filter(r => r.status === 'rejected').map(r => r.reason?.message || '引用不可用')});
    });
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wid, refresh, semSig]);

  useEffect(() => {
    if (!run || guestHistoryOnly || loading || busy) return;
    const activeStates = new Set(['DRAFT', 'RETRIEVING', 'EVIDENCE_REVIEW', 'EXECUTING', 'VALIDATING', 'CANCEL_REQUESTED']);
    const isRunning = activeStates.has(run.state) || (run.requirements || []).some(r => activeStates.has(r.state));
    if (!isRunning) return;
    const runId = idOf(run);
    let active = true;
    const ticket = selectionRef.current;
    const timer = setInterval(async () => {
      if (!active || document.hidden || busyRef.current) return;
      try {
        const next = runOf(await reqRef.current('/agent/runs/' + encodeURIComponent(runId)));
        if (active && !busyRef.current && ticket === selectionRef.current && JSON.stringify(next) !== JSON.stringify(run)) storeRun(next);
      } catch {}
    }, 2500);
    return () => { active = false; clearInterval(timer); };
  }, [run, guestHistoryOnly, loading, busy, storeRun]);

  async function sendQuestion(text = draft) {
    const value = text.trim();
    if (!value || loading || busyRef.current || busy) return;
    if (questionMode === 'CONVERSATION' && !modelConfig) {
      message.info('当前模型服务未连接，请刷新模型目录，或切换「知识查询」模式');
      return;
    }
    selectionRef.current++;
    setBusy(true); busyRef.current = true; setError('');
    try {
      const next = runOf(await command('/agent/runs', {
        api_version: 'agent-api/1.0.0',
        conversation_id: guestHistoryOnly ? null : conversationId,
        message: {client_message_id: uniqueKey(), text: value, attachment_refs: []},
        interaction_mode: questionMode,
        execution_mode: executionMode,
        model_selection: questionMode === 'KNOWLEDGE' ? null : {...modelConfig, catalog_version: catalog?.catalog_version || catalog?.version}
      }));
      storeRun(next);
      setDraft(current => current === text ? '' : current);
      await loadConversations();
    } catch (e) {
      setError(e.message);
      message.error(e.message);
    } finally {
      setBusy(false); busyRef.current = false;
    }
  }

  async function actOnRequirement(r, action, extra = {}) {
    if (guestHistoryOnly || !run || busyRef.current || busy || loading) return;
    if (!canAct(r, action) && action !== 'feedback') return;
    const isFeedback = action === 'feedback';
    const body = requirementCommand(run, r, action, extra);
    setBusy(true); busyRef.current = true; setError('');
    try {
      const path = isFeedback ? `/agent/runs/${idOf(run)}/feedback` : `/agent/runs/${idOf(run)}/requirements/${encodeURIComponent(ridOf(r))}/${action}`;
      const next = runOf(await command(path, body, run.run_version));
      if (next?.requirements) storeRun(next);
      else storeRun(runOf(await reqRef.current('/agent/runs/' + encodeURIComponent(idOf(run)))));
      if (isFeedback) message.success('治理反馈已提交');
      await loadConversations();
    } catch (e) {
      setError(e.message);
      message.error(e.message);
    } finally {
      setBusy(false); busyRef.current = false;
    }
  }

  async function deleteConv(conv) {
    try {
      await reqRef.current('/agent/conversations/' + encodeURIComponent(conv.id), 'DELETE');
      setConversations(list => list.filter(c => c.id !== conv.id));
      if (conversationId === conv.id) newChat();
      message.success('对话已删除');
    } catch (e) { message.error(e.message); }
  }

  function newChat() {
    if (busyRef.current) return;
    selectionRef.current++;
    setLoading(false);
    if (initialRunId) go('agent');
    setRun(null);
    setConversationId(null);
    setSelectedReq(null);
    setError('');
    localStorage.removeItem(`wb.agent.run.${wid}`);
    setTimeout(() => inputRef.current?.focus(), 40);
  }

  const reqs = run?.requirements || [];
  const focused = reqs.find(r => ridOf(r) === selectedReq) || reqs[0];
  const bundle = focused?.bundle || focused?.retrieval_bundle;
  const question = run?.message?.text || run?.original_text || run?.question || run?.text;
  const deployment = run?.pinned_deployment || run?.deployment || {};
  const filteredConvs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return conversations.filter(c => !q || (c.title || '').toLowerCase().includes(q));
  }, [conversations, search]);
  const groupedConvs = useMemo(() => groupConversations(filteredConvs), [filteredConvs]);

  const canSend = Boolean(draft.trim()) && !busy && !loading && (questionMode === 'KNOWLEDGE' || !!modelConfig);

  return (
    <div className={`sq-studio ${historyOpen ? '' : 'rail-collapsed'}`}>
      {/* 左侧历史会话栏 — 柔和浅底 + 无视觉争抢的轻量操作 */}
      {historyOpen && (
        <aside className="sq-rail" aria-label="历史对话">
          <div className="sq-rail-head">
            <span className="sq-rail-title">对话记录 <em>{conversations.length}</em></span>
            <Tooltip title="新建对话">
              <button type="button" className="sq-rail-new-btn" onClick={newChat} disabled={busy}>
                <MessageSquarePlus size={14}/>
                <span>新对话</span>
              </button>
            </Tooltip>
          </div>

          <div className="sq-rail-search">
            <Search size={13} className="sq-rail-search-icon"/>
            <input
              type="text"
              placeholder="筛选历史会话…"
              value={search}
              onChange={e => setSearch(e.target.value)}
            />
            {search && <button type="button" className="sq-rail-clear" onClick={() => setSearch('')}>×</button>}
          </div>

          <div className="sq-rail-list">
            {groupedConvs.length ? groupedConvs.map(([groupLabel, list]) => (
              <div key={groupLabel} className="sq-rail-group">
                <div className="sq-rail-group-label">{groupLabel}</div>
                {list.map(c => {
                  const runs = c.runs || [];
                  const latest = c.last_run_id || idOf(runs[runs.length - 1]) || c.run_id;
                  const active = conversationId === c.id;
                  return (
                    <div
                      key={c.id}
                      role="button"
                      tabIndex={0}
                      className={`sq-rail-item ${active ? 'active' : ''}`}
                      onClick={() => latest && (initialRunId ? go('agent/' + latest) : loadRun(latest))}
                      onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.click(); }}
                    >
                      <div className="sq-rail-item-body">
                        <div className="sq-rail-item-title" title={c.title}>{c.title || '未命名对话'}</div>
                        <div className="sq-rail-item-meta">
                          <span>{fromNow(c.updated_at)}</span>
                          {runs.length > 1 && <span>· {runs.length} 轮</span>}
                        </div>
                      </div>
                      <Popconfirm
                        disabled={busy || loading}
                        title="确认删除此对话？"
                        okText="删除"
                        cancelText="取消"
                        onConfirm={e => { e?.stopPropagation(); deleteConv(c); }}
                        onCancel={e => e?.stopPropagation()}
                      >
                        <button
                          type="button"
                          className="sq-rail-item-del"
                          aria-label="删除对话"
                          disabled={busy || loading}
                          onKeyDown={e => e.stopPropagation()}
                          onClick={e => e.stopPropagation()}
                        >
                          <Trash2 size={13}/>
                        </button>
                      </Popconfirm>
                    </div>
                  );
                })}
              </div>
            )) : (
              <div className="sq-rail-empty">
                {search ? '没有匹配的对话' : '暂无历史对话'}
              </div>
            )}
          </div>

          <div className="sq-rail-foot">
            <span className="sq-rail-foot-dot"/>
            <span className="sq-rail-foot-text" title={workspace?.name}>
              {guestDemo ? '访客隔离电商副本' : (workspace?.name || '当前工作空间')}
            </span>
          </div>
        </aside>
      )}

      {/* 右侧主对话画布 */}
      <section className="sq-canvas">
        <header className="sq-topbar">
          <div className="sq-topbar-l">
            <Tooltip title={historyOpen ? '收起历史会话' : '展开历史会话'}>
              <button type="button" aria-label={historyOpen ? '收起历史会话' : '展开历史会话'} className="sq-ghost-btn icon-only" onClick={() => setHistoryOpen(v => !v)}>
                <PanelLeft size={16}/>
              </button>
            </Tooltip>
            {!historyOpen && (
              <button type="button" className="sq-ghost-btn" onClick={newChat}>
                <MessageSquarePlus size={14}/> 新对话
              </button>
            )}
            <div className="sq-topbar-heading">
              <strong>{run ? (conversations.find(c => c.id === conversationId)?.title || '智能问数') : '智能问数'}</strong>
              <span className="sq-topbar-env">{guestDemo ? '访客隔离空间' : '语义验证'}</span>
            </div>
            {run && <CalmStateBadge state={run.state}/>}
          </div>

          <div className="sq-topbar-r">
            <button type="button" className="sq-ghost-btn" onClick={() => go('semantic')}>
              <BookOpen size={14}/> 语义资产
            </button>
            {run && !guestDemo && ['admin', 'developer'].includes(role) && (
              <button type="button" className="sq-ghost-btn" onClick={() => go('evaluation/' + (run.evaluation?.source_run_id || idOf(run)))}>
                <Activity size={14}/> 评测标注
              </button>
            )}
            <Tooltip title="刷新状态与模型">
              <button type="button" className="sq-ghost-btn icon-only" onClick={() => { loadCatalog(); loadConversations(); if (idOf(run)) loadRun(idOf(run)); }}>
                <RefreshCw size={14} className={loading ? 'sq-spin' : ''}/>
              </button>
            </Tooltip>
            <button type="button" className={`sq-ghost-btn ${inspectorOpen ? 'active' : ''}`} onClick={() => setInspectorOpen(v => !v)}>
              <PanelRight size={14}/> 范围与来源
            </button>
          </div>
        </header>

        {/* 对话流区域 */}
        <div className="sq-scroll" role="log" aria-label="问数对话">
          <div className="sq-inner">
            {error && (
              <Alert type="error" showIcon closable message={error} onClose={() => setError('')} style={{marginBottom: 18, borderRadius: 10}}/>
            )}

            {loading && (
              <div className="sq-loading-state">
                <Spin size="small"/>
                <span>正在读取问数上下文…</span>
              </div>
            )}

            {!loading && !run && (
              <div className="sq-hero">
                <div className="sq-hero-mark"><Sparkles size={20}/></div>
                <h1>有什么数据想查？</h1>
                <p>用自然语言描述指标、统计周期与分组维度。每次查询都会先核对权威语义口径与只读安全边界，再受控执行。</p>

                {suggestedMetrics.length > 0 && (
                  <div className="sq-prompt-grid">
                    {suggestedMetrics.slice(0, 4).map(m => (
                      <button
                        key={`${m.asset_id}@${m.revision}`}
                        type="button"
                        className="sq-prompt-card"
                        onClick={() => {
                          setDraft(`查询「${m.name}」，请先确认统计时间范围和计算口径。`);
                          inputRef.current?.focus();
                        }}
                      >
                        <div className="sq-prompt-card-title">{m.name}</div>
                        <div className="sq-prompt-card-desc">{m.definition?.slice(0, 56) || '点击填入提问模板，自动匹配语义口径'}</div>
                      </button>
                    ))}
                  </div>
                )}

                {conversations.length > 0 && (
                  <button
                    type="button"
                    className="sq-recent-link"
                    onClick={() => { const latest = conversations[0]?.last_run_id || idOf(conversations[0]?.runs?.at(-1)); if (latest) loadRun(latest); }}
                  >
                    <History size={13}/>
                    <span>继续上次对话：{conversations[0]?.title?.slice(0, 34)}</span>
                    <ChevronRight size={13}/>
                  </button>
                )}
              </div>
            )}

            {!loading && run && (
              <div className="sq-conversation">
                {/* 用户消息：右侧克制灰蓝气泡 */}
                {question && (
                  <div className="sq-turn-user">
                    <div className="sq-user-bubble-v2">{question}</div>
                    <div className="sq-turn-meta">
                      {run.model_selection?.model && <span>{run.model_selection.model}</span>}
                      <span>{fmtTime(run.created_at || run.updated_at)}</span>
                    </div>
                  </div>
                )}

                {/* 助手回应区 */}
                <div className="sq-turn-assistant">
                  <div className="sq-ai-avatar" aria-hidden="true"><Sparkles size={14}/></div>
                  <div className="sq-ai-body">
                    {!reqs.length && (
                      <div className={`sq-inline-note ${run.error ? 'err' : ''}`}>
                        {run.error?.message || run.message_text || STATES[run.state]?.[0] || run.state}
                      </div>
                    )}

                    {run.knowledge_citations?.length > 0 && <KnowledgeCitations items={run.knowledge_citations}/>}

                    {reqs.map(r => (
                      <RequirementBlock
                        key={ridOf(r)}
                        r={r}
                        run={run}
                        selected={selectedReq === ridOf(r)}
                        onSelect={() => setSelectedReq(ridOf(r))}
                        context={semanticCtx}
                        busy={busy}
                        readOnly={guestHistoryOnly}
                        onAction={actOnRequirement}
                        onInspect={() => { setSelectedReq(ridOf(r)); setInspectorOpen(true); }}
                      />
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* 底部悬浮输入框 — 柔和、克制、无刺眼红黄撞色 */}
        <div className="sq-dock">
          <div className="sq-dock-inner">
            {guestHistoryOnly && (
              <div className="sq-dock-caption">
                <span>当前浏览的是只读历史记录，发送新问题时将自动开启全新对话</span>
                <button type="button" onClick={newChat}>立即新建对话</button>
              </div>
            )}

            <div className="sq-composer-v2">
              <Input.TextArea
                aria-label="输入问题"
                ref={inputRef}
                variant="borderless"
                autoSize={{minRows: 1, maxRows: 5}}
                placeholder={guestHistoryOnly ? '输入新的取数问题，回车自动开启新对话…' : '输入指标、时间范围、分组维度或筛选条件…'}
                value={draft}
                onChange={e => setDraft(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    sendQuestion();
                  }
                }}
              />

              <div className="sq-composer-bar">
                <div className="sq-composer-bar-l">
                  <div className="sq-mode-switch" role="tablist" aria-label="提问方式">
                    <button type="button" role="tab" aria-selected={questionMode === 'CONVERSATION'} className={questionMode === 'CONVERSATION' ? 'active' : ''} onClick={() => setQuestionMode('CONVERSATION')}>
                      数据查询
                    </button>
                    <button type="button" role="tab" aria-selected={questionMode === 'KNOWLEDGE'} className={questionMode === 'KNOWLEDGE' ? 'active' : ''} onClick={() => setQuestionMode('KNOWLEDGE')}>
                      知识查询
                    </button>
                  </div>

                  <Select
                    size="small"
                    variant="borderless"
                    className="sq-scope-select"
                    value={executionMode}
                    onChange={setExecutionMode}
                    popupMatchSelectWidth={false}
                    options={[
                      {value: 'local_validation', label: guestDemo ? '访客隔离副本' : '本地技术验证'},
                      {value: 'production', label: '正式生产（未开放）', disabled: true}
                    ]}
                  />
                </div>

                <div className="sq-composer-bar-r">
                  {questionMode === 'CONVERSATION' && (
                    <ModelPicker
                      subtle
                      value={modelConfig}
                      onChange={setModelConfig}
                      catalog={catalog}
                      loading={modelLoading}
                      error={modelError}
                      onRefresh={loadCatalog}
                    />
                  )}
                  <Tooltip title={!draft.trim() ? '请先输入问题' : (questionMode === 'CONVERSATION' && !modelConfig) ? '模型服务未连接，可切换知识查询或点击左侧重试' : '发送 (Enter)'}>
                    <button
                      type="button"
                      className={`sq-send-circle ${canSend ? 'ready' : ''}`}
                      disabled={!canSend}
                      onClick={() => sendQuestion()}
                      aria-label="发送问题"
                    >
                      {busy ? <RefreshCw size={15} className="sq-spin"/> : <ArrowUp size={16} strokeWidth={2.4}/>}
                    </button>
                  </Tooltip>
                </div>
              </div>
            </div>

            <div className="sq-dock-hint">
              <span><ShieldCheck size={12}/> 受控只读查询 · 口径确认后执行</span>
              <span>Enter 发送 · Shift + Enter 换行</span>
            </div>
          </div>
        </div>
      </section>

      {/* 右侧范围与来源抽屉 */}
      <Drawer
        title="本次范围与语义溯源"
        open={inspectorOpen}
        onClose={() => setInspectorOpen(false)}
        width={430}
      >
        {!run ? (
          <EmptyState compact icon={ShieldCheck} title="尚未选择运行" description="发送问题或从左侧打开历史对话后，可在此核验固定语义修订、检索候选与依赖闭包。"/>
        ) : (
          <Space direction="vertical" style={{width: '100%'}} size={16}>
            <KeyValue
              columns={2}
              items={[
                ['运行编号', <Mono key="id" max={165}>{idOf(run)}</Mono>],
                ['执行范围', run.execution_mode === 'production' ? '正式生产' : '本地技术验证'],
                ['执行模型', run.model_selection?.model || '—'],
                ['发布快照', <Mono key="r" max={165}>{refText(deployment.release_ref || run.release_ref)}</Mono>]
              ]}
            />

            {reqs.length > 1 && (
              <div>
                <div style={{fontSize: 12, fontWeight: 600, color: 'var(--text-muted)', marginBottom: 6}}>拆解需求项（{reqs.length}）</div>
                <Space direction="vertical" style={{width: '100%'}} size={6}>
                  {reqs.map((r, i) => (
                    <Button key={ridOf(r)} block type={ridOf(r) === selectedReq ? 'primary' : 'default'} ghost={ridOf(r) === selectedReq} onClick={() => setSelectedReq(ridOf(r))} style={{textAlign: 'left', height: 'auto', padding: '6px 10px'}}>
                      <div style={{whiteSpace: 'normal', fontSize: 12.5}}>{i + 1}. {r.title || r.intent_frame?.question || '需求项'}</div>
                    </Button>
                  ))}
                </Space>
              </div>
            )}

            {bundle && (
              <Collapse
                defaultActiveKey={['pinned', 'candidates']}
                size="small"
                items={[
                  {
                    key: 'pinned',
                    label: '固定语义路径',
                    children: (
                      <KeyValue
                        columns={1}
                        items={[
                          ['业务指标', focused?.metadata_candidate?.name || referenceLabel(bundle.selected_metric_ref, semanticCtx)],
                          ['物理映射', focused?.metadata_candidate?.physical_source || referenceLabel(bundle.selected_binding_ref, semanticCtx)],
                          ['下一步路由', ROUTE_LABELS[focused?.effective_next_action || bundle.next_action] || bundle.next_action || '—']
                        ]}
                      />
                    )
                  },
                  {
                    key: 'candidates',
                    label: `检索候选与命中依据（${bundle.candidates?.length || 0}）`,
                    children: (
                      <Space direction="vertical" style={{width: '100%'}} size={8}>
                        {(bundle.candidates || []).slice(0, 12).map((c, i) => (
                          <div key={i} style={{padding: '8px 10px', borderRadius: 8, background: 'var(--surface-subtle)', border: '1px solid var(--border)', fontSize: 12}}>
                            <div style={{display: 'flex', justifyContent: 'space-between', gap: 6}}>
                              <strong>{referenceLabel(c.target_ref, semanticCtx)}</strong>
                              <Tag bordered={false} style={{marginInlineEnd: 0, fontSize: 11}}>{ROLE_LABELS[c.role] || c.role} #{c.fused_rank}</Tag>
                            </div>
                            {c.match_reasons?.length > 0 && <div style={{color: 'var(--text-muted)', marginTop: 4}}>{c.match_reasons.join('；')}</div>}
                            {c.conflict_reasons?.length > 0 && <div style={{color: 'var(--danger)', marginTop: 4}}>{c.conflict_reasons.join('；')}</div>}
                          </div>
                        ))}
                      </Space>
                    )
                  },
                  {
                    key: 'closure',
                    label: `完整依赖引用（${bundle.closure_refs?.length || 0}）`,
                    children: (
                      <Space wrap size={[4, 4]}>
                        {(bundle.closure_refs || []).map((c, i) => <Tag key={i} bordered={false}>{c.kind} · {refText(c.target_ref)}</Tag>)}
                      </Space>
                    )
                  }
                ]}
              />
            )}
          </Space>
        )}
      </Drawer>
    </div>
  );
}

/* ==================== 助手结构化响应块（5 节点可点击切换，默认定位当前节点） ==================== */
export function RequirementBlock({r, run, selected, onSelect, context, busy, readOnly, onAction, onInspect}) {
  const [answer, setAnswer] = useState('');
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [feedback, setFeedback] = useState('');
  const [fbOpen, setFbOpen] = useState(false);

  const bundle = r.bundle || r.retrieval_bundle;
  const clarification = Array.isArray(r.clarifications) ? r.clarifications[0] : (r.clarification || r.clarifications);
  const options = clarification?.options || r.clarification_options || [];
  const preview = r.preview || r.sql_preview;
  const sql = preview?.sql || preview?.sql_text;
  const notice = (r.state === 'DRAFT' && (r.model_progress?.label || '正在识别问题…')) || r.message || r.reason || r.error?.message || r.blocked_reason;
  const dateAnswer = timeRangeAnswer(start, end);
  const intent = r.intent_frame || r.intent;
  const semView = requirementSemanticView(r, context);
  const [, tone, rawStepIdx] = STATES[r.state] || ['', 'muted', 0];
  const isDelivered = r.state === 'DELIVERED';
  const currentStep = Math.min(rawStepIdx, PIPELINE_STEPS.length - 1);

  const [viewStep, setViewStep] = useState(currentStep);
  useEffect(() => { setViewStep(currentStep); }, [currentStep, r.state]);

  const actionDefs = [
    ['retry-retrieval', '重新查找数据', false],
    ['confirm-intent', '确认需求目标', true],
    ['confirm-metric', '确认此计算口径', true],
    ['preview', '生成查询预览', false],
    ['gate', '执行前安全检查', false],
    ['authorize', '批准本次查询', true],
    ['execute', '执行已授权查询', true]
  ].filter(([a]) => canAct(r, a));

  const hasData = [
    Boolean(intent || clarification || canAct(r, 'time-periods') || r.data_availability),
    Boolean(r.metric_card || bundle || r.knowledge_citations?.length),
    Boolean(sql),
    Boolean(r.gate || r.authorization),
    Boolean(r.result)
  ];

  function renderEmptyStage(stepTitle, desc) {
    return (
      <div className="sq-stage-empty">
        <div className="sq-stage-empty-title">尚未到达「{stepTitle}」</div>
        <p>{desc}</p>
        {viewStep !== currentStep && (
          <Button size="small" type="primary" ghost onClick={() => setViewStep(currentStep)}>
            返回当前节点：{PIPELINE_STEPS[currentStep]}
          </Button>
        )}
      </div>
    );
  }

  return (
    <div className={`sq-response-block ${selected ? 'focused' : ''}`} onClick={onSelect}>
      {/* 标题与状态行 */}
      <div className="sq-resp-head">
        <div className="sq-resp-title-wrap">
          <h3>{r.title || r.question || r.intent_frame?.question || '取数分析'}</h3>
          <CalmStateBadge state={r.state}/>
        </div>
        <button type="button" className="sq-subtle-link" onClick={e => { e.stopPropagation(); onInspect(); }}>
          <FileSearch size={13}/> 溯源详情
        </button>
      </div>

      {/* 5 步可点击节点导航栏（默认高亮并展示当前节点） */}
      <div className="sq-stepper" role="tablist" aria-label="取数阶段节点">
        {PIPELINE_STEPS.map((label, idx) => {
          const done = isDelivered || idx < currentStep || (idx !== currentStep && hasData[idx]);
          const isCurrent = idx === currentStep;
          const isViewing = idx === viewStep;
          return (
            <React.Fragment key={label}>
              {idx > 0 && <span className={`sq-step-line ${idx <= currentStep ? 'done' : ''}`}/>}
              <button
                type="button"
                role="tab"
                aria-selected={isViewing}
                className={`sq-step-btn ${done ? 'done' : ''} ${isCurrent ? `current tone-${tone}` : ''} ${isViewing ? 'viewing' : ''}`}
                onClick={e => { e.stopPropagation(); setViewStep(idx); }}
              >
                <i className="sq-step-num">{done && !isCurrent ? <Check size={10} strokeWidth={3}/> : idx + 1}</i>
                <span>{label}</span>
                {isCurrent && <em className="sq-step-curr-dot" title="当前所在节点"/>}
              </button>
            </React.Fragment>
          );
        })}
      </div>

      {/* 当前查看节点的专属面板 */}
      <div className="sq-stage-panel" role="tabpanel">
        {viewStep === currentStep && notice && (
          <div className={`sq-inline-note ${tone === 'err' ? 'err' : tone === 'warn' ? 'warn' : ''}`}>
            {typeof notice === 'object' ? (notice.message || printable(notice)) : notice}
          </div>
        )}

        {/* 节点 0：理解意图 */}
        {viewStep === 0 && (r.state !== 'DRAFT' || hasData[0]) && (
          hasData[0] ? (
            <div className="sq-stage-body">
              {!readOnly && canAct(r, 'time-periods') && (
                <TimePeriodBox
                  periods={r.intent_frame?.time_periods || r.suggested_time_periods || []}
                  comparison={r.intent_frame?.analysis?.kind === 'PERIOD_COMPARISON' || (r.suggested_time_periods?.length || 0) > 1}
                  confirmed={r.intent_frame?.time_periods_confirmed === true}
                  busy={busy}
                  onConfirm={periods => onAction(r, 'time-periods', {periods})}
                />
              )}

              {!readOnly && canAct(r, 'clarifications') && clarification && !['time', 'time_periods'].includes(clarification.slot) && (
                <div className="sq-interactive-card">
                  <div className="sq-interactive-head">{clarification.question || clarification.message || '请补充以下业务口径'}</div>
                  {options.length > 0 && (
                    <div className="sq-options-list">
                      {options.map((opt, idx) => {
                        const c = clarificationChoice(opt);
                        return (
                          <button
                            key={idx}
                            type="button"
                            className="sq-option-item"
                            disabled={readOnly || busy || !canAct(r, 'clarifications') || c.value === undefined || c.value === null}
                            onClick={e => { e.stopPropagation(); onAction(r, 'clarifications', {clarification_id: clarification.clarification_id || clarification.id, answer: c.value}); }}
                          >
                            <div>
                              <strong>{printable(c.label)}</strong>
                              {c.description && <span>{c.description}</span>}
                            </div>
                            <ChevronRight size={15}/>
                          </button>
                        );
                      })}
                    </div>
                  )}
                  {!readOnly && canAct(r, 'clarifications') && (
                    clarification.slot === 'time' ? (
                      <Space wrap style={{marginTop: 10}}>
                        <Input size="small" type="date" value={start} onChange={e => setStart(e.target.value)} style={{width: 150}}/>
                        <span style={{fontSize: 12.5, color: 'var(--text-muted)'}}>至（不含）</span>
                        <Input size="small" type="date" value={end} onChange={e => setEnd(e.target.value)} style={{width: 150}}/>
                        <Button size="small" type="primary" disabled={busy || !dateAnswer} onClick={() => onAction(r, 'clarifications', {clarification_id: clarification.clarification_id || clarification.id, answer: dateAnswer})}>
                          确认时间
                        </Button>
                      </Space>
                    ) : (
                      <div className="sq-clarify-input">
                        <Input
                          placeholder="输入具体口径、时间范围或筛选说明…"
                          value={answer}
                          onChange={e => setAnswer(e.target.value)}
                          onPressEnter={() => answer.trim() && onAction(r, 'clarifications', {clarification_id: clarification.clarification_id || clarification.id, answer: answer.trim()})}
                        />
                        <Button type="primary" disabled={busy || !answer.trim()} onClick={() => onAction(r, 'clarifications', {clarification_id: clarification.clarification_id || clarification.id, answer: answer.trim()})}>
                          提交
                        </Button>
                      </div>
                    )
                  )}
                </div>
              )}

              {intent && (
                <div className="sq-kv-grid">
                  <div><span>关注指标</span><strong>{intent.metric_terms?.length ? intent.metric_terms.join('、') : '待确认'}</strong></div>
                  <div><span>统计范围</span><strong>{(intent.time_periods || r.suggested_time_periods)?.length ? periodsText(intent.time_periods || r.suggested_time_periods) : (intent.start && intent.end_exclusive ? `${intent.start} 至 ${intent.end_exclusive}` : '待补充')}</strong></div>
                  <div><span>时间事件</span><strong>{intent.requested_time_event || intent.time_event || '指标默认事件'}</strong></div>
                  <div><span>分组维度</span><strong>{intent.dimension_terms?.length ? intent.dimension_terms.join('、') : '汇总（不分组）'}</strong></div>
                  {intent.filters?.length > 0 && (
                    <div><span>筛选条件</span><strong>{intent.filters.map(f => `${f.field} ${f.operator} ${printable(f.value)}`).join('；')}</strong></div>
                  )}
                  {intent.negative_terms?.length > 0 && (
                    <div><span>排除条件</span><strong>{intent.negative_terms.join('；')}</strong></div>
                  )}
                </div>
              )}

              {r.data_availability && (
                <div className="sq-stage-sub">
                  <div className="sq-stage-sub-title">数据可用性核对</div>
                  <div style={{fontSize: 13, color: 'var(--text-secondary)'}}>
                    {r.data_availability.label || '已检查目录结构'}
                    {r.data_availability.checked_table_count !== undefined && ` · 已检查 ${r.data_availability.checked_table_count} 张表、${r.data_availability.checked_field_count || 0} 个字段`}
                  </div>
                </div>
              )}
            </div>
          ) : renderEmptyStage('理解意图', '尚未解析出结构化业务意图。')
        )}

        {/* 节点 1：语义口径 */}
        {viewStep === 1 && (
          hasData[1] ? (
            <div className="sq-stage-body">
              {r.metric_card && (
                <div className="sq-stage-card">
                  <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 6}}>
                    <strong style={{fontSize: 14}}>{r.metric_card.name || semView.metric.label}</strong>
                    <span className={`sq-state-chip tone-${r.metric_confirmation ? 'ok' : 'warn'}`}><i/>{r.metric_confirmation ? '口径已确认' : '待确认口径'}</span>
                  </div>
                  {r.metric_card.definition && <p style={{margin: '0 0 12px', fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.6}}>{r.metric_card.definition}</p>}
                  <div className="sq-kv-grid">
                    <div><span>计算表达式</span><strong>{typeof r.metric_card.logical_expression === 'object' ? expressionLabel(r.metric_card.logical_expression, context) : (r.metric_card.logical_expression || '参见指标定义')}</strong></div>
                    <div><span>统计时间</span><strong>{r.metric_card.time_periods?.length ? periodsText(r.metric_card.time_periods) : `${r.metric_card.start || '未确认'} 至 ${r.metric_card.end_exclusive || '未确认'}`}</strong></div>
                    <div><span>计量单位</span><strong>{unitLabel(r.metric_card.unit)}</strong></div>
                    <div><span>审批性质</span><strong>{r.metric_card.business_approved ? '已业务审批' : '本地技术验证'}</strong></div>
                  </div>
                </div>
              )}

              {bundle && (bundle.selected_metric_ref || r.metadata_candidate) && (
                <div className="sq-stage-sub">
                  <div className="sq-stage-sub-title">语义映射路径</div>
                  <div className="sq-path-strip">
                    <span><b>指标</b> {r.metadata_candidate?.name || semView.metric.label}</span>
                    <ChevronRight size={13}/>
                    <span><b>物理映射</b> {r.metadata_candidate?.physical_source || semView.binding.label}</span>
                    {semView.snapshotIds.length > 0 && (
                      <>
                        <ChevronRight size={13}/>
                        <span><b>目录快照</b> {semView.snapshotIds[0].slice(0, 18)}</span>
                      </>
                    )}
                  </div>
                </div>
              )}

              {bundle?.coverage?.length > 0 && (
                <MinimalSection
                  title="语义核验覆盖明细"
                  badge={`${bundle.coverage.filter(c => c.status === 'COMPLETE').length}/${bundle.coverage.length}`}
                  defaultOpen={!r.metric_card}
                >
                  <div className="sq-cov-list">
                    {bundle.coverage.map((c, i) => (
                      <div key={i} className="sq-cov-row">
                        <span className={`sq-cov-dot ${c.status === 'COMPLETE' ? 'ok' : 'warn'}`}/>
                        <strong>{COVERAGE_LABELS[c.slot] || c.slot}</strong>
                        <span className="sq-cov-reason">{c.reason || ({COMPLETE: '完整', MISSING: '缺失', CONFLICT: '冲突', UNKNOWN: '未知'})[c.status]}</span>
                      </div>
                    ))}
                  </div>
                </MinimalSection>
              )}

              {r.knowledge_citations?.length > 0 && <KnowledgeCitations items={r.knowledge_citations}/>}
            </div>
          ) : renderEmptyStage('语义口径', '完成意图澄清与目标确认后，系统将自动检索并绑定权威指标口径与物理映射。')
        )}

        {/* 节点 2：SQL 预览 */}
        {viewStep === 2 && (
          sql ? (
            <div className="sq-stage-body">
              <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8}}>
                <Space size={8}>
                  <Code2 size={14} style={{color: 'var(--primary)'}}/>
                  <strong style={{fontSize: 13.5}}>受控 SQL 查询预览</strong>
                  <span className="sq-section-badge">{r.result ? '已执行此版本' : '尚未执行'}</span>
                </Space>
                <button type="button" className="sq-subtle-link" onClick={() => navigator.clipboard?.writeText(sql)}>
                  <Copy size={12}/> 复制 SQL
                </button>
              </div>
              <CodeBlock language="sql" maxHeight={280} copy={false}>{sql}</CodeBlock>
              {(preview?.parameters || preview?.params) && (
                <MinimalSection title="查询参数" defaultOpen>
                  <CodeBlock language="json" maxHeight={160}>{JSON.stringify(preview.parameters || preview.params, null, 2)}</CodeBlock>
                </MinimalSection>
              )}
            </div>
          ) : renderEmptyStage('SQL 预览', '确认计算口径后，系统将基于权威物理映射编译出受控只读 SQL。')
        )}

        {/* 节点 3：安全检查 */}
        {viewStep === 3 && (
          hasData[3] ? (
            <div className="sq-stage-body">
              {r.gate && (
                <div className="sq-kv-grid">
                  <div><span>检查结论</span><strong>{r.gate.status === 'PASS' ? '通过真实来源检查' : r.gate.status}</strong></div>
                  <div><span>连接权限</span><strong>{r.gate.checks?.read_only ? '只读数据源账号' : '未确认'}</strong></div>
                  <div><span>核验来源</span><strong>{r.gate.checks?.verified_sources?.map(s => s.physical_object).join('、') || '—'}</strong></div>
                  <div><span>数据覆盖</span><strong>{r.gate.checks?.data_coverage ? `${r.gate.checks.data_coverage.start} 至 ${r.gate.checks.data_coverage.end}` : '—'}</strong></div>
                </div>
              )}
              {r.gate?.checks?.warnings?.length > 0 && (
                <div className="sq-inline-note warn" style={{marginTop: 10}}>
                  {r.gate.checks.warnings.map(w => w.message).join('；')}
                </div>
              )}
              {r.authorization && (
                <div className="sq-stage-sub">
                  <div className="sq-stage-sub-title">单次执行授权</div>
                  <div style={{fontSize: 13, color: 'var(--text-secondary)'}}>
                    状态：<strong>{({AVAILABLE: '可用', CONSUMED: '已使用', REVOKED: '已撤销'})[r.authorization.state] || r.authorization.status || '已记录'}</strong>
                    {r.authorization.expires_at && ` · 有效至 ${fmtTime(r.authorization.expires_at)}`}
                  </div>
                </div>
              )}
            </div>
          ) : renderEmptyStage('安全检查', '生成 SQL 预览后，系统将核验只读账号、数据源指纹、数据覆盖范围与单次执行授权。')
        )}

        {/* 节点 4：结果交付 */}
        {viewStep === 4 && (
          r.result ? (
            <div className="sq-stage-body">
              <QueryResultBlock result={r.result}/>
              {!readOnly && !run.guest_model_run && (
                <div style={{marginTop: 10}}>
                  <button type="button" className="sq-subtle-link" onClick={() => setFbOpen(v => !v)}>
                    <ThumbsDown size={12}/> {fbOpen ? '收起反馈' : '反馈口径或结果问题'}
                  </button>
                  {fbOpen && (
                    <div style={{marginTop: 8, display: 'flex', flexDirection: 'column', gap: 8}}>
                      <Input.TextArea rows={2} placeholder="描述不符合预期的口径、字段或数值…" value={feedback} onChange={e => setFeedback(e.target.value)}/>
                      <div>
                        <Button size="small" type="primary" disabled={busy || !feedback.trim()} onClick={() => { onAction(r, 'feedback', {category: 'SEMANTIC_RESULT', minimal_context: feedback, bundle_id: bundle?.bundle_id}); setFeedback(''); setFbOpen(false); }}>
                          提交治理反馈
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : renderEmptyStage('结果交付', '通过安全检查并批准本次查询后，执行结果、校验回执与 CSV 导出将呈现于此。')
        )}
      </div>

      {/* 底部动作区：查看非当前节点且当前节点有待操作时，提示快速跳回 */}
      {!readOnly && (actionDefs.length > 0 || canAct(r, 'cancel')) && (
        <div className="sq-resp-actions">
          {viewStep !== currentStep && (
            <button type="button" className="sq-subtle-link" onClick={() => setViewStep(currentStep)}>
              当前在「{PIPELINE_STEPS[currentStep]}」→
            </button>
          )}
          {actionDefs.map(([action, label, primary]) => (
            <Button key={action} size="small" type={primary ? 'primary' : 'default'} loading={busy} onClick={() => onAction(r, action)}>
              {label}
            </Button>
          ))}
          {canAct(r, 'cancel') && (
            <Button size="small" type="text" danger loading={busy} onClick={() => onAction(r, 'cancel', {reason: '用户取消本次需求'})}>取消该项</Button>
          )}
        </div>
      )}
    </div>
  );
}

function MinimalSection({title, badge, extra, defaultOpen = false, children}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className={`sq-section ${open ? 'open' : ''}`}>
      <div className="sq-section-head" role="button" tabIndex={0} onClick={() => setOpen(v => !v)} onKeyDown={e => { if (e.key === 'Enter') setOpen(v => !v); }}>
        <div className="sq-section-head-l">
          {open ? <ChevronDown size={14}/> : <ChevronRight size={14}/>}
          <span>{title}</span>
          {badge && <em className="sq-section-badge">{badge}</em>}
        </div>
        {extra && <div onClick={e => e.stopPropagation()}>{extra}</div>}
      </div>
      {open && <div className="sq-section-body">{children}</div>}
    </div>
  );
}

function TimePeriodBox({periods, comparison, confirmed, busy, onConfirm}) {
  const sig = JSON.stringify(periods);
  const [drafts, setDrafts] = useState(() => periods.length ? periodDrafts(periods) : Array.from({length: comparison ? 2 : 1}, () => ({label: '', start: '', end: ''})));
  useEffect(() => {
    setDrafts(periods.length ? periodDrafts(periods) : Array.from({length: comparison ? 2 : 1}, () => ({label: '', start: '', end: ''})));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig, comparison]);
  const ans = periodAnswer(drafts, comparison);
  const dirty = JSON.stringify(ans) !== sig;

  return (
    <div className="sq-interactive-card">
      <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10}}>
        <span className="sq-interactive-head" style={{marginBottom: 0}}>{comparison ? '确认对比时间段' : '确认统计时间范围'}</span>
        <span className={`sq-state-chip tone-${confirmed && !dirty ? 'ok' : 'warn'}`}><i/>{confirmed && !dirty ? '已确认' : '待核对'}</span>
      </div>
      <Space direction="vertical" style={{width: '100%'}} size={8}>
        {drafts.map((p, idx) => (
          <Space key={idx} wrap>
            <span style={{fontSize: 12.5, color: 'var(--text-muted)', minWidth: 54}}>{comparison ? (idx === 0 ? '基期' : `对比期 ${idx}`) : `区间 ${idx + 1}`}</span>
            <Input size="small" type="date" value={p.start || ''} onChange={e => setDrafts(d => d.map((x, i) => i === idx ? {...x, start: e.target.value} : x))} style={{width: 146}}/>
            <span style={{color: 'var(--text-muted)'}}>—</span>
            <Input size="small" type="date" value={p.end || ''} onChange={e => setDrafts(d => d.map((x, i) => i === idx ? {...x, end: e.target.value} : x))} style={{width: 146}}/>
            {drafts.length > (comparison ? 2 : 1) && (
              <Button size="small" type="text" danger onClick={() => setDrafts(d => d.filter((_, i) => i !== idx))}>移除</Button>
            )}
          </Space>
        ))}
        <Space style={{marginTop: 4}}>
          <Button size="small" icon={<Plus size={12}/>} disabled={busy || drafts.length >= 8} onClick={() => setDrafts(d => [...d, {label: '', start: '', end: ''}])}>添加区间</Button>
          <Button size="small" type="primary" disabled={busy || !ans || (confirmed && !dirty)} onClick={() => onConfirm(ans)}>
            {confirmed && !dirty ? '时间已确认' : '确认时间范围'}
          </Button>
        </Space>
      </Space>
    </div>
  );
}

function QueryResultBlock({result}) {
  const columns = result.columns || [];
  const rows = result.rows || [];
  const colInfo = columns.map((c, idx) => {
    const name = typeof c === 'string' ? c : c.name;
    const meta = result.column_metadata?.find(m => m.name === name);
    return {name, label: (typeof c === 'object' ? c.label : null) || meta?.label || name, idx};
  });
  const records = rows.map((row, idx) => ({key: idx, vals: Array.isArray(row) ? row : colInfo.map(c => row?.[c.name])}));
  const metricCol = colInfo.find(c => c.name === 'metric_value');
  const heroVal = rows.length === 1 && metricCol ? records[0].vals[metricCol.idx] : undefined;

  function exportCsv() {
    if (!colInfo.length) return;
    const lines = [colInfo.map(c => esc(c.label)).join(','), ...records.map(r => r.vals.map(esc).join(','))];
    const blob = new Blob(['\ufeff' + lines.join('\n')], {type: 'text/csv;charset=utf-8'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = `query_${result.query_id || 'result'}.csv`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <div className="sq-result-v2">
      <div className="sq-result-v2-head">
        <Space size={8}>
          <Table2 size={15} style={{color: 'var(--primary)'}}/>
          <strong>查询结果</strong>
          <span className="sq-section-badge">{result.row_count ?? rows.length} 行</span>
        </Space>
        <Space size={10}>
          <span style={{fontSize: 12, color: 'var(--text-muted)'}}>截止 {result.data_as_of ?? '来源未提供'}</span>
          {records.length > 0 && (
            <button type="button" className="sq-subtle-link" onClick={exportCsv}><Download size={12}/> 导出 CSV</button>
          )}
        </Space>
      </div>

      {heroVal !== undefined && (
        <div className="sq-kpi-hero">
          <span>{metricCol.label}</span>
          <strong>{printable(heroVal)}</strong>
        </div>
      )}

      {Array.isArray(result.warnings) && result.warnings.length > 0 && (
        <div className="sq-inline-note warn" style={{marginBottom: 10}}>
          {result.warnings.map(w => w.message || w.code).join('；')}
        </div>
      )}

      <Table
        size="small"
        pagination={records.length > 12 ? {pageSize: 12, size: 'small'} : false}
        scroll={{x: 'max-content'}}
        dataSource={records}
        columns={colInfo.map(c => ({
          title: c.label,
          key: c.name,
          render: (_, rec) => {
            const v = rec.vals[c.idx];
            if (v === null) return <span style={{color: 'var(--text-muted)'}}>NULL</span>;
            if (c.name === 'growth_rate' && typeof v === 'number') return `${(v * 100).toFixed(2)}%`;
            return printable(v);
          }
        }))}
      />
    </div>
  );
}

function KnowledgeCitations({items}) {
  return (
    <MinimalSection title="知识证据引用" badge={`${items.length} 条`}>
      <Space direction="vertical" style={{width: '100%'}} size={8}>
        {items.map((item, idx) => (
          <div key={item.evidence_ref?.asset_id || idx} style={{padding: '10px 12px', borderRadius: 8, background: 'var(--surface-subtle)', border: '1px solid var(--border)'}}>
            <div style={{fontSize: 13, fontWeight: 550}}>{item.title}</div>
            <p style={{margin: '4px 0', fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.6}}>{item.text}</p>
            <div style={{fontSize: 11.5, color: 'var(--text-muted)'}}>{item.source_title} · {item.location}</div>
          </div>
        ))}
      </Space>
    </MinimalSection>
  );
}
