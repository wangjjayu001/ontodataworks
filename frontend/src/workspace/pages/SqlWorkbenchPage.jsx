import {csvCell as esc, quoteIdentifier, selectTable} from '../tableTools.js';
import React, {useEffect, useMemo, useState} from 'react';
import {Alert, Button, Input, Select, Space, Table, Tabs, Tag, Tooltip} from 'antd';
import {
  CheckCircle2, ChevronDown, ChevronRight, Download, FileCode2, PanelLeft,
  Play, ShieldCheck, SquareTerminal, Table2
} from 'lucide-react';
import {
  EmptyState, ErrorBanner, Mono, PageHeader, StatusTag, cellValue, fmtTime, useData, useWorkspace
} from '../ui.jsx';

export function SqlWorkbenchPage() {
  const {request, refresh, message, wid} = useWorkspace();
  const draftKey = `odw.sql.draft.${wid}`;
  const [draft] = useState(() => {
    try { return JSON.parse(sessionStorage.getItem(draftKey)); }
    catch { return null; }
  });
  useEffect(() => { sessionStorage.removeItem(draftKey); }, [draftKey]);
  const [sid, setSid] = useState(draft?.sid || '');
  const [tableSearch, setTableSearch] = useState('');
  const [expandedTable, setExpandedTable] = useState(null);
  const [showExplorer, setShowExplorer] = useState(true);
  const [sql, setSql] = useState(draft?.sql || 'SELECT current_date AS today;');
  const [result, setResult] = useState(null);
  const [runError, setRunError] = useState('');
  const [running, setRunning] = useState(false);
  const [tab, setTab] = useState('result');

  const {data, loading, error, reload} = useData(async () => {
    const [sources, history, assets] = await Promise.all([
      request('/datasources'),
      request('/queries'),
      request('/assets')
    ]);
    return {sources: sources || [], history: history || [], assets: assets || []};
  }, [request, refresh]);

  const sources = data?.sources || [];
  const history = data?.history || [];
  const assets = data?.assets || [];
  const sourceId = sid ? sources.find(s => s.id === Number(sid))?.id : sources[0]?.id;

  const sourceTables = useMemo(() => {
    const q = tableSearch.trim().toLowerCase();
    return assets.filter(a => a.datasource_id === sourceId && a.state === 'active' && (!q || `${a.name} ${a.namespace}.${a.table_name}`.toLowerCase().includes(q)));
  }, [assets, sourceId, tableSearch]);

  async function runQuery() {
    if (!sourceId || !sql.trim() || running) return;
    setRunning(true);
    setRunError('');
    setTab('result');
    try {
      const r = await request('/queries', 'POST', {datasource_id: sourceId, sql});
      setResult(r);
      message.success(`查询成功 · ${r.row_count} 行 · ${r.duration_ms} ms`);
      reload();
    } catch (e) {
      setResult(null);
      setRunError(e.message);
    } finally {
      setRunning(false);
    }
  }

  function exportCsv() {
    if (!result?.columns?.length) return;
    const lines = [result.columns.map(esc).join(','), ...(result.rows || []).map(r => r.map(esc).join(','))];
    const blob = new Blob(['\ufeff' + lines.join('\n')], {type: 'text/csv;charset=utf-8'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `query_${result.id || 'result'}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const lineCount = Math.max(sql.split('\n').length, 6);

  return (
    <>
      <PageHeader
        title="SQL 工作台"
        description="受控只读 SQL 查询环境：单条 SELECT / WITH、最多 1,000 行、10 秒超时保护。"
        extra={
          <Space>
            <Button icon={<PanelLeft size={14}/>} onClick={() => setShowExplorer(v => !v)}>
              {showExplorer ? '隐藏对象树' : '显示对象树'}
            </Button>
            <Button type="primary" icon={<Play size={14}/>} loading={running} disabled={!sourceId} onClick={runQuery}>
              运行 SQL (Ctrl+Enter)
            </Button>
          </Space>
        }
      />

      <ErrorBanner error={error} onRetry={reload}/>

      <div className={`sql-ide ${showExplorer ? '' : 'explorer-hidden'}`}>
        {showExplorer && (
          <aside className="sql-sidebar">
            <div className="sql-sidebar-top">
              <Select
                size="small"
                placeholder="选择数据源"
                value={sourceId || undefined}
                onChange={v => setSid(String(v))}
                options={sources.map(s => ({value: s.id, label: s.name}))}
              />
              <Input.Search size="small" allowClear placeholder={`搜索物理表（${sourceTables.length}）…`} value={tableSearch} onChange={e => setTableSearch(e.target.value)}/>
            </div>
            <div className="sql-tree">
              {sourceTables.length ? sourceTables.map(a => {
                const open = expandedTable === a.id;
                return (
                  <div key={a.id}>
                    <button
                      type="button"
                      className="sql-table-btn"
                      onClick={() => setExpandedTable(open ? null : a.id)}
                      onDoubleClick={() => setSql(selectTable(a))}
                    >
                      {open ? <ChevronDown size={13} style={{flexShrink: 0, color: 'var(--text-muted)'}}/> : <ChevronRight size={13} style={{flexShrink: 0, color: 'var(--text-muted)'}}/>}
                      <Table2 size={14} style={{flexShrink: 0, color: 'var(--primary)'}}/>
                      <Tooltip title={`${a.name} (${a.namespace}.${a.table_name}) — 双击生成查询`} placement="right" mouseEnterDelay={0.5}>
                        <div>
                          <div className="sql-table-name">{a.name || a.table_name}</div>
                          <div className="sql-table-phys">{a.namespace}.{a.table_name}</div>
                        </div>
                      </Tooltip>
                    </button>
                    {open && (
                      <div className="sql-col-list">
                        <button
                          type="button"
                          className="sql-col-item"
                          style={{color: 'var(--primary)', fontWeight: 500}}
                          onClick={() => setSql(selectTable(a))}
                        >
                          <span>+ 插入 SELECT 语句</span>
                        </button>
                        {(a.columns || []).map(c => (
                          <button
                            key={c.name}
                            type="button"
                            className="sql-col-item"
                            title={`点击插入字段 ${c.name}`}
                            onClick={() => setSql(s => `${s}${s.endsWith(' ') || s.endsWith('\n') ? '' : ' '}${quoteIdentifier(c.name)}`)}
                          >
                            <code>{c.name}</code>
                            <span>{c.type}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              }) : <div style={{padding: 16, fontSize: 12.5, color: 'var(--text-muted)', textAlign: 'center'}}>暂无已采集表</div>}
            </div>
          </aside>
        )}

        <div className="sql-workspace">
          <section className="sql-editor-card">
            <div className="sql-editor-bar">
              <Space size={8}>
                <FileCode2 size={15} style={{color: 'var(--primary)'}}/>
                <strong style={{fontSize: 13}}>未命名查询.sql</strong>
                <Tag color="blue" bordered={false}>PostgreSQL</Tag>
              </Space>
              <Space size={10}>
                <span style={{fontSize: 12, color: 'var(--text-muted)', display: 'inline-flex', alignItems: 'center', gap: 5}}>
                  <ShieldCheck size={14} style={{color: 'var(--success)'}}/> 只读事务 · ≤ 1,000 行 · 10s 超时
                </span>
                <Button size="small" type="primary" icon={<Play size={13}/>} loading={running} disabled={!sourceId} onClick={runQuery}>运行</Button>
              </Space>
            </div>
            <div className="sql-editor-wrap">
              <div className="sql-gutter" aria-hidden="true">
                {Array.from({length: lineCount}, (_, i) => <div key={i}>{i + 1}</div>)}
              </div>
              <textarea
                className="sql-textarea"
                aria-label="SQL 编辑器"
                spellCheck={false}
                value={sql}
                onChange={e => setSql(e.target.value)}
                onKeyDown={e => {
                  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); runQuery(); }
                }}
              />
            </div>
          </section>

          <section className="sql-results-card">
            <div style={{padding: '0 14px', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8}}>
              <Tabs
                activeKey={tab}
                onChange={setTab}
                items={[
                  {key: 'result', label: `查询结果${result ? `（${result.row_count} 行）` : ''}`},
                  {key: 'history', label: `执行历史（${history.length}）`}
                ]}
              />
              {tab === 'result' && result && (
                <Space size={10}>
                  <Tag color="success" bordered={false} icon={<CheckCircle2 size={12} style={{verticalAlign: '-2px', marginRight: 4}}/>}>{result.duration_ms} ms</Tag>
                  <span style={{fontSize: 12, color: 'var(--text-muted)'}}>{result.row_count} 行{result.truncated ? '（已截断）' : ''}</span>
                  <Button size="small" icon={<Download size={13}/>} onClick={exportCsv}>导出 CSV</Button>
                </Space>
              )}
            </div>

            <div className="sql-results-body">
              {tab === 'result' ? (
                runError ? (
                  <div style={{padding: 16}}><Alert type="error" showIcon message="SQL 执行未完成" description={runError}/></div>
                ) : result ? (
                  <Table
                    size="small"
                    pagination={{pageSize: 50, size: 'small', showTotal: t => `共 ${t} 行`}}
                    scroll={{x: 'max-content'}}
                    dataSource={(result.rows || []).map((r, i) => ({key: i, r}))}
                    columns={(result.columns || []).map((c, idx) => ({title: c, key: c, render: (_, x) => cellValue(x.r[idx])}))}
                  />
                ) : (
                  <EmptyState compact icon={SquareTerminal} title="准备就绪" description="在左侧双击表名快速插入 SQL，或按 Ctrl + Enter 立即执行查询。"/>
                )
              ) : (
                <Table
                  size="small"
                  loading={loading}
                  pagination={{pageSize: 15, size: 'small'}}
                  scroll={{x: 'max-content'}}
                  dataSource={history}
                  rowKey="id"
                  onRow={r => ({onClick: () => { setSql(r.sql); setSid(String(r.datasource_id)); setTab('result'); }, style: {cursor: 'pointer'}})}
                  columns={[
                    {title: 'SQL 语句（点击载入编辑器）', render: (_, r) => <Mono max={460}>{r.sql}</Mono>},
                    {title: '状态', width: 95, render: (_, r) => <StatusTag value={r.status}/>},
                    {title: '行数', dataIndex: 'row_count', width: 80},
                    {title: '耗时', width: 90, render: (_, r) => `${r.duration_ms} ms`},
                    {title: '执行时间', width: 165, render: (_, r) => fmtTime(r.created_at)}
                  ]}
                />
              )}
            </div>
          </section>
        </div>
      </div>
    </>
  );
}
