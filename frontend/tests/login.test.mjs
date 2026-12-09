import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
const require=createRequire(import.meta.url);
const esbuild=createRequire(require.resolve('vite'))('esbuild');
const compiled=await esbuild.build({entryPoints:[fileURLToPath(new URL('../src/Login.jsx',import.meta.url))],bundle:true,
 platform:'node',format:'cjs',write:false,external:['react'],logLevel:'silent'});
const loaded={exports:{}};
new Function('require','module','exports',compiled.outputFiles[0].text)(require,loaded,loaded.exports);
test('standalone login renders usable form labels, typed buttons and an icon element',()=>{
 const html=renderToStaticMarkup(React.createElement(loaded.exports.Login,{onLogin:async()=>{}}));
 assert.match(html,/autoComplete="username"/);
 assert.match(html,/type="password"/);
 assert.match(html,/type="submit"[^>]*class="[^"]*login-submit/);
 assert.match(html,/type="button"[^>]*class="[^"]*login-guest/);
 assert.match(html,/lucide-globe/);
 assert.match(html,/数据平台 · AI 应用/);
 assert.match(html,/智能问数链路/);
 assert.match(html,/匹配业务语义/);
 assert.match(html,/核验查询边界/);
 assert.match(html,/呈现结果来源/);
 assert.match(html,/流程示意/);
 assert.match(html,/提交查询请登录/);
 assert.equal((html.match(/<form/g)||[]).length,1);
});
