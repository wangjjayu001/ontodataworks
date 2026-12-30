import React, {useEffect, useMemo, useState} from 'react';
import {Badge, Button, Drawer, Dropdown, Form, Grid, Input, Layout, Menu, Modal, Space, Tag, Tooltip} from 'antd';
import {
  ChevronDown, ChevronRight, ExternalLink, HelpCircle, LogOut, Menu as MenuIcon, Moon,
  PanelLeftClose, PanelLeftOpen, Plus, RefreshCw, Search, Sun
} from 'lucide-react';
import {classicUrl, ABOUT, FLAT, byKey, visibleNav} from './nav.js';

const {Sider} = Layout;
const {useBreakpoint} = Grid;

export function Shell({
  session, workspace, workspaces, onSwitchWorkspace, onCreateWorkspace,
  route, go, onRefresh, themeMode, onToggleTheme, onLogout, children
}) {
  const screens = useBreakpoint();
  const isMobile = !screens.lg;
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [cmdQuery, setCmdQuery] = useState('');
  const [cmdIndex, setCmdIndex] = useState(0);
  const [wsModal, setWsModal] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [wsBusy, setWsBusy] = useState(false);
  const [wsForm] = Form.useForm();

  const role = session.user.role;
  const isGuest = role === 'guest';
  const canCreateWs = session.capabilities?.create_workspace !== false && !isGuest;
  const navTree = useMemo(() => visibleNav(role), [role]);
  const current = byKey[route.page] || byKey.overview;

  useEffect(() => {
    const onKey = e => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen(v => !v);
        setCmdQuery('');
        setCmdIndex(0);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const menuItems = useMemo(() => {
    const renderItem = item => {
      const Icon = item.icon;
      return {
        key: item.key,
        icon: <Icon size={16}/>,
        label: (
          <span className="menu-item-label">
            <span>{item.label}</span>
          </span>
        )
      };
    };
    const items = navTree.map(node => {
      if (!node.children) return renderItem(node);
      if (collapsed && !isMobile) return {key: node.group, type: 'group', label: '·', children: node.children.map(renderItem)};
      return {key: node.group, type: 'group', label: node.label, children: node.children.map(renderItem)};
    });
    return [...items, {type: 'divider'}, renderItem(ABOUT)];
  }, [navTree, collapsed, isMobile]);

  const cmdMatches = useMemo(() => {
    const q = cmdQuery.trim().toLowerCase();
    const allowed = FLAT.filter(i => !i.roles || i.roles.includes(role));
    if (!q) return allowed;
    return allowed.filter(i => `${i.label} ${i.desc} ${i.groupLabel || ''} ${i.key}`.toLowerCase().includes(q));
  }, [cmdQuery, role]);

  const wsMenuItems = [
    ...workspaces.map(w => ({
      key: String(w.id),
      label: (
        <div style={{display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, minWidth: 210}}>
          <span style={{fontWeight: w.id === workspace?.id ? 600 : 400}}>{w.name}</span>
          <Tag bordered={false} style={{marginInlineEnd: 0}}>{w.active_assets || 0} 表</Tag>
        </div>
      ),
      onClick: () => onSwitchWorkspace(w.id)
    })),
    ...(canCreateWs ? [{type: 'divider'}, {key: '__new', icon: <Plus size={14}/>, label: '新建工作空间', onClick: () => setWsModal(true)}] : [])
  ];

  const userMenuItems = [
    {
      key: 'info',
      disabled: true,
      label: (
        <div style={{padding: '2px 0'}}>
          <div style={{fontWeight: 600, color: 'var(--text)'}}>{session.user.display_name}</div>
          <div style={{fontSize: 12, color: 'var(--text-muted)'}}>
            {session.user.username} · {{admin: '管理员', developer: '开发者', viewer: '只读成员', guest: '访客体验'}[role] || role}
          </div>
        </div>
      )
    },
    {type: 'divider'},
    {key: 'help', icon: <HelpCircle size={14}/>, label: '使用路径指引', onClick: () => setHelpOpen(true)},
    {
      key: 'classic',
      icon: <ExternalLink size={14}/>,
      label: '打开经典版前端',
      onClick: () => window.open(classicUrl(route, workspace?.id), '_blank', 'noreferrer')
    },
    {type: 'divider'},
    {key: 'logout', danger: true, icon: <LogOut size={14}/>, label: isGuest ? '退出访客体验' : '退出登录', onClick: onLogout}
  ];

  const siderWidth = collapsed ? 68 : 236;

  const siderBody = (inDrawer) => (
    <>
      <a className={`sider-brand ${!inDrawer && collapsed ? 'collapsed' : ''}`} href="#overview" onClick={e => { e.preventDefault(); go('overview'); setMobileOpen(false); }}>
        <img src="/mark.svg" alt=""/>
        {(inDrawer || !collapsed) && (
          <div className="sider-brand-text">
            <strong>OntoDataWorks</strong>
            <span>NEXT WORKBENCH</span>
          </div>
        )}
      </a>

      {(inDrawer || !collapsed) && (
        <div className="sider-workspace">
          <Dropdown menu={{items: wsMenuItems}} trigger={['click']}>
            <button type="button" className="sider-workspace-btn" title={workspace?.name}>
              <span className="sider-ws-badge">{(workspace?.name || 'W').slice(0, 1)}</span>
              <div className="sider-ws-meta">
                <div className="sider-ws-name">{workspace?.name || '工作空间'}</div>
                <div className="sider-ws-sub">
                  <span>{workspace?.active_assets || 0} 张表</span>
                  <span>·</span>
                  <span>{isGuest ? '访客隔离' : '工作空间'}</span>
                </div>
              </div>
              <ChevronDown size={14} style={{color: '#8c9bb8', flexShrink: 0}}/>
            </button>
          </Dropdown>
        </div>
      )}

      <div className="sider-scroll">
        <Menu
          theme="dark"
          mode="inline"
          inlineCollapsed={!inDrawer && collapsed}
          selectedKeys={[route.page]}
          items={menuItems}
          onClick={({key}) => { go(key); setMobileOpen(false); }}
        />
      </div>

      {!inDrawer && (
        <div className="sider-foot">
          {!collapsed && (
            <button type="button" className="sider-foot-btn" onClick={() => setHelpOpen(true)}>
              <HelpCircle size={15}/> 帮助
            </button>
          )}
          <Tooltip title={collapsed ? '展开侧栏' : '折叠侧栏'} placement="right">
            <button type="button" className="sider-foot-btn" aria-label={collapsed ? '展开侧栏' : '折叠侧栏'} onClick={() => setCollapsed(c => !c)}>
              {collapsed ? <PanelLeftOpen size={16}/> : <PanelLeftClose size={16}/>}
            </button>
          </Tooltip>
        </div>
      )}
    </>
  );

  const subLabels = {issues: '异常治理', publish: '发布建表', history: '发布记录', lineage: '血缘分析'};

  return (
    <Layout className="next-shell">
      {!isMobile ? (
        <Sider className="next-sider" width={236} collapsedWidth={68} collapsed={collapsed} trigger={null}>
          {siderBody(false)}
        </Sider>
      ) : (
        <Drawer
          open={mobileOpen}
          onClose={() => setMobileOpen(false)}
          placement="left"
          width={256}
          closable={false}
          styles={{body: {padding: 0, background: '#0f1729', display: 'flex', flexDirection: 'column'}}}
        >
          {siderBody(true)}
        </Drawer>
      )}

      <div className="next-main-wrap" style={{marginLeft: isMobile ? 0 : siderWidth}}>
        <header className="next-header">
          <div className="header-left">
            {isMobile && (
              <button type="button" className="header-icon-btn" aria-label="打开菜单" onClick={() => setMobileOpen(true)}>
                <MenuIcon size={18}/>
              </button>
            )}
            <nav className="header-crumb" aria-label="面包屑">
              {current.groupLabel && (
                <>
                  <span>{current.groupLabel}</span>
                  <ChevronRight size={13} className="sep"/>
                </>
              )}
              <strong>{current.label}</strong>
              {route.sub && subLabels[route.sub] && (
                <>
                  <ChevronRight size={13} className="sep"/>
                  <strong>{subLabels[route.sub]}</strong>
                </>
              )}
            </nav>
          </div>

          <div className="header-right">
            <button type="button" className="cmd-trigger" onClick={() => { setCmdOpen(true); setCmdQuery(''); setCmdIndex(0); }}>
              <span className="cmd-trigger-l"><Search size={14}/><span className="cmd-trigger-text">快速跳转页面…</span></span>
              <span className="cmd-kbd">Ctrl K</span>
            </button>

            <span className="env-dot" title="当前会话使用同源 API">
              <i/>API
            </span>

            <Tooltip title="刷新当前数据">
              <button type="button" className="header-icon-btn" aria-label="刷新" onClick={onRefresh}>
                <RefreshCw size={15}/>
              </button>
            </Tooltip>

            <Tooltip title={themeMode === 'dark' ? '切换浅色外观' : '切换深色外观'}>
              <button type="button" className="header-icon-btn" aria-label="切换主题" onClick={onToggleTheme}>
                {themeMode === 'dark' ? <Sun size={16}/> : <Moon size={16}/>}
              </button>
            </Tooltip>

            <Dropdown menu={{items: userMenuItems}} trigger={['click']} placement="bottomRight">
              <button type="button" className="user-pill">
                <span className="user-avatar">{session.user.display_name.slice(0, 1)}</span>
                <span>{session.user.display_name}</span>
                <ChevronDown size={13} style={{color: 'var(--text-muted)'}}/>
              </button>
            </Dropdown>
          </div>
        </header>

        <main className={`next-content ${['sql', 'agent'].includes(route.page) ? 'full-bleed' : ''}`}>
          {children}
        </main>
      </div>

      {/* 全局快速命令面板 */}
      <Modal
        open={cmdOpen}
        onCancel={() => setCmdOpen(false)}
        footer={null}
        closable={false}
        width={520}
        styles={{body: {padding: 14}}}
      >
        <Input
          autoFocus
          size="large"
          prefix={<Search size={16} style={{color: 'var(--text-muted)'}}/>}
          placeholder="输入页面名称或功能关键词（↑↓ 选择，Enter 跳转）…"
          value={cmdQuery}
          onChange={e => { setCmdQuery(e.target.value); setCmdIndex(0); }}
          onKeyDown={e => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setCmdIndex(i => Math.min(i + 1, Math.max(cmdMatches.length - 1, 0))); }
            if (e.key === 'ArrowUp') { e.preventDefault(); setCmdIndex(i => Math.max(i - 1, 0)); }
            if (e.key === 'Enter' && cmdMatches[cmdIndex]) {
              go(cmdMatches[cmdIndex].key);
              setCmdOpen(false);
            }
          }}
        />
        <div className="cmd-list">
          {cmdMatches.length ? cmdMatches.map((item, idx) => {
            const Icon = item.icon;
            return (
              <button
                key={item.key}
                type="button"
                className={`cmd-item ${idx === cmdIndex ? 'active' : ''}`}
                onMouseEnter={() => setCmdIndex(idx)}
                onClick={() => { go(item.key); setCmdOpen(false); }}
              >
                <span className="cmd-item-l">
                  <Icon size={16}/>
                  <span>
                    <strong style={{fontWeight: 550}}>{item.label}</strong>
                    <span className="cmd-item-desc" style={{marginLeft: 8}}>{item.desc}</span>
                  </span>
                </span>
                <Space size={6}>
                  {item.groupLabel && <span style={{fontSize: 11.5, color: 'var(--text-muted)'}}>{item.groupLabel}</span>}
                </Space>
              </button>
            );
          }) : <div style={{padding: 24, textAlign: 'center', color: 'var(--text-muted)'}}>未找到匹配的页面</div>}
        </div>
      </Modal>

      {/* 新建工作空间 */}
      <Modal
        title="新建工作空间"
        open={wsModal}
        onCancel={() => setWsModal(false)}
        confirmLoading={wsBusy}
        onOk={async () => {
          const {name} = await wsForm.validateFields();
          setWsBusy(true);
          try { await onCreateWorkspace(name.trim()); wsForm.resetFields(); setWsModal(false); }
          finally { setWsBusy(false); }
        }}
      >
        <Form form={wsForm} layout="vertical">
          <Form.Item label="工作空间名称" name="name" rules={[{required: true, message: '请输入空间名称'}]}>
            <Input maxLength={100} placeholder="例如：零售经营分析空间"/>
          </Form.Item>
        </Form>
      </Modal>

      {/* 帮助指引 */}
      <Modal title="OntoDataWorks 推荐工作路径" open={helpOpen} onCancel={() => setHelpOpen(false)} footer={<Button type="primary" onClick={() => setHelpOpen(false)}>知道了</Button>}>
        <ol style={{paddingLeft: 20, lineHeight: 1.9, color: 'var(--text-secondary)', margin: '8px 0 0'}}>
          <li>在 <b>数据源</b> 连接 PostgreSQL 并执行元数据采集，获取物理表和字段。</li>
          <li>在 <b>数据资产（业务域 / 建模 / 维度 / 指标）</b> 建立分层规范与统一口径。</li>
          <li>在 <b>数据地图</b> 查看中文字段释义、数据预览与表/字段级血缘。</li>
          <li>在 <b>SQL 工作台</b> 验证查询，或在 <b>数据服务</b> 将参数化 SQL 发布为受鉴权 API。</li>
          <li>在 <b>智能问数 / 语义资产</b> 体验基于权威修订的受控 NL2SQL。</li>
        </ol>
      </Modal>
    </Layout>
  );
}
