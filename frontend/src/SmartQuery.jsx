import {UiTabs} from './UiControls.jsx';
import {UiDetails} from './UiControls.jsx';
import {UiSelect,UiInput,UiTextarea,UiButton} from './UiControls.jsx';
import React,{useCallback,useEffect,useRef,useState} from 'react';
import {Table as AntTable} from 'antd';
import {Modal,Button} from './WorkspaceUi.jsx';
import {Activity,AlertTriangle,ArrowRight,ChevronRight,Code2,Copy,FileText,History,LockKeyhole,MessageSquarePlus,PanelRightClose,RefreshCw,Search,Send,ShieldCheck,Sparkles,Table2,ThumbsDown,Trash2,X} from 'lucide-react';
import './smart-query.css';
import './guest.css';
import {useQueryStepScroll} from './useQueryStepScroll.js';
import {scrollQueryStep} from './queryStepScroll.js';
import {CodexModelPicker,defaultModelSelection} from './CodexModelPicker.jsx';
import {clarificationChoice,timeRangeAnswer,periodsText} from './queryInput.js';
import {TimePeriodEditor} from './QueryTimeEditor.jsx';
import {QueryProgress} from './QueryProgress.jsx';
export {TimePeriodEditor,QueryProgress};
import {assetLabel,expressionLabel,showValue,fieldLabel,datasetLabel} from './semanticUiModel.js';
import {semanticReferenceList,snapshotIds,buildPinnedContext,requirementSemanticView} from './querySemanticModel.js';

const states={DRAFT:'识别问题中',NEED_CLARIFICATION:'需要澄清',TARGET_CONFIRMATION:'待确认目标',TARGET_CONFIRMED:'目标已确认',RETRIEVING:'查找语义中',EVIDENCE_REVIEW:'核验证据中',NEED_CONFIRMATION:'待确认口径',VERIFIED:'口径已确认',PREVIEW_READY:'查询预览已就绪',GATE_PASSED:'安全检查通过',AUTHORIZED:'已授权本次查询',EXECUTING:'执行查询中',VALIDATING:'核验结果中',DELIVERED:'已交付结果',BLOCKED_PERMISSION:'权限受限',BLOCKED_EVIDENCE:'待完善语义证据',BLOCKED_JOIN:'关联尚未核验',SOURCE_STALE:'来源已变化',BLOCKED_POLICY:'未通过安全检查',EXECUTION_FAILED:'执行失败',CANCEL_REQUESTED:'正在取消',CANCELLED:'已取消',MODEL_FAILED:'模型处理失败',FAILED:'处理失败',EXECUTION_UNKNOWN:'执行状态待核实'};
const labels={metric_id:'指标',metric:'指标',metric_name:'指标',definition:'定义',time:'统计时间',time_request:'时间范围',time_range:'时间范围',start:'开始',end:'结束',end_exclusive:'结束（不含）',event:'时间事件',grain:'统计粒度',dimensions:'分组维度',dimension_ids:'分组维度',filters:'筛选条件',unit:'计量单位',currency:'币种',deduplication:'去重规则',aggregation:'聚合方式',limitations:'限制',name:'名称',question:'原问题',text:'需求',scope:'范围',source_object:'数据来源',temporal_mode:'时间模式',metric_ref:'指标引用',binding_ref:'映射引用',data_as_of:'数据截止时间'};
const idOf=r=>r?.run_id||r?.id,ridOf=r=>r?.requirement_id||r?.id,unwrap=d=>d?.data??d;
const runOf=d=>{const v=unwrap(d);return v?.run||v?.run_view||v;};
const printable=v=>v===null||v===undefined?'未确认':typeof v==='object'?JSON.stringify(v):String(v);
const refText=r=>r?`${r.asset_id||r.dataset_id||r.id||''}${r.field_id?'.'+r.field_id:''}${r.revision?' @'+r.revision:''}`:'未选择';
const actionList=r=>Array.isArray(r?.allowed_actions)?r.allowed_actions:Object.keys(r?.allowed_actions||{}).filter(k=>r.allowed_actions[k]);
const can=(r,a)=>actionList(r).some(v=>(typeof v==='string'?v:v?.action||v?.id||'').replaceAll('_','-')===a);
const tones=s=>s==='DELIVERED'||s==='GATE_PASSED'?'green':/BLOCKED|FAIL|STALE/.test(s||'')?'red':/CLARIFICATION|CONFIRMATION/.test(s||'')?'amber':'blue';
const uniqueKey=()=>globalThis.crypto?.randomUUID?.()||`${Date.now()}-${Math.random().toString(36).slice(2)}`;
const coverageLabels={metric_definition:'业务指标定义',binding:'可用物理映射',dimension_mapping:'分组实现',dependency_closure:'必要依赖',grain:'统计粒度',unit_currency:'单位与币种',time:'统计时间与覆盖',technical_verification:'真实来源核验',business_evidence:'业务审批证据',permission:'当前访问权限',source_evidence:'来源证据',source_validity:'来源有效期',physical_mapping:'真实字段映射',negative_constraints:'排除条件'};
const routeLabels={NEED_CLARIFICATION:'补充业务含义',NEED_CONFIRMATION:'确认本次计算口径',GOVERNANCE_REQUIRED:'补齐语义资产',BLOCKED_PERMISSION:'检查访问授权',BLOCKED_EVIDENCE:'完善口径与证据',PREVIEW_ONLY:'查看查询预览'};
const roleLabels={metric:'业务指标',binding:'物理映射',dimension:'分析维度',entity:'业务实体',term:'业务术语',relation:'业务关系',domain:'业务域',claim:'业务主张',evidence:'证据',source:'来源材料',field:'目录字段',table:'数据表',dataset:'数据表'};
const unitLabel=unit=>typeof unit==='object'&&unit?`${({count:'数量',account:'账户',score:'分'})[unit.code]||unit.currency||unit.code||showValue(unit.kind)} · ${showValue(unit.authority)}`:({count:'数量',account:'账户',score:'分'})[unit]||unit||'未确认';
const referenceLabel=(ref,context)=>ref?.asset_id?assetLabel(ref,context):ref?.field_id?fieldLabel(ref,context):ref?.dataset_id?datasetLabel(ref,context):refText(ref);

