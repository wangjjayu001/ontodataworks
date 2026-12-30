import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {
  Alert, Button, Checkbox, Collapse, Descriptions, Drawer, Form, Input, Modal,
  Select, Space, Spin, Table, Tabs, Tag, Tooltip
} from 'antd';
import {
  AlertTriangle, CheckCircle2, ClipboardCheck, Database, FileText, GitBranch,
  Layers3, Network, Plus, RefreshCw, Search, Settings2, ShieldCheck, Sparkles, Upload
} from 'lucide-react';
import {readSemanticDeployment, semanticActivationCommand} from '../../semanticDeployment.js';
import {prepareSemanticSave, semanticSaveProblems} from '../../semanticMaintenance.js';
import {assetGroups, assetLabel, createSemanticDraft, datasetLabel, expressionLabel, maintenanceIssues, typeTitles} from '../../semanticUiModel.js';
import {SOURCE_MAX_BYTES, decodeSourceFile, inspectSourceText} from '../../sourceArchive.js';
import {
  CodeBlock, EmptyState, ErrorBanner, KeyValue, Mono, NameCell, PageHeader,
  Panel, StatCard, StatusTag, fmtNum, fmtTime, tableProps, useWorkspace
} from '../ui.jsx';

const unwrap = d => d?.data ?? d;
const clone = v => JSON.parse(JSON.stringify(v));
const genKey = () => globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
const WORKFLOW = {DRAFT: ['草稿', 'default'], IN_REVIEW: ['审核中', 'processing'], APPROVED: ['已批准', 'success'], REJECTED: ['已驳回', 'error'], WITHDRAWN: ['已撤回', 'default']};
const VALIDATION = {PASS: ['核验通过', 'success'], FAIL: ['核验失败', 'error'], UNKNOWN: ['未确认', 'warning'], NOT_RUN: ['待核验', 'default']};

