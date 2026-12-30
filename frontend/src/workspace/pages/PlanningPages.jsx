import React, {useMemo, useState} from 'react';
import {
  Alert, Button, Checkbox, Drawer, Form, Input, InputNumber, Modal, Popconfirm,
  Select, Space, Table, Tabs, Tag
} from 'antd';
import {
  Boxes, CheckCircle2, Database, FolderTree, Gauge, History, Layers3, Play,
  Plus, RefreshCw, ShieldCheck, SlidersHorizontal, Trash2
} from 'lucide-react';
import {
  CodeBlock, EmptyState, ErrorBanner, KeyValue, Mono, NameCell, PageHeader, Panel,
  StatusTag, fmtTime, tableProps, useData, useWorkspace
} from '../ui.jsx';

const META = {
  domain: {title: '业务域', noun: '业务域', icon: FolderTree, desc: '按业务过程划分边界，统一模型、维度与指标的归属责任。'},
  model: {title: '数仓建模', noun: '逻辑模型', icon: Layers3, desc: '定义 ODS / DWD / DWS / DIM / ADS 分层模型与字段结构，并支持预检发布建表。'},
  dimension: {title: '维度管理', noun: '维度', icon: Boxes, desc: '维护业务主键与公共属性，构建跨业务过程的一致性维度。'},
  metric: {title: '指标管理', noun: '指标', icon: Gauge, desc: '分开维护原子指标与派生指标，发布口径关联真实物理表与度量字段。'}
};

const FIELD_TYPES = ['text', 'varchar(100)', 'varchar(255)', 'bigint', 'integer', 'double precision', 'numeric(18,2)', 'numeric(18,4)', 'date', 'timestamp', 'boolean'];