function Readable({data}){
 if(data===null||data===undefined)return null;if(typeof data!=='object')return <p className="sq-human-text">{printable(data)}</p>;
 if(Array.isArray(data))return <ul className="sq-readable-list">{data.map((v,i)=><li key={i}>{typeof v==='object'?<Readable data={v}/>:printable(v)}</li>)}</ul>;
 return <dl className="sq-readout">{Object.entries(data).filter(([k,v])=>v!==undefined&&k!=='timezone'&&!/hash|_ref$|schema_version|request_id|trace_id/.test(k)).map(([k,v])=><div key={k}><dt>{labels[k]||k}</dt><dd>{typeof v==='object'&&v!==null?<Readable data={v}/>:printable(v)}</dd></div>)}</dl>;
}
export function IntentSummary({intent}){
 const filters=(intent.filters||[]).map(f=>`${f.field} ${({eq:'等于',equals:'等于','=':'等于'})[f.operator]||f.operator} ${printable(f.value)}`);
 return <dl className="sq-readout sq-intent-summary"><div><dt>关注指标</dt><dd>{intent.metric_terms?.length?intent.metric_terms.join('、'):'待确认业务指标'}</dd></div><div><dt>统计范围</dt><dd>{intent.time_periods?.length?periodsText(intent.time_periods):intent.start&&intent.end_exclusive?`${intent.start}（含）至 ${intent.end_exclusive}（不含）`:'需要补充统计时间'}</dd></div><div><dt>时间事件</dt><dd>{intent.requested_time_event||intent.time_event||'使用指标定义中的事件，待核对'}</dd></div><div><dt>分组分析</dt><dd>{intent.dimension_terms?.length?intent.dimension_terms.join('、'):'汇总，不分组'}</dd></div>{filters.length>0&&<div><dt>筛选条件</dt><dd>{filters.join('；')}</dd></div>}{intent.negative_terms?.length>0&&<div><dt>排除条件</dt><dd>{intent.negative_terms.join('；')}</dd></div>}{intent.clarification_answers?.length>0&&<div><dt>已补充的口径</dt><dd><ul className="sq-readable-list">{intent.clarification_answers.filter(item=>item.slot!=='timezone').map((item,index)=><li key={index}>{item.question}：{item.slot==='time_periods'?periodsText(item.answer?.periods):printable(item.answer)}</li>)}</ul></dd></div>}</dl>;
}
export function DataAvailability({availability,gaps=[]}){
 const counts=availability?.period_counts||{};
 return <UiDetails className="sq-card-section sq-data-availability"><summary>数据可用性核对 · {availability?.label||'当前口径仍需补充数据'}</summary><p>{availability?.label||'当前口径仍需补充数据'}</p>{availability?.checked_table_count!==undefined&&<p>已读取 {availability.checked_table_count} 张表、{availability.checked_field_count||0} 个字段的目录；尚未执行结果查询。</p>}{availability?.truncated&&<p className="sq-human-text">本轮检查了 {availability.model_table_count} 张表、{availability.model_field_count} 个字段的目录候选。</p>}{gaps.length>0&&<ul>{gaps.map((gap,i)=><li key={i}>{gap}</li>)}</ul>}{counts.periods?.length>0&&<dl className="sq-readout">{counts.periods.map((period,i)=><div key={i}><dt>{period.label}</dt><dd>源记录 {period.source_rows} 条 · 有效度量 {period.valid_measure_rows} 条</dd></div>)}</dl>}{availability?.sources?.length>0&&<UiDetails><summary>查看本次核对的数据来源</summary><ul>{availability.sources.map((source,i)=><li key={i}>{source.physical_object||source.logical_locator||'已核对目录结构'}</li>)}</ul></UiDetails>}<p className="sq-human-text">{availability?.status==='AVAILABLE'?'已核对各期的来源记录，计算口径与执行结果可在下方查看。':'可补充计算口径或调整时间范围；目录更新后点击“重新查找数据”。'}</p></UiDetails>;
}
export function MetadataDiscovery({discovery,open=false}){
 if(!discovery?.tables?.length)return null;
 return <div className="sq-metadata-discovery"><div className="sq-discovery-heading"><h4>已查固定目录</h4><span>{discovery.match_status==='CATALOG_DISCOVERY_ONLY'?'目录浏览候选':'检索候选'}</span></div><p>这里显示当前权限内的表字段元数据，不代表已确认业务口径或授权查询。</p>{discovery.tables.map((table,index)=><UiDetails key={table.catalog_snapshot_id+'|'+table.datasource_id+'|'+table.dataset_id} open={open&&index===0}><summary><strong>{table.table_label||table.logical_locator}</strong><small>{table.datasource_name||'当前数据源'} · {table.logical_locator}{table.match_rank?` · 候选 ${table.match_rank}`:''}</small></summary><p className="sq-discovery-definition">{table.table_definition||'目录未维护表级说明'}{table.constraints_state==='UNKNOWN'?' · 表粒度/键约束未确认':''}</p><div className="sq-discovery-fields"><div className="sq-discovery-field-head"><span>业务字段</span><span>物理字段 / 类型 / 角色</span></div>{table.fields.map(field=><div className="sq-discovery-field" key={field.field_id}><span><strong>{field.name_zh||field.name}</strong><small>{field.definition||'目录未维护字段释义'}</small></span><span><code>{field.name}</code><small>{field.data_type} · {({IDENTIFIER:'标识符',MEASURE:'度量',EVENT_TIME:'事件时间',BUSINESS_DATE:'业务日期',SNAPSHOT_DATE:'快照日期',PROCESSING_TIME:'处理时间',STATUS:'状态',ATTRIBUTE:'属性'})[field.semantic_role]||'角色未确认'}{field.is_primary?' · 主键':''}</small></span></div>)}</div><small className="sq-discovery-version">目录快照 {table.catalog_snapshot_id} · 结构指纹 {table.schema_fingerprint}</small></UiDetails>)}</div>;
}
export function SemanticPath({requirement,context,compact=false}){
 const view=requirementSemanticView(requirement,context),bundle=requirement.bundle||requirement.retrieval_bundle;
 if(!bundle)return null;
 const candidate=requirement.metadata_candidate;
 if(candidate){const fields=[candidate.metric_field,candidate.denominator_field,candidate.time_field,...candidate.dimension_fields||[],...(candidate.filters||[]).map(item=>item.field)].filter(Boolean);return <div className={`sq-semantic-path sq-candidate-path ${compact?'compact':''}`} aria-label="本次临时目录口径路径"><div className="sq-fixed-path"><div><span>口径状态</span><strong>仅本次临时候选</strong></div><ArrowRight size={14}/><div><span>数据表</span><strong>{candidate.dataset_label||candidate.physical_source}</strong></div><ArrowRight size={14}/><div><span>目录快照</span><strong>{candidate.dataset_ref?.catalog_snapshot_id||'未确认'}</strong></div></div><dl className="sq-readout"><div><dt>计算方式</dt><dd>{candidate.operation==='COUNT_ROWS'?'按表记录计数':candidate.operation==='COUNT_DISTINCT'?'按字段去重计数':candidate.operation==='SUM'?'字段求和':candidate.operation==='RATIO_SUM'?'分子合计 ÷ 分母合计':'字段平均值'}</dd></div><div><dt>统计时间字段</dt><dd>{candidate.time_field?.name_zh||candidate.time_field?.name}（{candidate.time_field?.name}）</dd></div><div><dt>字段映射</dt><dd>{fields.map(field=><span className="sq-candidate-field" key={field.field_id}>{field.name_zh||field.name} · {field.name}</span>)}</dd></div><div><dt>数据粒度</dt><dd>{candidate.grain_note}</dd></div><div><dt>来源性质</dt><dd>由当前目录核对的本次计算口径</dd></div></dl>{!compact&&<UiDetails className="sq-technical-details"><summary>查看目录版本与临时口径依据</summary><pre>{JSON.stringify({candidate_id:candidate.candidate_id,candidate_hash:candidate.content_hash,catalog_snapshot_ref:candidate.dataset_ref,catalog_snapshot_hash:candidate.catalog_snapshot_hash,release_id:candidate.release_id,release_hash:candidate.release_hash,index_snapshot_id:candidate.index_snapshot_id,index_snapshot_hash:candidate.index_snapshot_hash,metadata_field_refs:candidate.physical_refs},null,2)}</pre></UiDetails>}</div>;}
 const metric=view.metric.asset,binding=view.binding.asset;
 return <div className={`sq-semantic-path ${compact?'compact':''}`} aria-label="本次固定语义路径"><div className="sq-fixed-path"><div><span>业务指标</span><strong>{view.metric.label}</strong></div><ArrowRight size={14}/><div><span>物理映射</span><strong>{view.binding.label}</strong></div><ArrowRight size={14}/><div><span>目录快照</span><strong>{view.snapshotIds.length?view.snapshotIds.map(id=><span key={id} title={id}>{id}</span>):'尚未选择'}</strong></div></div>{context.status==='loading'&&<p className="sq-human-text">正在读取本次固定修订及目录释义…</p>}{context.errors?.length>0&&<p className="sq-inline-error">部分本次引用无法读取，未用其他修订替代。请刷新后重试。</p>}{!compact&&<><dl className="sq-readout"><div><dt>业务定义</dt><dd>{metric?.definition||requirement.metric_card?.definition||'指标尚未唯一确认'}</dd></div><div><dt>逻辑计算</dt><dd>{view.logicalExpression?(typeof view.logicalExpression==='object'?expressionLabel(view.logicalExpression,context):view.logicalExpression):'尚未取得固定业务计算'}</dd></div><div><dt>统计粒度</dt><dd>{view.grain?.description||'尚未确认'}</dd></div><div><dt>计量单位</dt><dd>{unitLabel(view.unit)}</dd></div><div><dt>空值处理</dt><dd>{showValue(metric?.spec.null_policy)}</dd></div><div><dt>无数据处理</dt><dd>{showValue(metric?.spec.empty_result_policy)}</dd></div><div><dt>分析维度</dt><dd>{view.dimensions.length?view.dimensions.map(d=>d.label).join('、'):'汇总，不分组'}</dd></div></dl>{view.mappingRows.length>0&&<div className="sq-mapping-table"><h5>业务属性如何取到真实字段</h5><table><thead><tr><th>业务属性</th><th>实际数据表与字段</th></tr></thead><tbody>{view.mappingRows.map((row,i)=><tr key={i}><td>{row.logical}</td><td>{row.physical}</td></tr>)}</tbody></table></div>}{view.timeMapping&&<div className="sq-time-mapping"><span>统计事件</span><strong>{view.timeMapping.logical}</strong><ArrowRight size={13}/><span>实际时间字段</span><strong>{view.timeMapping.physical}</strong><small>按源系统存储时间筛选</small></div>}<UiDetails className="sq-technical-details"><summary>核对固定版本与实现详情</summary><pre>{JSON.stringify({metric_ref:bundle.selected_metric_ref,binding_ref:bundle.selected_binding_ref,dimension_refs:bundle.requested_dimension_refs,catalog_snapshot_ids:view.snapshotIds,logical_expression:metric?.spec.expression,physical_calculation:binding?.spec.calculation,release_id:bundle.release_id,index_snapshot_id:bundle.index_snapshot_id},null,2)}</pre></UiDetails></>}</div>;
}
function MetricReadout({card,context,requirement}){const view=requirementSemanticView(requirement,context);return <div className={`sq-business-card ${card.candidate_only?'sq-candidate-business-card':''}`}><strong>{card.name||view.metric.label}</strong><p>{card.definition}</p><dl className="sq-readout"><div><dt>计算口径</dt><dd>{typeof card.logical_expression==='object'?expressionLabel(card.logical_expression,context):card.logical_expression||'参见指标定义'}</dd></div><div><dt>统计时间</dt><dd>{card.time_periods?.length?periodsText(card.time_periods):`${card.start||'未确认'}（含）至 ${card.end_exclusive||'未确认'}（不含）`}</dd></div><div><dt>分析维度</dt><dd>{card.candidate_only?(card.dimensions||[]).join('、')||'不分组':view.dimensions.length?view.dimensions.map(d=>d.label).join('、'):'不分组'}</dd></div>{card.candidate_only&&<><div><dt>数据来源</dt><dd>{card.physical_source}</dd></div><div><dt>时间字段</dt><dd>{card.time_field?.name_zh||card.time_expression}（{card.time_field?.name||''}）</dd></div><div><dt>计量单位</dt><dd>{unitLabel(card.unit)}{card.candidate_unit_notice?' · '+card.candidate_unit_notice:''}</dd></div><div><dt>空值处理</dt><dd>{card.physical_expression?.startsWith('SUM')||card.physical_expression?.startsWith('AVG')?'排除空值并提示':'按所选计算方式处理'}</dd></div><div><dt>候选性质</dt><dd>仅本次临时使用，不写入正式语义资产</dd></div></>}<div><dt>验证范围</dt><dd>{card.scope==='local_validation'?'本地查询':card.scope}</dd></div><div><dt>业务批准</dt><dd>{card.business_approved?'已取得批准':'尚未取得业务批准'}</dd></div></dl>{card.notice&&<p className="sq-human-text">{card.notice}</p>}</div>;}
function GateReadout({gate}){const checks=gate.checks||{};return <><dl className="sq-readout"><div><dt>检查结论</dt><dd>{gate.status==='PASS'?'本次查询通过真实来源检查':gate.status||'等待检查'}</dd></div><div><dt>查询权限</dt><dd>{checks.read_only===true?'使用只读数据源账户':'未确认'}</dd></div><div><dt>真实来源</dt><dd>{checks.verified_sources?.map(source=>source.physical_object).join('、')||'未提供'}</dd></div><div><dt>观测数据覆盖</dt><dd>{checks.data_coverage?`${checks.data_coverage.start} 至 ${checks.data_coverage.end}`:'待检查'}</dd></div>{checks.measure_row_counts&&<><div><dt>范围内源记录</dt><dd>{checks.measure_row_counts.source_rows??'未提供'}</dd></div><div><dt>有效度量记录</dt><dd>{checks.measure_row_counts.valid_measure_rows??'未提供'}</dd></div></>}</dl>{checks.warnings?.map((warning,i)=><p className="sq-inline-error" key={i}>{warning.message}{warning.row_count!==undefined?`（${warning.row_count} 行）`:''}</p>)}<UiDetails className="sq-technical-details"><summary>查看检查与计划明细</summary><pre>{JSON.stringify(gate,null,2)}</pre></UiDetails></>;}
function ValidationReadout({validation}){
 const labels={result_shape:'结果列结构',metric_invariants:'指标值范围',physical_grain:'统计粒度',null_and_empty_policy:'空值与无数据处理',read_only:'只读权限',source_schema:'数据表结构'};
 const states={PASS:'通过',WARN:'提醒',FAIL:'未通过',UNKNOWN:'待核验',NOT_APPROVED:'未审批',NOT_APPLICABLE:'不适用'};
 const items=validation.check_items||validation.checks||[];
 return <UiDetails className="sq-result-details"><summary>结果校验 · {validation.status_label||states[validation.status]||'已记录'}</summary>
  <p className="sq-validation-summary">{validation.status_label||('技术校验'+(states[validation.status]||validation.status||'已记录'))}{validation.business_approved===false?'；业务口径尚未审批。':''}</p>
  <div className="sq-validation-list">{items.map((item,index)=>{const code=typeof item==='string'?item:item.code,state=typeof item==='string'?'PASS':item.status;return <div className={'sq-validation-item status-'+String(state||'UNKNOWN').toLowerCase()} key={code||index}><span className="sq-validation-mark">{state==='PASS'?'✓':state==='FAIL'?'!':'i'}</span><span><strong>{typeof item==='string'?(labels[code]||code):(item.label||labels[code]||code)}</strong><small>{typeof item==='string'?(states[state]||state):(item.detail||item.reason||states[state]||state)}</small></span><em>{states[state]||state||'未提供'}</em></div>;})}</div>
  {(validation.measure_row_counts||validation.warnings)&&<UiDetails className="sq-technical-details"><summary>计数与提醒明细</summary><Readable data={{measure_row_counts:validation.measure_row_counts,warnings:validation.warnings}}/></UiDetails>}
 </UiDetails>;
}

