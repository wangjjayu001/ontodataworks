import React, {useMemo, useState} from 'react';
import {
  Alert, Button, Checkbox, Drawer, Form, Input, InputNumber, Modal, Popconfirm,
  Select, Space, Switch, Table, Tabs, Tag
} from 'antd';
import {
  Activity, AlertTriangle, BarChart3, CheckCircle2, Clock, Download, KeyRound,
  Play, Plus, RefreshCw, ShieldCheck, Trash2, Workflow
} from 'lucide-react';
import {
  CodeBlock, EmptyState, ErrorBanner, Mono, NameCell, PageHeader, Panel, StatCard,
  StatusTag, cellValue, fmtNum, fmtTime, statusLabel, tableProps, useData, useWorkspace
} from '../ui.jsx';

const TASK_KINDS = {collect: '目录采集', sync: '数据同步', sql: 'SQL 加工', quality: '质量检查'};
const RULE_KINDS = {not_null: '非空校验', unique: '唯一性', range: '数值范围', enum: '枚举值', row_count: '行数阈值', reference: '引用完整性'};
const ISSUE_CATS = {quality: '数据质量', task: '任务执行', schema: '结构变化', semantic: '语义口径', feedback: '业务反馈'};

const PAGE_COPY = {
  pipelines: {
    title: '数据任务', icon: Workflow, cta: '新建数据任务',
    desc: '编排目录采集、增量数据同步与 SQL 加工任务，支持前置依赖、Cron 周期调度与只读调试。'
  },
  runs: {
    title: '运行中心', icon: Activity, cta: '新建异常工单',
    desc: '监控同批次任务执行状态、处理 UNKNOWN 对账、失败重试以及异常治理闭环。'
  },
  quality: {
    title: '质量规则', icon: ShieldCheck, cta: '新建质量规则',
    desc: '为物理表配置非空、唯一性、范围、枚举、行数和引用完整性校验，阻断异常数据流入下游。'
  },
  analyses: {
    title: '保存分析', icon: BarChart3, cta: '新建分析卡片',
    desc: '保存可复用的只读分析查询与可视化图表，每次重跑实时鉴权并支持 CSV / Excel 导出。'
  },
  policies: {
    title: '数据授权', icon: KeyRound, cta: '新建授权策略',
    desc: '配置物理表、字段白名单与行级等值过滤策略，即时生效于 SQL、数据服务与导出链路。'
  }
};

