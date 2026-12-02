import React, {useEffect, useRef} from 'react';
import {Search, X} from 'lucide-react';

export function WorkspaceSearch({value, onChange, placeholder}) {
 return <label className="v13-search">
  <Search size={14} aria-hidden="true" />
  <input type="search" aria-label={placeholder} placeholder={placeholder} value={value}
   onChange={event => onChange(event.target.value)} />
 </label>;
}

export function WorkspaceDialog({title, variant, onClose, busy, children, footer}) {
 const dialog = useRef(null);
 useEffect(() => { dialog.current.showModal(); }, []);
 return <dialog ref={dialog} aria-label={title} className={`v13-dialog v13-dialog--${variant}`}
  onCancel={event => {event.preventDefault(); if (!busy) onClose();}}
  onClick={event => {if (event.target === event.currentTarget && !busy) onClose();}}>
  <div className="v13-dialog-inner">
   <header><h2>{title}</h2><button type="button" className="icon-btn" aria-label="关闭" disabled={busy} onClick={onClose}><X size={17} /></button></header>
   <div className="v13-dialog-body">{children}</div>
   {footer && <footer>{footer}</footer>}
  </div>
 </dialog>;
}

export function WorkspaceTitle({title, icon: Icon, children}) {
 return <header className="v13-title">
  <div><span className="v13-title-icon"><Icon size={19} /></span><h1>{title}</h1></div>
  <div className="v13-toolbar">{children}</div>
 </header>;
}

export function formatWorkspaceDate(value) {
 return value ? new Date(value).toLocaleString('zh-CN', {hour12: false}) : '—';
}