function SourceEvidenceReadout({result}){
 const provenance=result.provenance||{},tables=provenance.tables||[];
 const roles={IDENTIFIER:'标识符',ATTRIBUTE:'属性',MEASURE:'度量',STATUS:'状态',EVENT_TIME:'事件时间',SNAPSHOT_DATE:'快照日期',BUSINESS_DATE:'业务日期',PROCESSING_TIME:'处理时间'};
 const classes={PUBLIC:'公开',INTERNAL:'内部',SENSITIVE:'敏感',UNKNOWN:'未分类'};
 const assetTypes={metric:'业务指标',binding:'物理映射',dimension:'分析维度',entity:'业务实体',relation:'业务关系',source:'来源材料',claim:'业务主张',evidence:'证据片段'};
 const receiptNames={TYPE_AND_REFERENCES:'类型与固定引用',BUSINESS_OWNERSHIP:'业务负责人',POLICY:'访问政策',BUSINESS_PROVENANCE:'业务来源',METRIC_UNIT:'单位与币种',METRIC_TIME:'业务时间',BINDING_COVERAGE:'数据覆盖',JOIN_EQUIVALENCE:'关联等价证据',EVIDENCE_SOURCE:'证据原文与定位',EVIDENCE_FRAGMENT:'证据片段完整性'};
 if(!tables.length&&!(result.verified_sources||[]).length&&!provenance.evidence?.length)return null;
 return <UiDetails className="sq-result-details sq-source-evidence"><summary>数据来源与证据 · {tables.length||result.verified_sources?.length||0} 张表 · {provenance.evidence?.length||0} 条语义证据</summary>
  {provenance.temporary_candidate&&<p className="sq-source-notice">本次采用临时口径“{provenance.temporary_candidate.name}”，未发布为正式语义资产。</p>}
  {tables.map((table,index)=><UiDetails className="sq-source-table" key={table.asset_id||table.physical_object||index}><summary><strong>{table.table_label||table.physical_object}</strong><small>{table.physical_object} · {table.verified?'已核验来源':'待核验来源'}</small></summary>
   <dl className="sq-readout"><div><dt>数据源</dt><dd>{table.datasource_name||'当前数据源'}</dd></div><div><dt>目录快照</dt><dd>{table.catalog_snapshot?.catalog_snapshot_id||'未提供'}</dd></div><div><dt>结构指纹</dt><dd>{table.schema_fingerprint||'未提供'}</dd></div><div><dt>数据批次</dt><dd>{table.data_batch?.batch||'未登记批次'}</dd></div><div><dt>数据截止</dt><dd>{table.data_batch?.data_as_of||provenance.data_as_of||'来源未提供'}</dd></div>{table.table_definition&&<div><dt>表说明</dt><dd>{table.table_definition}</dd></div>}</dl>
   {table.fields?.length>0&&<div className="sq-provenance-fields"><strong>本次使用字段</strong>{table.fields.map(field=><div key={field.field_id}><span><b>{field.name_zh||field.physical_name}</b><small>{field.definition||'目录未维护字段释义'}</small></span><code>{field.physical_name} · {field.data_type} · {roles[field.semantic_role]||'角色未确认'}</code><small>数据分类：{classes[field.classification]||'未分类'}</small></div>)}</div>}
  </UiDetails>)}
  {provenance.semantic_assets?.length>0&&<div className="sq-provenance-assets"><strong>固定语义修订</strong>{provenance.semantic_assets.map((asset,index)=><UiDetails key={asset.content_hash||index}><summary>{(assetTypes[asset.asset_type]||'语义资产')+' · '+asset.name+' · r'+asset.asset_ref?.revision}</summary><p>{asset.definition||'未提供定义'}</p><small>修订内容指纹：{asset.content_hash||'未提供'}</small></UiDetails>)}</div>}
  {provenance.evidence?.length>0&&<div className="sq-provenance-evidence"><strong>来源原文与业务主张</strong>{provenance.evidence.map((item,index)=><UiDetails key={item.evidence_ref?.asset_id||item.claim_ref?.asset_id||index}><summary>{item.name||'来源证据'}{item.source_name?' · '+item.source_name:''}</summary>{item.assertion&&<p>{item.assertion}</p>}{item.excerpt&&<blockquote>{item.excerpt}</blockquote>}{(item.source_uri||item.source_revision||item.locator)&&<small>{item.source_uri||''}{item.source_revision?' · 版本 '+item.source_revision:''}{item.locator?.pointer?' · 定位 '+item.locator.pointer:''}</small>}</UiDetails>)}</div>}
  {provenance.verification_receipts?.length>0&&<UiDetails className="sq-technical-details"><summary>机器核验回执（{provenance.verification_receipts.length}）</summary>{provenance.verification_receipts.map((receipt,index)=><div className="sq-verification-receipt" key={receipt.verification_id||index}><strong>{receiptNames[receipt.rule_id]||receipt.rule_id} · {receipt.outcome==='PASS'?'通过':receipt.outcome==='FAIL'?'未通过':'待核验'}</strong><small>{receipt.reason}</small></div>)}</UiDetails>}
  {!tables.length&&result.verified_sources?.length>0&&<Readable data={result.verified_sources}/>}
 </UiDetails>;
}

