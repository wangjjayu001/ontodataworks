import React,{lazy,Suspense,useCallback,useEffect,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {ConfigProvider} from 'antd';
import zhCN from 'antd/locale/zh_CN';
import {uiTheme} from './uiTheme.js';
import {Login} from './Login.jsx';
import {api,setCsrf} from './apiClient.js';
import './styles.css';
import './login.css';
import './ui-theme.css';
const loadWorkbench=()=>import('./Workbench.jsx');
let prepared;
const prepareWorkbench=()=>{prepared??=loadWorkbench().catch(()=>{prepared=null;});};
const Workbench=lazy(loadWorkbench);
class AppBoundary extends React.Component{
 state={error:false};
 static getDerivedStateFromError(){return {error:true};}
 render(){return this.state.error?<div className="boot" role="alert">页面加载失败，请刷新重试。<button onClick={()=>location.reload()}>刷新页面</button></div>:this.props.children;}
}
function App(){
 const [session,setSession]=useState(null),[boot,setBoot]=useState(true),[error,setError]=useState('');
 const loadSession=useCallback(async()=>{const data=await api('/auth/me');setCsrf(data.csrf);setSession(data);setError('');},[]);
 useEffect(()=>{let active=true;if(localStorage.getItem('wb.workspace'))prepareWorkbench();api('/auth/me').then(data=>{if(active){setCsrf(data.csrf);setSession(data);}}).catch(e=>{if(active&&e.status!==401)setError(e.message);}).finally(()=>{if(active)setBoot(false);});return()=>{active=false;};},[]);
 const loading=<div className="boot" role="status"><img src="/mark.svg" alt=""/><span>正在连接工作空间…</span></div>;
 return <ConfigProvider locale={zhCN} theme={uiTheme} button={{autoInsertSpace:false}}><AppBoundary>{boot?loading:session?<Suspense fallback={loading}><Workbench initialSession={session} onLogout={()=>setSession(null)}/></Suspense>:<>{error&&<div role="alert">{error}</div>}<Login onLogin={loadSession} onPrepare={prepareWorkbench}/></>}</AppBoundary></ConfigProvider>;
}
createRoot(document.getElementById('root')).render(<App/>);
