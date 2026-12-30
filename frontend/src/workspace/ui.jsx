import React, {createContext, useCallback, useContext, useEffect, useRef, useState} from 'react';
import {Button, Empty, Skeleton, Tag, Tooltip, Typography} from 'antd';
import {Copy} from 'lucide-react';
import dayjs from 'dayjs';
import relativeTime from 'dayjs/plugin/relativeTime';
import 'dayjs/locale/zh-cn';

dayjs.extend(relativeTime);
dayjs.locale('zh-cn');

/* ---------- 工作空间上下文 ---------- */
export const WorkspaceContext = createContext(null);
export const useWorkspace = () => useContext(WorkspaceContext);

/* ---------- 数据加载 ---------- */
export function useData(loader, deps = [], {poll = 0} = {}) {
  const [state, setState] = useState({data: undefined, loading: true, error: null});
  const [tick, setTick] = useState(0);
  const active = useRef(0);
  useEffect(() => {
    const ticket = ++active.current;
    setState(s => ({...s, loading: true}));
    loader().then(data => { if (active.current === ticket) setState({data, loading: false, error: null}); })
      .catch(error => { if (active.current === ticket) setState(s => ({...s, loading: false, error})); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);
  useEffect(() => {
    if (!poll) return undefined;
    const id = setInterval(() => { if (!document.hidden) setTick(t => t + 1); }, poll);
    return () => clearInterval(id);
  }, [poll]);
  const reload = useCallback(() => setTick(t => t + 1), []);
  return {...state, reload};
}

/* ---------- 格式化 ---------- */
export const fmtTime = v => v ? dayjs(v).format('YYYY-MM-DD HH:mm') : '—';
export const fromNow = v => v ? dayjs(v).fromNow() : '—';
export const fmtNum = v => v === null || v === undefined ? '—' : Number(v).toLocaleString('zh-CN');
export const cellValue = v => v === null || v === undefined ? 'NULL' : typeof v === 'object' ? JSON.stringify(v) : String(v);

/* ---------- 状态语义：颜色只表达状态，不再随意复用 ---------- */
const STATUS = {
  SUCCEEDED: ['成功', 'success'], TESTED: ['测试通过', 'success'], APPROVED: ['已批准', 'success'], CLOSED: ['已关闭', 'default'],
  FAILED: ['失败', 'error'], UNKNOWN: ['待对账', 'warning'], CANCELLED: ['已取消', 'default'],
  QUEUED: ['排队中', 'processing'], RUNNING: ['运行中', 'processing'], PREVIEW: ['待发布', 'processing'],
  OPEN: ['待处理', 'warning'], ASSIGNED: ['已认领', 'processing'], FIXED: ['已修复', 'success'],
  DRAFT: ['草稿', 'default'], REVIEW: ['待评审', 'processing'], WITHDRAWN: ['已撤回', 'default'],
  published: ['已发布', 'success'], draft: ['草稿', 'default'], active: ['有效', 'success'], missing: ['已失效', 'error'],
  success: ['成功', 'success'], failed: ['失败', 'error'], error: ['失败', 'error'],
  online: ['已发布', 'success'], offline: ['未发布', 'default']
};
export function StatusTag({value, label}) {
  const [text, color] = STATUS[value] || [value, 'default'];
  return <Tag bordered={false} color={color} className="status-tag"><i className={`dot dot-${color}`}/>{label || text}</Tag>;
}
export const statusLabel = v => (STATUS[v] || [v])[0];

/* ---------- 页面骨架 ---------- */
export function PageHeader({title, description, extra, tabs, meta}) {
  return <div className={`page-header ${tabs ? 'with-tabs' : ''}`}>
    <div className="page-header-main">
      <div className="page-header-text">
        <h1>{title}</h1>
        {description && <p>{description}</p>}
        {meta && <div className="page-header-meta">{meta}</div>}
      </div>
      {extra && <div className="page-header-extra">{extra}</div>}
    </div>
    {tabs && <div className="page-header-tabs">{tabs}</div>}
  </div>;
}

export function Panel({title, extra, children, className = '', bodyClass = '', flush = false}) {
  return <section className={`panel ${className}`}>
    {(title || extra) && <header className="panel-head"><h3>{title}</h3>{extra && <div className="panel-extra">{extra}</div>}</header>}
    <div className={`panel-body ${flush ? 'flush' : ''} ${bodyClass}`}>{children}</div>
  </section>;
}

export function StatCard({icon: Icon, label, value, hint, tone = 'blue', onClick, loading}) {
  const Tag = onClick ? 'button' : 'div';
  return <Tag type={onClick ? 'button' : undefined} className={`stat-card tone-${tone} ${onClick ? 'clickable' : ''}`} onClick={onClick}>
    <div className="stat-top"><span className="stat-label">{label}</span>{Icon && <span className="stat-icon"><Icon size={16}/></span>}</div>
    <div className="stat-value">{loading ? <Skeleton.Input active size="small" style={{width: 60, minWidth: 60}}/> : value}</div>
    {hint && <div className="stat-hint">{hint}</div>}
  </Tag>;
}

export function EmptyState({icon: Icon, title, description, action, steps, compact}) {
  return <div className={`empty-state ${compact ? 'compact' : ''}`}>
    {Icon ? <span className="empty-icon"><Icon size={compact ? 20 : 26}/></span> : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={false}/>}
    <h4>{title}</h4>
    {description && <p>{description}</p>}
    {steps && <ol className="empty-steps">{steps.map((s, i) => <li key={i}><b>{i + 1}</b><span>{s}</span></li>)}</ol>}
    {action && <div className="empty-action">{action}</div>}
  </div>;
}

export function CodeBlock({children, language = 'sql', maxHeight = 260, copy = true}) {
  const text = String(children ?? '');
  return <div className="code-block" data-lang={language}>
    {copy && <Typography.Text className="code-copy" copyable={{text, icon: [<Copy size={13} key="c"/>, <span key="d">已复制</span>], tooltips: ['复制', '已复制']}}/>}
    <pre style={{maxHeight}}>{text}</pre>
  </div>;
}

export function Mono({children, max = 220, title}) {
  return <Tooltip title={title ?? children} mouseEnterDelay={0.4}><code className="mono" style={{maxWidth: max}}>{children}</code></Tooltip>;
}

export function KeyValue({items, columns = 2}) {
  return <dl className="kv" style={{gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`}}>
    {items.filter(Boolean).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v ?? '—'}</dd></div>)}
  </dl>;
}

export function NameCell({icon: Icon, title, sub, onClick}) {
  return <div className={`name-cell ${onClick ? 'link' : ''}`} onClick={onClick}>
    {Icon && <span className="name-icon"><Icon size={15}/></span>}
    <div><div className="name-title" title={typeof title === 'string' ? title : undefined}>{title}</div>{sub && <div className="name-sub" title={typeof sub === 'string' ? sub : undefined}>{sub}</div>}</div>
  </div>;
}

export function ErrorBanner({error, onRetry}) {
  if (!error) return null;
  return <div className="error-banner" role="alert"><span>{error.message || String(error)}</span>{onRetry && <Button size="small" onClick={onRetry}>重试</Button>}</div>;
}

export const tableProps = (rows, extra = {}) => ({
  dataSource: rows || [],
  rowKey: r => r.id ?? r.key,
  size: 'middle',
  pagination: (rows?.length || 0) > 12 ? {pageSize: 12, showSizeChanger: true, pageSizeOptions: [12, 24, 50], showTotal: t => `共 ${t} 项`, size: 'small'} : false,
  scroll: {x: 'max-content'},
  ...extra
});