export function ResultTable({result}){
 if(!result)return null;const columns=result.columns||[],rows=result.rows||[];
 const columnInfo=columns.map((column,index)=>{const name=typeof column==='string'?column:column.name;const metadata=result.column_metadata?.find(item=>item.name===name);return typeof column==='string'?{name,label:metadata?.label||name,key:name,index}:{...column,label:column.label||metadata?.label||name,key:column.name||`column-${index}`,index};});
 const records=rows.map((row,index)=>({__rowKey:`result-${index}`,__values:Array.isArray(row)?row:columnInfo.map(column=>row?.[column.name])}));
 const valueLabel=columnInfo.find(column=>column.name==='metric_value')?.label||columnInfo.find(column=>column.name==='metric_value')?.name;
 const firstMetric=rows.length===1&&valueLabel?records[0].__values[columnInfo.findIndex(column=>column.name==='metric_value')]:undefined;
 const renderValue=(value,column)=>value===null?'NULL':column.name==='growth_rate'&&typeof value==='number'?`${(value*100).toFixed(2)}%`:printable(value);
 const tableColumns=columnInfo.map((column,columnIndex)=>({key:column.key,dataIndex:['__values',columnIndex],title:column.label||column.name,render:value=><span title={value===null?'空值':printable(value)}>{renderValue(value,column)}</span>}));
 const expandable=columnInfo.length>1;
 return <section className="sq-real-result" data-query-step="result"><div className="sq-result-title"><Table2 size={16}/><strong>查询结果</strong><span>{result.row_count??rows.length} 行{result.truncated?' · 已截断':''}</span></div>
  {firstMetric!==undefined&&<div className="sq-result-hero"><span>{valueLabel}</span><strong>{renderValue(firstMetric,columnInfo.find(column=>column.name==='metric_value'))}</strong><small>按当前确认口径计算</small></div>}
  {Array.isArray(result.warnings)&&result.warnings.length>0&&<div className="sq-result-warnings" role="status" aria-label="结果警告">{result.warnings.map((warning,index)=><div key={index}><AlertTriangle size={15}/><span>{warning.message??warning.code??'结果存在需要核对的记录'}{warning.row_count!==null&&warning.row_count!==undefined&&<strong>{warning.row_count_label||'排除行数'}：{printable(warning.row_count)}</strong>}</span></div>)}</div>}
  <div className="sq-result-table"><AntTable size="small" bordered sticky pagination={false} virtual={records.length>50} dataSource={records} columns={tableColumns} rowKey="__rowKey" scroll={{x:Math.max(720,columnInfo.length*160),y:records.length>20?420:undefined}} expandable={expandable?{expandedRowRender:record=><table className="sq-nested-table"><tbody>{columnInfo.map((column,index)=><tr key={column.key}><th>{column.label||column.name}</th><td>{renderValue(record.__values[index],column)}</td></tr>)}</tbody></table>,rowExpandable:()=>true}:undefined}/></div>
  {!rows.length&&<p className="sq-human-text">{result.no_data===true?'查询完成，当前口径下没有有效数据。无数据不等于指标值为零。':'查询完成，没有符合条件的记录。空结果不等于指标值为零。'}</p>}
  <div className="sq-result-foot"><span>查询号 {result.query_id||result.execution_id||'—'}</span><span>数据截止 {result.data_as_of!==null&&result.data_as_of!==undefined?printable(result.data_as_of):'来源未提供'}</span></div>
  {result.validation&&<ValidationReadout validation={result.validation}/>}<SourceEvidenceReadout result={result}/>
 </section>;
}
function KnowledgeCitations({items}) {
 if (!items?.length) return null;
 return <div className="sq-card-section sq-knowledge">
  <h4>知识证据</h4>
  <div className="v13-list">{items.map(item => <article key={item.evidence_ref.asset_id}>
   <strong>{item.title}</strong><p>{item.text}</p><small>{item.source_title} · {item.location}</small>
   <UiDetails><summary>查看固定证据</summary>
    <p>{item.evidence_ref.asset_id} · 修订 {item.evidence_ref.revision}</p>
    <p>原文 SHA-256 {item.original_sha256}</p>
    <p>片段 SHA-256 {item.fragment_sha256}</p>
   </UiDetails>
  </article>)}</div>
 </div>;
}

