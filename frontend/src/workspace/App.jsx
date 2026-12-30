import React, {lazy, Suspense, useCallback, useEffect, useMemo, useState} from 'react';
import {App as AntApp, Button, ConfigProvider, Result, Spin} from 'antd';
import zhCN from 'antd/locale/zh_CN';
import {api, setCsrf} from './api.js';
import {buildTheme} from './theme.js';
import {parseHash} from './nav.js';
import {WorkspaceContext} from './ui.jsx';
import {Login} from './Login.jsx';
import {Shell} from './Shell.jsx';
function lazyPage(load, name) {
  return lazy(() => load().then(module => ({default: module[name]})));
}

const OverviewPage = lazyPage(() => import('./pages/OverviewPage.jsx'), 'OverviewPage');
const ServicesPage = lazyPage(() => import('./pages/ServicesPage.jsx'), 'ServicesPage');
const DataMapPage = lazyPage(() => import('./pages/DataMapPage.jsx'), 'DataMapPage');
const DatasourcesPage = lazyPage(() => import('./pages/PlanningPages.jsx'), 'DatasourcesPage');
const DocumentsPage = lazyPage(() => import('./pages/PlanningPages.jsx'), 'DocumentsPage');
const SqlWorkbenchPage = lazyPage(() => import('./pages/SqlWorkbenchPage.jsx'), 'SqlWorkbenchPage');
const PipelinePage = lazyPage(() => import('./pages/PipelinePages.jsx'), 'PipelinePage');
const AboutPage = lazyPage(() => import('./pages/AdminPages.jsx'), 'AboutPage');
const AuditPage = lazyPage(() => import('./pages/AdminPages.jsx'), 'AuditPage');
const UsersPage = lazyPage(() => import('./pages/AdminPages.jsx'), 'UsersPage');
const SmartQueryPage = lazyPage(() => import('./pages/SmartQueryPage.jsx'), 'SmartQueryPage');
const SemanticAssetsPage = lazyPage(() => import('./pages/SemanticAssetsPage.jsx'), 'SemanticAssetsPage');
const KnowledgePage = lazyPage(() => import('./pages/KnowledgePage.jsx'), 'KnowledgePage');
const AutomaticEvaluationPage = lazyPage(() => import('./pages/EvaluationPages.jsx'), 'AutomaticEvaluationPage');
const EvaluationPage = lazyPage(() => import('./pages/EvaluationPages.jsx'), 'EvaluationPage');

class ErrorBoundary extends React.Component {
  state = {error: null};
  static getDerivedStateFromError(error) { return {error}; }
  render() {
    if (this.state.error) {
      return (
        <Result
          status="error"
          title="页面渲染遇到异常"
          subTitle={this.state.error?.message || '请刷新重试'}
          extra={<Button type="primary" onClick={() => location.reload()}>刷新页面</Button>}
        />
      );
    }
    return this.props.children;
  }
}

