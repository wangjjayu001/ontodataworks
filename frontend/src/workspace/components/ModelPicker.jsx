import React, {useState} from 'react';
import {Alert, Button, Popover, Select, Tag} from 'antd';
import {ChevronDown, RefreshCw, Sparkles} from 'lucide-react';

const EFFORT_LABELS = {none: '无', minimal: '最低', low: '低', medium: '中', high: '高', xhigh: '很高', max: '最高', ultra: '超高'};

export function defaultModelSelection(catalog) {
  const models = catalog?.models || [];
  const m = models.find(item => item.isDefault) || models[0];
  return m ? {model: m.id || m.model, reasoningEffort: m.defaultReasoningEffort || null, serviceTier: m.defaultServiceTier || null} : null;
}

export function ModelPicker({value, onChange, catalog, loading, error, onRefresh, subtle = false}) {
  const [open, setOpen] = useState(false);
  const models = catalog?.models || [];
  const selected = models.find(m => (m.id || m.model) === value?.model);
  const efforts = selected?.supportedReasoningEfforts || [];
  const tiers = selected?.serviceTiers || [];

  function selectModel(id) {
    const m = models.find(item => (item.id || item.model) === id);
    if (!m) return;
    const effort = (m.supportedReasoningEfforts || []).some(item => (item.reasoningEffort || item) === value?.reasoningEffort)
      ? value.reasoningEffort : (m.defaultReasoningEffort || null);
    const tier = (m.serviceTiers || []).some(item => (item.id || item) === value?.serviceTier)
      ? value.serviceTier : (m.defaultServiceTier || null);
    onChange({model: id, reasoningEffort: effort, serviceTier: tier});
  }

  const label = loading
    ? '读取模型…'
    : error
      ? '模型未连接'
      : (selected?.displayName || selected?.display_name || selected?.id || value?.model || '选择模型');

  const content = (
    <div style={{width: 288, display: 'flex', flexDirection: 'column', gap: 10}}>
      {error && (
        <Alert
          type="warning"
          showIcon
          message="本地模型运行服务暂不可用"
          description="当前为仅平台模式。可浏览历史对话或切换「知识查询」；启动 Codex Bridge 后点击下方重试。"
        />
      )}
      <div>
        <div style={{fontSize: 12, color: 'var(--text-muted)', marginBottom: 4}}>执行模型</div>
        <Select
          style={{width: '100%'}}
          value={value?.model}
          loading={loading}
          showSearch
          optionFilterProp="label"
          onChange={selectModel}
          placeholder="选择可用模型"
          notFoundContent={loading ? '正在读取…' : '暂无可用模型'}
          options={models.map(m => ({value: m.id || m.model, label: m.displayName || m.display_name || m.id || m.model}))}
        />
      </div>
      <div>
        <div style={{fontSize: 12, color: 'var(--text-muted)', marginBottom: 4}}>推理强度</div>
        <Select
          style={{width: '100%'}}
          value={value?.reasoningEffort || undefined}
          disabled={!efforts.length}
          placeholder="模型默认"
          options={efforts.map(item => { const e = item.reasoningEffort || item; return {value: e, label: EFFORT_LABELS[e] || e}; })}
          onChange={reasoningEffort => onChange({...value, reasoningEffort})}
        />
      </div>
      {tiers.length > 0 && (
        <div>
          <div style={{fontSize: 12, color: 'var(--text-muted)', marginBottom: 4}}>速度档位</div>
          <Select
            style={{width: '100%'}}
            value={value?.serviceTier || ''}
            options={[{value: '', label: '标准'}, ...tiers.filter(item => (item.id || item) !== '').map(item => ({value: item.id || item, label: item.name || item.displayName || item.id || item}))]}
            onChange={serviceTier => onChange({...value, serviceTier: serviceTier || null})}
          />
        </div>
      )}
      <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: 6, borderTop: '1px solid var(--border)'}}>
        <Button type="link" size="small" icon={<RefreshCw size={13}/>} loading={loading} onClick={onRefresh} style={{padding: 0}}>
          {error ? '重试连接' : '刷新模型目录'}
        </Button>
        <span style={{fontSize: 11.5, color: 'var(--text-muted)'}}>用于下一条提问</span>
      </div>
    </div>
  );

  const dotClass = loading ? 'loading' : error ? 'offline' : 'online';

  if (subtle) {
    return (
      <Popover open={open} onOpenChange={setOpen} trigger="click" placement="topRight" title="模型与推理设置" content={content}>
        <button type="button" className={`sq-model-pill ${dotClass}`}>
          <i className={`sq-dot ${dotClass}`}/>
          <span>{label}</span>
          {value?.reasoningEffort && !error && <span className="sq-model-effort">{EFFORT_LABELS[value.reasoningEffort] || value.reasoningEffort}</span>}
          <ChevronDown size={12} style={{opacity: 0.6}}/>
        </button>
      </Popover>
    );
  }

  return (
    <Popover open={open} onOpenChange={setOpen} trigger="click" placement="topRight" title="模型与推理设置" content={content}>
      <Button icon={<Sparkles size={14}/>}>
        <span>{label}</span>
        {value?.reasoningEffort && !error && <Tag bordered={false} style={{marginInlineStart: 6, marginInlineEnd: 0, fontSize: 11}}>{EFFORT_LABELS[value.reasoningEffort] || value.reasoningEffort}</Tag>}
      </Button>
    </Popover>
  );
}