export function SemanticAssetsPage() {
  const {request, refresh, role, message} = useWorkspace();
  const isAdmin = role === 'admin';
  const isGuest = role === 'guest';

  const [tab, setTab] = useState('business');
  const [type, setType] = useState('metric');
  const [query, setQuery] = useState('');
  const [maintFilter, setMaintFilter] = useState('all');

  const [overview, setOverview] = useState(null);
  const [assets, setAssets] = useState([]);
  const [allAssets, setAllAssets] = useState([]);
  const [templates, setTemplates] = useState(null);
  const [snapshots, setSnapshots] = useState([]);
  const [releases, setReleases] = useState([]);
  const [indices, setIndices] = useState([]);
  const [users, setUsers] = useState([]);
  const [policies, setPolicies] = useState([]);
  const [assignments, setAssignments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const [detail, setDetail] = useState(null);
  const [detailTab, setDetailTab] = useState('def');
  const [editor, setEditor] = useState(null);
  const [probeOpen, setProbeOpen] = useState(false);

  const [pubScope, setPubScope] = useState('local_validation');
  const [depStates, setDepStates] = useState({});
  const [rebuildReason, setRebuildReason] = useState('');
  const [pubReason, setPubReason] = useState('');

  const [assignForm, setAssignForm] = useState({user_id: '', role: 'STEWARD', asset_id: '*', active: true});
  const [policyForm, setPolicyForm] = useState({policy_id: '', description: '', allowed_user_ids: [], allowed_roles: [], allow_execution: false});

  const command = useCallback((path, body, version) => request('/semantic' + path, 'POST', body, {
    headers: {'Idempotency-Key': genKey(), ...(version !== undefined ? {'If-Match': String(version)} : {})}
  }), [request]);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const paths = ['/overview', '/assets', '/templates', '/maintenance-context', '/releases', '/index-snapshots', ...(isGuest ? [] : ['/users']), '/policies', '/assignments'];
      const results = await Promise.all(paths.map(p => request('/semantic' + p).then(unwrap).catch(() => ({items: []}))));
      const [ov, list, ts, maint, rs, ix] = results;
      const [us, ps, as] = isGuest ? [{items: []}, results[6], results[7]] : results.slice(6);
      setOverview(ov);
      setAssets(list?.items || []);
      setAllAssets(maint?.assets || list?.items || []);
      setTemplates(ts);
      setSnapshots(maint?.snapshots || []);
      setReleases(rs?.items || []);
      setIndices(ix?.items || []);
      setUsers(us?.items || []);
      setPolicies(ps?.items || []);
      setAssignments(as?.items || []);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [request, isGuest]);

  const loadDeployment = useCallback(async scope => {
    setDepStates(prev => ({...prev, [scope]: {loading: true, error: '', current: null}}));
    try {
      if (scope === 'local_validation' && !isAdmin) throw new Error('本地技术验证部署仅对管理员开放。');
      const current = await readSemanticDeployment(request, scope);
      setDepStates(prev => ({...prev, [scope]: {loading: false, error: '', current}}));
      return current;
    } catch (e) {
      setDepStates(prev => ({...prev, [scope]: {loading: false, error: e.message, current: null}}));
      throw e;
    }
  }, [request, isAdmin]);

  useEffect(() => { load(); }, [load, refresh]);
  useEffect(() => { if (tab === 'publication') loadDeployment(pubScope).catch(() => {}); }, [tab, pubScope, loadDeployment, refresh]);

  const context = useMemo(() => ({assets: allAssets, currentAssets: assets, snapshots, users, policies}), [allAssets, assets, snapshots, users, policies]);

  async function perform(fn, successMsg) {
    setBusy(true);
    setError('');
    try {
      const val = unwrap(await fn());
      if (successMsg) message.success(successMsg);
      await load();
      return val;
    } catch (e) {
      setError(e.message);
      message.error(e.message);
      throw e;
    } finally {
      setBusy(false);
    }
  }

  async function openDetail(item) {
    try {
      const res = unwrap(await request(`/semantic/assets/${encodeURIComponent(item.asset_ref.asset_id)}?revision=${item.asset_ref.revision}`));
      setDetail(res);
      setDetailTab('def');
    } catch (e) {
      message.error(e.message);
    }
  }

  function startCreate(chosenType = type || 'metric', metric = null) {
    const base = templates?.templates?.[chosenType] || Object.values(templates?.templates || {})[0];
    if (!base) { message.warning('尚未读取空间模板，请刷新重试'); return; }
    const draft = createSemanticDraft({...base, asset_type: chosenType});
    if (metric && chosenType === 'binding') {
      draft.spec.metric_ref = {workspace_id: metric.workspace_id, asset_id: metric.asset_id, asset_type: 'metric', revision: metric.revision};
      draft.name = `${metric.name}物理映射`;
    }
    setEditor({asset: draft, existing: null});
  }

  function startEdit(item) {
    if (!item?.governance_record) { message.info('历史修订仅支持查看，请打开最新修订编辑'); return; }
    setEditor({asset: clone(item.asset_revision), existing: item});
    setDetail(null);
  }

  const filtered = useMemo(() => {
    const groupTypes = assetGroups[tab] || [];
    const q = query.trim().toLowerCase();
    return assets.filter(item => {
      const a = item.asset_revision;
      if (!groupTypes.includes(a.asset_type)) return false;
      if (type && a.asset_type !== type) return false;
      if (q && !`${a.name} ${a.asset_id} ${a.definition || ''} ${(a.aliases || []).map(x => x.text).join(' ')}`.toLowerCase().includes(q)) return false;
      if (maintFilter === 'missing' && maintenanceIssues(a, context).length === 0) return false;
      return true;
    });
  }, [assets, tab, type, query, maintFilter, context]);

  const totalAuthority = Object.values(overview?.counts || {}).reduce((s, n) => s + (Number(n) || 0), 0);
  const depState = depStates[pubScope];
  const deployment = depState?.current?.deployment;
  const scopedReleases = releases.filter(r => r.scope === pubScope);

  const assetColumns = [
    {
      title: '语义资产',
      width: 300,
      render: (_, item) => {
        const a = item.asset_revision;
        return (
          <NameCell
            icon={Network}
            title={a.name}
            sub={a.asset_id}
            onClick={() => openDetail(item)}
          />
        );
      }
    },
    {
      title: tab === 'physical' ? '绑定指标 → 物理表' : '口径 / 计算含义',
      width: 260,
      render: (_, item) => {
        const a = item.asset_revision;
        if (a.asset_type === 'binding') {
          return (
            <div>
              <div style={{fontSize: 13, fontWeight: 500}}>{assetLabel(a.spec?.metric_ref, context)}</div>
              <div style={{fontSize: 11.5, color: 'var(--text-muted)'}}>{datasetLabel(a.spec?.base_dataset_ref, context)}</div>
            </div>
          );
        }
        const summary = a.asset_type === 'metric'
          ? expressionLabel(a.spec?.expression, context)
          : a.asset_type === 'entity'
            ? (a.spec?.grain || a.definition)
            : (a.definition || typeTitles[a.asset_type]);
        return <Tooltip title={a.definition || summary}><span style={{fontSize: 12.5, color: 'var(--text-secondary)', display: 'block', maxWidth: 245, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap'}}>{summary}</span></Tooltip>;
      }
    },
    {
      title: '修订',
      width: 76,
      render: (_, item) => <Tag bordered={false}>r{item.asset_revision.revision}</Tag>
    },
    {
      title: '治理与核验',
      width: 175,
      render: (_, item) => {
        const g = item.governance_record || {};
        const [wl, wc] = WORKFLOW[g.workflow_state] || [g.workflow_state || '草稿', 'default'];
        const [vl, vc] = VALIDATION[g.validation_state] || [g.validation_state || '待核验', 'default'];
        return (
          <Space size={4}>
            <Tag bordered={false} color={wc} style={{marginInlineEnd: 0}}>{wl}</Tag>
            <Tag bordered={false} color={vc} style={{marginInlineEnd: 0}}>{vl}</Tag>
          </Space>
        );
      }
    },
    {
      title: '维护完整度',
      width: 135,
      render: (_, item) => {
        const issues = maintenanceIssues(item.asset_revision, context);
        return issues.length ? (
          <Tooltip title={issues.join('；')}>
            <Tag bordered={false} color="warning">{issues.length} 项待补</Tag>
          </Tooltip>
        ) : <Tag bordered={false} color="success">基础齐备</Tag>;
      }
    },
    {
      title: '操作',
      width: 145,
      fixed: 'right',
      render: (_, item) => (
        <div className="table-actions">
          <Button size="small" type="text" onClick={() => openDetail(item)}>详情</Button>
          {!isGuest && <Button size="small" type="text" disabled={!item.governance_record} onClick={() => startEdit(item)}>编辑</Button>}
        </div>
      )
    }
  ];

  const handleTabChange = next => {
    setTab(next);
    setType(next === 'business' ? 'metric' : next === 'physical' ? 'binding' : next === 'sources' ? 'source' : next === 'modeling' ? 'entity' : '');
    setQuery('');
    setMaintFilter('all');
  };

  return (
    <>
      <PageHeader
        title="语义资产"
        description="统一管理指标口径、物理映射、表字段目录、证据链与快照发布。本地核验不等于生产审批。"
        extra={
          <Space>
            <Button icon={<Search size={14}/>} onClick={() => setProbeOpen(true)}>试问召回</Button>
            <Button icon={<RefreshCw size={14}/>} loading={loading} onClick={() => { load(); if (tab === 'publication') loadDeployment(pubScope).catch(() => {}); }}>刷新</Button>
            {assetGroups[tab] && isAdmin && (
              <Button type="primary" icon={<Plus size={15}/>} disabled={!templates || busy} onClick={() => startCreate()}>
                新建{typeTitles[type] || '语义资产'}
              </Button>
            )}
          </Space>
        }
        tabs={
          <Tabs
            activeKey={tab}
            onChange={handleTabChange}
            items={[
              {key: 'business', label: '指标与维度'},
              {key: 'physical', label: '数据实现'},
              {key: 'catalog', label: `表字段目录（${snapshots.length}）`},
              {key: 'sources', label: '来源与证据'},
              {key: 'modeling', label: '高级建模'},
              {key: 'publication', label: '验证与发布'},
              {key: 'settings', label: '治理设置'}
            ]}
          />
        }
      />

      <ErrorBanner error={error} onRetry={load}/>

      <div className="stats-grid">
        <StatCard icon={Layers3} label="权威修订总量" value={fmtNum(totalAuthority)} hint={`指标 ${overview?.counts?.metric ?? 0} · 映射 ${overview?.counts?.binding ?? 0} · 实体 ${overview?.counts?.entity ?? 0}`} tone="blue" loading={loading}/>
        <StatCard icon={Database} label="目录快照" value={fmtNum(snapshots.length)} hint="已采集并固化的物理表目录" tone="purple" loading={loading} onClick={() => setTab('catalog')}/>
        <StatCard icon={ClipboardCheck} label="来源问题记录" value={fmtNum(overview?.issues?.length ?? 0)} hint={overview?.issues?.[0] || '来源摘要无异常'} tone="amber" loading={loading}/>
        <StatCard icon={ShieldCheck} label="生产可执行路径" value={fmtNum(overview?.production_ready_paths ?? 0)} hint="仅本地验证不代表生产批准" tone="green" loading={loading} onClick={() => setTab('publication')}/>
      </div>

      {/* 资产列表页签（business / physical / sources / modeling） */}
      {assetGroups[tab] && (
        <Panel flush>
          <div className="toolbar">
            <div className="toolbar-left">
              <Input.Search allowClear placeholder="搜索业务名称、定义、别名或 ID…" style={{width: 280}} value={query} onChange={e => setQuery(e.target.value)}/>
              <Select
                style={{width: 170}}
                value={type}
                onChange={setType}
                options={assetGroups[tab].map(id => ({value: id, label: `${typeTitles[id]}（${overview?.counts?.[id] ?? 0}）`}))}
              />
              <Select
                style={{width: 130}}
                value={maintFilter}
                onChange={setMaintFilter}
                options={[{value: 'all', label: '全部状态'}, {value: 'missing', label: '有维护缺项'}]}
              />
            </div>
            <div className="toolbar-right">
              <span className="toolbar-count">共 {filtered.length} 项</span>
            </div>
          </div>

          {!loading && filtered.length === 0 ? (
            <EmptyState
              icon={Network}
              title="当前条件下没有语义资产"
              description="调整资产类型或搜索关键词，或由管理员新建一条权威业务定义。"
              action={isAdmin && <Button type="primary" icon={<Plus size={14}/>} onClick={() => startCreate()}>新建{typeTitles[type] || '资产'}</Button>}
            />
          ) : (
            <Table {...tableProps(filtered, {loading, columns: assetColumns, rowKey: r => r.asset_revision.asset_id})}/>
          )}
        </Panel>
      )}

      {/* 表字段目录页签 */}
      {tab === 'catalog' && <CatalogSnapshotsPanel snapshots={snapshots} loading={loading}/>}

      {/* 验证与发布页签 */}
      {tab === 'publication' && (
        <Space direction="vertical" style={{width: '100%'}} size={16}>
          <Panel
            title="当前环境激活指针"
            extra={
              <Select
                style={{width: 210}}
                value={pubScope}
                onChange={setPubScope}
                options={[{value: 'local_validation', label: '本地技术验证 (local_validation)'}, {value: 'production', label: '生产发布 (production)'}]}
              />
            }
          >
            {depState?.loading ? <Spin/> : depState?.error ? (
              <Alert type="warning" showIcon message={depState.error} action={<Button size="small" onClick={() => loadDeployment(pubScope).catch(() => {})}>重试</Button>}/>
            ) : deployment ? (
              <KeyValue
                columns={2}
                items={[
                  ['环境范围', deployment.scope],
                  ['Manifest 类型', deployment.manifest_kind || '—'],
                  ['Release ID', <Mono key="r" max={280}>{deployment.release_id || '—'}</Mono>],
                  ['Index Snapshot', <Mono key="i" max={280}>{deployment.index_snapshot_ref?.id || deployment.index_snapshot_id || '—'}</Mono>],
                  ['Release Hash', <Mono key="h" max={280}>{deployment.release_hash || '—'}</Mono>],
                  ['激活时间', fmtTime(deployment.activated_at)]
                ]}
              />
            ) : <EmptyState compact icon={GitBranch} title="当前环境尚未激活快照" description="可先封存发布并构建索引，或由管理员基于当前草稿重建本地测试快照。"/>}
          </Panel>

          {pubScope === 'local_validation' && isAdmin && (
            <Panel title="用当前草稿重建并激活本地测试快照">
              <Space direction="vertical" style={{width: '100%'}} size={10}>
                <Alert type="info" showIcon message="将显式选取当前 DRAFT 编辑头及其依赖，生成本地技术测试快照并原子激活（不创建业务审批）。"/>
                <Input.TextArea rows={2} placeholder="填写本次本地验证理由（必填）…" value={rebuildReason} onChange={e => setRebuildReason(e.target.value)}/>
                <div>
                  <Button
                    type="primary"
                    loading={busy}
                    disabled={!rebuildReason.trim() || !depState?.current || !!depState?.error}
                    onClick={async () => {
                      const current = await loadDeployment('local_validation');
                      await perform(() => command('/deployments/local_validation/rebuild', {
                        scope: 'local_validation',
                        draft_asset_refs: assets.filter(i => i.governance_record?.workflow_state === 'DRAFT').map(i => i.asset_ref),
                        expected_pointer_version: current.pointerVersion,
                        reason: rebuildReason
                      }, current.pointerVersion), '本地测试快照已重建并激活');
                      loadDeployment('local_validation').catch(() => {});
                    }}
                  >
                    重建并激活本地测试快照
                  </Button>
                </div>
              </Space>
            </Panel>
          )}

          <Panel
            title={`快照发布与索引（${scopedReleases.length}）`}
            extra={
              <Space>
                <Input size="small" style={{width: 240}} placeholder="封存 / 激活操作理由…" value={pubReason} onChange={e => setPubReason(e.target.value)}/>
                <Button size="small" type="primary" disabled={busy || !pubReason.trim() || isGuest} onClick={() => perform(() => command('/releases', {scope: pubScope, reason: pubReason}), '资产快照已封存').catch(() => {})}>
                  封存当前资产快照
                </Button>
              </Space>
            }
          >
            {!scopedReleases.length ? (
              <EmptyState compact icon={Layers3} title="当前环境尚无已封存发布" description="输入操作理由后点击「封存当前资产快照」即可创建不可变发布包。"/>
            ) : (
              <Space direction="vertical" style={{width: '100%'}} size={12}>
                {scopedReleases.map(item => {
                  const r = item.release;
                  const matching = indices.filter(i => i.index_snapshot.release_id === r.id && i.index_snapshot.release_hash === item.release_ref.content_hash);
                  return (
                    <div key={r.id} style={{padding: 14, borderRadius: 10, border: '1px solid var(--border)', background: 'var(--surface-subtle)'}}>
                      <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap'}}>
                        <Space>
                          <Mono max={280}>{r.id}</Mono>
                          <Tag bordered={false}>{r.items?.length ?? 0} 项资产</Tag>
                          <span style={{fontSize: 12, color: 'var(--text-muted)'}}>{fmtTime(r.created_at)}</span>
                        </Space>
                        <Button size="small" disabled={busy || isGuest} onClick={() => perform(() => command('/index-builds', {release_ref: item.release_ref}), '索引构建完成').catch(() => {})}>
                          构建索引
                        </Button>
                      </div>
                      {matching.length > 0 && (
                        <div style={{marginTop: 10, display: 'flex', flexDirection: 'column', gap: 6}}>
                          {matching.map(idx => (
                            <div key={idx.index_snapshot.id} style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '6px 10px', borderRadius: 8, background: 'var(--surface)', border: '1px solid var(--border)'}}>
                              <Space size={8}>
                                <CheckCircle2 size={14} style={{color: 'var(--success)'}}/>
                                <Mono max={240}>{idx.index_snapshot.id}</Mono>
                              </Space>
                              <Button
                                size="small"
                                disabled={busy || !pubReason.trim() || !depState?.current || !!depState?.error}
                                onClick={async () => {
                                  const cur = await loadDeployment(item.scope);
                                  const act = semanticActivationCommand(item.scope, cur, item, idx, pubReason);
                                  await perform(() => command(act.path, act.body, act.version), '快照已激活');
                                  loadDeployment(item.scope).catch(() => {});
                                }}
                              >
                                {deployment?.index_snapshot_ref?.id === idx.index_snapshot.id ? '重新激活' : '激活 / 回滚'}
                              </Button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </Space>
            )}
          </Panel>
        </Space>
      )}

      {/* 治理设置页签 */}
      {tab === 'settings' && (
        <div className="two-col">
          <Panel title="职责分派（业务 / 数据负责人）">
            {isAdmin && (
              <Space direction="vertical" style={{width: '100%', marginBottom: 14}} size={8}>
                <div style={{display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8}}>
                  <Select placeholder="选择成员" value={assignForm.user_id || undefined} onChange={v => setAssignForm(f => ({...f, user_id: v}))} options={users.map(u => ({value: u.id, label: `${u.display_name} (${u.username})`}))}/>
                  <Select value={assignForm.role} onChange={v => setAssignForm(f => ({...f, role: v}))} options={[{value: 'STEWARD', label: '维护者'}, {value: 'BUSINESS_OWNER', label: '业务负责人'}, {value: 'DATA_OWNER', label: '数据负责人'}, {value: 'PUBLISHER', label: '发布者'}]}/>
                </div>
                <Space>
                  <Select style={{width: 240}} value={assignForm.asset_id} onChange={v => setAssignForm(f => ({...f, asset_id: v}))} options={[{value: '*', label: '当前空间全部资产'}, ...allAssets.map(a => ({value: a.asset_ref.asset_id, label: a.asset_revision.name}))]}/>
                  <Button type="primary" disabled={busy || !assignForm.user_id} onClick={() => perform(() => command('/assignments', assignForm), '职责分派已保存').catch(() => {})}>添加职责</Button>
                </Space>
              </Space>
            )}
            <Table {...tableProps(assignments, {
              rowKey: (r, i) => `${r.user_id}-${r.role}-${r.asset_id}-${i}`,
              columns: [
                {title: '成员', render: (_, a) => users.find(u => String(u.id) === String(a.user_id))?.display_name || a.user_id},
                {title: '职责', dataIndex: 'role', render: r => <Tag color="blue" bordered={false}>{r}</Tag>},
                {title: '范围', render: (_, a) => a.asset_id === '*' ? '全部资产' : <Mono max={160}>{a.asset_id}</Mono>},
                {title: '状态', render: (_, a) => <StatusTag value={a.active ? 'active' : 'missing'} label={a.active ? '有效' : '停用'}/>}
              ]
            })}/>
          </Panel>

          <Panel title="语义访问政策">
            {isAdmin && (
              <Space direction="vertical" style={{width: '100%', marginBottom: 14}} size={8}>
                <div style={{display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8}}>
                  <Input placeholder="政策 ID（如 commerce-read）" value={policyForm.policy_id} onChange={e => setPolicyForm(f => ({...f, policy_id: e.target.value}))}/>
                  <Input placeholder="政策说明" value={policyForm.description} onChange={e => setPolicyForm(f => ({...f, description: e.target.value}))}/>
                </div>
                <Select mode="multiple" placeholder="选择允许读取的成员" style={{width: '100%'}} value={policyForm.allowed_user_ids} onChange={v => setPolicyForm(f => ({...f, allowed_user_ids: v}))} options={users.map(u => ({value: u.id, label: u.display_name}))}/>
                <div>
                  <Button type="primary" disabled={busy || !policyForm.policy_id.trim() || !policyForm.allowed_user_ids.length} onClick={() => perform(() => command('/policies', policyForm), '政策新修订已创建').catch(() => {})}>
                    创建政策修订
                  </Button>
                </div>
              </Space>
            )}
            {policies.length ? (
              <Collapse size="small" items={policies.map((p, i) => ({
                key: i,
                label: `${p.policy_ref.policy_id} @ r${p.policy_ref.revision}`,
                children: <CodeBlock language="json" maxHeight={180}>{JSON.stringify(p.content, null, 2)}</CodeBlock>
              }))}/>
            ) : <EmptyState compact icon={ShieldCheck} title="暂无语义访问政策" description="资产可引用访问政策控制读取可见范围。"/>}
          </Panel>
        </div>
      )}

      {/* 资产详情抽屉 */}
      <AssetDetailDrawer
        detail={detail}
        detailTab={detailTab}
        onTabChange={setDetailTab}
        context={context}
        releases={releases}
        isAdmin={isAdmin}
        isGuest={isGuest}
        busy={busy}
        request={request}
        command={command}
        onOpenRevision={openDetail}
        onEdit={() => startEdit(detail)}
        onNewBinding={metric => { setDetail(null); startCreate('binding', metric); }}
        onGovernance={async (action, decision, reason, reviewRole) => {
          const a = detail.asset_revision, g = detail.governance_record;
          await perform(() => command(`/governance/${encodeURIComponent(a.asset_id)}/${action}`, {
            target_ref: detail.asset_ref, content_hash: detail.content_hash, dependency_hash: g.dependency_hash,
            expected_record_version: g.record_version, reason, decision, reviewer_role: reviewRole
          }, g.record_version), action === 'verify' ? '核验已完成' : '治理操作已记录');
          await openDetail(detail);
        }}
        onClose={() => setDetail(null)}
      />

      {/* 新建 / 编辑语义资产抽屉 */}
      {editor && (
        <AssetEditorDrawer
          editor={editor}
          templates={templates}
          context={context}
          busy={busy}
          onClose={() => setEditor(null)}
          onSave={async (draftAsset, changeReason) => {
            const prepared = prepareSemanticSave(draftAsset);
            const problems = semanticSaveProblems(prepared);
            if (problems.length) { message.error('保存前请先：' + problems.join('；')); return; }
            if (prepared.asset_type === 'evidence' && prepared.spec?.excerpt) {
              const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(prepared.spec.excerpt));
              prepared.spec.fragment_sha256 = Array.from(new Uint8Array(digest), v => v.toString(16).padStart(2, '0')).join('');
            }
            const isNew = !editor.existing;
            const body = {
              asset_revision: isNew ? prepared : {...prepared, revision: editor.existing.asset_ref.revision + 1},
              attachments: [],
              ...(isNew ? {} : {base_revision: editor.existing.asset_ref.revision, expected_record_version: editor.existing.governance_record.record_version, change_reason: changeReason})
            };
            const saved = await perform(
              () => command(isNew ? '/assets' : `/assets/${encodeURIComponent(prepared.asset_id)}/revisions`, body, editor.existing?.governance_record.record_version),
              '新修订已保存为草稿'
            );
            setEditor(null);
            if (saved?.asset_ref) openDetail(saved);
          }}
        />
      )}

      {/* 试问召回抽屉 */}
      <RecallProbeDrawer open={probeOpen} onClose={() => setProbeOpen(false)} command={command} context={context}/>
    </>
  );
}

function CatalogSnapshotsPanel({snapshots, loading}) {
  const [snapIdx, setSnapIdx] = useState(0);
  const [search, setSearch] = useState('');
  const [selectedDs, setSelectedDs] = useState(null);
  const snap = snapshots[snapIdx];
  const datasets = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (snap?.datasets || []).filter(d => !q || `${d.dataset_id} ${d.name_zh || ''} ${d.description || ''}`.toLowerCase().includes(q));
  }, [snap, search]);

  if (!loading && !snapshots.length) {
    return <Panel><EmptyState icon={Database} title="暂无表字段目录快照" description="采集数据源并同步目录快照后，可在此查看物理表与字段语义定义。"/></Panel>;
  }

  return (
    <Panel flush>
      <div className="toolbar">
        <div className="toolbar-left">
          <Select
            style={{width: 280}}
            value={snapIdx}
            onChange={v => { setSnapIdx(v); setSelectedDs(null); }}
            options={snapshots.map((s, idx) => ({value: idx, label: `${s.source_revision || s.catalog_snapshot_id}（${s.datasets?.length || 0} 表）`}))}
          />
          <Input.Search allowClear placeholder="搜索数据集名或中文表名…" style={{width: 250}} value={search} onChange={e => setSearch(e.target.value)}/>
        </div>
        <div className="toolbar-right"><span className="toolbar-count">共 {datasets.length} 张表</span></div>
      </div>
      <Table {...tableProps(datasets, {
        loading,
        rowKey: d => d.dataset_id,
        columns: [
          {title: '数据集 / 中文表名', width: 280, render: (_, d) => <NameCell icon={Database} title={d.name_zh || d.dataset_id} sub={d.dataset_id} onClick={() => setSelectedDs(d)}/>},
          {title: '连接类型', dataIndex: 'connector_kind', width: 130, render: v => <Tag bordered={false}>{v || 'POSTGRESQL'}</Tag>},
          {title: '字段数', width: 90, render: (_, d) => d.fields?.length || 0},
          {title: '表说明', render: (_, d) => <span style={{fontSize: 12.5, color: 'var(--text-secondary)'}}>{d.description || '—'}</span>},
          {title: '操作', width: 100, render: (_, d) => <Button size="small" type="text" onClick={() => setSelectedDs(d)}>查看字段</Button>}
        ]
      })}/>
      <Drawer title={`目录字段 · ${selectedDs?.name_zh || selectedDs?.dataset_id || ''}`} open={!!selectedDs} onClose={() => setSelectedDs(null)} width={760}>
        {selectedDs && (
          <Table
            size="small"
            pagination={false}
            scroll={{x: 'max-content'}}
            dataSource={selectedDs.fields || []}
            rowKey={f => f.field_id || f.name}
            columns={[
              {title: '物理字段', render: (_, f) => <Mono max={180}>{f.name}</Mono>},
              {title: '中文名称', dataIndex: 'name_zh', render: v => v || '—'},
              {title: '类型', dataIndex: 'data_type', render: v => <span style={{fontSize: 12, color: 'var(--text-muted)'}}>{v}</span>},
              {title: '语义角色', dataIndex: 'semantic_role', render: v => v ? <Tag bordered={false}>{v}</Tag> : '—'},
              {title: '释义', dataIndex: 'definition', render: v => v || '—'}
            ]}
          />
        )}
      </Drawer>
    </Panel>
  );
}

function AssetDetailDrawer({detail, detailTab, onTabChange, context, releases, isAdmin, isGuest, busy, request, command, onOpenRevision, onEdit, onNewBinding, onGovernance, onClose}) {
  const [reason, setReason] = useState('');
  const [reviewRole, setReviewRole] = useState('BUSINESS_OWNER');
  const [diag, setDiag] = useState(null);
  const [diagBusy, setDiagBusy] = useState(false);

  const a = detail?.asset_revision;
  const g = detail?.governance_record;
  const issues = a ? maintenanceIssues(a, context) : [];

  async function runDiag() {
    if (!a) return;
    setDiagBusy(true);
    try { setDiag(unwrap(await request(`/semantic/assets/${encodeURIComponent(a.asset_id)}/implementation?revision=${a.revision}`))); }
    catch (e) { setDiag({error: e.message}); }
    finally { setDiagBusy(false); }
  }

  return (
    <Drawer
      title={a ? (
        <Space size={8} wrap>
          <Tag color="blue" bordered={false}>{typeTitles[a.asset_type] || a.asset_type}</Tag>
          <span>{a.name}</span>
          <Tag bordered={false}>r{a.revision}</Tag>
        </Space>
      ) : ''}
      open={!!detail}
      onClose={() => { setDiag(null); onClose(); }}
      width={840}
      extra={a && (
        <Space>
          {isAdmin && a.asset_type === 'metric' && <Button onClick={() => onNewBinding(a)}>新增物理映射</Button>}
          {!isGuest && <Button type="primary" disabled={!g || busy} onClick={onEdit}>编辑为新修订</Button>}
        </Space>
      )}
    >
      {a && (
        <>
          <div style={{marginBottom: 14, display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8}}>
            <Space size={8}>
              <Mono max={320}>{a.asset_id} @ r{a.revision}</Mono>
              {g ? <Tag color={WORKFLOW[g.workflow_state]?.[1]} bordered={false}>{WORKFLOW[g.workflow_state]?.[0] || g.workflow_state}</Tag> : <Tag bordered={false}>历史修订（只读）</Tag>}
            </Space>
            <span style={{fontSize: 12, color: 'var(--text-muted)'}}>内容指纹 {detail.content_hash?.slice(0, 14)}…</span>
          </div>

          {issues.length > 0 && (
            <Alert type="warning" showIcon message={`当前有 ${issues.length} 项维护缺项`} description={issues.join('；')} style={{marginBottom: 14}}/>
          )}

          <Tabs
            activeKey={detailTab}
            onChange={onTabChange}
            items={[
              {
                key: 'def',
                label: '定义与实现',
                children: (
                  <Space direction="vertical" style={{width: '100%'}} size={14}>
                    <KeyValue
                      columns={2}
                      items={[
                        ['名称', a.name],
                        ['稳定 ID', <Mono key="id" max={280}>{a.asset_id}</Mono>],
                        ['别名', (a.aliases || []).map(x => x.text).join('、') || '—'],
                        ['所属业务域', a.domain_ref ? assetLabel(a.domain_ref, context) : '—']
                      ]}
                    />
                    <div>
                      <div style={{fontSize: 12, color: 'var(--text-muted)', marginBottom: 4}}>业务定义</div>
                      <div style={{padding: '10px 12px', borderRadius: 8, background: 'var(--surface-subtle)', border: '1px solid var(--border)', fontSize: 13.5, lineHeight: 1.65}}>
                        {a.definition || '未维护'}
                      </div>
                    </div>
                    {a.asset_type === 'binding' && (
                      <Panel title="物理实现诊断" extra={<Button size="small" loading={diagBusy} onClick={runDiag}>检查 SQL 与字段绑定</Button>}>
                        {diag ? <CodeBlock language="json" maxHeight={260}>{JSON.stringify(diag, null, 2)}</CodeBlock> : <span style={{fontSize: 12.5, color: 'var(--text-muted)'}}>点击右上角按钮核验该物理映射对应的表、字段与编译 SQL。</span>}
                      </Panel>
                    )}
                    <div>
                      <div style={{fontSize: 12, color: 'var(--text-muted)', marginBottom: 6}}>结构化规格（Spec）</div>
                      <CodeBlock language="json" maxHeight={340}>{JSON.stringify(a.spec, null, 2)}</CodeBlock>
                    </div>
                  </Space>
                )
              },
              {
                key: 'gov',
                label: '治理与核验',
                children: (
                  <Space direction="vertical" style={{width: '100%'}} size={14}>
                    {g && (
                      <KeyValue
                        columns={2}
                        items={[
                          ['审批流状态', WORKFLOW[g.workflow_state]?.[0] || g.workflow_state],
                          ['机器核验', VALIDATION[g.validation_state]?.[0] || g.validation_state],
                          ['记录版本', `v${g.record_version}`],
                          ['依赖指纹', <Mono key="d" max={220}>{g.dependency_hash || '—'}</Mono>]
                        ]}
                      />
                    )}
                    {!isGuest && g && (
                      <Panel title="治理操作">
                        <Space direction="vertical" style={{width: '100%'}} size={10}>
                          <Input.TextArea rows={2} placeholder="填写审核或操作理由…" value={reason} onChange={e => setReason(e.target.value)}/>
                          <Space wrap>
                            <Select style={{width: 140}} value={reviewRole} onChange={setReviewRole} options={[{value: 'BUSINESS_OWNER', label: '业务负责人'}, {value: 'DATA_OWNER', label: '数据负责人'}, {value: 'PUBLISHER', label: '发布者'}]}/>
                            <Button loading={busy} onClick={() => onGovernance('verify', undefined, reason, reviewRole)}>运行机器核验</Button>
                            <Button disabled={busy || !reason.trim()} onClick={() => onGovernance('submit', undefined, reason, reviewRole)}>提交审核</Button>
                            <Button type="primary" disabled={busy || !reason.trim()} onClick={() => onGovernance('decisions', 'APPROVE', reason, reviewRole)}>批准</Button>
                            <Button danger disabled={busy || !reason.trim()} onClick={() => onGovernance('decisions', 'REJECT', reason, reviewRole)}>驳回</Button>
                            <Button disabled={busy || !reason.trim()} onClick={() => onGovernance('decisions', 'WITHDRAW', reason, reviewRole)}>撤回</Button>
                          </Space>
                        </Space>
                      </Panel>
                    )}
                    {detail.verification_receipts?.length > 0 && (
                      <Panel title={`核验回执（${detail.verification_receipts.length}）`}>
                        <CodeBlock language="json" maxHeight={240}>{JSON.stringify(detail.verification_receipts, null, 2)}</CodeBlock>
                      </Panel>
                    )}
                  </Space>
                )
              },
              {
                key: 'revisions',
                label: `版本历史（${detail.revisions?.length || 1}）`,
                children: (
                  <Space direction="vertical" style={{width: '100%'}} size={8}>
                    {(detail.revisions || []).map(r => (
                      <div key={r.revision} style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 12px', borderRadius: 9, border: '1px solid var(--border)', background: r.revision === a.revision ? 'var(--primary-soft)' : 'var(--surface-subtle)'}}>
                        <Space>
                          <Tag color={r.revision === a.revision ? 'blue' : 'default'} bordered={false}>r{r.revision}</Tag>
                          <Mono max={240}>{r.content_hash}</Mono>
                        </Space>
                        <Button size="small" disabled={r.revision === a.revision} onClick={() => onOpenRevision({asset_ref: {...detail.asset_ref, revision: r.revision}})}>
                          {r.revision === a.revision ? '当前查看' : '切换查看'}
                        </Button>
                      </div>
                    ))}
                  </Space>
                )
              },
              ...(a.asset_type === 'source' ? [{
                key: 'archive',
                label: '原文归档',
                children: <SourceArchivePanel asset={a} command={command}/>
              }] : [])
            ]}
          />
        </>
      )}
    </Drawer>
  );
}

function SourceArchivePanel({asset, command}) {
  const {message} = useWorkspace();
  const [raw, setRaw] = useState('');
  const [inspection, setInspection] = useState(null);
  const [saving, setSaving] = useState(false);
  const expected = asset.spec?.content_sha256;

  useEffect(() => {
    if (!raw.trim()) { setInspection(null); return; }
    let active = true;
    inspectSourceText(raw, expected).then(res => { if (active) setInspection(res); }).catch(() => {});
    return () => { active = false; };
  }, [raw, expected]);

  return (
    <Space direction="vertical" style={{width: '100%'}} size={12}>
      <Alert type="info" showIcon message="粘贴或上传与本修订 SHA-256 完全一致的 UTF-8 JSON 原文。归档仅保存原文，不自动审批。"/>
      <Input.TextArea rows={8} spellCheck={false} style={{fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace'}} placeholder="粘贴完整 JSON 原文…" value={raw} onChange={e => setRaw(e.target.value)}/>
      <KeyValue columns={1} items={[['期望 SHA-256', <Mono key="e" max={460}>{expected || '未维护'}</Mono>], ['当前 SHA-256', <Mono key="c" max={460}>{inspection?.contentHash || '—'}</Mono>]]}/>
      {inspection && !inspection.matchesExpected && <Alert type="error" showIcon message="原文哈希与修订登记值不一致，无法归档。"/>}
      <Button
        type="primary"
        loading={saving}
        disabled={!inspection?.matchesExpected}
        onClick={async () => {
          setSaving(true);
          try {
            await command(`/sources/${encodeURIComponent(asset.asset_id)}/archive`, {revision: asset.revision, raw_text: raw});
            message.success('来源原文已核验并归档');
          } catch (e) { message.error(e.message); }
          finally { setSaving(false); }
        }}
      >
        核验并归档原文
      </Button>
    </Space>
  );
}

function AssetEditorDrawer({editor, templates, busy, onClose, onSave}) {
  const [asset, setAsset] = useState(editor.asset);
  const [specText, setSpecText] = useState(() => JSON.stringify(editor.asset.spec || {}, null, 2));
  const [specErr, setSpecErr] = useState('');
  const [reason, setReason] = useState('');

  const isEdit = !!editor.existing;
  const set = (k, v) => setAsset(a => ({...a, [k]: v}));

  function handleSpecChange(val) {
    setSpecText(val);
    try {
      const parsed = JSON.parse(val);
      set('spec', parsed);
      setSpecErr('');
    } catch {
      setSpecErr('Spec JSON 格式不正确');
    }
  }

  return (
    <Drawer
      title={isEdit ? `编辑新修订 · ${asset.name}` : `新建${typeTitles[asset.asset_type] || '语义资产'}`}
      open onClose={onClose} width={760}
      extra={
        <Space>
          <Button onClick={onClose}>取消</Button>
          <Button type="primary" loading={busy} disabled={!!specErr || (isEdit && !reason.trim())} onClick={() => onSave(asset, reason)}>
            {isEdit ? '保存新修订' : '创建草稿'}
          </Button>
        </Space>
      }
    >
      <Form layout="vertical">
        {!isEdit && (
          <Form.Item label="资产类型">
            <Select
              value={asset.asset_type}
              onChange={nextType => {
                const base = templates?.templates?.[nextType];
                if (!base) return;
                const next = createSemanticDraft({...base, asset_type: nextType});
                setAsset(next);
                setSpecText(JSON.stringify(next.spec || {}, null, 2));
              }}
              options={Object.entries(typeTitles).map(([v, l]) => ({value: v, label: l}))}
            />
          </Form.Item>
        )}
        <div style={{display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12}}>
          <Form.Item label="业务名称" required><Input value={asset.name || ''} onChange={e => set('name', e.target.value)}/></Form.Item>
          <Form.Item label="稳定 ID" required><Input disabled={isEdit} value={asset.asset_id || ''} onChange={e => set('asset_id', e.target.value)}/></Form.Item>
        </div>
        <Form.Item label="业务定义" required><Input.TextArea rows={3} value={asset.definition || ''} onChange={e => set('definition', e.target.value)}/></Form.Item>
        <Form.Item label="别名（中文顿号或英文逗号分隔）">
          <Input
            value={(asset.aliases || []).map(a => a.text).join('、')}
            onChange={e => set('aliases', e.target.value.split(/[,，、]+/).map(s => s.trim()).filter(Boolean).map(text => ({text, language: 'zh-CN'})))}
          />
        </Form.Item>
        <Form.Item label="类型规格（Spec JSON）" validateStatus={specErr ? 'error' : ''} help={specErr || '支持完整编辑指标表达式、物理映射字段、时间策略与依赖关系'}>
          <Input.TextArea rows={12} spellCheck={false} style={{fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: 12.5}} value={specText} onChange={e => handleSpecChange(e.target.value)}/>
        </Form.Item>
        {isEdit && (
          <Form.Item label="本次修改理由" required>
            <Input.TextArea rows={2} placeholder="说明本次口径或映射调整的原因…" value={reason} onChange={e => setReason(e.target.value)}/>
          </Form.Item>
        )}
      </Form>
    </Drawer>
  );
}

function RecallProbeDrawer({open, onClose, command, context}) {
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState(null);
  const [err, setErr] = useState('');

  async function run() {
    if (!q.trim()) return;
    setBusy(true); setErr(''); setRes(null);
    try {
      const resp = await command('/retrieve', {intent: {question: q.trim()}});
      setRes((resp.data ?? resp).bundle);
    } catch (e) { setErr(e.message); }
    finally { setBusy(false); }
  }

  const metricCandidates = (res?.candidates || []).filter(c => c.role === 'metric').slice(0, 6);

  return (
    <Drawer title="试问召回 · 检查已激活快照" open={open} onClose={onClose} width={540}>
      <Space direction="vertical" style={{width: '100%'}} size={14}>
        <Alert type="info" showIcon message="输入真实业务问法，验证当前激活快照的语义召回结果；仅检查召回，不执行 SQL 查询。"/>
        <Space.Compact style={{width: '100%'}}>
          <Input placeholder="例如：上个月的购买人数有多少？" value={q} onChange={e => setQ(e.target.value)} onPressEnter={run}/>
          <Button type="primary" loading={busy} disabled={!q.trim()} onClick={run}>检查召回</Button>
        </Space.Compact>
        {err && <Alert type="error" showIcon message={err}/>}
        {res && (
          <Panel title={res.selected_metric_ref ? `命中指标：${assetLabel(res.selected_metric_ref, context)}` : '未命中唯一指标'}>
            <Space direction="vertical" style={{width: '100%'}} size={10}>
              <KeyValue columns={2} items={[['下一步路由', res.next_action], ['发布快照', <Mono key="r" max={200}>{res.release_id || '—'}</Mono>]]}/>
              {metricCandidates.length > 0 && (
                <div>
                  <div style={{fontSize: 12, color: 'var(--text-muted)', marginBottom: 6}}>候选指标排序</div>
                  <Space direction="vertical" style={{width: '100%'}} size={6}>
                    {metricCandidates.map((c, idx) => (
                      <div key={c.target_ref.asset_id} style={{padding: '6px 10px', borderRadius: 8, background: 'var(--surface-subtle)', border: '1px solid var(--border)', fontSize: 12.5}}>
                        <strong>#{idx + 1} {assetLabel(c.target_ref, context)}</strong>
                      </div>
                    ))}
                  </Space>
                </div>
              )}
            </Space>
          </Panel>
        )}
      </Space>
    </Drawer>
  );
}
