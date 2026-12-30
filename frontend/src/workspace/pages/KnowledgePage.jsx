import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  Alert, Button, Collapse, Drawer, Form, Input, Segmented, Select, Space, Spin, Tag, Upload
} from 'antd';
import {
  CheckCircle2, FileText, Library, MessagesSquare, Plus, RefreshCw, Rocket, Upload as UploadIcon
} from 'lucide-react';
import {
  CodeBlock, EmptyState, ErrorBanner, KeyValue, Mono, PageHeader, Panel, StatusTag, fmtTime, useWorkspace
} from '../ui.jsx';

const FORMAT_MAP = {md: 'markdown', markdown: 'markdown', txt: 'markdown', json: 'json', csv: 'csv'};
const FORMAT_LABELS = {markdown: 'Markdown', json: 'JSON', csv: 'CSV'};
const MAX_LEN = 250000;

export function KnowledgePage() {
  const {request, refresh, go, message} = useWorkspace();
  const [sources, setSources] = useState(null);
  const [selectedId, setSelectedId] = useState('');
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [viewMode, setViewMode] = useState('structured');
  const [importMode, setImportMode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const loadSources = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setSources(await request('/knowledge/sources'));
    } catch (e) { setError(e.message); }
    finally { setLoading(false); }
  }, [request]);

  useEffect(() => { loadSources(); }, [loadSources, refresh]);

  const items = sources?.items || [];
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter(item => {
      if (statusFilter === 'published' && !item.published) return false;
      if (statusFilter === 'draft' && item.published) return false;
      if (q && !item.title.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [items, query, statusFilter]);

  const selected = visible.find(i => i.source_id === selectedId) || visible[0];
  const currentId = selected?.source_id;

  useEffect(() => {
    if (!currentId) { setDetail(null); return; }
    let active = true;
    setDetailLoading(true);
    setViewMode('structured');
    request('/knowledge/sources/' + encodeURIComponent(currentId))
      .then(res => { if (active) setDetail(res); })
      .catch(e => { if (active) setError(e.message); })
      .finally(() => { if (active) setDetailLoading(false); });
    return () => { active = false; };
  }, [request, currentId, refresh]);

  async function publishDoc() {
    if (!currentId || !sources) return;
    setBusy(true);
    try {
      await request('/knowledge/sources/' + encodeURIComponent(currentId) + '/publish', 'POST', {pointer_version: sources.pointer_version});
      message.success('知识文档已发布到本地验证');
      await loadSources();
    } catch (e) { message.error(e.message); }
    finally { setBusy(false); }
  }

  return (
    <>
      <PageHeader
        title="知识库"
        description="导入并结构化切分业务文档（Markdown / JSON / CSV），发布后供智能问数「知识查询」模式引用溯源。"
        extra={
          <Space>
            <Button icon={<MessagesSquare size={14}/>} onClick={() => go('agent')}>前往智能问数</Button>
            <Button icon={<RefreshCw size={14}/>} loading={loading} onClick={loadSources}>刷新</Button>
            <Button icon={<UploadIcon size={14}/>} onClick={() => setImportMode('upload')}>导入文件</Button>
            <Button type="primary" icon={<Plus size={15}/>} onClick={() => setImportMode('manual')}>新建知识文档</Button>
          </Space>
        }
      />

      <ErrorBanner error={error} onRetry={loadSources}/>

      <div className="kb-layout">
        <aside className="kb-list-pane panel">
          <div className="kb-list-top">
            <Input.Search size="small" allowClear placeholder="搜索文档名称…" value={query} onChange={e => setQuery(e.target.value)}/>
            <Segmented
              block
              size="small"
              value={statusFilter}
              onChange={setStatusFilter}
              options={[
                {value: 'all', label: `全部 (${items.length})`},
                {value: 'published', label: '已发布'},
                {value: 'draft', label: '草稿'}
              ]}
            />
          </div>
          <div className="kb-list-scroll">
            {loading && !sources ? (
              <div style={{padding: 32, textAlign: 'center'}}><Spin size="small"/></div>
            ) : visible.length ? visible.map(item => (
              <button
                key={item.source_id}
                type="button"
                className={`kb-doc-item ${currentId === item.source_id ? 'active' : ''}`}
                onClick={() => setSelectedId(item.source_id)}
              >
                <FileText size={15} style={{color: 'var(--primary)', flexShrink: 0}}/>
                <div style={{minWidth: 0, flex: 1}}>
                  <div className="kb-doc-title" title={item.title}>{item.title}</div>
                  <div className="kb-doc-meta">{fmtTime(item.created_at)}</div>
                </div>
                <Tag bordered={false} color={item.published ? 'success' : 'default'} style={{marginInlineEnd: 0, fontSize: 11}}>
                  {item.published ? '已发布' : '草稿'}
                </Tag>
              </button>
            )) : (
              <EmptyState compact icon={Library} title="暂无文档" description="点击右上角新建或上传知识文档。"/>
            )}
          </div>
        </aside>

        <section className="panel" style={{minHeight: 480}}>
          {selected ? (
            <>
              <div className="panel-head">
                <div>
                  <h3 style={{fontSize: 16}}>{selected.title}</h3>
                  <div style={{fontSize: 12, color: 'var(--text-muted)', marginTop: 2}}>创建于 {fmtTime(selected.created_at)}</div>
                </div>
                <Space>
                  <StatusTag value={selected.published ? 'published' : 'draft'}/>
                  {!selected.published && (
                    <Button type="primary" size="small" icon={<Rocket size={13}/>} loading={busy} disabled={detail?.source_id !== currentId} onClick={publishDoc}>
                      发布到本地验证
                    </Button>
                  )}
                </Space>
              </div>
              <div className="panel-body">
                {detailLoading || detail?.source_id !== currentId ? (
                  <div style={{padding: 40, textAlign: 'center'}}><Spin/></div>
                ) : (
                  <Space direction="vertical" style={{width: '100%'}} size={14}>
                    <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8}}>
                      <Segmented
                        value={viewMode}
                        onChange={setViewMode}
                        options={[{value: 'structured', label: `结构化条目（${detail.units?.length || 0}）`}, {value: 'original', label: '原始文本'}]}
                      />
                      <Tag bordered={false}>{FORMAT_LABELS[detail.format] || detail.format} · r{detail.revision}</Tag>
                    </div>

                    {viewMode === 'original' ? (
                      <CodeBlock language={detail.format || 'text'} maxHeight={480}>{detail.original}</CodeBlock>
                    ) : (
                      <Space direction="vertical" style={{width: '100%'}} size={10}>
                        {(detail.units || []).map((u, idx) => (
                          <div key={idx} style={{padding: '12px 14px', borderRadius: 10, border: '1px solid var(--border)', background: 'var(--surface-subtle)'}}>
                            <div style={{display: 'flex', justifyContent: 'space-between', gap: 8, marginBottom: 6}}>
                              <strong style={{fontSize: 13.5}}>{idx + 1}. {u.title}</strong>
                              <span style={{fontSize: 11.5, color: 'var(--text-muted)'}}>{u.location}</span>
                            </div>
                            <p style={{margin: 0, fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.65, whiteSpace: 'pre-wrap'}}>{u.text}</p>
                          </div>
                        ))}
                      </Space>
                    )}

                    <Collapse
                      size="small"
                      items={[{
                        key: 'meta',
                        label: '来源与完整性指纹',
                        children: (
                          <KeyValue
                            columns={2}
                            items={[
                              ['来源 ID', <Mono key="id" max={280}>{detail.source_id}</Mono>],
                              ['格式与修订', `${FORMAT_LABELS[detail.format] || detail.format} · r${detail.revision}`],
                              ['原文 SHA-256', <Mono key="h" max={420}>{detail.original_sha256}</Mono>]
                            ]}
                          />
                        )
                      }]}
                    />
                  </Space>
                )}
              </div>
            </>
          ) : (
            <div className="panel-body">
              <EmptyState
                icon={Library}
                title="选择或新建知识文档"
                description="支持上传或编写业务口径文档，自动结构化为可溯源知识条目，供智能问数检索引用。"
                action={<Button type="primary" icon={<Plus size={14}/>} onClick={() => setImportMode('manual')}>新建知识文档</Button>}
              />
            </div>
          )}
        </section>
      </div>

      {importMode && (
        <KnowledgeImportDrawer
          initialMode={importMode}
          request={request}
          onClose={() => setImportMode('')}
          onSaved={id => {
            setImportMode('');
            setQuery('');
            setStatusFilter('all');
            setSelectedId(id);
            loadSources();
            message.success('知识文档草稿已保存');
          }}
        />
      )}
    </>
  );
}