export function PipelinePage({page, sub}) {
  const {request, refresh, role, mutate, message, go} = useWorkspace();
  const writable = role !== 'viewer';
  const copy = PAGE_COPY[page];
  const Icon = copy.icon;

  const [runsTab, setRunsTab] = useState(sub === 'issues' ? 'issues' : 'executions');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [autoPoll, setAutoPoll] = useState(page === 'runs');
  const [drawer, setDrawer] = useState(null);
  const [triggerModal, setTriggerModal] = useState(null);
  const [evidenceDrawer, setEvidenceDrawer] = useState(null);
  const [analysisResult, setAnalysisResult] = useState(null);

  const {data, loading, error, reload} = useData(async () => {
    const paths = {overview: '/pipeline/overview', definitions: '/pipeline/definitions', sources: '/pipeline/sources', assets: '/assets'};
    if (page === 'runs') paths.runs = '/pipeline/runs';
    if (['runs', 'analyses', 'policies'].includes(page)) paths.items = '/pipeline/governance';
    if (role !== 'guest') paths.actors = '/pipeline/actors';
    const entries = await Promise.all(Object.entries(paths).map(async ([k, p]) => [k, await request(p).catch(() => [])]));
    return {runs: [], items: [], actors: [], ...Object.fromEntries(entries)};
  }, [request, refresh, page, role], {poll: page === 'runs' && autoPoll ? 6000 : 0});

  const defs = data?.definitions || [];
  const sources = data?.sources || [];
  const assets = data?.assets || [];
  const runs = data?.runs || [];
  const items = data?.items || [];
  const actors = data?.actors || [];
  const overview = data?.overview || {definitions: 0, runs: {}, open_issues: 0};

  const sourceMap = useMemo(() => new Map(sources.map(s => [s.id, s.name])), [sources]);
  const assetMap = useMemo(() => new Map(assets.map(a => [a.id, `${a.namespace}.${a.table_name}`])), [assets]);
  const actorMap = useMemo(() => new Map(actors.map(a => [a.id, a.display_name])), [actors]);

  const taskRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return defs
      .filter(d => page === 'quality' ? d.kind === 'quality' : ['collect', 'sync', 'sql'].includes(d.kind))
      .filter(d => !q || `${d.name} ${TASK_KINDS[d.kind] || ''}`.toLowerCase().includes(q));
  }, [defs, page, search]);

  const itemKind = page === 'runs' ? 'issue' : page === 'analyses' ? 'analysis' : page === 'policies' ? 'access_policy' : null;
  const govRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items
      .filter(i => i.kind === itemKind)
      .filter(i => !statusFilter || i.status === statusFilter)
      .filter(i => !q || `${i.name} ${i.content?.description || ''} ${i.content?.question || ''}`.toLowerCase().includes(q));
  }, [items, itemKind, statusFilter, search]);

  const blankDef = kind => ({
    kind, name: '', revision: 0, enabled: false,
    config: {
      datasource_id: sources[0]?.id || null, source_asset_id: null, target_asset_id: null,
      sql: '', columns: [], mapping: {}, strategy: 'replace', keys: [],
      watermark_column: null, data_as_of_column: null, dependencies: [],
      quality_definition_ids: [], rules: kind === 'quality' ? [{kind: 'not_null', column: null, severity: 'error', minimum: null, maximum: null, values: []}] : [],
      max_rows: 10000, freshness_minutes: null, schedule: null
    }
  });

  const blankItem = kind => ({
    kind, name: '', revision: 0, status: 'OPEN',
    content: kind === 'issue'
      ? {description: '', category: 'quality', resolution: '', verification_note: '', asset_id: null, owner_id: null, run_id: null}
      : kind === 'analysis'
        ? {question: '', datasource_id: sources[0]?.id || null, sql: 'SELECT 1 AS value', chart: 'table', source_run_id: null}
        : {asset_id: null, user_ids: [], allowed_columns: null, row_equals: {}, deny: false}
  });

  const defColumns = [
    {
      title: page === 'quality' ? '质量规则名称' : '任务名称',
      width: 260,
      render: (_, d) => <NameCell icon={Icon} title={d.name} sub={`#${d.id} · ${TASK_KINDS[d.kind] || d.kind} · v${d.revision}`} onClick={() => setDrawer({type: 'definition', value: structuredClone(d)})}/>
    },
    {title: '数据源', width: 180, render: (_, d) => sourceMap.get(d.config?.datasource_id) || `#${d.config?.datasource_id}`},
    {
      title: page === 'quality' ? '检查目标表' : '目标资产',
      width: 210,
      render: (_, d) => d.config?.target_asset_id ? <Mono max={200}>{assetMap.get(d.config.target_asset_id) || `#${d.config.target_asset_id}`}</Mono> : <span style={{color: 'var(--text-muted)'}}>目录元数据</span>
    },
    ...(page === 'quality' ? [
      {
        title: '规则条数',
        width: 140,
        render: (_, d) => (
          <Space size={4} wrap>
            <Tag color="blue" bordered={false}>{(d.config?.rules || []).length} 条规则</Tag>
            {(d.config?.rules || []).some(r => r.severity === 'error') && <Tag color="error" bordered={false}>阻断</Tag>}
          </Space>
        )
      }
    ] : []),
    {
      title: '调度方式',
      width: 180,
      render: (_, d) => d.enabled && d.config?.schedule
        ? <Mono max={170}>{d.config.schedule.cron}</Mono>
        : <Tag bordered={false}>手动触发</Tag>
    },
    {
      title: '操作',
      width: 240,
      fixed: 'right',
      render: (_, d) => (
        <div className="table-actions">
          <Button size="small" type="text" onClick={() => setDrawer({type: 'definition', value: structuredClone(d)})}>编辑</Button>
          {writable && (
            <Button size="small" type="text" icon={<Play size={13}/>} onClick={() => setTriggerModal({def: d, mode: 'run', date: new Date().toISOString().slice(0, 10), batch: '', backfill: false, end: ''})}>运行</Button>
          )}
          {writable && d.kind === 'sql' && (
            <Button size="small" type="text" onClick={() => setTriggerModal({def: d, mode: 'debug', date: new Date().toISOString().slice(0, 10)})}>调试</Button>
          )}
          <Button size="small" type="text" onClick={async () => {
            try { setEvidenceDrawer({title: `修订历史 · ${d.name}`, payload: await request(`/pipeline/definitions/${d.id}/revisions`)}); }
            catch (e) { message.error(e.message); }
          }}>版本</Button>
          {writable && (
            <Popconfirm title={`确认归档「${d.name}」？`} onConfirm={async () => { await mutate(() => request(`/pipeline/definitions/${d.id}`, 'DELETE'), '已归档'); reload(); }}>
              <Button size="small" type="text" danger icon={<Trash2 size={13}/>}/>
            </Popconfirm>
          )}
        </div>
      )
    }
  ];

  const runColumns = [
    {
      title: '运行任务',
      width: 250,
      render: (_, r) => <NameCell icon={Activity} title={r.snapshot?.name || '任务'} sub={`${r.id.slice(0, 12)} · v${r.revision} · 第 ${r.attempt} 次`} onClick={async () => {
        try { setEvidenceDrawer({title: `运行日志与证据 · ${r.snapshot?.name}`, payload: await request(`/pipeline/runs/${r.id}`)}); }
        catch (e) { message.error(e.message); }
      }}/>
    },
    {title: '业务日期 / 批次', width: 170, render: (_, r) => <div><div>{r.business_date}</div><div style={{fontSize: 11.5, color: 'var(--text-muted)'}}>{r.batch_key}</div></div>},
    {title: '状态', width: 120, render: (_, r) => <StatusTag value={r.status}/>},
    {title: '结果 / 错误', render: (_, r) => r.error ? <span style={{color: 'var(--danger)', fontSize: 12.5}}>{r.error}</span> : <span>{r.evidence?.committed ? '已提交 · ' : ''}{r.evidence?.target_rows ?? r.evidence?.tables ?? '—'}</span>},
    {title: '创建时间', width: 165, render: (_, r) => fmtTime(r.created_at)},
    {
      title: '操作',
      width: 210,
      fixed: 'right',
      render: (_, r) => (
        <div className="table-actions">
          <Button size="small" type="text" onClick={async () => {
            try { setEvidenceDrawer({title: `运行详情 · ${r.snapshot?.name}`, payload: await request(`/pipeline/runs/${r.id}`)}); }
            catch (e) { message.error(e.message); }
          }}>证据</Button>
          {writable && ['QUEUED', 'RUNNING'].includes(r.status) && (
            <Button size="small" type="text" onClick={async () => { await mutate(() => request(`/pipeline/runs/${r.id}/cancel`, 'POST', {}), '已提交取消请求'); reload(); }}>取消</Button>
          )}
          {writable && r.status === 'FAILED' && (
            <Button size="small" type="text" onClick={async () => { await mutate(() => request(`/pipeline/runs/${r.id}/retry`, 'POST', {}), '已安排重试'); reload(); }}>重试</Button>
          )}
          {writable && r.status === 'UNKNOWN' && (
            <Button size="small" type="text" onClick={async () => { await mutate(() => request(`/pipeline/runs/${r.id}/reconcile`, 'POST', {}), '已完成对账'); reload(); }}>对账</Button>
          )}
        </div>
      )
    }
  ];

  const govColumns = [
    {title: '名称', width: 250, render: (_, i) => <NameCell icon={Icon} title={i.name} sub={`#${i.id} · v${i.revision}`} onClick={() => setDrawer({type: 'item', value: structuredClone(i)})}/>},
    ...(itemKind === 'issue' ? [
      {title: '问题分类', width: 110, render: (_, i) => <Tag bordered={false}>{ISSUE_CATS[i.content?.category || 'quality'] || i.content?.category}</Tag>},
      {title: '责任人', width: 120, render: (_, i) => actorMap.get(i.content?.owner_id) || '未认领'}
    ] : []),
    ...(itemKind === 'analysis' ? [
      {title: '图表类型', width: 100, render: (_, i) => <Tag color="blue" bordered={false}>{{table: '表格', bar: '柱状图', line: '折线图', pie: '饼图'}[i.content?.chart] || '表格'}</Tag>}
    ] : []),
    ...(itemKind === 'access_policy' ? [
      {title: '受控资产', width: 210, render: (_, i) => i.content?.asset_id ? <Mono max={200}>{assetMap.get(i.content.asset_id) || `#${i.content.asset_id}`}</Mono> : '—'},
      {title: '策略动作', width: 100, render: (_, i) => i.content?.deny ? <Tag color="error" bordered={false}>阻断访问</Tag> : <Tag color="success" bordered={false}>受控放行</Tag>}
    ] : []),
    {title: '状态', width: 100, render: (_, i) => <StatusTag value={i.status}/>},
    {title: '说明', render: (_, i) => <span style={{fontSize: 13, color: 'var(--text-secondary)'}}>{i.content?.description || i.content?.question || (i.content?.allowed_columns ? `白名单 ${i.content.allowed_columns.length} 列` : '全部字段')}</span>},
    {title: '更新时间', width: 165, render: (_, i) => fmtTime(i.updated_at)},
    {
      title: '操作',
      width: 210,
      fixed: 'right',
      render: (_, i) => (
        <div className="table-actions">
          <Button size="small" type="text" onClick={() => setDrawer({type: 'item', value: structuredClone(i)})}>编辑</Button>
          {i.kind === 'analysis' && (
            <Button size="small" type="text" icon={<Play size={13}/>} onClick={async () => {
              try {
                const res = await request(`/pipeline/governance/${i.id}/rerun`, 'POST', {});
                setAnalysisResult({item: i, data: res});
                message.success('已重新鉴权并执行');
              } catch (e) { message.error(e.message); }
            }}>运行</Button>
          )}
          <Button size="small" type="text" onClick={() => setEvidenceDrawer({title: `历史记录 · ${i.name}`, payload: i.history})}>历史</Button>
          {writable && (
            <Popconfirm title={`确认归档「${i.name}」？`} onConfirm={async () => { await mutate(() => request(`/pipeline/governance/${i.id}`, 'DELETE'), '已归档'); reload(); }}>
              <Button size="small" type="text" danger icon={<Trash2 size={13}/>}/>
            </Popconfirm>
          )}
        </div>
      )
    }
  ];

  return (
    <>
      <PageHeader
        title={copy.title}
        description={copy.desc}
        extra={
          <Space>
            {page === 'runs' && (
              <Space size={6} style={{marginRight: 4}}>
                <Switch size="small" checked={autoPoll} onChange={setAutoPoll}/>
                <span style={{fontSize: 12.5, color: 'var(--text-muted)'}}>自动刷新</span>
              </Space>
            )}
            <Button icon={<RefreshCw size={14}/>} onClick={reload} loading={loading}>刷新</Button>
            {writable && (
              <Button
                type="primary"
                icon={<Plus size={15}/>}
                onClick={() => {
                  if (['pipelines', 'quality'].includes(page)) setDrawer({type: 'definition', value: blankDef(page === 'quality' ? 'quality' : 'collect')});
                  else setDrawer({type: 'item', value: blankItem(itemKind)});
                }}
              >
                {copy.cta}
              </Button>
            )}
          </Space>
        }
        tabs={page === 'runs' ? (
          <Tabs activeKey={runsTab} onChange={k => { setRunsTab(k); go(k === 'issues' ? 'runs/issues' : 'runs'); }} items={[
            {key: 'executions', label: `任务执行（${runs.length}）`},
            {key: 'issues', label: `异常治理（${overview.open_issues || 0}）`}
          ]}/>
        ) : null}
      />

      <ErrorBanner error={error} onRetry={reload}/>

      {/* 按页面定制 KPI，彻底告别千篇一律的 0 个任务/服务 */}
      {page === 'pipelines' && (
        <div className="stats-grid">
          <StatCard icon={Workflow} label="数据任务" value={fmtNum(taskRows.length)} hint="采集 / 同步 / SQL 加工" tone="blue" loading={loading}/>
          <StatCard icon={Clock} label="周期调度中" value={fmtNum(taskRows.filter(t => t.enabled && t.config?.schedule).length)} hint="Cron 定时触发" tone="purple" loading={loading}/>
          <StatCard icon={CheckCircle2} label="累计成功运行" value={fmtNum(overview.runs?.SUCCEEDED || 0)} hint="查看运行中心" tone="green" loading={loading} onClick={() => go('runs')}/>
          <StatCard icon={AlertTriangle} label="待处理异常" value={fmtNum(overview.open_issues || 0)} hint="异常治理闭环" tone="amber" loading={loading} onClick={() => go('runs/issues')}/>
        </div>
      )}

      {page === 'runs' && (
        <div className="stats-grid">
          <StatCard icon={Activity} label="运行总次数" value={fmtNum(runs.length)} hint="当前工作空间记录" tone="blue" loading={loading}/>
          <StatCard icon={CheckCircle2} label="执行成功" value={fmtNum(overview.runs?.SUCCEEDED || 0)} hint="已提交且校验通过" tone="green" loading={loading}/>
          <StatCard icon={AlertTriangle} label="待对账 (UNKNOWN)" value={fmtNum(overview.runs?.UNKNOWN || 0)} hint="须先核对提交回执" tone="amber" loading={loading}/>
          <StatCard icon={ShieldCheck} label="待处理问题" value={fmtNum(overview.open_issues || 0)} hint="点击切换异常治理" tone="purple" loading={loading} onClick={() => setRunsTab('issues')}/>
        </div>
      )}

      {page === 'quality' && (
        <div className="stats-grid">
          <StatCard icon={ShieldCheck} label="质量检查任务" value={fmtNum(taskRows.length)} hint="绑定物理表与校验规则" tone="green" loading={loading}/>
          <StatCard icon={CheckCircle2} label="已配置规则条数" value={fmtNum(taskRows.reduce((s, d) => s + (d.config?.rules?.length || 0), 0))} hint="非空 / 唯一 / 范围 / 引用" tone="blue" loading={loading}/>
          <StatCard icon={AlertTriangle} label="失败阻断规则" value={fmtNum(taskRows.reduce((s, d) => s + (d.config?.rules || []).filter(r => r.severity === 'error').length, 0))} hint="阻断脏数据写入" tone="amber" loading={loading}/>
          <StatCard icon={Activity} label="未关闭问题" value={fmtNum(overview.open_issues || 0)} hint="前往异常治理核验" tone="purple" loading={loading} onClick={() => go('runs/issues')}/>
        </div>
      )}

      {page === 'pipelines' && sources.length > 0 && (
        <div className="info-strip">
          <div className="info-strip-left">
            <ShieldCheck size={16} style={{color: 'var(--primary)', flexShrink: 0}}/>
            <span><strong>数据源连接用途：</strong></span>
            <Space size={8} wrap>
              {sources.map(s => (
                <Space key={s.id} size={6}>
                  <span>{s.name}</span>
                  {role === 'admin' ? (
                    <Select
                      size="small"
                      value={s.purpose}
                      style={{width: 100}}
                      onChange={async v => { await mutate(() => request(`/pipeline/sources/${s.id}/purpose`, 'PUT', {purpose: v}), '连接用途已更新'); reload(); }}
                      options={[{value: 'read', label: '只读'}, {value: 'write', label: '数据写入'}, {value: 'ddl', label: '物理建表'}]}
                    />
                  ) : <Tag bordered={false} color="blue">{{read: '只读', write: '数据写入', ddl: '物理建表'}[s.purpose] || s.purpose}</Tag>}
                </Space>
              ))}
            </Space>
          </div>
        </div>
      )}

      {['pipelines', 'quality'].includes(page) && (
        <Panel flush>
          <div className="toolbar">
            <div className="toolbar-left">
              <Input.Search allowClear placeholder={`搜索${copy.title}…`} style={{width: 260}} value={search} onChange={e => setSearch(e.target.value)}/>
            </div>
            <div className="toolbar-right"><span className="toolbar-count">共 {taskRows.length} 项</span></div>
          </div>
          {!loading && taskRows.length === 0 ? (
            <EmptyState
              icon={Icon}
              title={page === 'quality' ? '尚未配置质量规则' : '尚未创建数据任务'}
              description={copy.desc}
              steps={page === 'quality' ? ['选择待检查物理表', '添加非空 / 唯一 / 范围规则', '手动运行或挂接至上游任务'] : ['选择采集 / 同步 / SQL 加工类型', '配置来源与目标表', '调试验证并启用调度']}
              action={writable && <Button type="primary" icon={<Plus size={15}/>} onClick={() => setDrawer({type: 'definition', value: blankDef(page === 'quality' ? 'quality' : 'collect')})}>{copy.cta}</Button>}
            />
          ) : (
            <Table {...tableProps(taskRows, {loading, columns: defColumns})}/>
          )}
        </Panel>
      )}

      {page === 'runs' && runsTab === 'executions' && (
        <Panel flush>
          {!loading && runs.length === 0 ? (
            <EmptyState
              icon={Activity}
              title="暂无任务运行记录"
              description="在「数据任务」或「质量规则」中触发执行后，任务进度、提交回执与对账状态将实时更新。"
              action={<Button type="primary" onClick={() => go('pipelines')}>前往数据任务</Button>}
            />
          ) : (
            <Table {...tableProps(runs, {loading, columns: runColumns})}/>
          )}
        </Panel>
      )}

      {((page === 'runs' && runsTab === 'issues') || ['analyses', 'policies'].includes(page)) && (
        <Panel flush>
          <div className="toolbar">
            <div className="toolbar-left">
              <Input.Search allowClear placeholder="搜索名称或说明…" style={{width: 260}} value={search} onChange={e => setSearch(e.target.value)}/>
              {itemKind === 'issue' && (
                <Select allowClear placeholder="问题状态" style={{width: 130}} value={statusFilter || undefined} onChange={v => setStatusFilter(v || '')} options={['OPEN', 'ASSIGNED', 'FIXED', 'CLOSED'].map(s => ({value: s, label: statusLabel(s)}))}/>
              )}
            </div>
            <div className="toolbar-right"><span className="toolbar-count">共 {govRows.length} 项</span></div>
          </div>
          {!loading && govRows.length === 0 ? (
            <EmptyState
              icon={Icon}
              title={itemKind === 'issue' ? '当前没有待处理异常' : itemKind === 'analysis' ? '尚未保存任何分析' : '尚未配置数据授权策略'}
              description={copy.desc}
              action={writable && <Button type="primary" icon={<Plus size={15}/>} onClick={() => setDrawer({type: 'item', value: blankItem(itemKind)})}>{copy.cta}</Button>}
            />
          ) : (
            <Table {...tableProps(govRows, {loading, columns: govColumns})}/>
          )}
        </Panel>
      )}

      {drawer && (
        <PipelineEditorDrawer
          drawer={drawer}
          sources={sources}
          assets={assets}
          actors={actors}
          writable={writable}
          onClose={() => setDrawer(null)}
          onSave={async val => {
            const {id, workspace_id, actor_id, created_at, updated_at, deleted, history, ...body} = val;
            const path = drawer.type === 'definition' ? 'definitions' : 'governance';
            await mutate(() => request(`/pipeline/${path}${id ? '/' + id : ''}`, id ? 'PUT' : 'POST', body), '保存成功');
            setDrawer(null);
            reload();
          }}
        />
      )}

      <Modal
        title={`${triggerModal?.mode === 'debug' ? '只读调试' : '触发任务运行'} · ${triggerModal?.def?.name || ''}`}
        open={!!triggerModal}
        onCancel={() => setTriggerModal(null)}
        onOk={async () => {
          const {def, mode, date, batch, backfill, end} = triggerModal;
          if (mode === 'debug') {
            const r = await mutate(() => request(`/pipeline/definitions/${def.id}/debug`, 'POST', {business_date: date}), '调试完成（未写入目标表）');
            setEvidenceDrawer({title: `调试结果 · ${def.name}`, payload: r});
          } else if (backfill) {
            await mutate(() => request(`/pipeline/definitions/${def.id}/backfill`, 'POST', {start: date, end_exclusive: end}), '回补运行已创建');
          } else {
            await mutate(() => request(`/pipeline/definitions/${def.id}/runs`, 'POST', {business_date: date, batch_key: batch || `day:${date}`, request_key: crypto.randomUUID()}), '任务已入队');
          }
          setTriggerModal(null);
          reload();
        }}
      >
        {triggerModal && (
          <Form layout="vertical">
            <Form.Item label="业务日期"><Input type="date" value={triggerModal.date} onChange={e => setTriggerModal(m => ({...m, date: e.target.value}))}/></Form.Item>
            {triggerModal.mode === 'run' && (
              <>
                <Form.Item label="逻辑批次"><Input placeholder={`day:${triggerModal.date}`} value={triggerModal.batch} onChange={e => setTriggerModal(m => ({...m, batch: e.target.value}))}/></Form.Item>
                <Checkbox checked={triggerModal.backfill} onChange={e => setTriggerModal(m => ({...m, backfill: e.target.checked}))}>按日期区间回补（1 至 31 天）</Checkbox>
                {triggerModal.backfill && <Form.Item label="结束日期（不含）" style={{marginTop: 12}}><Input type="date" value={triggerModal.end} onChange={e => setTriggerModal(m => ({...m, end: e.target.value}))}/></Form.Item>}
              </>
            )}
          </Form>
        )}
      </Modal>

      <Drawer title={evidenceDrawer?.title || '详情'} open={!!evidenceDrawer} onClose={() => setEvidenceDrawer(null)} width={640}>
        <CodeBlock language="json" maxHeight={640}>{JSON.stringify(evidenceDrawer?.payload, null, 2)}</CodeBlock>
      </Drawer>

      <Modal title={`分析结果 · ${analysisResult?.item?.name || ''}`} open={!!analysisResult} onCancel={() => setAnalysisResult(null)} width={820} footer={<Button type="primary" onClick={() => setAnalysisResult(null)}>关闭</Button>}>
        {analysisResult && <AnalysisResultView result={analysisResult.data} item={analysisResult.item} request={request}/>}
      </Modal>
    </>
  );
}

