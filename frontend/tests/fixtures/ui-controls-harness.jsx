import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import {UiProvider,UiSelect,UiInput,UiFieldset} from '../../src/UiControls.jsx';
import {Button,Field} from '../../src/WorkspaceUi.jsx';
import '../../src/ui-theme.css';
function Harness(){
 const [single,setSingle]=useState(''),[multi,setMulti]=useState([]),[submitted,setSubmitted]=useState(false);
 return <main style={{maxWidth:600,margin:'32px auto',padding:16}}><h1>控件行为验收</h1><form onSubmit={event=>{event.preventDefault();setSubmitted(true);}}>
 <Field label="必填选择" required><UiSelect aria-label="必填选择" value={single} onChange={event=>setSingle(event.target.value)}><option value="">请选择</option><option value="0">零值选项</option><option value="locked" disabled>禁用选项</option></UiSelect></Field>
 <Field label="多选成员" required><UiSelect multiple aria-label="多选成员" value={multi} onChange={event=>setMulti(Array.from(event.target.selectedOptions,item=>item.value))}><option value="0">成员零</option><option value="2">成员二</option><option value="3">成员三</option></UiSelect></Field>
 <UiFieldset disabled><Field label="禁用选择"><UiSelect aria-label="禁用选择" value="locked"><option value="locked">不可更改</option></UiSelect></Field><UiInput aria-label="禁用输入" value="不可编辑" onChange={()=>{}}/></UiFieldset>
 <Button primary type="submit">验证提交</Button><output aria-label="当前值">{JSON.stringify({single,multi,submitted})}</output>
 </form></main>;
}
createRoot(document.getElementById('root')).render(<UiProvider><Harness/></UiProvider>);