function KnowledgeImportDrawer({initialMode, request, onClose, onSaved}) {
  const [mode, setMode] = useState(initialMode);
  const [title, setTitle] = useState('');
  const [format, setFormat] = useState('markdown');
  const [content, setContent] = useState('');
  const [metricId, setMetricId] = useState('');
  const [metrics, setMetrics] = useState([]);
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const fileSeq = useRef(0);

  useEffect(() => {
    let active = true;
    request('/semantic/assets?type=metric')
      .then(res => {
        const list = (res?.data?.items || res?.items || []).map(i => ({id: i.asset_revision.asset_id, name: i.asset_revision.name}));
        if (active) setMetrics(list);
      })
      .catch(() => {});
    return () => { active = false; };
  }, [request]);

  async function handleFile(file) {
    const seq = ++fileSeq.current;
    setError(''); setPreview(null);
    try {
      const dot = file.name.lastIndexOf('.');
      const ext = file.name.slice(dot + 1).toLowerCase();
      if (dot < 1 || !FORMAT_MAP[ext]) throw new Error('仅支持 Markdown (.md)、TXT、JSON 或 CSV 文件。');
      if (file.size > MAX_LEN * 4) throw new Error('文件超过 250,000 字符限制。');
      const text = new TextDecoder('utf-8', {fatal: true, ignoreBOM: true}).decode(await file.arrayBuffer());
      if (seq !== fileSeq.current) return;
      if (!text.trim() || Array.from(text).length > MAX_LEN) throw new Error('文档为空或超过 250,000 字符限制。');
      setContent(text);
      setFormat(FORMAT_MAP[ext]);
      setTitle(file.name.slice(0, dot).slice(0, 200));
    } catch (e) {
      if (seq === fileSeq.current) setError(e instanceof TypeError ? '文件必须为 UTF-8 编码。' : e.message);
    }
    return false;
  }

  const valid = title.trim().length >= 2 && content.trim();
  async function submit(save) {
    if (!valid || busy) return;
    setBusy(true); setError('');
    try {
      const res = await request(save ? '/knowledge/sources' : '/knowledge/preview', 'POST', {title, format, text: content, metric_id: metricId || null});
      if (save) onSaved(res.source_id);
      else setPreview(res);
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }

  return (
    <Drawer
      title="新建知识文档"
      open onClose={onClose} width={680}
      extra={
        <Space>
          <Button onClick={onClose} disabled={busy}>取消</Button>
          <Button loading={busy} disabled={!valid} type={preview ? 'default' : 'primary'} onClick={() => submit(false)}>预览切分</Button>
          {preview && <Button type="primary" loading={busy} onClick={() => submit(true)}>保存草稿</Button>}
        </Space>
      }
    >
      <Space direction="vertical" style={{width: '100%'}} size={14}>
        <Segmented block value={mode} onChange={m => { setMode(m); setPreview(null); setError(''); }} options={[{value: 'manual', label: '手动编写'}, {value: 'upload', label: '上传文件'}]}/>

        {mode === 'upload' && (
          <Upload.Dragger accept=".md,.markdown,.txt,.csv,.json" showUploadList={false} beforeUpload={handleFile}>
            <p style={{marginBottom: 6}}><UploadIcon size={24} style={{color: 'var(--primary)'}}/></p>
            <p style={{margin: 0, fontWeight: 500}}>点击或拖拽文档到此处</p>
            <p style={{margin: '4px 0 0', fontSize: 12, color: 'var(--text-muted)'}}>支持 UTF-8 编码的 Markdown / TXT / JSON / CSV</p>
          </Upload.Dragger>
        )}

        <Form layout="vertical">
          <div style={{display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 12}}>
            <Form.Item label="文档名称" required><Input maxLength={200} value={title} onChange={e => { setTitle(e.target.value); setPreview(null); }} placeholder="例如：订单结算与退货口径规范"/></Form.Item>
            <Form.Item label="格式"><Select value={format} onChange={v => { setFormat(v); setPreview(null); }} options={Object.entries(FORMAT_LABELS).map(([v, l]) => ({value: v, label: l}))}/></Form.Item>
          </div>
          <Form.Item label="关联语义指标（可选）">
            <Select allowClear placeholder="作为独立知识条目" value={metricId || undefined} onChange={v => { setMetricId(v || ''); setPreview(null); }} options={metrics.map(m => ({value: m.id, label: m.name}))}/>
          </Form.Item>
          <Form.Item label="文档内容" required>
            <Input.TextArea rows={8} value={content} onChange={e => { setContent(e.target.value); setPreview(null); }} placeholder={format === 'markdown' ? '使用 # 标题分段，系统会自动切分为结构化知识条目…' : '输入 JSON 或 CSV 内容（含 title / text 字段）…'}/>
          </Form.Item>
        </Form>

        {error && <Alert type="error" showIcon message={error}/>}

        {preview && (
          <Panel title={`结构化切分预览（${preview.units?.length || 0} 条）`}>
            <Space direction="vertical" style={{width: '100%'}} size={8}>
              {(preview.units || []).slice(0, 12).map((u, idx) => (
                <div key={idx} style={{padding: '8px 10px', borderRadius: 8, background: 'var(--surface-subtle)', border: '1px solid var(--border)', fontSize: 12.5}}>
                  <strong>{idx + 1}. {u.title}</strong>
                  <div style={{color: 'var(--text-secondary)', marginTop: 3}}>{u.text}</div>
                </div>
              ))}
            </Space>
          </Panel>
        )}
      </Space>
    </Drawer>
  );
}
