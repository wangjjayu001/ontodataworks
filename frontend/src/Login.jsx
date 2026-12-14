import React,{useState} from 'react';
import {Button as AntButton,Input,Tag} from 'antd';
import {Activity,ArrowRight,Blocks,CheckCircle2,Database,GitBranch,Globe,Layers3,MessageCircleQuestion,ShieldCheck,Terminal} from 'lucide-react';
import {api,setCsrf} from './apiClient.js';
const UiInput=Input;
function Badge({children,tone}){return <Tag color={tone==='blue'?'blue':undefined} className="ui-badge">{children}</Tag>;}
function Field({label,required,children}){const id=React.useId();return <div className="field ui-field"><label htmlFor={id}>{required&&<b>*</b>}{label}</label>{React.cloneElement(children,{id,required})}</div>;}
function Button({children,primary,className='',type,icon:Icon,...props}){return <AntButton {...props} icon={Icon&&<Icon size={15}/>} type={primary?'primary':'default'} htmlType={type||'submit'} className={`ui-button ${className}`}>{children}</AntButton>;}
export function Login({onLogin,onPrepare}){
 const [username,setUsername]=useState(''),[password,setPassword]=useState(''),[pending,setPending]=useState(''),[error,setError]=useState('');
 const busy=Boolean(pending);
 async function enterGuest(){
  if(busy)return;
  setPending('guest');setError('');
  try{const data=await api('/auth/guest','POST',{},{signal:AbortSignal.timeout(15000)});setCsrf(data.csrf);await onLogin();}
  catch(e){setError(e.name==='TimeoutError'?'请求超时，请重试。':e.status?e.message:'暂时无法连接服务，请稍后重试。');}
  finally{setPending('');}
 }
 async function submit(e){
  e.preventDefault();if(busy)return;setPending('login');setError('');
  try{const data=await api('/auth/login','POST',{username,password});setCsrf(data.csrf);await onLogin();}
  catch(e){setError(e.name==='TimeoutError'?'请求超时，请重试。':e.status?e.message:'暂时无法连接服务，请稍后重试。');}
  finally{setPending('');}
 }
 return (
  <div className="login">
   <div className="login-story">
    <a className="brand" href="/">
     <img src="/mark.svg" alt=""/><span>OntoDataWorks</span><Badge tone="blue">WORKSPACE</Badge>
    </a>
    <div className="story-content">
     <div className="eyebrow light">数据平台 · AI 应用</div>
     <h1>从统一语义，<br/>到可信问数。</h1>
     <p>连接数据资产、业务口径与自然语言查询，让每个答案都有清晰的定义、边界与来源。</p>
     <div className="data-visual login-query-flow" aria-label="智能问数流程预览">
      <div className="login-flow-heading">
       <strong>智能问数链路</strong>
       <Badge tone="blue">流程示意</Badge>
      </div>
      <div className="login-query-example">
       <span><MessageCircleQuestion size={15} aria-hidden="true"/>示例提问</span>
       <p>上月各渠道的实付金额是多少？</p>
      </div>
      <ol className="login-flow-steps">
       <li><strong>识别业务意图</strong><small>拆解指标、维度与时间范围</small></li>
       <li><strong>匹配业务语义</strong><small>关联指标定义与数据关系</small></li>
       <li><strong>核验查询边界</strong><small>确认口径依据和访问权限</small></li>
       <li><strong>呈现结果来源</strong><small>回看计算过程与数据出处</small></li>
      </ol>
      <div className="visual-pill">
       <CheckCircle2 size={15} aria-hidden="true"/>
       口径依据清楚 · 查询边界明确 · 数据来源可回溯
      </div>
     </div>
     <div className="story-features">
      <span><Layers3 size={16} aria-hidden="true"/>统一语义建模</span>
      <span><GitBranch size={16} aria-hidden="true"/>治理与溯源</span>
      <span><Terminal size={16} aria-hidden="true"/>AI 自助分析</span>
     </div>
    </div>
    <div className="story-bottom">ONTODATAWORKS <span>本地工作空间</span></div>
   </div>
   <div className="login-panel">
    <div className="login-top"><Globe size={15} aria-hidden="true"/> 简体中文</div>
    <form onSubmit={submit} onInput={onPrepare} onPointerEnter={onPrepare}>
     <Badge tone="blue">欢迎回来</Badge>
     <h2>登录工作空间</h2>
     <p className="login-sub">请输入账号和密码。</p>
     <Field label="账号" required>
      <UiInput autoComplete="username" value={username} onChange={e=>setUsername(e.target.value)} placeholder="请输入账号" required autoFocus/>
     </Field>
     <Field label="密码" required>
      <Input.Password autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} placeholder="请输入密码" required/>
     </Field>
     {error&&<div role="alert" className="form-error">{error}</div>}
     <Button primary loading={pending==='login'} disabled={busy} className="login-submit">
      {pending==='login'?'正在登录…':'登录'}<ArrowRight size={16} aria-hidden="true"/>
     </Button>
     <Button type="button" disabled={busy} loading={pending==='guest'} className="login-guest" icon={Globe} onClick={enterGuest}>{pending==='guest'?'正在进入体验…':'免账号访客体验'}</Button>
     <p className="guest-login-note">免账号连接模型，查询独立电商数据副本。</p>
     <p className="local-hint"><ShieldCheck size={14} aria-hidden="true"/>账号由本地管理员维护</p>
    </form>
    <div className="login-foot">OntoDataWorks · 本体数语 <span>版本 1.4.0</span></div>
   </div>
  </div>
 );
}
