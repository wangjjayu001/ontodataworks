import React, {Children, createContext, forwardRef, isValidElement, useContext, useRef, useState} from 'react';
import {Button, Checkbox, Collapse, ConfigProvider, DatePicker, Input, Radio, Select, Slider, Tabs, Tooltip} from 'antd';
import zhCN from 'antd/locale/zh_CN';
import dayjs from 'dayjs';
import 'dayjs/locale/zh-cn';

dayjs.locale('zh-cn');
import {uiTheme} from './uiTheme.js';
export {uiTheme} from './uiTheme.js';
export function UiProvider({children}) {
 return <ConfigProvider locale={zhCN} theme={uiTheme}>{children}</ConfigProvider>;
}
const DisabledContext = createContext(false);
export function UiFieldset({disabled, children, ...props}) {
 const inherited = useContext(DisabledContext);
 return <DisabledContext.Provider value={disabled || inherited}><fieldset {...props} disabled={disabled || inherited}>{children}</fieldset></DisabledContext.Provider>;
}
export function UiDetails({children, open = false, className = '', ...props}) {
 const nodes = Children.toArray(children), summary = nodes.find(node => isValidElement(node) && node.type === 'summary');
 return <Collapse {...props} className={`ui-collapse ${className}`} defaultActiveKey={open ? ['content'] : []}
  items={[{key: 'content', label: summary?.props.children || '详情', forceRender: true,
   children: nodes.filter(node => node !== summary)}]} />;
}
export function UiTabs({items, value, onChange, label, className = ''}) {
 return <Tabs className={`ui-tabs ${className}`} aria-label={label} activeKey={value} onChange={onChange}
  items={items.map(item => ({key: item.value, label: item.label, disabled: item.disabled}))} />;
}

