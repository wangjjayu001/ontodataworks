export const evaluationStatus = value => ({pending:'排队中',running:'评测中',success:'已完成',partial:'部分失败',failed:'失败',stopped:'已停止',cancelled:'已取消',needs_interaction:'需要继续问数',waiting_replay:'等待重放',
 DELIVERED:'已交付',MODEL_FAILED:'模型失败',EXECUTION_FAILED:'执行失败',CANCELLED:'已取消',BLOCKED_EVIDENCE:'证据不足',GOVERNANCE_REQUIRED:'需补齐语义'})[value]||value;

export function taskDraft(value,defaultJudge='') {
 const fields=['name','description','judge_model','mode','replay_model_selection','criteria','pass_score','skip_evaluated','trigger','cron','timezone','enabled','max_cases','revision'];
 const draft={name:'',description:'',judge_model:defaultJudge,mode:'LOG_REVIEW',replay_model_selection:null,criteria:'核对问题、澄清、口径、工具事实和最终结果；证据不足明确说明，不推断业务正确。',pass_score:60,skip_evaluated:true,trigger:'manual',cron:'0 2 * * *',timezone:'Asia/Shanghai',enabled:false,max_cases:100};
 for(const key of fields)if(value?.[key]!==undefined)draft[key]=value[key];
 draft.filters={keyword:'',source_ids:[],statuses:[],interaction_modes:[],time_mode:'all',recent_hours:24,from:null,to:null,...value?.filters};
 return draft;
}

export function filterEvaluationResults(rows,filter={}) {
 return rows.filter(row=>{
  const score=row.attempt?.result?.score;
  if(filter.keyword&&!`${row.source_id} ${row.source?.title||''}`.toLowerCase().includes(filter.keyword.toLowerCase()))return false;
  if(filter.status&&row.status!==filter.status)return false;
  if(filter.run_id&&row.run_id!==filter.run_id)return false;
  if(filter.score&&(score==null||(filter.score==='pass'&&score<(row.pass_score??60))||(filter.score==='fail'&&score>=(row.pass_score??60))||(filter.score==='85'&&score<85)||(filter.score==='lt60'&&score>=60)))return false;
  if(filter.min!==''&&filter.min!=null&&(score==null||score<Number(filter.min)))return false;
  if(filter.max!==''&&filter.max!=null&&(score==null||score>Number(filter.max)))return false;
  const marked=(row.annotations||[]).some(a=>a.annotation?.attempt_id===row.attempt_id);
  if(filter.annotated==='yes'&&!marked||filter.annotated==='no'&&marked)return false;
  return true;
 });
}