function RequirementCard({requirement:r,run,busy,onAction,onSelect,selected,context,readOnly=false}){
 const [answer,setAnswer]=useState(''),[feedback,setFeedback]=useState(''),[start,setStart]=useState(''),[end,setEnd]=useState('');
 const bundle=r.bundle||r.retrieval_bundle,clarification=Array.isArray(r.clarifications)?r.clarifications[0]:r.clarification||r.clarifications,options=clarification?.options||r.clarification_options||[];
 useEffect(()=>{setAnswer('');setStart('');setEnd('');},[clarification?.clarification_id||clarification?.id]);
 const preview=r.preview||r.sql_preview,sql=preview?.sql||preview?.sql_text,message=r.message||r.reason||r.error?.message||r.blocked_reason,dateAnswer=timeRangeAnswer(start,end);
 return <section className={`sq-reply sq-live-requirement ${selected?'is-selected':''}`} onClick={onSelect} data-requirement-id={ridOf(r)}>
  <header className="sq-reply-heading"><span className={`sq-reply-icon ${tones(r.state)==='red'?'warn':''}`}>{tones(r.state)==='red'?<AlertTriangle size={16}/>:<Activity size={16}/>}</span><div><strong>{r.title||r.question||r.text||r.intent_frame?.question||'需求项'}</strong><span>{ridOf(r)}</span></div><span className={`sq-state ${tones(r.state)}`}>{states[r.state]||r.state}</span></header>
  {message&&<p className="sq-live-notice" data-query-step="notice" role={tones(r.state)==='red'?'alert':undefined}>{typeof message==='object'?message.message||printable(message):message}</p>}
  {r.state==='DRAFT'&&<QueryProgress progress={r.model_progress} startedAt={run.updated_at} busy={busy} onCancel={!readOnly&&can(r,'cancel')?()=>onAction(r,'cancel',{reason:'用户取消识别'}):undefined}/>}
  {(r.intent_frame||r.intent)&&<UiDetails key={['TARGET_CONFIRMATION','NEED_CLARIFICATION'].includes(r.state)?'needs-review':'summary'} className="sq-card-section sq-intent-card" open={['TARGET_CONFIRMATION','NEED_CLARIFICATION'].includes(r.state)} data-query-step="intent"><summary>本次业务需求</summary><IntentSummary intent={{...(r.intent_frame||r.intent),time_periods:r.intent_frame?.time_periods||r.suggested_time_periods}}/><UiDetails className="sq-technical-details"><summary>查看需求解析详情</summary><pre>{JSON.stringify(r.intent_frame||r.intent,(key,value)=>key==='timezone'?undefined:value,2)}</pre></UiDetails></UiDetails>}
  {!readOnly&&can(r,'time-periods')&&<TimePeriodEditor periods={r.intent_frame?.time_periods||r.suggested_time_periods||[]} comparison={r.intent_frame?.analysis?.kind==='PERIOD_COMPARISON'||(r.suggested_time_periods?.length||0)>1} confirmed={r.intent_frame?.time_periods_confirmed===true} busy={busy} onConfirm={periods=>onAction(r,'time-periods',{periods})}/>}{clarification&&!['time','time_periods'].includes(clarification.slot)&&<div className="sq-card-section" data-query-step="clarification"><h4>{clarification.question||clarification.message||'请补充以下信息'}</h4><div className="sq-choice-list">{options.map((option,i)=>{const choice=clarificationChoice(option);return <UiButton key={i} disabled={readOnly||busy||!can(r,'clarifications')||choice.value===undefined||choice.value===null} onClick={e=>{e.stopPropagation();onAction(r,'clarifications',{clarification_id:clarification.clarification_id||clarification.id,answer:choice.value});}}><span><strong>{printable(choice.label)}</strong>{choice.description&&<small>{choice.description}</small>}</span><ChevronRight size={15}/></UiButton>;})}</div>{!readOnly&&can(r,'clarifications')&&(clarification.slot==='time'?<><form className="sq-inline-form sq-date-form" onSubmit={e=>{e.preventDefault();if(dateAnswer)onAction(r,'clarifications',{clarification_id:clarification.clarification_id||clarification.id,answer:dateAnswer});}}><label>开始日期（含）<UiInput aria-label="开始日期（含）" type="date" value={start} onChange={e=>setStart(e.target.value)} required/></label><label>结束日期（不含）<UiInput aria-label="结束日期（不含）" type="date" value={end} onChange={e=>setEnd(e.target.value)} required/></label><UiButton disabled={busy||!dateAnswer}>确认时间范围</UiButton></form><p className="sq-human-text">包含开始日，不包含结束日；按源系统存储时间筛选。</p></>:<form className="sq-inline-form" onSubmit={e=>{e.preventDefault();if(answer.trim())onAction(r,'clarifications',{clarification_id:clarification.clarification_id||clarification.id,answer:answer.trim()});}}><UiInput aria-label="澄清答案" value={answer} onChange={e=>setAnswer(e.target.value)} placeholder="补充具体含义、时间或条件"/><UiButton disabled={busy||!answer.trim()}>提交说明</UiButton></form>)}</div>}
  {(r.data_availability||r.data_gaps?.length>0)&&<DataAvailability availability={r.data_availability} gaps={r.data_gaps}/>}
  {r.metadata_discovery&&<UiDetails className="sq-card-section"><summary>查看已下探的表与字段（{r.metadata_discovery.tables?.length||0} 张表）</summary><MetadataDiscovery discovery={r.metadata_discovery}/></UiDetails>}
  {bundle&&(r.metadata_candidate||bundle.selected_metric_ref)&&<UiDetails key={r.metric_confirmation?'confirmed':'pending'} className="sq-card-section sq-semantic-path-card" open={!r.metric_confirmation}><summary><FileText size={14}/> {r.metadata_candidate?'本次目录计算路径':'本次采用的语义资产'}</summary><SemanticPath requirement={r} context={context}/></UiDetails>}
  {r.metric_card&&<UiDetails key={r.metric_confirmation?'confirmed':'pending'} className="sq-card-section sq-contract" open={!r.metric_confirmation} data-query-step="metric"><summary>{r.metric_confirmation?'本次计算口径':'确认本次计算口径'}</summary><MetricReadout card={r.metric_card} context={context} requirement={r}/></UiDetails>}
  {bundle&&!r.metadata_route&&<UiDetails className="sq-card-section sq-coverage-details"><summary>语义核验 · {(bundle.coverage||[]).filter(c=>c.status==='COMPLETE').length}/{(bundle.coverage||[]).length} 项完成</summary><div className="sq-coverage-grid">{(bundle.coverage||[]).map((c,i)=><div key={i} className={`sq-coverage ${c.status==='COMPLETE'?'complete':'missing'}`}><span>{coverageLabels[c.slot]||'语义核验项'}</span><strong>{({COMPLETE:'完整',MISSING:'缺失',CONFLICT:'冲突',UNKNOWN:'未知'})[c.status]||c.status}</strong><small>{c.reason}</small></div>)}</div>{bundle.truncated&&<p className="sq-inline-error">检索或依赖补全达到上限，本次路径不完整。</p>}</UiDetails>}
  {sql&&<UiDetails key={r.result?'completed':'preview'} className="sq-sql-preview" open={!r.result&&r.state==='PREVIEW_READY'} data-query-step="sql" id={'sq-preview-'+ridOf(r)}><summary><span><Code2 size={14}/>查询预览 · {r.result?'已执行此版本':'尚未执行'}</span><UiButton aria-label="复制 SQL" title="复制 SQL" onClick={e=>{e.stopPropagation();navigator.clipboard?.writeText(sql);}}><Copy size={13}/></UiButton></summary><pre>{sql}</pre>{(preview.parameters||preview.params)&&<UiDetails><summary>查询参数</summary><Readable data={preview.parameters||preview.params}/></UiDetails>}</UiDetails>}
  {r.gate&&<UiDetails className="sq-card-section sq-gate-details" data-query-step="gate"><summary><ShieldCheck size={14}/>执行前检查 · {r.gate.status==='PASS'?'已通过':r.gate.status||'待检查'}</summary><GateReadout gate={r.gate}/></UiDetails>}
  {r.authorization&&<UiDetails className="sq-card-section sq-authorization-details"><summary><LockKeyhole size={14}/>本次授权 · {({AVAILABLE:'可用',CONSUMED:'已使用',REVOKED:'已撤销'})[r.authorization.state]||r.authorization.status||'已记录'}</summary><p>{r.authorization.expires_at?'有效至 '+new Date(r.authorization.expires_at).toLocaleString('zh-CN'):'本次授权状态已记录。'}</p></UiDetails>}
  <KnowledgeCitations items={r.knowledge_citations}/>
  {r.result&&<ResultTable result={r.result}/>}
  {!readOnly&&<div className="sq-live-actions">{[['retry-retrieval','重新查找数据'],['confirm-intent','确认需求目标'],['confirm-metric','确认此计算口径'],['preview','查看查询预览'],['gate','检查本次查询'],['authorize','批准本次查询'],['execute','执行已授权查询']].filter(([a])=>can(r,a)).map(([action,label])=><UiButton key={action} className={/confirm|authorize|execute/.test(action)?'sq-confirm-button':''} disabled={busy} onClick={()=>onAction(r,action)}>{label}</UiButton>)}{can(r,'cancel')&&<UiButton disabled={busy} onClick={()=>onAction(r,'cancel',{reason:'用户取消本次需求'})}>取消该项</UiButton>}</div>}
  {run.execution_mode==='local_validation'&&<p className="sq-not-executed"><ShieldCheck size={13}/>本地查询；不构成业务口径审批或生产发布。</p>}
  {r.result&&!readOnly&&!run.guest_model_run&&<UiDetails className="sq-feedback-form"><summary><ThumbsDown size={13}/>反馈口径或结果问题</summary><UiTextarea aria-label="结果反馈" value={feedback} onChange={e=>setFeedback(e.target.value)} placeholder="描述具体不符合预期的口径、来源或数值"/><UiButton disabled={busy||!feedback.trim()} onClick={()=>onAction(r,'feedback',{category:'SEMANTIC_RESULT',minimal_context:feedback,bundle_id:bundle?.bundle_id})}>提交治理反馈</UiButton></UiDetails>}
 </section>;
}