export function optionText(node) {
 if (node == null || typeof node === 'boolean') return '';
 if (Array.isArray(node)) return node.map(optionText).join('');
 return isValidElement(node) ? optionText(node.props.children) : String(node);
}
export function selectOptions(children) {
 const options = [];
 Children.forEach(children, child => {
  if (!isValidElement(child)) return;
  if (child.type === 'option') {
   const label = optionText(child.props.children);
   options.push({value: String(child.props.value ?? label), label, disabled: child.props.disabled, title: label});
  } else if (child.type === 'optgroup') {
   options.push({label: child.props.label, options: selectOptions(child.props.children)});
  } else options.push(...selectOptions(child.props.children));
 });
 return options;
}
export function optionParts(label) {
 const text = optionText(label), parts = text.split(' · ');
 if (parts.length === 1) return {primary: text, secondary: ''};
 if (/^#\d+$/.test(parts[0])) return {primary: parts[1], secondary: [parts[0], ...parts.slice(2)].join(' · ')};
 return {primary: text, secondary: ''};
}

// Keep existing form handlers' string values and selectedOptions when using Ant Select.
export const UiSelect = forwardRef(function UiSelect({children, value, defaultValue, onChange, multiple,
 required, disabled, className = '', style, name, id, ...props}, ref) {
 const inheritedDisabled = useContext(DisabledContext);
 disabled = disabled || inheritedDisabled;
 const ownRef = useRef(null), [initial, setInitial] = useState(defaultValue ?? (multiple ? [] : ''));
 const [invalid, setInvalid] = useState(false);
 const [dropdownOpen, setDropdownOpen] = useState(false);
 const current = value === undefined ? initial : value;
 const normalized = multiple ? (current || []).map(String) : String(current ?? '');
 const options = React.useMemo(() => selectOptions(children), [children]);
 const large = options.length > 80;
 function change(next) {
  setInitial(next);
  setInvalid(false);
  const selected = multiple ? next : [next];
  const target = {value: multiple ? (next[0] ?? '') : next, name, id,
   selectedOptions: selected.map(item => ({value: String(item)}))};
  onChange?.({target, currentTarget: target});
 }
 return <span className={`ui-select ${className}`} style={style} onKeyDownCapture={event => {
  if ((event.key === 'Escape' || event.keyCode === 27) && dropdownOpen) {
   event.preventDefault(); event.stopPropagation(); setDropdownOpen(false);
  }
 }}>
  <Select {...props} id={id} ref={node => {ownRef.current = node; if (typeof ref === 'function') ref(node); else if (ref) ref.current = node;}}
   className="ui-select-control" value={normalized} mode={multiple ? 'multiple' : undefined}
   disabled={disabled} onChange={change} showSearch optionFilterProp="label" status={invalid ? 'error' : undefined}
   aria-required={required || undefined} aria-invalid={invalid || undefined}
   open={dropdownOpen} onOpenChange={setDropdownOpen}
   options={options} virtual={large} maxTagCount="responsive" listHeight={280}
   popupMatchSelectWidth={large ? 360 : false} classNames={{popup: {root: 'ui-select-popup'}}}
   placement="bottomLeft" notFoundContent="无匹配选项"
   labelRender={({label}) => <Tooltip title={optionText(label).length > 24 ? label : null}><span className="ui-selected-label">{optionParts(label).primary}</span></Tooltip>}
   optionRender={option => {const {primary, secondary} = optionParts(option.data.label); return <Tooltip title={option.data.label} placement="right">
    <span className="ui-option-text"><span className="ui-option-primary">{primary}</span>{secondary && <small>{secondary}</small>}</span>
   </Tooltip>;}} />
  {(required || name) && <select className="ui-validation" aria-hidden="true" tabIndex={-1}
   name={name} required={required} multiple={multiple} disabled={disabled} value={normalized}
   onChange={() => {}} onInvalid={event => {event.preventDefault(); setInvalid(true); ownRef.current?.focus();}}>{children}</select>}
  {invalid && <span className="ui-validation-message" role="alert">{multiple ? '请至少选择一项' : '请选择一项'}</span>}
 </span>;
});

export const UiButton = forwardRef(function UiButton({type, className = '', children, ...props}, ref) {
 const inheritedDisabled = useContext(DisabledContext);
 const primary = /(?:^|\s)(?:primary|sq-confirm-button|sq-send-button)(?:\s|$)/.test(className);
 const text = /(?:text-link|icon-btn|row-actions|top-help|logout|profile|stat-card|sq-thread|explorer-table)/.test(className) || props.role === 'tab';
 return <Button danger={/(?:^|\s)(?:red|danger)(?:\s|$)/.test(className)} {...props} disabled={props.disabled || inheritedDisabled} ref={ref} htmlType={type || 'submit'} type={primary ? 'primary' : text ? 'text' : 'default'}
  className={`ui-button ${className}`}>{children}</Button>;
});

export const UiInput = forwardRef(function UiInput({type = 'text', className = '', ...props}, ref) {
 const inheritedDisabled = useContext(DisabledContext);
 props = {...props, disabled: props.disabled || inheritedDisabled};
 if (type === 'file') return <input {...props} ref={ref} className={`ui-file-input ${className}`} type="file" />;
 if (type === 'checkbox' || type === 'radio') {
  const Component = type === 'checkbox' ? Checkbox : Radio;
  return <Component {...props} ref={ref} className={`ui-check ${className}`} />;
 }
 if (type === 'range') {
  const {onChange, value, min, max, step, id, ...rest} = props;
  return <Slider {...rest} ref={ref} id={id} className={`ui-slider ${className}`} min={Number(min ?? 0)} max={Number(max ?? 100)}
   step={Number(step ?? 1)} value={Number(value)} onChange={next => onChange?.({target: {value: String(next)}})} />;
 }
 if (type === 'date') return <UiDateInput {...props} ref={ref} className={className} />;
 return <Input {...props} ref={ref} type={type} className={`ui-input ${className}`} />;
});

const UiDateInput = forwardRef(function UiDateInput({value, onChange, onInput, required, disabled, name, className, ...props}, ref) {
 const localRef = useRef(null);
 return <span className={`ui-date ${className}`}><DatePicker {...props} disabled={disabled} ref={node => {
  localRef.current = node; if (typeof ref === 'function') ref(node); else if (ref) ref.current = node;
 }} value={value ? dayjs(value) : null} format="YYYY-MM-DD" allowClear={!required}
  onChange={(_, date) => {const event = {target: {value: date, name}}; onChange?.(event); onInput?.(event);}} />
  {(required || name) && <input className="ui-validation" aria-hidden="true" tabIndex={-1} required={required} disabled={disabled}
   name={name} value={value || ''} onChange={() => {}} onInvalid={() => localRef.current?.focus()} />}</span>;
});

export const UiTextarea = forwardRef(function UiTextarea({className = '', ...props}, ref) {
 const inheritedDisabled = useContext(DisabledContext);
 return <Input.TextArea {...props} disabled={props.disabled || inheritedDisabled} ref={ref} className={`ui-textarea ${className}`} />;
});
