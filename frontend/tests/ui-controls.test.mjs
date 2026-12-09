import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
const require=createRequire(import.meta.url);
const esbuild=createRequire(require.resolve('vite'))('esbuild');
const compiled=await esbuild.build({entryPoints:[fileURLToPath(new URL('../src/UiControls.jsx',import.meta.url))],bundle:true,platform:'node',format:'cjs',write:false,external:['react'],logLevel:'silent'});
const loaded={exports:{}};
new Function('require','module','exports',compiled.outputFiles[0].text)(require,loaded,loaded.exports);
const {selectOptions,optionParts,UiSelect,UiInput,UiFieldset}=loaded.exports;
const h=React.createElement;
test('select options preserve empty, zero, Unicode, group and disabled values',()=>{
 const children=[h('option',{key:'empty',value:''},'请选择'),h('option',{key:0,value:0},'零'),
  h('optgroup',{key:'g',label:'数据表'},h('option',{value:'orders',disabled:true},['订单',h('span',{key:'s'},'明细')]))];
 const options=selectOptions(children);
 assert.equal(options[0].value,'');assert.equal(options[1].value,'0');
 assert.deepEqual(options[2],{label:'数据表',options:[{value:'orders',label:'订单明细',disabled:true,title:'订单明细'}]});
});
test('required multiselect retains native form validation and selected values',()=>{
 const html=renderToStaticMarkup(h(UiSelect,{required:true,multiple:true,name:'actors',value:['0','2']},
  [h('option',{key:0,value:0},'成员零'),h('option',{key:2,value:2},'成员二')]));
 assert.match(html,/select[^>]+name="actors"[^>]+required/);
 assert.equal((html.match(/selected=""/g)||[]).length,2);
 assert.match(html,/ant-select-multiple/);
});
test('disabled fieldsets disable Ant controls as well as native controls',()=>{
 const html=renderToStaticMarkup(h(UiFieldset,{disabled:true},[
  h(UiSelect,{key:'s',value:'x'},h('option',{value:'x'},'不可更改')),
  h(UiInput,{key:'i',value:'不可编辑',onChange(){}})]));
 assert.match(html,/ant-select-disabled/);assert.match(html,/input[^>]+disabled/);
});
test('long asset labels keep table identity separate from connection context',()=>{
 assert.deepEqual(optionParts('#370 · dwd.orders · 电商 PostgreSQL'),{primary:'dwd.orders',secondary:'#370 · 电商 PostgreSQL'});
 assert.deepEqual(optionParts('订单明细'),{primary:'订单明细',secondary:''});
});
