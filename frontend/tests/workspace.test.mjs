import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {parseHash, visibleNav, classicUrl, FLAT} from '../src/workspace/nav.js';
import {requirementCommand} from '../src/queryCommand.js';
import {csvCell, selectTable} from '../src/workspace/tableTools.js';
import {api, setCsrf} from '../src/workspace/api.js';

test('preserves known bookmarks and rejects invalid run paths', () => {
  assert.deepEqual(parseHash('#/agent/run_example'), {page: 'agent', sub: 'run_example'});
  assert.deepEqual(parseHash('#publications'), {page: 'model', sub: 'publish'});
  assert.deepEqual(parseHash('#governance'), {page: 'runs', sub: 'issues'});
  assert.equal(parseHash('#agent/..%2Fusers').sub, '');
  for (const hash of ['#%xx', '#constructor', '#unknown']) assert.equal(parseHash(hash).page, 'overview');
  assert.equal(classicUrl(parseHash('#agent/run_1'), 3), '/classic.html?workspace=3#agent/run_1');
  for (const item of FLAT) assert.equal(parseHash('#' + item.key).page, item.key);
});

test('navigation excludes restricted destinations for guests and viewers', () => {
  const keys = role => visibleNav(role).flatMap(item => item.children || [item]).map(item => item.key);
  for (const role of ['guest', 'viewer']) {
    assert.ok(keys(role).includes('agent'));
    for (const page of ['knowledge', 'autoeval', 'evaluation', 'users']) assert.ok(!keys(role).includes(page));
  }
  assert.ok(keys('developer').includes('evaluation'));
  assert.ok(keys('admin').includes('knowledge'));
});

test('binds user confirmation to the displayed evidence and explicit authorization', () => {
  const r = {requirement_version: 4, intent_frame_hash: 'intent', bundle_content_hash: 'bundle',
    metric_card_hash: 'metric', query_frame_ref: {id: 'q', revision: 1, content_hash: 'frame'},
    preview: {sql_hash: 'sql'}, gate_result_ref: {id: 'g', content_hash: 'gate'}, authorization: {id: 'auth'}};
  const action = name => requirementCommand({run_version: 7}, r, name);
  assert.equal(action('confirm-intent').intent_frame_hash, 'intent');
  assert.equal(action('confirm-metric').bundle_content_hash, 'bundle');
  assert.equal(action('confirm-metric').metric_card_hash, 'metric');
  assert.equal(action('gate').query_frame_ref, r.query_frame_ref);
  assert.equal(action('authorize').acknowledgement, true);
  assert.equal(action('authorize').gate_result_ref, r.gate_result_ref);
  assert.equal(action('execute').acknowledgement, undefined);
  assert.equal(action('execute').authorization_id, 'auth');
  assert.equal(action('execute').sql_hash, 'sql');
  assert.equal(action('execute').expected_requirement_version, 4);
  assert.equal(action('execute').expected_run_version, 7);
});

test('same-origin API keeps CSRF, idempotency and optimistic concurrency headers', async t => {
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, '/api/workspaces/1/agent/runs');
    assert.equal(options.credentials, 'same-origin');
    assert.equal(options.headers['X-CSRF-Token'], 'test-only');
    assert.equal(options.headers['Idempotency-Key'], 'request-1');
    assert.equal(options.headers['If-Match'], '7');
    return Response.json({ok: true});
  });
  setCsrf('test-only');
  try {
    const data = await api('/workspaces/1/agent/runs', 'POST', {}, {headers: {'Idempotency-Key': 'request-1', 'If-Match': '7'}});
    assert.ok(data.ok);
  } finally { setCsrf(''); }
});

test('SQL handoff escapes table identifiers and CSV distinguishes formulas from numbers', () => {
  assert.equal(selectTable({namespace: 'data', table_name: 'a"b'}), 'SELECT *\nFROM "data"."a""b"\nLIMIT 50;');
  assert.equal(csvCell('=SUM(A1)'), `"'=SUM(A1)"`);
  assert.equal(csvCell(-3), '"-3"');
});

const require = createRequire(import.meta.url);
const esbuild = createRequire(require.resolve('vite'))('esbuild');
const compiled = await esbuild.build({
  stdin: {contents: `
    export {WorkspaceContext} from './ui.jsx';
    export {Login} from './Login.jsx';
    export * from './pages/SmartQueryPage.jsx';
    export * from './pages/OverviewPage.jsx';
    export * from './pages/ServicesPage.jsx';
    export * from './pages/PlanningPages.jsx';
    export * from './pages/DataMapPage.jsx';
    export * from './pages/PipelinePages.jsx';
    export * from './pages/SemanticAssetsPage.jsx';
    export * from './pages/KnowledgePage.jsx';
    export * from './pages/EvaluationPages.jsx';
    export * from './pages/AdminPages.jsx';
    export * from './pages/SqlWorkbenchPage.jsx';
  `, resolveDir: fileURLToPath(new URL('../src/workspace/', import.meta.url))},
  platform: 'node', packages: 'external', bundle: true, format: 'cjs', write: false
});
const loaded = {exports: {}};
new Function('require', 'module', 'exports', compiled.outputFiles[0].text)(require, loaded, loaded.exports);
const ui = loaded.exports;
function render(name, props = {}, role = 'admin') {
  const value = {session: {user: {display_name: 'Test', role}}, workspace: {name: 'Test'}, role, wid: 2, refresh: 0};
  return renderToStaticMarkup(React.createElement(ui.WorkspaceContext.Provider, {value}, React.createElement(ui[name], props)));
}

test('renders login, guest query composer and initial workspace pages', () => {
  assert.match(render('Login'), /免账号访客体验/);
  const guest = render('SmartQueryPage', {}, 'guest');
  for (const label of ['新对话', '访客隔离空间', '数据查询', '知识查询', '发送问题']) assert.ok(guest.includes(label));
  assert.doesNotMatch(render('DatasourcesPage', {}, 'guest'), /新建数据源/);
  for (const name of Object.keys(ui).filter(k => k.endsWith('Page') && !['DocumentsPage', 'PipelinePage'].includes(k))) {
    assert.doesNotThrow(() => render(name), name);
  }
  for (const kind of ['domain', 'model', 'dimension', 'metric']) render('DocumentsPage', {kind});
  for (const page of ['pipelines', 'quality', 'runs', 'policies', 'analyses']) render('PipelinePage', {page});
});

test('query stages expose only allowed actions and display delivered results', () => {
  const stage = (r, readOnly = false) => render('RequirementBlock', {
    r, run: {}, readOnly, context: {assets: [], snapshots: []}
  });
  const checked = {state: 'GATE_PASSED', allowed_actions: ['authorize'], gate: {status: 'PASS'}};
  assert.match(stage(checked), /批准本次查询/);
  assert.doesNotMatch(stage(checked, true), /批准本次查询/);
  assert.doesNotMatch(stage(checked), /执行已授权查询/);
  assert.match(stage({state: 'DELIVERED', result: {columns: ['metric_value'], rows: [[4321]]}}), /4321/);
});
