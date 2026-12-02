import React, {useState} from 'react';
import {ThumbsDown, ThumbsUp} from 'lucide-react';
import {Badge, Button, Field} from './WorkspaceUi.jsx';
import {WorkspaceDialog} from './KnowledgeEvaluationUi.jsx';

const grades = {good: '优秀', acceptable: '合格', bad: '不合格'};
const originalLabels = {correct: '正确', incorrect: '有误', undetermined: '无法判定'};
const legacyLabel = {good: 'correct', acceptable: 'undetermined', bad: 'incorrect'};
const issueTags = ['答非所问', '事实错误/幻觉', '工具使用不当', '未遵循指令', '回复不完整', '格式问题', '冗长啰嗦', '安全合规风险', '拒答不当'];

export function reviewLabel(annotation) {
 return grades[annotation.grade] || originalLabels[annotation.label] || '—';
}

export function ScoreBadge({score}) {
 if (typeof score !== 'number' || !Number.isFinite(score)) return <span className="muted">—</span>;
 return <Badge tone={score >= 85 ? 'green' : score >= 60 ? 'blue' : 'orange'}>{Number(score.toFixed(1))} 分</Badge>;
}

export function ScoreResult({attempt}) {
 const result = attempt?.result;
 if (!result) return null;
 return <div className="v13-score-result">
  <div className="v13-toolbar"><ScoreBadge score={result.score} /><span>{result.summary || result.message}</span></div>
  {result.dimensions?.length > 0 && <details open><summary>评分明细</summary><ul>
   {result.dimensions.map((item, index) => <li key={item.key || index}>
    <ScoreBadge score={item.score} /> {item.name || ({task_completion: '任务完成度', correctness: '正确性', efficiency: '执行效率', tool_use: '工具使用', response_quality: '回复质量'})[item.key] || item.key} {item.comment}
   </li>)}
  </ul></details>}
 </div>;
}