function PipelineEditorDrawer({drawer, sources, assets, actors, writable, onClose, onSave}) {
  const isDef = drawer.type === 'definition';
  const [form, setForm] = useState(drawer.value);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const cfg = isDef ? form.config : form.content;
  const set = (k, v) => setForm(f => ({...f, [k]: v}));
  const change = (k, v) => setForm(f => ({...f, [isDef ? 'config' : 'content']: {...(isDef ? f.config : f.content), [k]: v}}));
  const targetCols = (assets.find(a => a.id === cfg.target_asset_id)?.columns || []);

  async function submit() {
    setBusy(true); setError('');
    try { await onSave(form); }
    catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }

  return (
    <Drawer
      title={`${form.id ? '编辑' : '新建'}${isDef ? (TASK_KINDS[form.kind] || '任务') : ({issue: '异常工单', analysis: '保存分析', access_policy: '数据授权策略'}[form.kind])}`}
      open onClose={onClose} width={680}
      extra={<Space><Button onClick={onClose}>取消</Button><Button type="primary" loading={busy} disabled={!writable} onClick={submit}>保存</Button></Space>}
    >
      {error && <Alert type="error" showIcon message={error} style={{marginBottom: 14}}/>}
      <Form layout="vertical">
        <div style={{display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12}}>
          <Form.Item label="名称" required><Input value={form.name} onChange={e => set('name', e.target.value)}/></Form.Item>
          {isDef ? (
            <Form.Item label="任务类型">
              <Select disabled={!!form.id || form.kind === 'quality'} value={form.kind} onChange={v => set('kind', v)} options={Object.entries(TASK_KINDS).filter(([k]) => form.kind === 'quality' ? k === 'quality' : k !== 'quality').map(([v, l]) => ({value: v, label: l}))}/>
            </Form.Item>
          ) : (
            <Form.Item label="状态">
              <Select value={form.status} onChange={v => set('status', v)} options={(form.kind === 'issue' ? ['OPEN', 'ASSIGNED', 'FIXED', 'CLOSED'] : ['OPEN']).map(s => ({value: s, label: statusLabel(s)}))}/>
            </Form.Item>
          )}
        </div>

        {isDef && (
          <>
            <div style={{display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12}}>
              <Form.Item label="数据源" required>
                <Select value={cfg.datasource_id ?? undefined} onChange={v => change('datasource_id', v)} options={sources.map(s => ({value: s.id, label: `${s.name}（${s.purpose}）`}))}/>
              </Form.Item>
              {form.kind !== 'collect' && (
                <Form.Item label="目标物理表">
                  <Select allowClear showSearch optionFilterProp="label" value={cfg.target_asset_id ?? undefined} onChange={v => change('target_asset_id', v ?? null)} options={assets.filter(a => a.state === 'active').map(a => ({value: a.id, label: `${a.namespace}.${a.table_name} · ${a.name}`}))}/>
                </Form.Item>
              )}
            </div>

            {form.kind === 'sql' && (
              <>
                <Form.Item label="加工 SELECT SQL（支持 :business_date）" required>
                  <Input.TextArea rows={6} spellCheck={false} style={{fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace'}} value={cfg.sql || ''} onChange={e => change('sql', e.target.value)}/>
                </Form.Item>
                <Form.Item label="目标字段（英文逗号分隔）" required>
                  <Input value={(cfg.columns || []).join(',')} onChange={e => change('columns', e.target.value.split(',').map(s => s.trim()).filter(Boolean))}/>
                </Form.Item>
              </>
            )}

            {['quality', 'sql', 'sync'].includes(form.kind) && (
              <Panel
                title="质量校验规则"
                extra={<Button size="small" icon={<Plus size={13}/>} onClick={() => change('rules', [...(cfg.rules || []), {kind: 'not_null', column: targetCols[0]?.name || null, severity: 'error', minimum: null, maximum: null, values: []}])}>添加规则</Button>}
              >
                <Space direction="vertical" style={{width: '100%'}} size={8}>
                  {(cfg.rules || []).map((r, i) => (
                    <div key={i} style={{display: 'grid', gridTemplateColumns: '1fr 1fr 1fr auto', gap: 8, alignItems: 'center'}}>
                      <Select size="small" value={r.kind} onChange={v => change('rules', cfg.rules.map((x, j) => j === i ? {...x, kind: v} : x))} options={Object.entries(RULE_KINDS).map(([v, l]) => ({value: v, label: l}))}/>
                      <Select size="small" allowClear disabled={r.kind === 'row_count'} placeholder="检查字段" value={r.column || undefined} onChange={v => change('rules', cfg.rules.map((x, j) => j === i ? {...x, column: v || null} : x))} options={targetCols.map(c => ({value: c.name, label: c.name}))}/>
                      <Select size="small" value={r.severity} onChange={v => change('rules', cfg.rules.map((x, j) => j === i ? {...x, severity: v} : x))} options={[{value: 'error', label: '失败阻断'}, {value: 'warning', label: '仅警告'}]}/>
                      <Button size="small" type="text" danger icon={<Trash2 size={13}/>} onClick={() => change('rules', cfg.rules.filter((_, j) => j !== i))}/>
                    </div>
                  ))}
                  {!(cfg.rules?.length) && <span style={{fontSize: 12.5, color: 'var(--text-muted)'}}>暂未添加质量规则</span>}
                </Space>
              </Panel>
            )}

            <div style={{display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginTop: 14}}>
              <Form.Item label="每批最多抽取行数"><InputNumber min={1} max={100000} style={{width: '100%'}} value={cfg.max_rows} onChange={v => change('max_rows', v)}/></Form.Item>
              <Form.Item label="调度方式">
                <Select value={cfg.schedule ? 'cron' : 'manual'} onChange={v => change('schedule', v === 'cron' ? {cron: '0 2 * * *', timezone: 'Asia/Shanghai'} : null)} options={[{value: 'manual', label: '手动触发'}, {value: 'cron', label: 'Cron 周期调度'}]}/>
              </Form.Item>
            </div>
            {cfg.schedule && (
              <div style={{display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12}}>
                <Form.Item label="Cron 表达式"><Input value={cfg.schedule.cron} onChange={e => change('schedule', {...cfg.schedule, cron: e.target.value})}/></Form.Item>
                <Form.Item label="时区"><Input value={cfg.schedule.timezone} onChange={e => change('schedule', {...cfg.schedule, timezone: e.target.value})}/></Form.Item>
              </div>
            )}
            <Checkbox checked={form.enabled} onChange={e => set('enabled', e.target.checked)}>启用周期调度</Checkbox>
          </>
        )}

        {!isDef && form.kind === 'issue' && (
          <>
            <div style={{display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12}}>
              <Form.Item label="问题类型"><Select value={cfg.category || 'quality'} onChange={v => change('category', v)} options={Object.entries(ISSUE_CATS).map(([v, l]) => ({value: v, label: l}))}/></Form.Item>
              <Form.Item label="责任人"><Select allowClear value={cfg.owner_id ?? undefined} onChange={v => change('owner_id', v ?? null)} options={actors.map(a => ({value: a.id, label: a.display_name}))}/></Form.Item>
            </div>
            <Form.Item label="问题说明" required><Input.TextArea rows={3} value={cfg.description || ''} onChange={e => change('description', e.target.value)}/></Form.Item>
            <Form.Item label="修复说明"><Input.TextArea rows={2} value={cfg.resolution || ''} onChange={e => change('resolution', e.target.value)}/></Form.Item>
            <Form.Item label="复核说明"><Input.TextArea rows={2} value={cfg.verification_note || ''} onChange={e => change('verification_note', e.target.value)}/></Form.Item>
          </>
        )}

        {!isDef && form.kind === 'analysis' && (
          <>
            <div style={{display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12}}>
              <Form.Item label="数据源" required><Select value={cfg.datasource_id ?? undefined} onChange={v => change('datasource_id', v)} options={sources.map(s => ({value: s.id, label: s.name}))}/></Form.Item>
              <Form.Item label="图表呈现"><Select value={cfg.chart || 'table'} onChange={v => change('chart', v)} options={[{value: 'table', label: '表格'}, {value: 'bar', label: '柱状图'}, {value: 'line', label: '折线图'}, {value: 'pie', label: '饼图'}]}/></Form.Item>
            </div>
            <Form.Item label="分析问题"><Input value={cfg.question || ''} onChange={e => change('question', e.target.value)}/></Form.Item>
            <Form.Item label="只读 SQL" required><Input.TextArea rows={6} spellCheck={false} style={{fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace'}} value={cfg.sql || ''} onChange={e => change('sql', e.target.value)}/></Form.Item>
          </>
        )}

        {!isDef && form.kind === 'access_policy' && (
          <>
            <Form.Item label="受控物理资产" required>
              <Select showSearch optionFilterProp="label" value={cfg.asset_id ?? undefined} onChange={v => change('asset_id', v)} options={assets.filter(a => a.state === 'active').map(a => ({value: a.id, label: `${a.namespace}.${a.table_name} · ${a.name}`}))}/>
            </Form.Item>
            <Form.Item label="适用成员">
              <Select mode="multiple" value={cfg.user_ids || []} onChange={v => change('user_ids', v)} options={actors.map(a => ({value: a.id, label: a.display_name}))}/>
            </Form.Item>
            <Checkbox checked={!!cfg.deny} onChange={e => change('deny', e.target.checked)}>阻断此资产的全部访问</Checkbox>
          </>
        )}
      </Form>
    </Drawer>
  );
}

function AnalysisResultView({result, item, request}) {
  const {message} = useWorkspace();
  async function download(format) {
    try {
      const resp = await request('/pipeline/export', 'POST', {datasource_id: item.content.datasource_id, sql: item.content.sql, format}, {rawResponse: true});
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a'); a.href = url; a.download = `${item.name || 'analysis'}.${format}`; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) { message.error(e.message); }
  }
  const numeric = (result.columns?.length || 0) >= 2 && (result.rows || []).every(r => r[1] !== null && Number.isFinite(Number(r[1])));
  const points = numeric ? result.rows.slice(0, 20).map(r => ({name: String(r[0]), value: Number(r[1])})) : [];
  const max = Math.max(...points.map(p => Math.abs(p.value)), 1);

  return (
    <Space direction="vertical" style={{width: '100%'}} size={12}>
      <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8}}>
        <Space>
          <Tag color="success" bordered={false}>{result.row_count} 行</Tag>
          <Tag bordered={false}>{result.duration_ms} ms</Tag>
        </Space>
        <Space>
          <Button size="small" icon={<Download size={13}/>} onClick={() => download('csv')}>导出 CSV</Button>
          <Button size="small" icon={<Download size={13}/>} onClick={() => download('xlsx')}>导出 Excel</Button>
        </Space>
      </div>
      {item.content?.chart === 'bar' && numeric && (
        <div className="bar-list">
          {points.map((p, i) => (
            <div className="bar-row" key={i}>
              <span style={{overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap'}}>{p.name}</span>
              <div className="bar-track"><div className="bar-fill" style={{width: `${(Math.abs(p.value) / max) * 100}%`}}/></div>
              <strong style={{textAlign: 'right', fontVariantNumeric: 'tabular-nums'}}>{fmtNum(p.value)}</strong>
            </div>
          ))}
        </div>
      )}
      <Table
        size="small"
        pagination={{pageSize: 10, size: 'small'}}
        scroll={{x: 'max-content'}}
        dataSource={(result.rows || []).map((r, i) => ({key: i, r}))}
        columns={(result.columns || []).map((c, idx) => ({title: c, key: c, render: (_, x) => cellValue(x.r[idx])}))}
      />
    </Space>
  );
}