export function SmartQuery({workspace,wid,request,notify,refresh,go,role,guestDemo=false,initialRunId=''}){
 const composer=useRef(null);
 const [executionMode,setExecutionMode]=useState('local_validation'),[semanticContext,setSemanticContext]=useState({assets:[],snapshots:[],status:'idle'}),[suggestedMetrics,setSuggestedMetrics]=useState([]);
 const [submission,setSubmission]=useState(null);
 const [questionMode,setQuestionMode]=useState('CONVERSATION');
 const [historyOpen,setHistoryOpen]=useState(true),[inspectorOpen,setInspectorOpen]=useState(false);
 const [catalog,setCatalog]=useState(null),[modelConfig,setModelConfig]=useState(null),[modelLoading,setModelLoading]=useState(false),[modelError,setModelError]=useState('');
 const [conversations,setConversations]=useState([]),[conversationId,setConversationId]=useState(null),[run,setRun]=useState(null),[loading,setLoading]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[search,setSearch]=useState(''),[selected,setSelected]=useState(null),[mobilePane,setMobilePane]=useState('chat');
 const guestHistoryOnly=guestDemo&&run&&!run.guest_model_run;
 const [pendingDelete,setPendingDelete]=useState(null),[deleting,setDeleting]=useState(false);
 const selection=useRef(0),conversationRequest=useRef(0);
 const busyRef=useRef(false),messagesRef=useRef(null),selectedRunRef=useRef(null),requestRef=useRef(request);requestRef.current=request;
 const stepScroll=useQueryStepScroll(messagesRef,run,submission,mobilePane);
 const command=useCallback((path,body,version)=>requestRef.current(path,'POST',body,{headers:{'Idempotency-Key':uniqueKey(),...(version!==undefined?{'If-Match':String(version)}:{})}}),[]);
 const loadCatalog=useCallback(async()=>{setModelLoading(true);setModelError('');try{const data=unwrap(await requestRef.current('/agent/models'));if(!data.models?.length)throw new Error('暂无可用模型，请刷新模型目录');setCatalog(data);setModelConfig(previous=>data.models?.some(m=>(m.id||m.model)===previous?.model)?previous:defaultModelSelection(data));}catch(e){setModelError(e.message);setCatalog(null);setModelConfig(null);}finally{setModelLoading(false);}},[]);
 const loadConversations=useCallback(async()=>{
  const ticket=++conversationRequest.current;
  try{
   const data=unwrap(await requestRef.current('/agent/conversations'));
   if(ticket!==conversationRequest.current)return [];
   const items=data.conversations||data.items||[];
   setConversations(items);
   return items;
  }catch(e){if(ticket===conversationRequest.current)setError(e.message);return [];}
 },[]);
 const storeRun=useCallback(value=>{if(!value||!idOf(value))return;setRun(value);selectedRunRef.current=idOf(value);localStorage.setItem(`wb.agent.run.${wid}`,idOf(value));setConversationId(value.conversation_id||null);setSelected(current=>value.requirements?.some(r=>ridOf(r)===current)?current:ridOf(value.requirements?.[0]));},[wid]);
 const loadRun=useCallback(async id=>{
  if(!id||busyRef.current)return;
  const ticket=++selection.current;
  stepScroll.stop();setLoading(true);setError('');
  try{
   const result=runOf(await requestRef.current('/agent/runs/'+encodeURIComponent(id)));
   if(ticket===selection.current)storeRun(result);
  }catch(e){if(ticket===selection.current)setError(e.message);}
  finally{if(ticket===selection.current)setLoading(false);}
 },[storeRun]);
 const semanticSignature=React.useMemo(()=>JSON.stringify([idOf(run),semanticReferenceList(run),snapshotIds(run)]),[run]);
 useEffect(()=>{let active=true;const fixedRun=run,refs=semanticReferenceList(fixedRun),ids=snapshotIds(fixedRun);setSemanticContext({assets:[],snapshots:[],status:refs.length?'loading':'idle',errors:[]});if(!refs.length)return()=>{active=false;};
  Promise.all([Promise.allSettled(refs.map(ref=>requestRef.current(`/semantic/assets/${encodeURIComponent(ref.asset_id)}?revision=${ref.revision}`))),ids.length?requestRef.current('/semantic/catalog-snapshots').then(unwrap).then(value=>value.items||[]).catch(()=>[]):Promise.resolve([])]).then(([assets,snapshots])=>{if(!active)return;const context=buildPinnedContext(fixedRun,assets.filter(result=>result.status==='fulfilled').map(result=>unwrap(result.value)),snapshots);setSemanticContext({...context,status:'ready',errors:[...assets.filter(result=>result.status==='rejected').map(result=>result.reason?.message||'引用不可用'),...(ids.some(id=>!context.snapshots.some(snapshot=>snapshot.catalog_snapshot_id===id))?['固定目录快照不可用']:[])]});});return()=>{active=false;};
 },[wid,refresh,semanticSignature]);
 useEffect(()=>{let active=true;setSuggestedMetrics([]);(async()=>{try{const deployment=unwrap(await requestRef.current('/semantic/deployments/local_validation')).deployment;if(!deployment)return;const releases=unwrap(await requestRef.current('/semantic/releases')).items||[],release=releases.find(item=>item.release_ref.id===deployment.release_id)?.release;if(!release)return;const refs=release.items.filter(item=>item.asset_ref.asset_type==='metric').slice(0,6).map(item=>item.asset_ref),responses=await Promise.allSettled(refs.map(ref=>requestRef.current(`/semantic/assets/${encodeURIComponent(ref.asset_id)}?revision=${ref.revision}`)));if(active)setSuggestedMetrics(responses.filter(result=>result.status==='fulfilled').map(result=>unwrap(result.value).asset_revision).filter(Boolean).slice(0,3));}catch{}})();return()=>{active=false;};},[wid,refresh]);
 useEffect(()=>{loadCatalog();const ticket=selection.current;(async()=>{const items=await loadConversations();if(ticket!==selection.current)return;const allRuns=items.flatMap(item=>(item.runs||[]).map(entry=>entry.run_id||entry.id)).filter(Boolean);const last=localStorage.getItem(`wb.agent.run.${wid}`);const initial=initialRunId||last;if(initial&&allRuns.includes(initial))loadRun(initial);})();},[wid,refresh,loadCatalog,loadConversations,loadRun,guestDemo,initialRunId]);
 useEffect(()=>{
  if(!run||guestHistoryOnly||loading||busy)return;
  let active=true,polling=false;
  const id=idOf(run),ticket=selection.current;
  const current=()=>active&&selection.current===ticket&&!busyRef.current&&selectedRunRef.current===id;
  const timer=setInterval(async()=>{
   if(!current()||polling||document.hidden)return;
   polling=true;
   try{
    const next=runOf(await requestRef.current('/agent/runs/'+encodeURIComponent(id)));
    if(current()&&JSON.stringify(next)!==JSON.stringify(run))storeRun(next);
   }catch(e){if(current())setError(e.message);}
   finally{polling=false;}
  },2500);
  return()=>{active=false;clearInterval(timer);};
 },[run,guestHistoryOnly,loading,busy,storeRun]);
 async function send(text){const value=text.trim();if(!value||loading||busyRef.current||busy||(questionMode==='CONVERSATION'&&!modelConfig))return;selection.current++;stepScroll.follow(null,null,true);setSubmission({phase:'CONNECTING',label:'正在连接模型并分析问题',started_at:new Date().toISOString()});setBusy(true);busyRef.current=true;setError('');try{const next=runOf(await command('/agent/runs',{api_version:'agent-api/1.0.0',conversation_id:guestHistoryOnly?null:conversationId,message:{client_message_id:uniqueKey(),text:value,attachment_refs:[]},interaction_mode:questionMode,execution_mode:executionMode,model_selection:questionMode==='KNOWLEDGE'?null:{...modelConfig,catalog_version:catalog.catalog_version||catalog.version}}));storeRun(next);composer.current?.clearSent(text);setMobilePane('chat');await loadConversations();}catch(e){setError(e.message);notify?.(e.message,true);}finally{setSubmission(null);setBusy(false);busyRef.current=false;}}
 async function act(r,action,extra={}){if(guestHistoryOnly||!run||busy||loading)return;const isFeedback=action==='feedback',frame=r.query_frame_ref||r.query_frame?.ref||(r.query_frame?{id:r.query_frame.id||r.query_frame.frame_id,revision:r.query_frame.revision,content_hash:r.query_frame.content_hash||r.query_frame_hash}:undefined),preview=r.preview||r.sql_preview||{};
  const body={expected_run_version:run.run_version,expected_requirement_version:r.requirement_version,intent_frame_hash:r.intent_frame_hash||r.intent_frame?.content_hash,bundle_id:r.bundle?.bundle_id,bundle_content_hash:r.bundle_content_hash,metric_card_hash:r.metric_card_hash,query_frame_ref:frame,query_frame_hash:frame?.content_hash||r.query_frame_hash,sql_hash:r.sql_hash||preview.sql_hash,gate_result_ref:r.gate_result_ref||r.gate?.ref||(r.gate?{id:r.gate.id||r.gate.gate_id,content_hash:r.gate.content_hash}:undefined),authorization_id:r.authorization?.id||r.authorization?.authorization_id,acknowledgement:true,...extra};Object.keys(body).forEach(k=>body[k]===undefined&&delete body[k]);
  if(!isFeedback){setMobilePane('chat');stepScroll.follow(ridOf(r),r.requirement_version);}
  setBusy(true);busyRef.current=true;setError('');try{const path=isFeedback?`/agent/runs/${idOf(run)}/feedback`:`/agent/runs/${idOf(run)}/requirements/${encodeURIComponent(ridOf(r))}/${action}`;const next=runOf(await command(path,body,run.run_version));if(next?.requirements)storeRun(next);else storeRun(runOf(await requestRef.current('/agent/runs/'+encodeURIComponent(idOf(run)))));if(isFeedback)notify?.('反馈已进入治理待办');await loadConversations();}catch(e){setError(e.message);notify?.(e.message,true);try{storeRun(runOf(await request('/agent/runs/'+encodeURIComponent(idOf(run)))));}catch{}}finally{setBusy(false);busyRef.current=false;}}
 async function cancelRecognition(){if(guestHistoryOnly||!run||busy||loading)return;setBusy(true);busyRef.current=true;try{storeRun(runOf(await command(`/agent/runs/${idOf(run)}/cancel`,{expected_run_version:run.run_version},run.run_version)));}catch(e){setError(e.message);}finally{setBusy(false);busyRef.current=false;}}
 function beginNew({keepDraft=false}={}){
  selection.current++;
  setLoading(false);
  stepScroll.stop();
  selectedRunRef.current=null;
  localStorage.removeItem(`wb.agent.run.${wid}`);
  setRun(null);
  setConversationId(null);
  if(!keepDraft)composer.current?.fill('');
  setError('');
  setSelected(null);
  setMobilePane('chat');
 }
 async function deleteConversation(){
  if(!pendingDelete||busyRef.current)return;
  const target=pendingDelete;
  busyRef.current=true;
  setDeleting(true);
  try{
   await requestRef.current('/agent/conversations/'+encodeURIComponent(target.id),'DELETE');
   conversationRequest.current++;
   setConversations(items=>items.filter(item=>item.id!==target.id));
   if(conversationId===target.id)beginNew({keepDraft:true});
   if(target.runs?.some(entry=>idOf(entry)===initialRunId))go?.('agent');
   setPendingDelete(null);
   notify?.('已从最近对话删除');
  }catch(e){
   setPendingDelete({...target,error:e.message});
  }finally{
   busyRef.current=false;
   setDeleting(false);
  }
 }
 const reqs=run?.requirements||[],focused=reqs.find(r=>ridOf(r)===selected)||reqs[0],bundle=focused?.bundle,question=run?.message?.text||run?.original_text||run?.question||run?.text||run?.original_snapshot?.text,deployment=run?.pinned_deployment||run?.deployment||{};
 const hasPreview=!!(focused?.preview?.sql||focused?.preview?.sql_text||focused?.sql_preview?.sql||focused?.sql_preview?.sql_text);
 function showPreview(){if(!hasPreview)return;stepScroll.stop();setMobilePane('chat');requestAnimationFrame(()=>scrollQueryStep(messagesRef.current,document.getElementById('sq-preview-'+ridOf(focused)),matchMedia('(prefers-reduced-motion: reduce)').matches));}
 return <><div className={`smart-query-root sq-dense ${historyOpen?'':'sq-history-hidden'} ${inspectorOpen?'sq-inspector-open':''}`}>
  <header className="sq-page-head"><div className="sq-title-row"><span className="sq-brand-mark"><Sparkles size={18}/></span><div><h1>智能问数</h1></div></div><div className="sq-page-actions"><span className="sq-demo-badge"><span/>{guestDemo?guestHistoryOnly?'访客历史浏览':'访客模型问数':run?.execution_mode==='production'?'正式问数':'本地查询'}</span><UiButton className="sq-settings-trigger" onClick={()=>{loadCatalog();loadConversations();if(idOf(run))loadRun(idOf(run));}} disabled={busy||loading}><RefreshCw size={14}/>刷新</UiButton></div></header>
  <div className="sq-workbench sq-live-workbench">
   <aside className={`sq-conversations ${mobilePane==='threads'?'mobile-visible':''}`}><div className="sq-thread-tools"><UiButton className="sq-new-thread" onClick={()=>beginNew()} disabled={busy}><MessageSquarePlus size={16}/>新建对话</UiButton><UiButton className="sq-history-close sq-pane-toggle" aria-label="收起会话列表" title="收起会话列表" onClick={()=>{setHistoryOpen(false);setMobilePane("chat");}}><X size={14}/></UiButton></div><label className="sq-thread-search"><Search size={14}/><UiInput value={search} onChange={e=>setSearch(e.target.value)} placeholder="搜索对话"/></label><div className="sq-thread-caption">最近对话 <span>{conversations.length}</span></div><div className="sq-thread-list">
    {conversations.filter(c=>(c.title||'').includes(search)).map(c=>{
     const runs=c.runs||[],latest=c.last_run_id||idOf(runs[runs.length-1])||c.run_id;
     const title=c.title||'未命名对话',active=conversationId===c.id;
     return <div className={`sq-thread-row ${active?'selected':''}`} key={c.id}>
      <UiButton title={title} className="sq-thread" aria-current={active||undefined} disabled={!latest||busy}
       onClick={()=>{loadRun(latest);setMobilePane('chat');}}>
       <MessageSquarePlus size={14}/><span>{title}</span>
       <small>{c.updated_at?new Date(c.updated_at).toLocaleString('zh-CN'):''}</small>
      </UiButton>
      <UiButton type="button" className="icon-btn sq-thread-delete" danger aria-label={`删除对话 ${title}`} title="删除对话"
       onClick={()=>setPendingDelete(c)} disabled={busy||loading}><Trash2 size={14}/></UiButton>
     </div>;
    })}
    {!conversations.length&&<p className="sq-muted-empty">暂无最近对话。发送问题后，对话会显示在这里。</p>}
   </div><div className="sq-scope"><span className="sq-scope-dot"/><div><strong>{workspace?.name||'当前工作空间'}</strong><small>{guestDemo?'查询使用访客电商数据副本':'只使用当前用户有权访问的语义与数据'}</small></div></div></aside>
   <section className={`sq-chat ${mobilePane==='chat'?'mobile-visible':''}`}><div className="sq-chat-toolbar"><UiButton className="sq-pane-toggle" aria-label="会话历史" title={historyOpen?"收起会话列表":"展开会话列表"} aria-expanded={historyOpen} onClick={()=>{if(matchMedia("(max-width:720px)").matches)setMobilePane("threads");else setHistoryOpen(!historyOpen);}}><History size={15}/></UiButton><UiTabs className="ui-query-tabs" label="问数工作区" value="chat" onChange={key=>key==="semantic"?go?.("semantic"):key==="preview"?showPreview():undefined} items={[{value:"chat",label:"对话问数"},{value:"semantic",label:"指标探索"},{value:"preview",label:"查询预览",disabled:!hasPreview}]}/><div className="sq-chat-toolbar-right"><span>{run?states[run.state]||run.state:'准备提问'}</span><UiButton className="sq-pane-toggle sq-context-toggle" aria-label="查看本次范围" aria-expanded={inspectorOpen} title="范围与来源" onClick={()=>{if(matchMedia("(max-width:1000px)").matches)setMobilePane("path");else setInspectorOpen(!inspectorOpen);}}><PanelRightClose size={15}/><span>范围与来源</span></UiButton></div></div>
    <div className="sq-messages" ref={messagesRef} role="log" aria-label="问数对话">{error&&<div className="sq-live-error" role="alert"><AlertTriangle size={16}/><span>{error}</span><UiButton onClick={()=>setError('')} aria-label="关闭错误"><X size={14}/></UiButton></div>}{loading&&<p className="sq-loading">正在读取运行状态…</p>}{submission&&<QueryProgress progress={submission}/>}{!run?<div className="sq-welcome"><span className="sq-welcome-icon"><Sparkles size={20}/></span><h2>{guestDemo?'开始访客问数':'新建查询'}</h2><p>{guestDemo?'选择模型，输入要查询的指标和时间范围。':'输入指标、时间范围和分组条件。'}</p><div className="sq-suggestions">{suggestedMetrics.map(metric=><UiButton key={metric.asset_id+'@'+metric.revision} onClick={()=>composer.current?.fill(`查询${metric.name}，请先确认统计时间范围和计算口径。`)}><span className="sq-suggestion-content">{metric.name}<small>已部署 · r{metric.revision}</small></span><ArrowRight size={14}/></UiButton>)}{!suggestedMetrics.length&&!guestDemo&&<p className="sq-human-text">暂无可用指标，请先维护语义资产。</p>}</div></div>:<>{question&&<div className="sq-turn user"><div className="sq-avatar user-avatar">我</div><div className="sq-user-content"><p>{question}</p><small>{run.model_selection?.model||''}</small></div></div>}<div className="sq-assistant-meta"><Sparkles size={15}/><strong>问数助手</strong><span>{states[run.state]||run.state}</span></div>{!reqs.length&&(run.state==='DRAFT'?<QueryProgress progress={run.model_progress} startedAt={run.created_at} busy={busy} onCancel={!guestHistoryOnly&&run.allowed_actions?.includes('cancel')?cancelRecognition:undefined}/>:<p className="sq-live-notice">{run.error?.message||run.message_text||states[run.state]}</p>)}<KnowledgeCitations items={run.knowledge_citations}/>{!guestDemo&&<div className="v13-actions">
    {['admin','developer'].includes(role)&&<UiButton className={run.evaluation?'btn primary':'text-link'} onClick={()=>go?.('evaluation/'+(run.evaluation?.source_run_id||idOf(run)))}>
      <Activity size={14}/>{run.evaluation?'返回评测案例':'用于评测与标注'}
    </UiButton>}
   </div>}{reqs.map(r=><RequirementCard key={ridOf(r)} requirement={r} run={run} busy={busy||loading} selected={selected===ridOf(r)} onSelect={()=>setSelected(ridOf(r))} onAction={act} context={semanticContext} readOnly={guestHistoryOnly}/>)}{run.error&&<p className="sq-inline-error">{typeof run.error==='string'?run.error:run.error.message}</p>}</>}</div>
    <QueryComposer ref={composer} {...{guestHistoryOnly,guestDemo,loading,busy,questionMode,setQuestionMode,executionMode,setExecutionMode,modelConfig,setModelConfig,catalog,modelLoading,modelError,loadCatalog,send}}/>
   </section>
   <aside className={`sq-inspector ${mobilePane==='path'?'mobile-visible':''}`}><div className="sq-inspector-tabs"><strong>本次范围与来源</strong><UiButton className="sq-inspector-close" onClick={()=>{setInspectorOpen(false);setMobilePane("chat");}} aria-label="收起范围"><PanelRightClose size={15}/></UiButton></div><div className="sq-inspector-head"><div><span className="sq-eyebrow">查询信息</span><h3>{focused?'需求与语义路径':'尚未创建运行'}</h3></div></div>{run?<><div className="sq-inspector-section"><div className="sq-section-heading"><strong>运行范围</strong></div><dl className="sq-inspector-dl"><dt>模式</dt><dd>{run.execution_mode==='production'?'正式问数':'本地技术验证'}</dd><dt>模型</dt><dd>{run.model_selection?.model||'—'}</dd></dl><UiDetails><summary>运行与版本</summary><dl className="sq-inspector-dl"><dt>运行号</dt><dd>{idOf(run)}</dd><dt>发布版本</dt><dd>{refText(deployment.release_ref||run.release_ref)}</dd><dt>索引版本</dt><dd>{refText(deployment.index_snapshot_ref||run.index_snapshot_ref)}</dd></dl></UiDetails></div>{reqs.length>1&&<div className="sq-inspector-section"><div className="sq-section-heading"><strong>需求项</strong></div>{reqs.map((r,i)=><UiButton key={ridOf(r)} className={`sq-requirement-nav ${ridOf(r)===selected?'selected':''}`} onClick={()=>setSelected(ridOf(r))}><span title={r.title||r.question||r.text}>{i+1}. {r.title||r.question||r.text||'需求项'}</span><small>{states[r.state]||r.state}</small></UiButton>)}</div>}<div className="sq-inspector-section">{focused?.metadata_discovery&&<UiDetails><summary>目录表与字段（{focused.metadata_discovery.tables?.length||0} 张表）</summary><MetadataDiscovery discovery={focused.metadata_discovery}/></UiDetails>}</div>{bundle&&<><div className="sq-inspector-section"><div className="sq-section-heading"><strong>本次固定修订</strong></div><SemanticPath requirement={focused} context={semanticContext} compact/><dl className="sq-inspector-dl"><dt>指标</dt><dd>{focused?.metadata_candidate?.name||referenceLabel(bundle.selected_metric_ref,semanticContext)}</dd><dt>物理映射</dt><dd>{focused?.metadata_candidate?.physical_source||referenceLabel(bundle.selected_binding_ref,semanticContext)}</dd><dt>维度</dt><dd>{focused?.metadata_candidate?.dimension_fields?.map(field=>field.name_zh).join('、')||(bundle.requested_dimension_refs||[]).map(ref=>referenceLabel(ref,semanticContext)).join('、')||'未选择'}</dd><dt>下一步</dt><dd>{routeLabels[focused?.effective_next_action||bundle.next_action]||'核对当前路径'}</dd></dl></div><div className="sq-inspector-section"><UiDetails><summary>检索候选与命中依据（{bundle.candidates?.length||0}）</summary>{(bundle.candidates||[]).slice(0,15).map((c,i)=><div className="sq-candidate" key={i}><strong>{referenceLabel(c.target_ref,semanticContext)}</strong><small>{roleLabels[c.role]||'语义候选'} · 检索排名 {c.fused_rank}</small><p>{c.match_reasons?.join('；')}</p>{c.conflict_reasons?.length>0&&<p className="sq-inline-error">{c.conflict_reasons.join('；')}</p>}</div>)}</UiDetails></div><div className="sq-inspector-section"><UiDetails><summary>完整依赖引用（{bundle.closure_refs?.length||0}）</summary>{(bundle.closure_refs||[]).map((c,i)=><code className="sq-dependency-ref" key={i}>{c.kind} · {refText(c.target_ref)}</code>)}</UiDetails></div></>}</>:<p className="sq-muted-empty">暂无查询，提交问题后查看范围与来源。</p>}<div className="sq-inspector-foot"><ShieldCheck size={14}/><span>{run?.execution_mode==='production'?'正式问数需要已批准发布、当前权限和单次授权。':'本地查询结果未经业务审批。'}<UiButton className="text-link" onClick={()=>go?.('semantic')}>查看语义资产</UiButton></span></div></aside>
  </div>
 </div>
  {pendingDelete&&<Modal title="删除对话" busy={deleting} onClose={()=>setPendingDelete(null)} footer={<>
   <Button type="button" disabled={deleting} onClick={()=>setPendingDelete(null)}>取消</Button>
   <Button type="button" primary danger loading={deleting} onClick={deleteConversation}>删除</Button>
  </>}>
   <p>将「{pendingDelete.title||'未命名对话'}」从{guestDemo?'本次访客体验的':'你的'}最近对话中删除。</p>
   {pendingDelete.error&&<p className="form-error" role="alert">{pendingDelete.error}</p>}
  </Modal>}
 </>;
}