function WorkspaceApp({session, onSessionUpdate, onLogout, themeMode, onToggleTheme}) {
  const {message} = AntApp.useApp();
  const [wid, setWid] = useState(() => {
    const preferred = Number(new URLSearchParams(location.search).get('workspace')) || Number(localStorage.getItem('wb.workspace')) || 1;
    return session.workspaces.some(w => w.id === preferred) ? preferred : (session.workspaces[0]?.id || preferred);
  });
  const [route, setRoute] = useState(() => parseHash());
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    const onHash = () => setRoute(parseHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    localStorage.setItem('wb.workspace', String(wid));
  }, [wid]);

  const go = useCallback(target => {
    const clean = target.replace(/^#\/?/, '');
    if (location.hash !== '#' + clean) location.hash = '#' + clean;
    setRoute(parseHash('#' + clean));
  }, []);

  const reload = useCallback(() => setRefresh(n => n + 1), []);

  const request = useCallback((path, method, body, options) => api(`/workspaces/${wid}${path}`, method, body, options), [wid]);

  const mutate = useCallback(async (fn, successMsg) => {
    try {
      const res = await fn();
      if (successMsg) message.success(successMsg);
      return res;
    } catch (e) {
      message.error(e.message || '操作失败');
      throw e;
    }
  }, [message]);

  const workspace = useMemo(() => session.workspaces.find(w => w.id === wid) || session.workspaces[0], [session.workspaces, wid]);

  const switchWorkspace = useCallback(id => {
    const url = new URL(location.href);
    url.searchParams.set('workspace', String(id));
    history.replaceState(null, '', url);
    setWid(id);
    if (route.sub) go(route.page);
  }, [route, go]);

  const createWorkspace = useCallback(async name => {
    const row = await mutate(() => api('/workspaces', 'POST', {name}), '工作空间已创建');
    await onSessionUpdate();
    switchWorkspace(row.id);
    go('overview');
  }, [mutate, onSessionUpdate, switchWorkspace, go]);

  const ctx = useMemo(() => ({
    session, workspace, wid, role: session.user.role,
    request, mutate, refresh, reload, go, message
  }), [session, workspace, wid, request, mutate, refresh, reload, go, message]);

  function renderPage() {
    const {page, sub} = route;
    if (page === 'overview') return <OverviewPage/>;
    if (page === 'agent') return <SmartQueryPage key={wid} initialRunId={sub}/>;
    if (page === 'semantic') return <SemanticAssetsPage key={wid}/>;
    if (page === 'knowledge' && session.user.role === 'admin') return <KnowledgePage key={wid}/>;
    if (page === 'autoeval' && ['admin', 'developer'].includes(session.user.role)) return <AutomaticEvaluationPage key={wid} view={sub}/>;
    if (page === 'evaluation' && ['admin', 'developer'].includes(session.user.role)) return <EvaluationPage key={wid} view={sub}/>;
    if (page === 'services') return <ServicesPage/>;
    if (page === 'assets') return <DataMapPage key={sub} view={sub}/>;
    if (page === 'datasource') return <DatasourcesPage/>;
    if (['domain', 'model', 'dimension', 'metric'].includes(page)) return <DocumentsPage key={page + sub} kind={page} view={sub}/>;
    if (page === 'sql') return <SqlWorkbenchPage/>;
    if (['pipelines', 'runs', 'quality', 'analyses', 'policies'].includes(page)) return <PipelinePage key={page + sub} page={page} sub={sub}/>;
    if (page === 'audit') return <AuditPage/>;
    if (page === 'users' && session.user.role === 'admin') return <UsersPage/>;
    if (page === 'about') return <AboutPage/>;
    return <OverviewPage/>;
  }

  return (
    <WorkspaceContext.Provider value={ctx}>
      <Shell
        session={session}
        workspace={workspace}
        workspaces={session.workspaces}
        onSwitchWorkspace={switchWorkspace}
        onCreateWorkspace={createWorkspace}
        route={route}
        go={go}
        onRefresh={reload}
        themeMode={themeMode}
        onToggleTheme={onToggleTheme}
        onLogout={onLogout}
      >
        <ErrorBoundary key={`${wid}:${route.page}`}>
          <Suspense fallback={<Spin style={{margin: 32}}/>}>{renderPage()}</Suspense>
        </ErrorBoundary>
      </Shell>
    </WorkspaceContext.Provider>
  );
}

export function App() {
  const [themeMode, setThemeMode] = useState(() => localStorage.getItem('odw.next.theme') || 'light');
  const [session, setSession] = useState(null);
  const [boot, setBoot] = useState(true);

  useEffect(() => {
    document.documentElement.dataset.theme = themeMode;
    localStorage.setItem('odw.next.theme', themeMode);
  }, [themeMode]);

  const loadSession = useCallback(async () => {
    const data = await api('/auth/me');
    setCsrf(data.csrf);
    setSession(data);
  }, []);

  useEffect(() => {
    let active = true;
    api('/auth/me')
      .then(data => { if (active) { setCsrf(data.csrf); setSession(data); } })
      .catch(() => {})
      .finally(() => { if (active) setBoot(false); });
    return () => { active = false; };
  }, []);

  const logout = useCallback(async () => {
    try { await api('/auth/logout', 'POST', {}); }
    catch (error) {
      if (error.status !== 401) {
        window.alert('退出失败，请重试。' + error.message);
        return;
      }
    }
    setCsrf('');
    setSession(null);
  }, []);

  const themeConfig = useMemo(() => buildTheme(themeMode), [themeMode]);

  return (
    <ConfigProvider locale={zhCN} theme={themeConfig} button={{autoInsertSpace: false}}>
      <AntApp>
        {boot ? (
          <div className="boot-screen">
            <img src="/mark.svg" alt=""/>
            <Spin size="small"/>
            <span>正在连接 OntoDataWorks 服务…</span>
          </div>
        ) : session ? (
          <WorkspaceApp
            session={session}
            onSessionUpdate={loadSession}
            onLogout={logout}
            themeMode={themeMode}
            onToggleTheme={() => setThemeMode(m => m === 'dark' ? 'light' : 'dark')}
          />
        ) : (
          <Login onLogin={loadSession}/>
        )}
      </AntApp>
    </ConfigProvider>
  );
}
