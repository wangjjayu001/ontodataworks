import React, {useCallback, useEffect, useRef, useState} from 'react';
import {Database, FileText, Plus, RefreshCw, Upload} from 'lucide-react';
import {Badge, Button, Field} from './WorkspaceUi.jsx';
import {formatWorkspaceDate, WorkspaceDialog, WorkspaceSearch, WorkspaceTitle} from './KnowledgeEvaluationUi.jsx';

const formats = {md: 'markdown', markdown: 'markdown', txt: 'markdown', json: 'json', csv: 'csv'};
const formatLabels = {markdown: 'Markdown', json: 'JSON', csv: 'CSV'};
const maxLength = 250000;

function KnowledgeUnits({units}) {
 return <ol className="v13-units">{units.map((unit, index) => <li key={index}>
  <div><strong>{unit.title}</strong><small>{unit.location}</small></div>
  <p>{unit.text}</p>
 </li>)}</ol>;
}

function KnowledgeImport({request, mode, onClose, onSaved}) {
 const [tab, setTab] = useState(mode);
 const [title, setTitle] = useState('');
 const [format, setFormat] = useState('markdown');
 const [content, setContent] = useState('');
 const [fileName, setFileName] = useState('');
 const [metricId, setMetricId] = useState('');
 const [metrics, setMetrics] = useState([]);
 const [preview, setPreview] = useState(null);
 const [busy, setBusy] = useState(false);
 const [error, setError] = useState('');
 const currentFile = useRef(0);

 useEffect(() => {
  let active = true;
  Promise.all([
   request('/semantic/deployments/local_validation'), request('/semantic/releases'), request('/semantic/assets?type=metric')
  ]).then(([pointer, releases, assets]) => {
   const release = releases.data.items.find(item => item.release_ref.id === pointer.data.deployment?.release_id)?.release;
   const names = new Map(assets.data.items.map(({asset_revision: asset}) => [asset.asset_id + '@' + asset.revision, asset.name]));
   const deployed = (release?.items || []).map(item => item.asset_ref).filter(ref => ref.asset_type === 'metric');
   if (active) setMetrics(deployed.map(ref => ({id: ref.asset_id, name: names.get(ref.asset_id + '@' + ref.revision) || ref.asset_id})));
  }).catch(() => { if (active) setMetrics([]); });
  return () => {active = false; currentFile.current++;};
 }, [request]);

 function change(setter, value) {
  setter(value); setPreview(null); setError('');
 }

 function selectTab(next) {
  if (next === tab) return;
  currentFile.current++;
  setTab(next); setTitle(''); setContent(''); setFileName(''); setFormat('markdown'); setPreview(null); setError('');
 }

 async function readFile(file) {
  if (!file || busy) return;
  const sequence = ++currentFile.current;
  setFileName(''); setContent(''); setPreview(null); setError('');
  try {
   const dot = file.name.lastIndexOf('.');
   const extension = file.name.slice(dot + 1).toLowerCase();
   if (dot < 1 || !Object.hasOwn(formats, extension)) throw new Error('请选择 Markdown、TXT、JSON 或 CSV 文件。');
   if (file.size > maxLength * 4) throw new Error('文档最多 250,000 字符。');
   const text = new TextDecoder('utf-8', {fatal: true, ignoreBOM: true}).decode(await file.arrayBuffer());
   if (sequence !== currentFile.current) return;
   if (!text.trim() || Array.from(text).length > maxLength) throw new Error('文档为空或超过 250,000 字符。');
   setContent(text); setFormat(formats[extension]); setTitle(file.name.slice(0, dot).slice(0, 200)); setFileName(file.name);
  } catch (err) {
   if (sequence === currentFile.current) setError(err instanceof TypeError ? '文件须使用 UTF-8 编码。' : err.message);
  }
 }

 const valid = title.trim().length >= 2 && content.trim();
 async function submit(save) {
  if (busy || !valid) return;
  setBusy(true); setError('');
  const input = {title, format, text: content, metric_id: metricId || null};
  try {
   const result = await request(save ? '/knowledge/sources' : '/knowledge/preview', 'POST', input);
   if (save) onSaved(result.source_id);
   else setPreview(result);
  } catch (err) {setError(err.message);}
  finally {setBusy(false);}
 }

 return <WorkspaceDialog title="新建知识文档" variant="knowledge" busy={busy} onClose={onClose} footer={<>
  <Button disabled={busy} onClick={onClose}>取消</Button>
  <Button primary={!preview} disabled={busy || !valid} onClick={() => submit(false)}>预览结构</Button>
  {preview && <Button primary disabled={busy} onClick={() => submit(true)}>保存草稿</Button>}
 </>}>
  <div className="v13-segments v13-segments--fill" role="group" aria-label="文档创建方式">
   <button type="button" aria-pressed={tab === 'manual'} disabled={busy} onClick={() => selectTab('manual')}>手动创建</button>
   <button type="button" aria-pressed={tab === 'upload'} disabled={busy} onClick={() => selectTab('upload')}>上传文件</button>
  </div>
  <fieldset className="v13-fields" disabled={busy}>
   {tab === 'upload' && <label className="v13-upload" onDragOver={event => event.preventDefault()} onDrop={event => {
    event.preventDefault();
    if (event.dataTransfer.files.length === 1) readFile(event.dataTransfer.files[0]);
    else if (!busy) {currentFile.current++; setFileName(''); setContent(''); setPreview(null); setError('每次请选择一个文件。');}
   }}>
    <Upload size={23} /><strong>{fileName || '点击或拖拽文件到此处'}</strong>
    <small>Markdown、TXT、JSON、CSV · UTF-8</small>
    <input aria-label="上传知识文件" type="file" accept=".md,.markdown,.txt,.csv,.json" onChange={event => {
     readFile(event.target.files[0]); event.target.value = '';
    }} />
   </label>}
   <div className="v13-form-grid">
    <Field label="名称" required><input value={title} maxLength={200} onChange={event => change(setTitle, event.target.value)} placeholder="例如：订单结算口径" /></Field>
    <Field label="格式"><select value={format} onChange={event => change(setFormat, event.target.value)}>
     {Object.entries(formatLabels).map(([id, label]) => <option value={id} key={id}>{label}</option>)}
    </select></Field>
   </div>
   <Field label="关联已部署指标"><select value={metricId} onChange={event => change(setMetricId, event.target.value)}>
    <option value="">独立知识条目</option>
    {metrics.map(metric => <option key={metric.id} value={metric.id}>{metric.name}</option>)}
   </select></Field>
   {tab === 'manual' && <Field label="内容" required hint={format === 'markdown' ? '按标题分段。' : '使用 title 和 text 字段。'}>
    <textarea rows={8} value={content} maxLength={maxLength} onChange={event => change(setContent, event.target.value)} placeholder="在此编写初始内容…" />
   </Field>}
  </fieldset>
  {error && <p role="alert" className="form-error">{error}</p>}
  {preview && <section className="v13-section"><h3>结构预览 <small>{preview.units.length} 条</small></h3><KnowledgeUnits units={preview.units} /></section>}
 </WorkspaceDialog>;
}

