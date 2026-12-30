import React, {useMemo, useState} from 'react';
import {
  Alert, Button, Drawer, Form, Input, InputNumber, Modal, Popconfirm, Select, Space,
  Table, Tabs, Tag, Tooltip, Typography
} from 'antd';
import {
  Activity, CheckCircle2, Code2, KeyRound, Play, Plus, RefreshCw, Rocket,
  RotateCw, ShieldCheck, Trash2, Webhook
} from 'lucide-react';
import {
  CodeBlock, EmptyState, ErrorBanner, KeyValue, Mono, NameCell, PageHeader, Panel,
  StatCard, StatusTag, cellValue, fmtNum, fmtTime, tableProps, useData, useWorkspace
} from '../ui.jsx';

export function ServicesPage() {
  const {request, refresh, role, mutate, message} = useWorkspace();
  const writable = role !== 'viewer';
  const isAdmin = role === 'admin';

  const [tab, setTab] = useState('catalog');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [drawer, setDrawer] = useState(null); // null | {service}
  const [consumerDrawer, setConsumerDrawer] = useState(null);
  const [testModal, setTestModal] = useState(null); // {service, params, result, busy, error}
  const [revisionsDrawer, setRevisionsDrawer] = useState(null);
  const [tokenModal, setTokenModal] = useState(null);

  const [form] = Form.useForm();
  const [consumerForm] = Form.useForm();

  const {data, loading, error, reload} = useData(async () => {
    const [definitions, sources, consumers, calls, actors] = await Promise.all([
      request('/pipeline/definitions'),
      request('/pipeline/sources'),
      request('/pipeline/consumers').catch(() => []),
      request('/pipeline/service-calls').catch(() => []),
      role !== 'guest' ? request('/pipeline/actors').catch(() => []) : Promise.resolve([])
    ]);
    return {
      services: (definitions || []).filter(d => d.kind === 'service'),
      sources: sources || [],
      consumers: consumers || [],
      calls: calls || [],
      actors: actors || []
    };
  }, [request, refresh, role]);

  const services = data?.services || [];
  const sources = data?.sources || [];
  const consumers = data?.consumers || [];
  const calls = data?.calls || [];
  const actors = data?.actors || [];

  const sourceMap = useMemo(() => new Map(sources.map(s => [s.id, s.name])), [sources]);
  const serviceMap = useMemo(() => new Map(services.map(s => [s.id, s.name])), [services]);
  const actorMap = useMemo(() => new Map(actors.map(a => [a.id, a.display_name])), [actors]);
  const consumerMap = useMemo(() => new Map(consumers.map(c => [c.id, c.name])), [consumers]);

  const onlineCount = services.filter(s => s.enabled).length;
  const activeConsumers = consumers.filter(c => c.enabled).length;
  const avgLatency = calls.length ? Math.round(calls.reduce((s, c) => s + (c.duration_ms || 0), 0) / calls.length) : 0;

  const filteredServices = useMemo(() => {
    const q = search.trim().toLowerCase();
    return services.filter(s => {
      if (statusFilter === 'online' && !s.enabled) return false;
      if (statusFilter === 'offline' && s.enabled) return false;
      if (q && !`${s.name} ${s.config?.contract_version || ''} ${s.config?.sql || ''}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [services, search, statusFilter]);

  function openServiceDrawer(service = null) {
    setDrawer({service});
    const cfg = service?.config || {};
    form.setFieldsValue({
      name: service?.name || '',
      datasource_id: cfg.datasource_id || sources[0]?.id,
      contract_version: cfg.contract_version || '1.0',
      calls_per_minute: cfg.calls_per_minute ?? 30,
      max_rows: cfg.max_rows ?? 1000,
      sql: cfg.sql || 'SELECT 1 AS value',
      parameters_json: JSON.stringify(cfg.parameters || {}, null, 2)
    });
  }

  async function saveService() {
    const values = await form.validateFields();
    let parsedParams = {};
    try {
      parsedParams = values.parameters_json?.trim() ? JSON.parse(values.parameters_json) : {};
    } catch {
      message.error('参数契约不是合法的 JSON 格式');
      return;
    }
    const existing = drawer?.service;
    const body = {
      kind: 'service',
      name: values.name.trim(),
      revision: existing?.revision ?? 0,
      enabled: existing?.enabled ?? false,
      config: {
        datasource_id: values.datasource_id,
        sql: values.sql,
        parameters: parsedParams,
        calls_per_minute: values.calls_per_minute,
        max_rows: values.max_rows,
        contract_version: values.contract_version
      }
    };
    await mutate(
      () => request(`/pipeline/definitions${existing ? '/' + existing.id : ''}`, existing ? 'PUT' : 'POST', body),
      existing ? '服务契约已保存新修订' : '数据服务已创建'
    );
    setDrawer(null);
    reload();
  }

  async function toggleRelease(service) {
    await mutate(
      () => request(`/pipeline/definitions/${service.id}/release`, 'POST', {enabled: !service.enabled}),
      service.enabled ? '服务已下线' : '服务已发布上线'
    );
    reload();
  }

  async function deleteService(service) {
    await mutate(() => request(`/pipeline/definitions/${service.id}`, 'DELETE'), '服务已归档');
    reload();
  }

  function openTestModal(service) {
    const defaults = {};
    Object.entries(service.config?.parameters || {}).forEach(([k, v]) => {
      defaults[k] = typeof v === 'object' && v !== null && 'default' in v ? v.default : '';
    });
    setTestModal({service, params: JSON.stringify(defaults, null, 2), result: null, busy: false, error: ''});
  }

  async function runServiceTest() {
    let parsed;
    try { parsed = testModal.params.trim() ? JSON.parse(testModal.params) : {}; }
    catch { setTestModal(m => ({...m, error: '请求参数必须为合法 JSON 对象'})); return; }
    setTestModal(m => ({...m, busy: true, error: ''}));
    try {
      const res = await request(`/pipeline/definitions/${testModal.service.id}/test`, 'POST', {parameters: parsed});
      setTestModal(m => ({...m, busy: false, result: res}));
      message.success(`测试通过 · 返回 ${res.row_count} 行 · ${res.duration_ms} ms`);
      reload();
    } catch (e) {
      setTestModal(m => ({...m, busy: false, error: e.message}));
    }
  }

  async function openRevisions(service) {
    try {
      const list = await request(`/pipeline/definitions/${service.id}/revisions`);
      setRevisionsDrawer({service, list});
    } catch (e) {
      message.error(e.message);
    }
  }

  function openConsumerDrawer(c = null) {
    setConsumerDrawer({consumer: c});
    consumerForm.setFieldsValue({
      name: c?.name || '',
      principal_id: c?.principal_id || undefined,
      service_ids: c?.service_ids || []
    });
  }

  async function saveConsumer() {
    const values = await consumerForm.validateFields();
    const existing = consumerDrawer?.consumer;
    const res = await mutate(
      () => request(`/pipeline/consumers${existing ? '/' + existing.id : ''}`, existing ? 'PUT' : 'POST', {
        name: values.name.trim(),
        principal_id: Number(values.principal_id),
        service_ids: values.service_ids,
        revisions: existing?.revisions || {}
      }),
      existing ? '消费授权已更新' : '消费应用已授权'
    );
    setConsumerDrawer(null);
    if (res?.token) setTokenModal(res);
    reload();
  }

  const serviceColumns = [
    {
      title: '数据服务',
      dataIndex: 'name',
      width: 260,
      render: (_, r) => (
        <NameCell
          icon={Webhook}
          title={r.name}
          sub={`#${r.id} · v${r.revision} · 契约 ${r.config?.contract_version || '1.0'}`}
          onClick={() => openServiceDrawer(r)}
        />
      )
    },
    {
      title: '来源数据源',
      width: 200,
      render: (_, r) => <span>{sourceMap.get(r.config?.datasource_id) || `#${r.config?.datasource_id}`}</span>
    },
    {
      title: '发布状态',
      width: 110,
      render: (_, r) => <StatusTag value={r.enabled ? 'online' : 'offline'}/>
    },
    {
      title: '配额与上限',
      width: 170,
      render: (_, r) => (
        <Space size={6}>
          <Tag bordered={false}>{r.config?.calls_per_minute ?? 30} 次/分</Tag>
          <Tag bordered={false}>≤ {fmtNum(r.config?.max_rows ?? 1000)} 行</Tag>
        </Space>
      )
    },
    {
      title: 'SQL 契约预览',
      width: 260,
      render: (_, r) => <Mono max={240}>{r.config?.sql || '—'}</Mono>
    },
    {
      title: '操作',
      width: 250,
      fixed: 'right',
      render: (_, r) => (
        <div className="table-actions">
          <Button size="small" type="text" onClick={() => openServiceDrawer(r)}>编辑</Button>
          {writable && <Button size="small" type="text" icon={<Play size={13}/>} onClick={() => openTestModal(r)}>测试</Button>}
          {writable && (
            <Button size="small" type="text" onClick={() => toggleRelease(r)}>
              {r.enabled ? '下线' : '发布'}
            </Button>
          )}
          <Button size="small" type="text" onClick={() => openRevisions(r)}>版本</Button>
          {writable && (
            <Popconfirm title={`确认归档服务「${r.name}」？`} description="历史修订与调用审计将被保留。" onConfirm={() => deleteService(r)}>
              <Button size="small" type="text" danger icon={<Trash2 size={13}/>}/>
            </Popconfirm>
          )}
        </div>
      )
    }
  ];

  const consumerColumns = [
    {
      title: '消费应用',
      dataIndex: 'name',
      width: 200,
      render: (name, c) => <NameCell icon={KeyRound} title={name} sub={`Consumer #${c.id}`}/>
    },
    {
      title: '已授权服务与固定修订',
      render: (_, c) => (
        <Space size={[4, 4]} wrap>
          {(c.service_ids || []).map(id => (
            <Tag key={id} color="blue" bordered={false}>
              {serviceMap.get(id) || `#${id}`} · v{c.revisions?.[id] ?? '?'}
            </Tag>
          ))}
        </Space>
      )
    },
    {
      title: '只读服务身份',
      width: 150,
      render: (_, c) => actorMap.get(c.principal_id) || `#${c.principal_id}`
    },
    {
      title: '状态',
      width: 100,
      render: (_, c) => <StatusTag value={c.enabled ? 'active' : 'missing'} label={c.enabled ? '有效' : '已撤销'}/>
    },
    {
      title: '操作',
      width: 210,
      render: (_, c) => isAdmin ? (
        <div className="table-actions">
          <Button size="small" type="text" disabled={!c.enabled} onClick={() => openConsumerDrawer(c)}>编辑</Button>
          <Popconfirm
            title="确认轮换此应用凭据？"
            description="旧凭据将立即失效，新凭据仅显示一次。"
            onConfirm={async () => {
              const r = await mutate(() => request(`/pipeline/consumers/${c.id}/rotate`, 'POST', {}), '凭据已轮换');
              if (r?.token) setTokenModal(r);
              reload();
            }}
          >
            <Button size="small" type="text" disabled={!c.enabled} icon={<RotateCw size={13}/>}>轮换</Button>
          </Popconfirm>
          <Popconfirm
            title={`确认撤销「${c.name}」的授权？`}
            onConfirm={async () => { await mutate(() => request(`/pipeline/consumers/${c.id}`, 'DELETE'), '授权已撤销'); reload(); }}
          >
            <Button size="small" type="text" danger disabled={!c.enabled}>撤销</Button>
          </Popconfirm>
        </div>
      ) : <span style={{color: 'var(--text-muted)', fontSize: 12}}>仅管理员可操作</span>
    }
  ];

  const callColumns = [
    {
      title: '数据服务',
      width: 220,
      render: (_, r) => <span>{serviceMap.get(r.service_id) || `服务 #${r.service_id}`} <Tag bordered={false}>v{r.revision}</Tag></span>
    },
    {
      title: '调用方',
      width: 170,
      render: (_, r) => r.consumer_id ? (consumerMap.get(r.consumer_id) || `应用 #${r.consumer_id}`) : <Tag bordered={false} color="geekblue">在线契约测试</Tag>
    },
    {title: '状态', width: 120, render: (_, r) => <StatusTag value={r.status}/>},
    {title: '耗时', width: 110, render: (_, r) => <span style={{fontVariantNumeric: 'tabular-nums'}}>{r.duration_ms} ms</span>},
    {title: '调用时间', width: 170, render: (_, r) => fmtTime(r.created_at)}
  ];

  return (
    <>
      <PageHeader
        title="数据服务"
        description="将经过测试的参数化只读 SQL 发布为版本化数据 API，统一管理消费应用凭据、限流策略与调用审计。"
        extra={
          <Space>
            <Button icon={<RefreshCw size={14}/>} onClick={reload} loading={loading}>刷新</Button>
            {isAdmin && tab === 'consumers' && (
              <Button icon={<KeyRound size={14}/>} onClick={() => openConsumerDrawer(null)}>授权消费应用</Button>
            )}
            {writable && (
              <Button type="primary" icon={<Plus size={15}/>} disabled={!sources.length} onClick={() => openServiceDrawer(null)}>
                新建数据服务
              </Button>
            )}
          </Space>
        }
        tabs={
          <Tabs
            activeKey={tab}
            onChange={setTab}
            items={[
              {key: 'catalog', label: `服务目录（${services.length}）`},
              {key: 'consumers', label: `消费应用与凭据（${consumers.length}）`},
              {key: 'calls', label: `调用日志（${calls.length}）`}
            ]}
          />
        }
      />

      <ErrorBanner error={error} onRetry={reload}/>

      <div className="stats-grid">
        <StatCard icon={Rocket} label="已发布服务" value={fmtNum(onlineCount)} hint={`共 ${services.length} 个服务契约`} tone="green" loading={loading}/>
        <StatCard icon={Webhook} label="待发布 / 草稿" value={fmtNum(services.length - onlineCount)} hint="发布前需先在线测试通过" tone="amber" loading={loading}/>
        <StatCard icon={KeyRound} label="有效消费应用" value={fmtNum(activeConsumers)} hint="绑定固定服务修订版本" tone="blue" loading={loading} onClick={() => setTab('consumers')}/>
        <StatCard icon={Activity} label="调用与测试记录" value={fmtNum(calls.length)} hint={calls.length ? `平均耗时 ${avgLatency} ms` : '暂无调用记录'} tone="purple" loading={loading} onClick={() => setTab('calls')}/>
      </div>

      {tab === 'catalog' && (
        <Panel flush>
          <div className="toolbar">
            <div className="toolbar-left">
              <Input.Search
                allowClear
                placeholder="搜索服务名称、契约版本或 SQL…"
                style={{width: 280}}
                value={search}
                onChange={e => setSearch(e.target.value)}
              />
              <Select
                style={{width: 136}}
                value={statusFilter}
                onChange={setStatusFilter}
                options={[
                  {value: 'all', label: '全部状态'},
                  {value: 'online', label: '已发布'},
                  {value: 'offline', label: '未发布'}
                ]}
              />
            </div>
            <div className="toolbar-right">
              <span className="toolbar-count">显示 {filteredServices.length} / {services.length} 项</span>
            </div>
          </div>

          {!loading && filteredServices.length === 0 ? (
            <EmptyState
              icon={Webhook}
              title={services.length ? '没有匹配的数据服务' : '尚未发布任何数据服务'}
              description={services.length
                ? '调整搜索关键词或发布状态筛选条件后重试。'
                : '将常用的只读查询封装为受控 API，支持参数校验、每分钟限流、固定修订版本与消费方 Bearer 鉴权。'}
              steps={!services.length ? ['编写参数化 SELECT', '执行在线契约测试', '发布上线并授权应用'] : undefined}
              action={
                services.length ? (
                  <Button onClick={() => { setSearch(''); setStatusFilter('all'); }}>重置筛选</Button>
                ) : writable ? (
                  <Button type="primary" icon={<Plus size={15}/>} disabled={!sources.length} onClick={() => openServiceDrawer(null)}>
                    创建第一个数据服务
                  </Button>
                ) : null
              }
            />
          ) : (
            <Table {...tableProps(filteredServices, {loading, columns: serviceColumns})}/>
          )}
        </Panel>
      )}

      {tab === 'consumers' && (
        <Panel flush>
          <div className="toolbar">
            <div className="toolbar-left">
              <span style={{fontSize: 13, color: 'var(--text-secondary)', display: 'inline-flex', alignItems: 'center', gap: 6}}>
                <ShieldCheck size={15}/> 消费应用通过固定服务修订调用 <code className="mono">POST /api/data-services/&#123;id&#125;/invoke</code>
              </span>
            </div>
            <div className="toolbar-right">
              {isAdmin && <Button type="primary" size="small" icon={<Plus size={14}/>} onClick={() => openConsumerDrawer(null)}>授权消费应用</Button>}
            </div>
          </div>
          {!loading && consumers.length === 0 ? (
            <EmptyState
              icon={KeyRound}
              title="暂无已授权的消费应用"
              description={isAdmin ? '为外部系统或 BI 看板签发一次性 Bearer 凭据，并按只读成员身份限制访问范围。' : '当前角色无法管理消费凭据，请联系管理员配置授权应用。'}
              action={isAdmin && <Button type="primary" icon={<KeyRound size={14}/>} onClick={() => openConsumerDrawer(null)}>授权消费应用</Button>}
            />
          ) : (
            <Table {...tableProps(consumers, {loading, columns: consumerColumns})}/>
          )}
        </Panel>
      )}

      {tab === 'calls' && (
        <Panel flush>
          {!loading && calls.length === 0 ? (
            <EmptyState
              icon={Activity}
              title="暂无服务调用或测试日志"
              description="在服务目录中点击「测试」，或外部应用通过 Bearer Token 调用接口后，每次执行的耗时与状态都会记录在此。"
              action={<Button onClick={() => setTab('catalog')}>返回服务目录</Button>}
            />
          ) : (
            <Table {...tableProps(calls, {loading, columns: callColumns})}/>
          )}
        </Panel>
      )}

      {/* 创建 / 编辑数据服务 Drawer */}
      <Drawer
        title={drawer?.service ? `编辑数据服务 · ${drawer.service.name}` : '新建数据服务'}
        open={!!drawer}
        onClose={() => setDrawer(null)}
        width={640}
        extra={
          <Space>
            <Button onClick={() => setDrawer(null)}>取消</Button>
            <Button type="primary" disabled={!writable} onClick={saveService}>
              {drawer?.service ? '保存新修订' : '创建服务'}
            </Button>
          </Space>
        }
      >
        <Alert
          type="info"
          showIcon
          style={{marginBottom: 16}}
          message="服务发布前必须先通过在线测试；当前禁用结果缓存，每次调用实时鉴权并按只读事务执行。"
        />
        <Form form={form} layout="vertical">
          <Form.Item label="服务名称" name="name" rules={[{required: true, message: '请输入服务名称'}]}>
            <Input placeholder="例如：按渠道查询月度实付金额"/>
          </Form.Item>
          <div style={{display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12}}>
            <Form.Item label="数据源" name="datasource_id" rules={[{required: true, message: '请选择数据源'}]}>
              <Select options={sources.map(s => ({value: s.id, label: `${s.name}（${s.purpose}）`}))}/>
            </Form.Item>
            <Form.Item label="外部契约版本" name="contract_version" rules={[{required: true, message: '请输入版本号'}]}>
              <Input placeholder="1.0"/>
            </Form.Item>
            <Form.Item label="限流（次 / 分钟 / 应用）" name="calls_per_minute" rules={[{required: true}]}>
              <InputNumber min={1} max={300} style={{width: '100%'}}/>
            </Form.Item>
            <Form.Item label="单次最多返回行数" name="max_rows" rules={[{required: true}]}>
              <InputNumber min={1} max={10000} style={{width: '100%'}}/>
            </Form.Item>
          </div>
          <Form.Item
            label="参数化只读 SQL（使用 :param 占位符）"
            name="sql"
            rules={[{required: true, message: '请输入 SELECT SQL'}]}
          >
            <Input.TextArea rows={7} spellCheck={false} style={{fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: 13}}/>
          </Form.Item>
          <Form.Item
            label="参数契约（JSON Schema / 键值定义）"
            name="parameters_json"
            extra="例如：{} 或 {&quot;limit_n&quot;: {&quot;type&quot;: &quot;integer&quot;, &quot;required&quot;: false, &quot;default&quot;: 10}}"
          >
            <Input.TextArea rows={4} spellCheck={false} style={{fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: 12.5}}/>
          </Form.Item>
        </Form>
      </Drawer>

      {/* 在线测试 Modal */}
      <Modal
        title={`在线测试 · ${testModal?.service?.name || ''}`}
        open={!!testModal}
        onCancel={() => setTestModal(null)}
        width={760}
        footer={[
          <Button key="close" onClick={() => setTestModal(null)}>关闭</Button>,
          <Button key="run" type="primary" icon={<Play size={14}/>} loading={testModal?.busy} onClick={runServiceTest}>
            执行契约测试
          </Button>
        ]}
      >
        {testModal && (
          <Space direction="vertical" style={{width: '100%'}} size={14}>
            <div>
              <div style={{fontSize: 12.5, color: 'var(--text-muted)', marginBottom: 6}}>SQL 契约</div>
              <CodeBlock maxHeight={140}>{testModal.service.config?.sql}</CodeBlock>
            </div>
            <div>
              <div style={{fontSize: 12.5, color: 'var(--text-muted)', marginBottom: 6}}>输入参数（JSON）</div>
              <Input.TextArea
                rows={4}
                spellCheck={false}
                style={{fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace'}}
                value={testModal.params}
                onChange={e => setTestModal(m => ({...m, params: e.target.value}))}
              />
            </div>
            {testModal.error && <Alert type="error" showIcon message={testModal.error}/>}
            {testModal.result && (
              <div>
                <div style={{display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8, fontSize: 13}}>
                  <Tag color="success" icon={<CheckCircle2 size={12} style={{verticalAlign: '-2px', marginRight: 4}}/>}>测试通过</Tag>
                  <span>{testModal.result.row_count} 行{testModal.result.truncated ? '（已截断）' : ''}</span>
                  <span>·</span>
                  <span>{testModal.result.duration_ms} ms</span>
                </div>
                <Table
                  size="small"
                  pagination={false}
                  scroll={{x: 'max-content', y: 240}}
                  dataSource={(testModal.result.rows || []).map((row, idx) => ({key: idx, row}))}
                  columns={(testModal.result.columns || []).map((col, idx) => ({
                    title: col, key: col, render: (_, r) => cellValue(r.row[idx])
                  }))}
                />
              </div>
            )}
          </Space>
        )}
      </Modal>

      {/* 版本历史 Drawer */}
      <Drawer
        title={`修订历史 · ${revisionsDrawer?.service?.name || ''}`}
        open={!!revisionsDrawer}
        onClose={() => setRevisionsDrawer(null)}
        width={620}
      >
        <Space direction="vertical" style={{width: '100%'}} size={14}>
          {(revisionsDrawer?.list || []).map((rev, idx) => (
            <Panel key={rev.id || idx} title={`修订 v${rev.revision ?? idx + 1}`} extra={<span style={{fontSize: 12, color: 'var(--text-muted)'}}>{fmtTime(rev.created_at)}</span>}>
              <CodeBlock language="json" maxHeight={220}>{JSON.stringify(rev.snapshot || rev, null, 2)}</CodeBlock>
            </Panel>
          ))}
        </Space>
      </Drawer>

      {/* 消费应用授权 Drawer */}
      <Drawer
        title={consumerDrawer?.consumer ? '编辑消费应用授权' : '授权消费应用'}
        open={!!consumerDrawer}
        onClose={() => setConsumerDrawer(null)}
        width={520}
        extra={
          <Space>
            <Button onClick={() => setConsumerDrawer(null)}>取消</Button>
            <Button type="primary" onClick={saveConsumer}>保存授权</Button>
          </Space>
        }
      >
        <Form form={consumerForm} layout="vertical">
          <Form.Item label="应用名称" name="name" rules={[{required: true, message: '请输入应用名称'}]}>
            <Input placeholder="例如：经营驾驶舱 BI"/>
          </Form.Item>
          <Form.Item label="只读服务身份" name="principal_id" rules={[{required: true, message: '请选择只读成员'}]}>
            <Select
              disabled={!!consumerDrawer?.consumer}
              placeholder="选择只读角色成员"
              options={actors.filter(a => a.role === 'viewer').map(a => ({value: a.id, label: `${a.display_name}（${a.username || a.role}）`}))}
            />
          </Form.Item>
          <Form.Item label="授权服务范围" name="service_ids" rules={[{required: true, message: '至少选择一个数据服务'}]}>
            <Select mode="multiple" placeholder="选择允许调用的数据服务" options={services.map(s => ({value: s.id, label: `${s.name}（v${s.revision}）`}))}/>
          </Form.Item>
        </Form>
      </Drawer>

      {/* 一次性凭据展示 Modal */}
      <Modal
        title="消费凭据（仅显示本次）"
        open={!!tokenModal}
        onCancel={() => setTokenModal(null)}
        footer={<Button type="primary" onClick={() => setTokenModal(null)}>我已妥善保存</Button>}
        width={580}
      >
        {tokenModal && (
          <Space direction="vertical" style={{width: '100%'}} size={12}>
            <Alert type="warning" showIcon message="关闭窗口后将无法再次读取明文凭据；如遗失请使用「轮换」重新生成。"/>
            <CodeBlock language="text">{tokenModal.token}</CodeBlock>
            <div style={{fontSize: 12.5, color: 'var(--text-muted)'}}>调用示例：</div>
            <CodeBlock language="bash">
              {`curl -X POST ${location.origin}/api/data-services/<服务ID>/invoke \\\n  -H "Authorization: Bearer ${tokenModal.token}" \\\n  -H "Content-Type: application/json" \\\n  -d '{"parameters": {}}'`}
            </CodeBlock>
          </Space>
        )}
      </Modal>
    </>
  );
}