// Draft edits stay local, so typing does not re-render the conversation and results.
const QueryComposer=React.forwardRef(function QueryComposer({
 guestHistoryOnly,guestDemo,loading,busy,questionMode,setQuestionMode,executionMode,setExecutionMode,
 modelConfig,setModelConfig,catalog,modelLoading,modelError,loadCatalog,send
},ref){
 const [query,setQuery]=useState('');
 const input=useRef(null);
 React.useImperativeHandle(ref,()=>({
  fill(value){setQuery(value);input.current?.focus();},
  clearSent(text){setQuery(value=>value===text?'':value);}
 }),[]);
 const sendHint=busy?'正在处理问题':loading?'正在加载会话':!query.trim()?'请先输入问题':
  questionMode==='CONVERSATION'&&!modelConfig?'请选择可用模型':guestHistoryOnly?'在新对话中发送':'发送问题';
 return (<div className="sq-composer-wrap">{guestHistoryOnly&&<div className="sq-guest-history-notice" role="note"><ShieldCheck size={15}/>这条访客历史为只读记录。发送问题将自动新建对话。</div>}<div className="sq-composer">
  <UiTextarea aria-label="输入问数问题" ref={input} value={query} onChange={e=>setQuery(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();send(query);}}} placeholder={guestHistoryOnly?'输入新问题，发送时自动新建对话…':'输入指标、时间范围、分组与筛选条件…'} autoSize={{minRows:1,maxRows:4}} rows={1}/>
   <div className="sq-composer-bottom">
   <div className="sq-composer-options"><UiSelect aria-label="提问方式" value={questionMode} onChange={event=>setQuestionMode(event.target.value)} disabled={busy}><option value="CONVERSATION">数据查询</option><option value="KNOWLEDGE">知识查询</option></UiSelect><label className="sq-mode-label"><ShieldCheck size={12}/><UiSelect aria-label="查询范围" value={executionMode} onChange={e=>setExecutionMode(e.target.value)} disabled={busy}><option value="local_validation">{guestDemo?'访客隔离副本':'本地查询'}</option><option value="production" disabled>正式生产（未开放）</option></UiSelect></label></div>
   <div className="sq-composer-send">{questionMode==='CONVERSATION'&&<CodexModelPicker value={modelConfig} onChange={setModelConfig} catalog={catalog} loading={modelLoading} error={modelError} onRefresh={loadCatalog}/>}<UiButton className="sq-send-button" aria-label="发送问题" title={sendHint} disabled={loading||!query.trim()||busy||(questionMode==='CONVERSATION'&&!modelConfig)} onClick={()=>send(query)}>{busy?<RefreshCw size={15} className="sq-spin"/>:<Send size={15}/>}</UiButton></div></div></div>
   <div className="sq-composer-foot"><span><ShieldCheck size={13}/>{guestDemo?'查询限访客隔离副本，并经过只读与授权核对。':'口径确认与单次执行授权分别进行'}</span><span>{guestHistoryOnly?'新对话发送':'Enter 发送 · Shift+Enter 换行'}</span></div>{questionMode==='CONVERSATION'&&modelError&&<p className="sq-inline-error">模型目录不可用：{modelError}<UiButton className="text-link" onClick={loadCatalog}>重试连接</UiButton></p>}</div>);
});
