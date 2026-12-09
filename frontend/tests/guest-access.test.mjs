import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const main=['Login.jsx','Workbench.jsx'].map(name=>fs.readFileSync(new URL('../src/'+name,import.meta.url),'utf8')).join('\n');
const query=fs.readFileSync(new URL('../src/SmartQuery.jsx',import.meta.url),'utf8');
const semantic=fs.readFileSync(new URL('../src/SemanticAssets.jsx',import.meta.url),'utf8');

test('guest entry is a separate button and never submits the password form',()=>{
 assert.match(main,/type="button"[^>]+onClick=\{enterGuest\}>免账号访客体验/);
 assert.match(main,/api\('\/auth\/guest','POST',\{\}\)/);
});
test('guest edits the normal isolated workspace and cannot create another workspace',()=>{
 assert.doesNotMatch(main,/if\(session\.user\.role==='guest'\)return <GuestWorkspace/);
 assert.match(main,/capabilities\?\.create_workspace!==false/);
 assert.match(main,/guestDemo=\{session\.user\.role==='guest'\}/);
});
test('guest uses the formal smart-query view, loads history, and keeps input disabled',()=>{
 assert.match(main,/page==='agent'\?<SmartQuery key=\{wid\} \{\.\.\.common\} guestDemo=\{session\.user\.role==='guest'\}\/?>/);
 assert.match(query,/requestRef\.current\('\/agent\/conversations'\)/);
 assert.match(query,/requestRef\.current\('\/agent\/runs\//);
 assert.match(query,/disabled=\{guestDemo\} value=\{query\}/);
 assert.match(query,/访客可浏览历史对话与查询结果；输入框已关闭/);
 assert.match(query,/if\(!guestDemo\)loadCatalog\(\)/);
 assert.match(query,/if\(guestDemo\)return/);
 assert.match(query,/readOnly=\{guestDemo\}/);
});
test('guest semantic workspace skips global user enumeration and loads workspace assets',()=>{
 assert.match(semantic,/role==='guest'\?\[\]:\['\/users'\]/);
 assert.match(semantic,/request\('\/semantic'\+p\)/);
});
