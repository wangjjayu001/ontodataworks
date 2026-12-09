import React, {useId, useState} from 'react';
import {Alert, Button, Popover, Select} from 'antd';
import {RefreshCw, Settings2} from 'lucide-react';
const effortLabels = {none: '无', minimal: '最低', low: '低', medium: '中', high: '高', xhigh: '很高', max: '最高', ultra: '超高'};
export function defaultModelSelection(catalog) {
 const models = catalog?.models || [], model = models.find(item => item.isDefault) || models[0];
 return model ? {model: model.id || model.model, reasoningEffort: model.defaultReasoningEffort || null,
  serviceTier: model.defaultServiceTier || null} : null;
}
export function CodexModelPicker({value, onChange, catalog, loading, error, onRefresh}) {
 const [open, setOpen] = useState(false);
 const prefix = useId();
 const models = catalog?.models || [], selected = models.find(item => (item.id || item.model) === value?.model);
 const efforts = selected?.supportedReasoningEfforts || [], tiers = selected?.serviceTiers || [];
 function selectModel(id) {
  const model = models.find(item => (item.id || item.model) === id);
  const effort = (model.supportedReasoningEfforts || []).some(item => (item.reasoningEffort || item) === value?.reasoningEffort)
   ? value.reasoningEffort : model.defaultReasoningEffort || null;
  const tier = (model.serviceTiers || []).some(item => (item.id || item) === value?.serviceTier)
   ? value.serviceTier : model.defaultServiceTier || null;
  onChange({model: id, reasoningEffort: effort, serviceTier: tier});
 }
 const content = <div className="ui-model-settings">
  {error && <Alert type="error" message={error} showIcon />}
  <label htmlFor={prefix + '-model'}>执行模型</label>
  <Select id={prefix + '-model'} aria-label="执行模型" value={value?.model} loading={loading} showSearch optionFilterProp="label"
   onChange={selectModel} placeholder="选择模型" notFoundContent={loading ? '正在加载…' : '暂无可用模型'}
   options={models.map(model => ({value: model.id || model.model, label: model.displayName || model.display_name || model.id || model.model}))} />
  <label htmlFor={prefix + '-effort'}>推理强度</label>
  <Select id={prefix + '-effort'} aria-label="推理强度" value={value?.reasoningEffort || undefined} disabled={!efforts.length}
   placeholder="模型默认" options={efforts.map(item => {const effort = item.reasoningEffort || item; return {value: effort, label: effortLabels[effort] || effort};})}
   onChange={reasoningEffort => onChange({...value, reasoningEffort})} />
  {tiers.length > 0 && <><label htmlFor={prefix + '-tier'}>速度档位</label>
   <Select id={prefix + '-tier'} aria-label="速度档位" value={value?.serviceTier || ''}
    options={[{value: '', label: '标准'}, ...tiers.filter(item => (item.id || item) !== '').map(item => ({value: item.id || item, label: item.name || item.displayName || item.id || item}))]}
    onChange={serviceTier => onChange({...value, serviceTier: serviceTier || null})} /></>}
  <div className="ui-model-footer"><Button type="link" size="small" icon={<RefreshCw size={13} />} disabled={loading} onClick={onRefresh}>刷新模型</Button>
   <span>用于下一条问题</span></div>
 </div>;
 return <Popover open={open} onOpenChange={setOpen} trigger="click" placement="topRight" title="模型设置" content={content}>
  <Button className="ui-model-trigger" icon={<Settings2 size={14} />} aria-label="选择模型与推理强度" aria-expanded={open}>
   <span>{loading ? '加载模型…' : selected?.displayName || selected?.id || '选择模型'}</span>
  </Button>
 </Popover>;
}
