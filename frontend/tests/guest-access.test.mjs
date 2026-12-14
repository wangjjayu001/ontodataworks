import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const main=['Login.jsx','Workbench.jsx'].map(name=>fs.readFileSync(new URL('../src/'+name,import.meta.url),'utf8')).join('\n');
const query=fs.readFileSync(new URL('../src/SmartQuery.jsx',import.meta.url),'utf8');
const semantic=fs.readFileSync(new URL('../src/SemanticAssets.jsx',import.meta.url),'utf8');

test('guest entry is a separate button and never submits the password form',()=>{
 assert.match(main,/type="button"[^>]+onClick=\{enterGuest\}>.*免账号访客体验/);
 assert.match(main,/api\('\/auth\/guest','POST',\{\},/);
});
test('guest edits the normal isolated workspace and cannot create another workspace',()=>{
 assert.doesNotMatch(main,/if\(session\.user\.role==='guest'\)return <GuestWorkspace/);
 assert.match(main,/capabilities\?\.create_workspace!==false/);
 assert.match(main,/guestDemo=\{session\.user\.role==='guest'\}/);
});
test('guest uses the formal smart-query view, connects a model, and keeps copied history read-only',()=>{
 assert.match(main,/page==='agent'\?<SmartQuery key=\{wid\} \{\.\.\.common\} guestDemo=\{session\.user\.role==='guest'\}\/?>/);
 assert.match(query,/requestRef\.current\('\/agent\/conversations'\)/);
 assert.match(query,/requestRef\.current\('\/agent\/runs\//);
 assert.match(query,/useEffect\(\(\)=>\{loadCatalog\(\)/);
 assert.match(query,/guestHistoryOnly=guestDemo&&run&&!run\.guest_model_run/);
 assert.doesNotMatch(query,/<UiTextarea[^>]*disabled=\{guestHistoryOnly\}/);
 assert.match(query,/conversation_id:guestHistoryOnly\?null:conversationId/);
 assert.match(query,/if\(!run\|\|guestHistoryOnly\|\|loading\|\|busy\)return/);
 assert.match(query,/这条访客历史为只读记录/);
 assert.match(query,/查询限访客隔离副本，并经过只读与授权核对/);
 assert.match(query,/readOnly=\{guestHistoryOnly\}/);
 assert.doesNotMatch(query,/async function send\(text=query\)\{if\(guestDemo\)return/);
});
test('guest semantic workspace skips global user enumeration and loads workspace assets',()=>{
 assert.match(semantic,/role==='guest'\?\[\]:\['\/users'\]/);
 assert.match(semantic,/request\('\/semantic'\+p\)/);
});

test('guest task pages load independently of the restricted member directory',()=>{
 const pipeline=fs.readFileSync(new URL('../src/PipelineV11.jsx',import.meta.url),'utf8');
 assert.match(pipeline,/if\(role!=='guest'\)paths.actors='\/pipeline\/actors'/);
 assert.match(pipeline,/actors:currentUser\?\[currentUser\]:\[\]/);
 assert.match(main,/currentUser=\{session.user\}/);
});
