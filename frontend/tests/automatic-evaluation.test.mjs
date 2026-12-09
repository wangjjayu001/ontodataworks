import test from 'node:test';
import assert from 'node:assert/strict';
import {taskDraft,filterEvaluationResults} from '../src/automaticEvaluationModel.js';
import {resolveNavigation} from '../src/navigation.js';

test('task draft excludes server-only statistics and retains zero threshold and paused state',()=>{
 const draft=taskDraft({id:'server-id',pass_score:0,enabled:false,avg_score:95,filters:{keyword:'订单'}},'provider/judge');
 assert.equal(draft.pass_score,0);assert.equal(draft.enabled,false);assert.equal(draft.judge_model,'provider/judge');
 assert.equal(draft.id,undefined);assert.equal(draft.avg_score,undefined);assert.deepEqual(draft.filters.source_ids,[]);
});
test('score filters retain failures and distinguish absent scores from zero',()=>{
 const rows=[{source_id:'a',status:'success',attempt:{result:{score:0}}},{source_id:'b',status:'failed'},{source_id:'c',status:'success',attempt:{result:{score:85}}}];
 assert.deepEqual(filterEvaluationResults(rows,{score:'fail'}).map(x=>x.source_id),['a']);
 assert.deepEqual(filterEvaluationResults(rows,{status:'failed'}).map(x=>x.source_id),['b']);
 assert.deepEqual(filterEvaluationResults(rows,{score:'85'}).map(x=>x.source_id),['c']);
 assert.deepEqual(filterEvaluationResults(rows,{min:0,max:0}).map(x=>x.source_id),['a']);
 assert.deepEqual(filterEvaluationResults(rows,{min:60,max:90}).map(x=>x.source_id),['c']);
});
test('task routes preserve only validated identifiers',()=>{
 const view='task_'+'a'.repeat(32);
 assert.deepEqual(resolveNavigation('autoeval/'+view),{page:'autoeval',view});
 assert.deepEqual(resolveNavigation('autoeval/../../bad'),{page:'autoeval',view:''});
});
