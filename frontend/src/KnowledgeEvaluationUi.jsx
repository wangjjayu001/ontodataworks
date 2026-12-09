import React from 'react';
import {Input} from 'antd';
import {Search} from 'lucide-react';
import {Modal} from './WorkspaceUi.jsx';
export function WorkspaceSearch({value, onChange, placeholder}) {
 return <Input className="ui-workspace-search" prefix={<Search size={14} />} allowClear
  aria-label={placeholder} placeholder={placeholder} value={value} onChange={event => onChange(event.target.value)} />;
}
export function WorkspaceDialog({title, variant, onClose, busy, children, footer}) {
 return <Modal title={title} busy={busy} onClose={onClose} footer={footer} wide={variant === 'review' || variant === 'evaluation'}
  className={`ui-workspace-dialog ui-workspace-dialog--${variant}`}>{children}</Modal>;
}
export function WorkspaceTitle({title, icon: Icon, children}) {
 return <header className="v13-title"><div><span className="v13-title-icon"><Icon size={19} /></span><h1>{title}</h1></div>
  <div className="v13-toolbar">{children}</div></header>;
}
export function formatWorkspaceDate(value) {
 return value ? new Date(value).toLocaleString('zh-CN', {hour12: false}) : '—';
}