export function DocumentsPage({kind, view}) {
  const {request, refresh, role, mutate, message} = useWorkspace();
  const writable = role !== 'viewer';
  const info = META[kind];
  const Icon = info.icon;

  const [tab, setTab] = useState(kind === 'model' && ['publish', 'history'].includes(view) ? 'publish' : 'design');
  const [search, setSearch] = useState('');
  const [layerFilter, setLayerFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [editor, setEditor] = useState(null);
  const [revisions, setRevisions] = useState(null);
  const [publishModelId, setPublishModelId] = useState(null);

  const {data, loading, error, reload} = useData(async () => {
    const [rows, domains, dimensions, assets] = await Promise.all([
      request(`/documents/${kind}`),
      kind === 'domain' ? Promise.resolve(null) : request('/documents/domain'),
      kind === 'metric' ? request('/documents/dimension') : Promise.resolve([]),
      kind === 'metric' ? request('/assets') : Promise.resolve([])
    ]);
    return {rows: rows || [], domains: kind === 'domain' ? (rows || []) : (domains || []), dimensions: dimensions || [], assets: assets || []};
  }, [kind, request, refresh]);

  const rows = data?.rows || [];
  const domains = data?.domains || [];
  const dimensions = data?.dimensions || [];
  const assets = data?.assets || [];
  const domainMap = useMemo(() => new Map(domains.map(d => [d.id, d.name])), [domains]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter(r => {
      if (layerFilter && r.layer !== layerFilter) return false;
      if (statusFilter && r.status !== statusFilter) return false;
      if (kind === 'metric' && typeFilter && (r.spec?.metric_type || 'atomic') !== typeFilter) return false;
      if (q && !`${r.name} ${r.code} ${r.description || ''}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [rows, search, layerFilter, statusFilter, typeFilter, kind]);

  const blank = () => ({
    code: '', name: '', description: '', domain_id: null, layer: kind === 'model' ? 'DWD' : '', status: 'draft',
    spec: kind === 'model'
      ? {grain: '', namespace: 'public', fields: [{name: 'id', type: 'bigint', nullable: false, comment: '主键'}], primary_keys: ['id']}
      : kind === 'dimension'
        ? {business_key: 'id', attributes: [{name: 'id', type: 'bigint', nullable: false, comment: '主键'}]}
        : kind === 'metric'
          ? {metric_type: 'atomic', business_process: '', aggregation: 'SUM', measure: '', unit: '', asset_id: null}
          : {}
  });

  async function openHistory(row) {
    try {
      const list = await request(`/documents/${kind}/${row.id}/revisions`);
      setRevisions({row, list});
    } catch (e) { message.error(e.message); }
  }

  const columns = [
    {
      title: info.noun,
      width: 280,
      render: (_, r) => <NameCell icon={Icon} title={r.name} sub={r.code} onClick={() => setEditor(structuredClone(r))}/>
    },
    ...(kind === 'model' ? [
      {title: '分层', width: 90, render: (_, r) => r.layer ? <span className={`layer-pill layer-${r.layer}`}>{r.layer}</span> : '—'},
      {title: '数据粒度', width: 220, render: (_, r) => <span style={{fontSize: 13, color: 'var(--text-secondary)'}}>{r.spec?.grain || '—'}</span>}
    ] : []),
    ...(kind === 'metric' ? [
      {
        title: '指标类型',
        width: 115,
        render: (_, r) => (
          <Tag bordered={false} color={r.spec?.metric_type === 'derived' ? 'purple' : 'blue'}>
            {r.spec?.metric_type === 'derived' ? '派生指标' : '原子指标'}
          </Tag>
        )
      },
      {title: '聚合 / 单位', width: 140, render: (_, r) => r.spec?.metric_type === 'derived' ? (r.spec?.time_window || '—') : `${r.spec?.aggregation || 'SUM'} · ${r.spec?.unit || '—'}`}
    ] : []),
    {title: kind === 'domain' ? '父级业务域' : '所属业务域', width: 140, render: (_, r) => domainMap.get(r.domain_id) || '—'},
    {title: '状态', width: 100, render: (_, r) => <StatusTag value={r.status}/>},
    {title: '版本 / 更新', width: 170, render: (_, r) => <span style={{fontSize: 12.5, color: 'var(--text-secondary)'}}>v{r.revision} · {fmtTime(r.updated_at)}</span>},
    {
      title: '操作',
      width: kind === 'model' ? 240 : 185,
      fixed: 'right',
      render: (_, r) => (
        <div className="table-actions">
          <Button size="small" type="text" onClick={() => setEditor(structuredClone(r))}>编辑</Button>
          {kind === 'model' && <Button size="small" type="text" onClick={() => { setPublishModelId(r.id); setTab('publish'); }}>发布建表</Button>}
          <Button size="small" type="text" icon={<History size={13}/>} onClick={() => openHistory(r)}>版本</Button>
          {writable && (
            <Popconfirm title={`确认删除「${r.name}」？`} description="若存在关联引用，系统会阻止删除。" onConfirm={async () => { await mutate(() => request(`/documents/${kind}/${r.id}`, 'DELETE'), '已删除'); reload(); }}>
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
        title={info.title}
        description={info.desc}
        extra={
          <Space>
            <Button icon={<RefreshCw size={14}/>} onClick={reload} loading={loading}>刷新</Button>
            {writable && (
              <Button type="primary" icon={<Plus size={15}/>} onClick={() => setEditor(blank())}>
                新建{info.noun}
              </Button>
            )}
          </Space>
        }
        tabs={kind === 'model' ? (
          <Tabs activeKey={tab} onChange={setTab} items={[
            {key: 'design', label: `模型设计（${rows.length}）`},
            {key: 'publish', label: '发布建表与记录'}
          ]}/>
        ) : null}
      />

      <ErrorBanner error={error} onRetry={reload}/>

      {kind === 'model' && tab === 'publish' ? (
        <ModelPublishPanel models={rows} initialModelId={publishModelId}/>
      ) : (
        <Panel flush>
          <div className="toolbar">
            <div className="toolbar-left">
              <Input.Search allowClear placeholder={`搜索${info.noun}名称或编码…`} style={{width: 260}} value={search} onChange={e => setSearch(e.target.value)}/>
              {kind === 'model' && (
                <Select allowClear placeholder="全部分层" style={{width: 120}} value={layerFilter || undefined} onChange={v => setLayerFilter(v || '')} options={['ODS', 'DWD', 'DWS', 'DIM', 'ADS'].map(l => ({value: l, label: l}))}/>
              )}
              {kind === 'metric' && (
                <Select allowClear placeholder="全部类型" style={{width: 125}} value={typeFilter || undefined} onChange={v => setTypeFilter(v || '')} options={[{value: 'atomic', label: '原子指标'}, {value: 'derived', label: '派生指标'}]}/>
              )}
              <Select allowClear placeholder="全部状态" style={{width: 120}} value={statusFilter || undefined} onChange={v => setStatusFilter(v || '')} options={[{value: 'published', label: '已发布'}, {value: 'draft', label: '草稿'}]}/>
            </div>
            <div className="toolbar-right">
              <span className="toolbar-count">共 {filtered.length} 项</span>
              {(search || layerFilter || statusFilter || typeFilter) && (
                <Button size="small" onClick={() => { setSearch(''); setLayerFilter(''); setStatusFilter(''); setTypeFilter(''); }}>重置</Button>
              )}
            </div>
          </div>

          {!loading && filtered.length === 0 ? (
            <EmptyState
              icon={Icon}
              title={rows.length ? '没有匹配的记录' : `尚未维护任何${info.noun}`}
              description={rows.length ? '调整筛选条件后再试。' : info.desc}
              action={rows.length
                ? <Button onClick={() => { setSearch(''); setLayerFilter(''); setStatusFilter(''); setTypeFilter(''); }}>清除筛选</Button>
                : writable ? <Button type="primary" icon={<Plus size={15}/>} onClick={() => setEditor(blank())}>新建{info.noun}</Button> : null}
            />
          ) : (
            <Table {...tableProps(filtered, {loading, columns})}/>
          )}
        </Panel>
      )}

      {editor && (
        <DocumentDrawer
          kind={kind}
          value={editor}
          domains={domains}
          dimensions={dimensions}
          metrics={rows}
          assets={assets}
          writable={writable}
          onClose={() => setEditor(null)}
          onSave={async payload => {
            await mutate(
              () => request(`/documents/${kind}${editor.id ? '/' + editor.id : ''}`, editor.id ? 'PUT' : 'POST', payload),
              '保存成功'
            );
            setEditor(null);
            reload();
          }}
        />
      )}

      <Drawer title={`版本历史 · ${revisions?.row?.name || ''}`} open={!!revisions} onClose={() => setRevisions(null)} width={600}>
        <Space direction="vertical" style={{width: '100%'}} size={12}>
          {(revisions?.list || []).map(h => (
            <Panel key={h.id} title={`v${h.revision}`} extra={<span style={{fontSize: 12, color: 'var(--text-muted)'}}>{h.actor} · {fmtTime(h.created_at)}</span>}>
              <CodeBlock language="json" maxHeight={200}>{JSON.stringify(h.snapshot, null, 2)}</CodeBlock>
            </Panel>
          ))}
        </Space>
      </Drawer>
    </>
  );
}

function DocumentDrawer({kind, value, domains, dimensions, metrics, assets, writable, onClose, onSave}) {
  const [form, setForm] = useState(value);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const spec = form.spec || {};
  const set = (k, v) => setForm(f => ({...f, [k]: v}));
  const setSpec = (k, v) => setForm(f => ({...f, spec: {...(f.spec || {}), [k]: v}}));
  const fieldKey = kind === 'model' ? 'fields' : 'attributes';
  const fields = spec[fieldKey] || [];

  async function submit() {
    setBusy(true);
    setError('');
    try {
      const {id, workspace_id, kind: _k, created_at, updated_at, ...payload} = form;
      await onSave(payload);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Drawer
      title={`${value.id ? '编辑' : '新建'}${META[kind].noun}`}
      open
      onClose={onClose}
      width={740}
      extra={
        <Space>
          <Button onClick={onClose}>取消</Button>
          <Button type="primary" loading={busy} disabled={!writable} onClick={submit}>保存</Button>
        </Space>
      }
    >
      {error && <Alert type="error" showIcon message={error} style={{marginBottom: 14}}/>}
      <Form layout="vertical">
        <div style={{display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12}}>
          <Form.Item label="中文名称" required><Input value={form.name} onChange={e => set('name', e.target.value)} placeholder="例如：交易业务域"/></Form.Item>
          <Form.Item label="英文编码" required><Input value={form.code} onChange={e => set('code', e.target.value)} placeholder={kind === 'model' ? 'dwd_order_detail' : 'trade'}/></Form.Item>
          <Form.Item label={kind === 'domain' ? '父级业务域' : '所属业务域'} required={kind !== 'domain'}>
            <Select
              allowClear={kind === 'domain'}
              placeholder="选择业务域"
              value={form.domain_id ?? undefined}
              onChange={v => set('domain_id', v ?? null)}
              options={domains.filter(d => d.id !== form.id).map(d => ({value: d.id, label: `${d.name} (${d.code})`}))}
            />
          </Form.Item>
          <Form.Item label="状态">
            <Select value={form.status} onChange={v => set('status', v)} options={[{value: 'draft', label: '草稿'}, {value: 'published', label: '已发布'}]}/>
          </Form.Item>
        </div>

        <Form.Item label="业务说明">
          <Input.TextArea rows={2} value={form.description} onChange={e => set('description', e.target.value)} placeholder="说明边界、口径与维护责任"/>
        </Form.Item>

        {kind === 'model' && (
          <div style={{display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12}}>
            <Form.Item label="数仓分层" required><Select value={form.layer} onChange={v => set('layer', v)} options={['ODS', 'DWD', 'DWS', 'DIM', 'ADS'].map(l => ({value: l, label: l}))}/></Form.Item>
            <Form.Item label="Schema" required><Input value={spec.namespace || ''} onChange={e => setSpec('namespace', e.target.value)}/></Form.Item>
            <Form.Item label="数据粒度" required><Input value={spec.grain || ''} onChange={e => setSpec('grain', e.target.value)} placeholder="每行代表什么实体"/></Form.Item>
            <Form.Item label="主键（逗号分隔）"><Input value={(spec.primary_keys || []).join(',')} onChange={e => setSpec('primary_keys', e.target.value.split(',').map(s => s.trim()).filter(Boolean))}/></Form.Item>
          </div>
        )}

        {kind === 'dimension' && (
          <Form.Item label="业务主键" required><Input value={spec.business_key || ''} onChange={e => setSpec('business_key', e.target.value)}/></Form.Item>
        )}

        {['model', 'dimension'].includes(kind) && (
          <Panel
            title={kind === 'model' ? '字段定义' : '维度属性'}
            extra={<Button size="small" icon={<Plus size={13}/>} onClick={() => setSpec(fieldKey, [...fields, {name: '', type: 'text', nullable: true, comment: ''}])}>添加字段</Button>}
          >
            <Space direction="vertical" style={{width: '100%'}} size={8}>
              {fields.map((f, i) => (
                <div key={i} style={{display: 'grid', gridTemplateColumns: '1.1fr 1fr 1.2fr auto auto', gap: 8, alignItems: 'center'}}>
                  <Input size="small" placeholder="字段名" value={f.name} onChange={e => setSpec(fieldKey, fields.map((x, j) => j === i ? {...x, name: e.target.value} : x))}/>
                  <Select size="small" value={f.type || 'text'} onChange={v => setSpec(fieldKey, fields.map((x, j) => j === i ? {...x, type: v} : x))} options={FIELD_TYPES.map(t => ({value: t, label: t}))}/>
                  <Input size="small" placeholder="中文说明" value={f.comment || ''} onChange={e => setSpec(fieldKey, fields.map((x, j) => j === i ? {...x, comment: e.target.value} : x))}/>
                  <Checkbox checked={f.nullable !== false} onChange={e => setSpec(fieldKey, fields.map((x, j) => j === i ? {...x, nullable: e.target.checked} : x))}>可空</Checkbox>
                  <Button size="small" type="text" danger icon={<Trash2 size={13}/>} onClick={() => setSpec(fieldKey, fields.filter((_, j) => j !== i))}/>
                </div>
              ))}
            </Space>
          </Panel>
        )}

        {kind === 'metric' && (
          <div style={{display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12}}>
            <Form.Item label="指标类型">
              <Select value={spec.metric_type || 'atomic'} onChange={v => setSpec('metric_type', v)} options={[{value: 'atomic', label: '原子指标'}, {value: 'derived', label: '派生指标'}]}/>
            </Form.Item>
            {spec.metric_type === 'derived' ? (
              <>
                <Form.Item label="引用原子指标" required>
                  <Select value={spec.atomic_metric_id ?? undefined} onChange={v => setSpec('atomic_metric_id', v)} options={metrics.filter(m => m.id !== form.id && m.spec?.metric_type !== 'derived').map(m => ({value: m.id, label: m.name}))}/>
                </Form.Item>
                <Form.Item label="时间窗口" required><Input value={spec.time_window || ''} onChange={e => setSpec('time_window', e.target.value)} placeholder="自然日 / 近 7 日"/></Form.Item>
                <Form.Item label="业务限定"><Input value={spec.qualifier || ''} onChange={e => setSpec('qualifier', e.target.value)} placeholder="例如：已支付订单"/></Form.Item>
                <Form.Item label="统计维度">
                  <Select mode="multiple" value={spec.dimension_ids || []} onChange={v => setSpec('dimension_ids', v)} options={dimensions.map(d => ({value: d.id, label: d.name}))}/>
                </Form.Item>
              </>
            ) : (
              <>
                <Form.Item label="业务过程" required><Input value={spec.business_process || ''} onChange={e => setSpec('business_process', e.target.value)}/></Form.Item>
                <Form.Item label="聚合方式"><Select value={spec.aggregation || 'SUM'} onChange={v => setSpec('aggregation', v)} options={['SUM', 'COUNT', 'COUNT_DISTINCT', 'AVG', 'MIN', 'MAX'].map(a => ({value: a, label: a}))}/></Form.Item>
                <Form.Item label="计量单位" required><Input value={spec.unit || ''} onChange={e => setSpec('unit', e.target.value)} placeholder="元 / 笔 / 人"/></Form.Item>
                <Form.Item label="真实来源表">
                  <Select allowClear value={spec.asset_id ?? undefined} onChange={v => setForm(f => ({...f, spec: {...f.spec, asset_id: v ?? null, measure: ''}}))} options={assets.filter(a => a.state === 'active').map(a => ({value: a.id, label: `${a.name} (${a.namespace}.${a.table_name})`}))}/>
                </Form.Item>
                <Form.Item label="度量字段">
                  <Select allowClear value={spec.measure || undefined} onChange={v => setSpec('measure', v || '')} options={(assets.find(a => a.id === spec.asset_id)?.columns || []).map(c => ({value: c.name, label: c.name}))}/>
                </Form.Item>
              </>
            )}
          </div>
        )}
      </Form>
    </Drawer>
  );
}

function ModelPublishPanel({models, initialModelId}) {
  const {request, refresh, role, message} = useWorkspace();
  const [modelId, setModelId] = useState(initialModelId || models[0]?.id || null);
  const [sourceId, setSourceId] = useState(null);
  const [plan, setPlan] = useState(null);
  const [busy, setBusy] = useState(false);

  const {data, loading, reload} = useData(async () => {
    const [sources, pubs] = await Promise.all([request('/pipeline/sources'), request('/pipeline/publications')]);
    return {sources: sources || [], pubs: pubs || []};
  }, [request, refresh]);

  const ddlSources = (data?.sources || []).filter(s => s.purpose === 'ddl');
  const activeSource = sourceId || ddlSources[0]?.id || data?.sources?.[0]?.id;

  async function preview() {
    if (!modelId || !activeSource) return;
    setBusy(true);
    try {
      const next = await request('/pipeline/publications/preview', 'POST', {model_id: Number(modelId), datasource_id: Number(activeSource)});
      setPlan(next);
      message.success('已生成建表预检方案');
    } catch (e) { message.error(e.message); }
    finally { setBusy(false); }
  }

  async function execute() {
    if (!plan) return;
    setBusy(true);
    try {
      await request(`/pipeline/publications/${plan.id}/execute`, 'POST', {});
      setPlan(null);
      message.success('建表发布已执行');
      reload();
    } catch (e) { message.error(e.message); }
    finally { setBusy(false); }
  }

  return (
    <Space direction="vertical" style={{width: '100%'}} size={16}>
      <Panel title="模型发布建表预检">
        <Space wrap size={12} style={{marginBottom: 14}}>
          <Select style={{width: 260}} placeholder="选择逻辑模型" value={modelId ?? undefined} onChange={setModelId} options={models.map(m => ({value: m.id, label: `${m.name} (${m.code})`}))}/>
          <Select style={{width: 260}} placeholder="选择 DDL 数据源" value={activeSource ?? undefined} onChange={setSourceId} options={(data?.sources || []).map(s => ({value: s.id, label: `${s.name} · ${s.purpose}`}))}/>
          <Button type="primary" loading={busy} disabled={role === 'viewer' || !modelId || !activeSource} onClick={preview}>生成 DDL 预检</Button>
          {plan && <Button type="primary" danger loading={busy} onClick={execute}>确认执行建表</Button>}
        </Space>
        {plan && <CodeBlock maxHeight={260}>{plan.ddl || JSON.stringify(plan, null, 2)}</CodeBlock>}
      </Panel>

      <Panel title={`发布记录（${data?.pubs?.length || 0}）`} flush>
        {!loading && !(data?.pubs?.length) ? (
          <EmptyState compact icon={Layers3} title="暂无建表发布记录" description="先在上方选择模型和 DDL 用途连接并执行预检。"/>
        ) : (
          <Table {...tableProps(data?.pubs || [], {
            loading,
            columns: [
              {title: '发布单', render: (_, r) => `#${r.id} · 模型 #${r.model_id}`},
              {title: '状态', render: (_, r) => <StatusTag value={r.status}/>},
              {title: '创建时间', render: (_, r) => fmtTime(r.created_at)}
            ]
          })}/>
        )}
      </Panel>
    </Space>
  );
}