export function KnowledgeWorkspace({request, go, refresh, notify}) {
 const [sources, setSources] = useState(null);
 const [selectedId, setSelectedId] = useState('');
 const [detail, setDetail] = useState(null);
 const [query, setQuery] = useState('');
 const [filter, setFilter] = useState('all');
 const [original, setOriginal] = useState(false);
 const [mode, setMode] = useState('');
 const [busy, setBusy] = useState(false);
 const [error, setError] = useState('');
 const [loadVersion, setLoadVersion] = useState(0);
 const reload = useCallback(() => setLoadVersion(current => current + 1), []);

 useEffect(() => {
  let active = true;
  request('/knowledge/sources').then(result => {if (active) setSources(result);})
   .catch(err => {if (active) setError(err.message);});
  return () => {active = false;};
 }, [request, refresh, loadVersion]);

 const items = sources?.items || [];
 const visible = items.filter(item => (filter === 'all' || item.published === (filter === 'published')) &&
  item.title.toLowerCase().includes(query.trim().toLowerCase()));
 const selected = visible.find(item => item.source_id === selectedId) || visible[0];
 const currentId = selected?.source_id;
 useEffect(() => {
  if (!currentId) return;
  let active = true;
  setDetail(null); setOriginal(false);
  request('/knowledge/sources/' + encodeURIComponent(currentId)).then(result => {if (active) setDetail(result);})
   .catch(err => {if (active) setError(err.message);});
  return () => {active = false;};
 }, [request, currentId, refresh]);

 async function publish() {
  setBusy(true); setError('');
  try {
   await request('/knowledge/sources/' + encodeURIComponent(currentId) + '/publish', 'POST', {pointer_version: sources.pointer_version});
   notify?.('已发布到本地验证');
  } catch (err) {setError(err.message);}
  finally {reload(); setBusy(false);}
 }

 return <div className="v13-workspace">
  <WorkspaceTitle title="知识库" icon={Database}>
   <Button onClick={() => go('agent')}>前往智能问数</Button>
   <Button icon={RefreshCw} onClick={() => {setError(''); reload();}} aria-label="刷新知识库">刷新</Button>
   <Button primary icon={Plus} onClick={() => setMode('manual')}>新建文档</Button>
  </WorkspaceTitle>
  {error && <p role="alert" className="form-error">{error}</p>}
  <div className="panel v13-document-browser">
   <aside aria-label="知识文档">
    <WorkspaceSearch value={query} onChange={setQuery} placeholder="搜索文档名称…" />
    <div className="v13-document-tools">
     <select aria-label="发布状态" value={filter} onChange={event => setFilter(event.target.value)}>
      <option value="all">全部文档</option><option value="draft">草稿</option><option value="published">已发布</option>
     </select>
     <button className="text-link" onClick={() => setMode('upload')}><Upload size={13} />导入仓库</button>
    </div>
    <nav aria-label="文档列表">{visible.map(item => <button key={item.source_id}
     aria-current={currentId === item.source_id ? 'true' : undefined} onClick={() => {setSelectedId(item.source_id); setError('');}}>
     <FileText size={14} /><span title={item.title}>{item.title}</span><i className={item.published ? 'published' : ''} title={item.published ? '已发布' : '草稿'} />
    </button>)}</nav>
    {!visible.length && <p className="v13-empty">{sources ? '暂无文档' : error ? '文档列表读取失败' : '正在读取文档…'}</p>}
   </aside>
   <section aria-label="文档详情" className="v13-document-detail">
    {selected ? <>
     <header>
      <div><h2>{selected.title}</h2><p>{formatWorkspaceDate(selected.created_at)}</p></div>
      <div className="v13-toolbar"><Badge tone={selected.published ? 'green' : 'gray'}>{selected.published ? '已发布' : '草稿'}</Badge>
       {!selected.published && <Button primary disabled={busy || detail?.source_id !== currentId} onClick={publish}>发布到本地验证</Button>}
      </div>
     </header>
     {detail?.source_id === currentId && <div className="v13-document-content">
      <div className="v13-segments" role="group" aria-label="文档视图">
       <button aria-pressed={!original} onClick={() => setOriginal(false)}>结构化条目</button>
       <button aria-pressed={original} onClick={() => setOriginal(true)}>原文</button>
      </div>
      {original ? <pre>{detail.original}</pre> : <KnowledgeUnits units={detail.units} />}
      <details className="v13-evidence"><summary>来源信息</summary><p>{detail.source_id} · 修订 {detail.revision} · {formatLabels[detail.format]}</p>
       <p>原文 SHA-256 <code>{detail.original_sha256}</code></p>
      </details>
     </div>}
    </> : <p className="v13-empty">选择左侧文档查看</p>}
   </section>
  </div>
  {mode && <KnowledgeImport mode={mode} request={request} onClose={() => setMode('')} onSaved={id => {
   setQuery(''); setFilter('all'); setSelectedId(id); setMode(''); reload(); notify?.('草稿已保存');
  }} />}
 </div>;
}
