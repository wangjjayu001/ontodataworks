import React, {cloneElement, isValidElement, useId, useEffect, useState} from 'react';
import {Database} from 'lucide-react';
import {Button as AntButton, Empty as AntEmpty, Modal as AntModal, Table, Tag} from 'antd';
const val = value => value == null ? 'NULL' : typeof value === 'object' ? JSON.stringify(value) : String(value);
export function Button({children, icon: Icon, primary = false, danger = false, className = '', type, ...props}) {
 return <AntButton {...props} type={primary ? 'primary' : 'default'} htmlType={type || 'submit'} danger={danger}
  icon={Icon && <Icon size={15} />} className={`ui-button ${className}`}>{children}</AntButton>;
}
export function Badge({children, tone = 'gray'}) {
 const color = {blue: 'blue', green: 'green', orange: 'orange', amber: 'orange', red: 'red', purple: 'purple'}[tone];
 return <Tag color={color} className="ui-badge">{children}</Tag>;
}
export function Empty({icon: Icon = Database, title = '暂无数据', detail = '', action}) {
 return <AntEmpty className="ui-empty" image={<Icon size={32} />} imageStyle={{height: 40}}
  description={<><strong>{title}</strong>{detail && <p>{detail}</p>}</>}>{action}</AntEmpty>;
}
export function Modal({title, children, onClose, footer, wide = false, busy = false, className = ''}) {
 return <AntModal open title={title} onCancel={onClose} footer={footer || null} width={wide ? 1000 : 640}
  maskClosable={!busy} keyboard={!busy} closable={!busy} className={`ui-modal ${className}`}>{children}</AntModal>;
}
export function Field({label, required, children, hint, className = ''}) {
 const generated = useId(), id = isValidElement(children) ? children.props.id || generated : generated;
 return <div className={`field ui-field ${className}`}><label htmlFor={id}>{required && <b>*</b>}{label}</label>
  {isValidElement(children) ? cloneElement(children, {id, ...(required ? {required: true} : {})}) : children}
  {hint && <small>{hint}</small>}</div>;
}
export function DataTable({columns, rows, onRow, empty, compact = false}) {
 return <div className={`table-scroll ui-table ${compact ? 'compact' : ''}`}><Table
  size={compact ? 'small' : 'middle'} pagination={false} dataSource={rows}
  rowKey={(row, index) => row.id ?? row.run_id ?? row.source_id ?? index}
  locale={{emptyText: empty || <Empty />}} scroll={{x: Math.max(720, columns.length * 128)}} tableLayout="fixed"
  onRow={row => onRow ? {onClick: () => onRow(row), className: 'clickable', tabIndex: 0,
   onKeyDown: event => {if (event.key === 'Enter' && event.target === event.currentTarget) onRow(row);}} : {}}
  columns={columns.map((column, index) => ({key: column.key || index, title: column.title, width: column.width,
   render: (_, row, rowIndex) => column.render ? column.render(row, rowIndex) : val(row[column.key])}))} />
 </div>;
}
export function PageHead({title, description, children}) {
 return <div className="page-head"><div><h1>{title}</h1>{description && <p>{description}</p>}</div>
  <div className="head-actions">{children}</div></div>;
}
export function useData(loader, deps, notify) {
 const [data, setData] = useState(null), [loading, setLoading] = useState(true);
 useEffect(() => {let active = true; setLoading(true); loader().then(data => {if (active) setData(data);})
  .catch(error => {if (active) notify(error.message, true);}).finally(() => {if (active) setLoading(false);});
 return () => {active = false;};}, deps);
 return [data, loading, setData];
}