export function DatasourcesPage() {
  const {request, refresh, role, mutate, message} = useWorkspace();
  const isGuest = role === 'guest';
  const writable = role !== 'viewer' && !isGuest;
  const [drawer, setDrawer] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [form] = Form.useForm();

  const {data: rows, loading, error, reload} = useData(() => request('/datasources'), [request, refresh]);

  function openEditor(ds = null) {
    setDrawer({ds});
    form.setFieldsValue(ds
      ? {name: ds.name, host: ds.host, port: ds.port, database: ds.database, username: ds.username, password: '', schemas: (ds.schemas || ['public']).join(',')}
      : {name: '', host: '', port: 5432, database: '', username: '', password: '', schemas: 'public'});
  }

  async function saveDs() {
    const v = await form.validateFields();
    const payload = {...v, schemas: v.schemas.split(',').map(s => s.trim()).filter(Boolean)};
    const existing = drawer?.ds;
    await mutate(() => request(`/datasources${existing ? '/' + existing.id : ''}`, existing ? 'PUT' : 'POST', payload), '数据源已保存');
    setDrawer(null);
    reload();
  }

  async function runAction(id, type) {
    setBusyId(`${id}:${type}`);
    try {
      const r = await request(`/datasources/${id}/${type}`, 'POST', {});
      message.success(type === 'test' ? '连接测试通过' : `采集完成：${r.tables} 张表，${r.columns} 个字段`);
      reload();
    } catch (e) { message.error(e.message); }
    finally { setBusyId(null); }
  }

  return (
    <>
      <PageHeader
        title="数据源"
        description="统一管理 PostgreSQL 数据连接、连接健康检查与物理元数据采集。"
        extra={
          <Space>
            <Button icon={<RefreshCw size={14}/>} onClick={reload} loading={loading}>刷新</Button>
            {writable && <Button type="primary" icon={<Plus size={15}/>} onClick={() => openEditor(null)}>新建数据源</Button>}
          </Space>
        }
      />

      <ErrorBanner error={error} onRetry={reload}/>

      <div className="ds-layout">
        <div>
          {!loading && !(rows?.length) ? (
            <Panel>
              <EmptyState
                icon={Database}
                title={isGuest ? '访客副本尚未就绪' : '尚未接入任何数据源'}
                description="添加 PostgreSQL 只读连接后，一键采集物理表、字段与注释进入数据地图。"
                action={writable && <Button type="primary" icon={<Plus size={15}/>} onClick={() => openEditor(null)}>新建 PostgreSQL 数据源</Button>}
              />
            </Panel>
          ) : (
            <div className="ds-cards">
              {(rows || []).map(s => (
                <div className="ds-card" key={s.id}>
                  <div className="ds-card-head">
                    <NameCell icon={Database} title={s.name} sub="PostgreSQL"/>
                    <StatusTag value={s.last_tested_at ? 'active' : 'draft'} label={s.last_tested_at ? '已验证' : '待测试'}/>
                  </div>
                  <KeyValue
                    columns={2}
                    items={[
                      !isGuest && ['主机地址', <Mono key="h" max={180}>{s.host}:{s.port}</Mono>],
                      ['数据库', isGuest ? '访客隔离电商副本' : s.database],
                      ['采集 Schema', (s.schemas || []).map(x => <Tag key={x} bordered={false} style={{marginBottom: 2}}>{x}</Tag>)],
                      ['最近采集', fmtTime(s.last_collected_at)]
                    ]}
                  />
                  <div className="ds-card-foot">
                    {writable && <Button size="small" icon={<SlidersHorizontal size={13}/>} onClick={() => openEditor(s)}>配置</Button>}
                    <Button size="small" loading={busyId === `${s.id}:test`} icon={<CheckCircle2 size={13}/>} onClick={() => runAction(s.id, 'test')}>测试连接</Button>
                    <Button size="small" type="primary" loading={busyId === `${s.id}:collect`} icon={<RefreshCw size={13}/>} onClick={() => runAction(s.id, 'collect')}>采集元数据</Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <Panel title="连接安全与使用指引">
          <Space direction="vertical" size={12} style={{width: '100%', fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.7}}>
            <div style={{display: 'flex', gap: 8}}>
              <ShieldCheck size={16} style={{color: 'var(--success)', flexShrink: 0, marginTop: 3}}/>
              <span>{isGuest ? '当前为访客体验空间，使用独立隔离的电商验证数据副本，可安全测试连接与采集元数据。' : '连接密码经 Fernet 加密保存，接口永不回传明文。'}</span>
            </div>
            <div style={{padding: '10px 12px', borderRadius: 9, background: 'var(--surface-subtle)', border: '1px solid var(--border)', fontSize: 12.5}}>
              <strong style={{display: 'block', color: 'var(--text)', marginBottom: 4}}>最小权限建议</strong>
              查询与语义验证建议使用只读账号；物理建表（DDL）和数据同步写入可在「数据任务」中分别指定专用连接用途。
            </div>
          </Space>
        </Panel>
      </div>

      <Drawer
        title={drawer?.ds ? '编辑数据源' : '新建 PostgreSQL 数据源'}
        open={!!drawer}
        onClose={() => setDrawer(null)}
        width={520}
        extra={<Space><Button onClick={() => setDrawer(null)}>取消</Button><Button type="primary" onClick={saveDs}>保存</Button></Space>}
      >
        <Form form={form} layout="vertical">
          <Form.Item label="连接名称" name="name" rules={[{required: true}]}><Input placeholder="例如：业务数仓 PostgreSQL"/></Form.Item>
          <div style={{display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 12}}>
            <Form.Item label="主机地址" name="host" rules={[{required: true}]}><Input placeholder="127.0.0.1"/></Form.Item>
            <Form.Item label="端口" name="port" rules={[{required: true}]}><InputNumber style={{width: '100%'}}/></Form.Item>
          </div>
          <div style={{display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12}}>
            <Form.Item label="数据库名" name="database" rules={[{required: true}]}><Input/></Form.Item>
            <Form.Item label="用户名" name="username" rules={[{required: true}]}><Input/></Form.Item>
          </div>
          <Form.Item label="密码" name="password" rules={drawer?.ds ? [] : [{required: true}]} extra={drawer?.ds ? '留空表示保持原有加密密码不变' : undefined}>
            <Input.Password autoComplete="new-password"/>
          </Form.Item>
          <Form.Item label="采集 Schema（逗号分隔）" name="schemas" rules={[{required: true}]}><Input placeholder="ods, dwd, dws, dim"/></Form.Item>
        </Form>
      </Drawer>
    </>
  );
}