export function EvaluationReview({source, target, attempt, previous, busy, error, onClose, onSave}) {
 const [grade, setGrade] = useState(previous?.grade || '');
 const [score, setScore] = useState(previous?.score ?? '');
 const [agree, setAgree] = useState(previous?.agree_with_model ?? null);
 const [tags, setTags] = useState(previous?.tags || []);
 const [custom, setCustom] = useState('');
 const [reason, setReason] = useState(previous?.reason || '');
 const [correction, setCorrection] = useState(previous?.correction || '');
 const [requirement, setRequirement] = useState(previous?.requirement_id || '');
 const modelScore = attempt?.result?.score;
 function toggleTag(tag) {
  setTags(current => current.includes(tag) ? current.filter(item => item !== tag) : current.length < 12 ? [...current, tag] : current);
 }
 function addTag(event) {
  if (event.key !== 'Enter') return;
  event.preventDefault();
  const tag = custom.trim();
  if (!tag || tags.length >= 12) return;
  if (!tags.includes(tag)) toggleTag(tag);
  setCustom('');
 }
 return <WorkspaceDialog title="人工打标" variant="review" onClose={onClose} busy={busy} footer={<>
  <Button disabled={busy} onClick={onClose}>取消</Button>
  <Button type="submit" form="v13-review-form" primary disabled={busy || !reason.trim()}>保存</Button>
 </>}>
  <div className="v13-review-layout">
   <section aria-label="会话与评测">
    <h3>会话</h3><p className="v13-question">{source.message.text}</p>
    <div className="v13-evidence"><code>{target.id}</code><p>{target.model_selection?.model || (target.interaction_mode === 'KNOWLEDGE' ? '知识检索' : '')}</p></div>
    {target.knowledge_citations?.length > 0 && <details className="v13-evidence"><summary>知识证据</summary><ul>
     {target.knowledge_citations.map(citation => <li key={citation.evidence_ref.asset_id}>{citation.title} · {citation.text}</li>)}
    </ul></details>}
    {attempt && <><h3>模型评测结论</h3><ScoreResult attempt={attempt} /></>}
   </section>
   <form id="v13-review-form" onSubmit={event => {
    event.preventDefault();
    if (busy || !reason.trim()) return;
    onSave({label: legacyLabel[grade] || previous?.label || 'undetermined', grade: grade || null,
     score: score === '' ? null : Number(score), tags, reason: reason.trim(), correction: correction.trim(),
     requirement_id: requirement || null, replay_run_id: target.id === source.id ? null : target.id,
     attempt_id: attempt?.id || null, agree_with_model: attempt ? agree : null});
   }}>
    <fieldset className="v13-fields" disabled={busy}>
     <legend>我的标注 {previous && <Badge tone="green">已标注</Badge>}</legend>
     {target.requirements?.length > 0 && <Field label="标注范围"><select value={requirement} onChange={event => setRequirement(event.target.value)}>
      <option value="">整次问数</option>
      {target.requirements.map(item => <option value={item.id} key={item.id}>{item.intent_frame?.question || item.title || item.id}</option>)}
     </select></Field>}
     {attempt && <div className="v13-review-field"><strong>是否认可模型评测结论</strong><div className="v13-toolbar">
      <Button type="button" className="v13-option" aria-pressed={agree === true} icon={ThumbsUp} onClick={() => setAgree(agree === true ? null : true)}>认可</Button>
      <Button type="button" className="v13-option" aria-pressed={agree === false} icon={ThumbsDown} onClick={() => setAgree(agree === false ? null : false)}>不认可</Button>
     </div></div>}
     <div className="v13-review-field">
      <div className="v13-field-heading"><label htmlFor="v13-human-score">人工评分（0-100）</label>
       {typeof modelScore === 'number' && <button className="text-link" type="button" onClick={() => setScore(Math.round(Math.min(100, Math.max(0, modelScore))))}>采用模型分</button>}
      </div>
      <div className="v13-score-input">
       <input aria-label="调整人工评分" type="range" min="0" max="100" step="1" value={score === '' ? 50 : score} onChange={event => setScore(event.target.value)} />
       <input id="v13-human-score" type="number" min="0" max="100" step="1" placeholder="—" value={score} onChange={event => setScore(event.target.value)} />
      </div>
     </div>
     <div className="v13-review-field"><strong>结论</strong><div className="v13-toolbar">
      {Object.entries(grades).map(([id, name]) => <Button className="v13-option" type="button" key={id}
       aria-pressed={id === grade} onClick={() => setGrade(id === grade ? '' : id)}>{name}</Button>)}
     </div></div>
     <div className="v13-review-field"><strong>问题标签</strong><div className="v13-tags">
      {[...issueTags, ...tags.filter(tag => !issueTags.includes(tag))].map(tag => <button type="button" key={tag}
       aria-pressed={tags.includes(tag)} onClick={() => toggleTag(tag)}>{tag}{!issueTags.includes(tag) && ' ×'}</button>)}
      <input aria-label="自定义标签" placeholder="自定义标签，回车添加" maxLength={40} value={custom} onChange={event => setCustom(event.target.value)} onKeyDown={addTag} />
     </div></div>
     <Field label="人工意见" required><textarea required rows={3} maxLength={2000} value={reason}
      onChange={event => setReason(event.target.value)} placeholder="说明打分依据、问题所在、期望的处理方式" /></Field>
     <Field label="修正后的回复"><textarea rows={5} maxLength={2000} value={correction} onChange={event => setCorrection(event.target.value)} placeholder="可选：期望 Agent 给出的回复" /></Field>
     {attempt?.result?.improved_reply && <button type="button" className="text-link" onClick={() => setCorrection(attempt.result.improved_reply.slice(0, 2000))}>填入模型建议改写</button>}
    </fieldset>
    {error && <p role="alert" className="form-error">{error}</p>}
   </form>
  </div>
 </WorkspaceDialog>;
}
