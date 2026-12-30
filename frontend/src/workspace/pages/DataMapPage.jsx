import {selectTable} from '../tableTools.js';
import React, {useMemo, useState} from 'react';
import {
  Alert, Button, Drawer, Input, Progress, Select, Space, Spin, Switch, Table, Tabs, Tag, Tooltip
} from 'antd';
import {
  CheckCircle2, Columns3, Database, Eye, GitBranch, Layers3, RefreshCw, SquareTerminal, Table2
} from 'lucide-react';
import {
  EmptyState, ErrorBanner, KeyValue, Mono, NameCell, PageHeader, Panel, StatCard,
  StatusTag, cellValue, fmtNum, fmtTime, tableProps, useData, useWorkspace
} from '../ui.jsx';

export function DataMapPage({view}) {
  const {request, refresh, go, wid} = useWorkspace();
  const [search, setSearch] = useState('');
  const [layer, setLayer] = useState('');
  const [domainId, setDomainId] = useState('');
  const [metaFilter, setMetaFilter] = useState('');
  const [selected, setSelected] = useState(null);
  const [drawerTab, setDrawerTab] = useState('columns');

  const {data, loading, error, reload} = useData(async () => {
    const [assets, domains] = await Promise.all([request('/assets'), request('/documents/domain')]);
    return {assets: assets || [], domains: domains || []};
  }, [request, refresh]);

  const assets = data?.assets || [];
  const domains = data?.domains || [];
  const domainMap = useMemo(() => new Map(domains.map(d => [d.id, d.name])), [domains]);

  const activeAssets = useMemo(() => assets.filter(a => a.state === 'active'), [assets]);
  const totalCols = useMemo(() => assets.reduce((s, a) => s + (a.columns?.length || 0), 0), [assets]);
  const maintainedCols = useMemo(() => assets.reduce((s, a) => s + (a.maintained_columns || 0), 0), [assets]);
  const completeTables = useMemo(() => assets.filter(a => a.metadata_state === 'complete').length, [assets]);
  const coveragePct = totalCols ? Math.round((maintainedCols / totalCols) * 100) : 0;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return assets.filter(a => {
      if (layer && (a.layer || '').toUpperCase() !== layer) return false;
      if (domainId && String(a.domain_id || '') !== String(domainId)) return false;
      if (metaFilter && a.metadata_state !== metaFilter) return false;
      if (q) {
        const hay = `${a.name} ${a.namespace}.${a.table_name} ${(a.columns || []).map(c => `${c.name} ${c.comment || ''} ${c.business_metadata?.chinese_name || ''}`).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [assets, search, layer, domainId, metaFilter]);

  function openTable(asset, initialTab = 'columns') {
    setSelected(asset);
    setDrawerTab(initialTab);
  }

  const columns = [
    {
      title: '中文表名 / 物理表名',
      width: 310,
      render: (_, a) => (
        <NameCell
          icon={Table2}
          title={a.name || a.table_name}
          sub={`${a.namespace}.${a.table_name}`}
          onClick={() => openTable(a, view === 'lineage' ? 'lineage' : 'columns')}
        />
      )
    },
    {
      title: '分层',
      width: 90,
      render: (_, a) => a.layer ? <span className={`layer-pill layer-${a.layer}`}>{a.layer}</span> : <span style={{color: 'var(--text-muted)'}}>—</span>
    },
    {
      title: '所属业务域',
      width: 140,
      render: (_, a) => domainMap.get(a.domain_id) || <span style={{color: 'var(--text-muted)'}}>未归属</span>
    },
    {
      title: '字段数',
      width: 90,
      render: (_, a) => <span style={{fontVariantNumeric: 'tabular-nums'}}>{a.columns?.length || 0}</span>
    },
    {
      title: '中文元数据',
      width: 165,
      render: (_, a) => {
        const total = a.columns?.length || 0;
        const done = a.maintained_columns ?? total;
        const pct = total ? Math.round((done / total) * 100) : 0;
        return (
          <Space size={8}>
            <Tag bordered={false} color={a.metadata_state === 'complete' ? 'success' : 'warning'} style={{marginInlineEnd: 0}}>
              {a.metadata_state === 'complete' ? '齐全' : '待补齐'}
            </Tag>
            <span style={{fontSize: 12, color: 'var(--text-muted)', fontVariantNumeric: 'tabular-nums'}}>{done}/{total} ({pct}%)</span>
          </Space>
        );
      }
    },
    {
      title: '物理状态',
      width: 95,
      render: (_, a) => <StatusTag value={a.state || 'active'}/>
    },
    {
      title: '操作',
      width: 180,
      fixed: 'right',
      render: (_, a) => (
        <div className="table-actions">
          <Button size="small" type="text" icon={<Columns3 size={13}/>} onClick={() => openTable(a, view === 'lineage' ? 'lineage' : 'columns')}>字段</Button>
          <Button size="small" type="text" icon={<Eye size={13}/>} onClick={() => openTable(a, 'preview')}>预览</Button>
          <Button size="small" type="text" icon={<GitBranch size={13}/>} onClick={() => openTable(a, 'lineage')}>血缘</Button>
        </div>
      )
    }
  ];

  return (
    <>
      <PageHeader
        title="数据地图"
        description="统一检索已采集的物理表、中文字段口径、样本预览以及表级与字段级血缘关系。"
        extra={
          <Space>
            <Button icon={<RefreshCw size={14}/>} onClick={reload} loading={loading}>刷新</Button>
            <Button icon={<Database size={14}/>} onClick={() => go('datasource')}>采集数据源</Button>
          </Space>
        }
      />

      <ErrorBanner error={error} onRetry={reload}/>

      <div className="stats-grid">
        <StatCard icon={Table2} label="有效物理表" value={fmtNum(activeAssets.length)} hint={`共 ${assets.length} 张目录表`} tone="blue" loading={loading}/>
        <StatCard icon={Columns3} label="字段总量" value={fmtNum(totalCols)} hint={`已维护中文释义 ${fmtNum(maintainedCols)} 个`} tone="purple" loading={loading}/>
        <StatCard icon={CheckCircle2} label="元数据齐全表" value={`${completeTables} / ${assets.length}`} hint={`字段覆盖率 ${coveragePct}%`} tone="green" loading={loading}/>
        <StatCard icon={Layers3} label="覆盖分层" value={fmtNum(new Set(assets.map(a => a.layer).filter(Boolean)).size)} hint="ODS · DWD · DWS · DIM · ADS" tone="amber" loading={loading}/>
      </div>

      <Panel flush>
        <div className="toolbar">
          <div className="toolbar-left">
            <Input.Search
              allowClear
              placeholder="搜索中文表名、物理表名或字段名…"
              style={{width: 280}}
              value={search}
              onChange={e => setSearch(e.target.value)}
            />
            <Select
              allowClear
              placeholder="全部分层"
              style={{width: 120}}
              value={layer || undefined}
              onChange={v => setLayer(v || '')}
              options={['ODS', 'DWD', 'DWS', 'DIM', 'ADS'].map(l => ({value: l, label: l}))}
            />
            <Select
              allowClear
              placeholder="全部业务域"
              style={{width: 150}}
              value={domainId || undefined}
              onChange={v => setDomainId(v || '')}
              options={domains.map(d => ({value: String(d.id), label: d.name}))}
            />
            <Select
              allowClear
              placeholder="元数据状态"
              style={{width: 130}}
              value={metaFilter || undefined}
              onChange={v => setMetaFilter(v || '')}
              options={[{value: 'complete', label: '齐全'}, {value: 'incomplete', label: '待补齐'}]}
            />
          </div>
          <div className="toolbar-right">
            <span className="toolbar-count">筛选后 {filtered.length} 张表</span>
            {(search || layer || domainId || metaFilter) && (
              <Button size="small" onClick={() => { setSearch(''); setLayer(''); setDomainId(''); setMetaFilter(''); }}>重置</Button>
            )}
          </div>
        </div>

        {!loading && filtered.length === 0 ? (
          <EmptyState
            icon={Table2}
            title={assets.length ? '没有匹配的数据表' : '尚未采集任何数据表'}
            description={assets.length ? '尝试放宽搜索词或分层筛选条件。' : '请先前往数据源页面测试连接并执行元数据采集。'}
            action={assets.length ? <Button onClick={() => { setSearch(''); setLayer(''); setDomainId(''); setMetaFilter(''); }}>重置筛选</Button> : <Button type="primary" onClick={() => go('datasource')}>前往数据源</Button>}
          />
        ) : (
          <Table {...tableProps(filtered, {loading, columns})}/>
        )}
      </Panel>

      <TableDetailDrawer
        asset={selected}
        domainName={selected ? (domainMap.get(selected.domain_id) || '未归属') : ''}
        activeTab={drawerTab}
        onTabChange={setDrawerTab}
        onSelectAssetId={id => {
          const next = assets.find(a => a.id === id);
          if (next) setSelected(next);
        }}
        onClose={() => setSelected(null)}
        onOpenSql={a => {
          sessionStorage.setItem(`odw.sql.draft.${wid}`, JSON.stringify({sql: selectTable(a), sid: a.datasource_id}));
          setSelected(null);
          go('sql');
        }}
      />
    </>
  );
}

function TableDetailDrawer({asset, domainName, activeTab, onTabChange, onSelectAssetId, onClose, onOpenSql}) {
  const {request} = useWorkspace();
  const [colSearch, setColSearch] = useState('');
  const [depth, setDepth] = useState(1);
  const [includeQueries, setIncludeQueries] = useState(false);

  const preview = useData(
    () => (asset && activeTab === 'preview' ? request(`/assets/${asset.id}/preview`) : Promise.resolve(null)),
    [asset?.id, activeTab]
  );
  const lineage = useData(
    () => (asset && activeTab === 'lineage' ? request(`/assets/${asset.id}/lineage?depth=${depth}&include_queries=${includeQueries}`) : Promise.resolve(null)),
    [asset?.id, activeTab, depth, includeQueries]
  );

  const cols = useMemo(() => {
    const q = colSearch.trim().toLowerCase();
    return (asset?.columns || []).filter(c => !q || `${c.name} ${c.comment || ''} ${c.business_metadata?.chinese_name || ''}`.toLowerCase().includes(q));
  }, [asset, colSearch]);

  const lineageGraph = useMemo(() => {
    const g = lineage.data;
    if (!g) return {upstream: [], focus: null, downstream: []};
    const nodeMap = new Map((g.nodes || []).map(n => [n.id, n]));
    const focusId = g.focus;
    const upIds = new Set();
    const downIds = new Set();
    (g.table_edges || []).forEach(e => {
      if (e.target === focusId && e.source !== focusId) upIds.add(e.source);
      if (e.source === focusId && e.target !== focusId) downIds.add(e.target);
    });
    return {
      upstream: [...upIds].map(id => nodeMap.get(id)).filter(Boolean),
      focus: nodeMap.get(focusId),
      downstream: [...downIds].map(id => nodeMap.get(id)).filter(Boolean)
    };
  }, [lineage.data]);

  return (
    <Drawer
      title={asset ? (
        <Space size={10} wrap>
          {asset.layer && <span className={`layer-pill layer-${asset.layer}`}>{asset.layer}</span>}
          <span>{asset.name || asset.table_name}</span>
          <Mono max={260}>{asset.namespace}.{asset.table_name}</Mono>
        </Space>
      ) : ''}
      open={!!asset}
      onClose={onClose}
      width={920}
      extra={asset && <Button type="primary" icon={<SquareTerminal size={14}/>} onClick={() => onOpenSql(asset)}>在 SQL 工作台查询</Button>}
    >
      {asset && (
        <>
          <div style={{marginBottom: 14, padding: '12px 14px', borderRadius: 10, background: 'var(--surface-subtle)', border: '1px solid var(--border)'}}>
            <KeyValue
              columns={4}
              items={[
                ['所属业务域', domainName],
                ['字段数量', `${asset.columns?.length || 0} 个`],
                ['元数据覆盖', <Progress key="p" size="small" percent={asset.columns?.length ? Math.round(((asset.maintained_columns ?? asset.columns.length) / asset.columns.length) * 100) : 0} style={{maxWidth: 120, marginBottom: 0}}/>],
                ['最近采集', fmtTime(asset.collected_at)]
              ]}
            />
            {asset.description && <p style={{margin: '10px 0 0', fontSize: 12.5, color: 'var(--text-secondary)', whiteSpace: 'pre-line'}}>{asset.description}</p>}
          </div>

          <Tabs
            activeKey={activeTab}
            onChange={onTabChange}
            items={[
              {
                key: 'columns',
                label: `字段结构（${asset.columns?.length || 0}）`,
                children: (
                  <Space direction="vertical" style={{width: '100%'}} size={12}>
                    <Input.Search allowClear placeholder="筛选字段名或中文释义…" style={{width: 280}} value={colSearch} onChange={e => setColSearch(e.target.value)}/>
                    <Table
                      size="small"
                      pagination={false}
                      scroll={{x: 'max-content'}}
                      dataSource={cols}
                      rowKey="name"
                      columns={[
                        {
                          title: '字段名',
                          width: 200,
                          render: (_, c) => (
                            <Space size={6}>
                              <Mono max={165}>{c.name}</Mono>
                              {c.primary_key && <Tag color="gold" bordered={false} style={{marginInlineEnd: 0, fontSize: 11}}>PK</Tag>}
                            </Space>
                          )
                        },
                        {title: '类型', dataIndex: 'type', width: 130, render: t => <span style={{fontSize: 12, color: 'var(--text-muted)'}}>{t}</span>},
                        {title: '可空', width: 65, render: (_, c) => c.nullable === false ? <Tag color="red" bordered={false}>否</Tag> : '是'},
                        {title: '中文名称', width: 150, render: (_, c) => c.business_metadata?.chinese_name || '—'},
                        {
                          title: '业务口径 / 注释',
                          render: (_, c) => (
                            <div style={{fontSize: 12.5, color: 'var(--text-secondary)'}}>
                              {c.business_metadata?.definition || c.comment || '—'}
                            </div>
                          )
                        }
                      ]}
                    />
                  </Space>
                )
              },
              {
                key: 'preview',
                label: '数据预览',
                children: preview.loading ? <div style={{padding: 40, textAlign: 'center'}}><Spin/></div>
                  : preview.error ? (
                    <Alert
                      type="warning"
                      showIcon
                      message="暂无法直接预览该表数据"
                      description={preview.error.message}
                      action={<Button size="small" onClick={() => onOpenSql(asset)}>去 SQL 工作台查询</Button>}
                    />
                  ) : preview.data?.rows?.length ? (
                    <Table
                      size="small"
                      pagination={false}
                      scroll={{x: 'max-content', y: 420}}
                      dataSource={preview.data.rows.map((r, i) => ({key: i, r}))}
                      columns={(preview.data.columns || []).map((c, idx) => ({title: c, key: c, render: (_, x) => cellValue(x.r[idx])}))}
                    />
                  ) : <EmptyState compact icon={Eye} title="暂无预览数据" description="当前表无样本行或权限限制了直接预览。"/>
              },
              {
                key: 'lineage',
                label: '血缘关系',
                children: (
                  <Space direction="vertical" style={{width: '100%'}} size={14}>
                    <div style={{display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10}}>
                      <Space size={12}>
                        <span style={{fontSize: 12.5, color: 'var(--text-muted)'}}>探索深度</span>
                        <Select size="small" value={depth} onChange={setDepth} options={[{value: 1, label: '1 跳'}, {value: 2, label: '2 跳'}, {value: 3, label: '3 跳'}]}/>
                        <Space size={6}>
                          <Switch size="small" checked={includeQueries} onChange={setIncludeQueries}/>
                          <span style={{fontSize: 12.5, color: 'var(--text-secondary)'}}>包含 SQL 查询节点</span>
                        </Space>
                      </Space>
                      {lineage.data && (
                        <span style={{fontSize: 12, color: 'var(--text-muted)'}}>
                          节点 {lineage.data.nodes?.length || 0} · 表级边 {lineage.data.table_edges?.length || 0} · 字段级边 {lineage.data.column_edges?.length || 0}
                        </span>
                      )}
                    </div>

                    {lineage.loading ? <div style={{padding: 40, textAlign: 'center'}}><Spin/></div>
                      : lineage.error ? <Alert type="error" showIcon message={lineage.error.message}/>
                      : (
                        <>
                          <div className="lineage-stage">
                            <div>
                              <div className="lineage-col-title"><span>上游依赖</span><span>{lineageGraph.upstream.length}</span></div>
                              {lineageGraph.upstream.length ? lineageGraph.upstream.map(n => (
                                <div key={n.id} className="lineage-node" onClick={() => n.asset_id && onSelectAssetId(n.asset_id)}>
                                  <div className="lineage-node-head">
                                    <strong>{n.name || n.physical_name}</strong>
                                    {n.layer && <span className={`layer-pill layer-${n.layer}`}>{n.layer}</span>}
                                  </div>
                                  <code>{n.physical_name || n.id}</code>
                                </div>
                              )) : <div style={{fontSize: 12.5, color: 'var(--text-muted)', padding: '12px 0'}}>无直接上游表</div>}
                            </div>

                            <div>
                              <div className="lineage-col-title"><span>当前表</span><span>FOCUS</span></div>
                              {lineageGraph.focus && (
                                <div className="lineage-node focus">
                                  <div className="lineage-node-head">
                                    <strong>{lineageGraph.focus.name}</strong>
                                    {lineageGraph.focus.layer && <span className={`layer-pill layer-${lineageGraph.focus.layer}`}>{lineageGraph.focus.layer}</span>}
                                  </div>
                                  <code>{lineageGraph.focus.physical_name}</code>
                                  <div style={{marginTop: 6, fontSize: 11.5, color: 'var(--text-muted)'}}>{lineageGraph.focus.columns?.length || 0} 个字段</div>
                                </div>
                              )}
                            </div>

                            <div>
                              <div className="lineage-col-title"><span>下游影响</span><span>{lineageGraph.downstream.length}</span></div>
                              {lineageGraph.downstream.length ? lineageGraph.downstream.map(n => (
                                <div key={n.id} className="lineage-node" onClick={() => n.asset_id && onSelectAssetId(n.asset_id)}>
                                  <div className="lineage-node-head">
                                    <strong>{n.name || n.physical_name}</strong>
                                    {n.layer && <span className={`layer-pill layer-${n.layer}`}>{n.layer}</span>}
                                  </div>
                                  <code>{n.physical_name || n.id}</code>
                                </div>
                              )) : <div style={{fontSize: 12.5, color: 'var(--text-muted)', padding: '12px 0'}}>无直接下游表</div>}
                            </div>
                          </div>

                          {(lineage.data?.column_edges?.length || 0) > 0 && (
                            <Panel title={`字段级血缘表达式（${lineage.data.column_edges.length}）`} flush>
                              <Table
                                size="small"
                                pagination={{pageSize: 8, size: 'small'}}
                                scroll={{x: 'max-content'}}
                                dataSource={lineage.data.column_edges}
                                rowKey="id"
                                columns={[
                                  {title: '源字段', render: (_, e) => <Mono max={200}>{e.source}.{e.source_column}</Mono>},
                                  {title: '目标字段', render: (_, e) => <Mono max={200}>{e.target}.{e.target_column}</Mono>},
                                  {title: '加工表达式', render: (_, e) => <Mono max={260}>{e.expression || '直接映射'}</Mono>}
                                ]}
                              />
                            </Panel>
                          )}
                        </>
                      )}
                  </Space>
                )
              }
            ]}
          />
        </>
      )}
    </Drawer>
  );
}
