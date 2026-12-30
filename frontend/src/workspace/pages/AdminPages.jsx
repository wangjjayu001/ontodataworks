import React, {useMemo, useState} from 'react';
import {Alert, Button, Drawer, Form, Input, Select, Space, Table, Tag} from 'antd';
import {
  History, Plus, RefreshCw, Users
} from 'lucide-react';
import {api} from '../api.js';
import {
  EmptyState, ErrorBanner, KeyValue, Mono, NameCell, PageHeader,
  Panel, StatusTag, fmtNum, fmtTime, tableProps, useData, useWorkspace
} from '../ui.jsx';

export function AuditPage() {
  const {request, refresh} = useWorkspace();
  const [search, setSearch] = useState('');
  const [actionFilter, setActionFilter] = useState('');
  const {data: rows, loading, error, reload} = useData(() => request('/audit'), [request, refresh]);

  const actions = useMemo(() => [...new Set((rows || []).map(r => r.action))], [rows]);
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (rows || []).filter(r => {
      if (actionFilter && r.action !== actionFilter) return false;
      if (q && !`${r.action} ${r.actor} ${r.detail || ''}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [rows, search, actionFilter]);

  return (
    <>
      <PageHeader
        title="操作记录"
        description="审计工作空间内的登录、资产变更、SQL 查询及数据服务操作轨迹。"
        extra={<Button icon={<RefreshCw size={14}/>} onClick={reload} loading={loading}>刷新</Button>}
      />
      <ErrorBanner error={error} onRetry={reload}/>
      <Panel flush>
        <div className="toolbar">
          <div className="toolbar-left">
            <Input.Search allowClear placeholder="搜索操作人、动作或详情…" style={{width: 260}} value={search} onChange={e => setSearch(e.target.value)}/>
            <Select allowClear showSearch placeholder="筛选操作类型" style={{width: 200}} value={actionFilter || undefined} onChange={v => setActionFilter(v || '')} options={actions.map(a => ({value: a, label: a}))}/>
          </div>
          <div className="toolbar-right"><span className="toolbar-count">共 {filtered.length} 条记录</span></div>
        </div>
        {!loading && filtered.length === 0 ? (
          <EmptyState icon={History} title="暂无匹配的操作记录" description="尝试清空筛选条件或稍后刷新。"/>
        ) : (
          <Table {...tableProps(filtered, {
            loading,
            columns: [
              {title: '操作动作', width: 200, render: (_, r) => <Tag color="blue" bordered={false}>{r.action}</Tag>},
              {title: '操作人', dataIndex: 'actor', width: 160},
              {title: '详情', render: (_, r) => <Mono max={420}>{r.detail || '—'}</Mono>},
              {title: '时间', width: 170, render: (_, r) => fmtTime(r.created_at)}
            ]
          })}/>
        )}
      </Panel>
    </>
  );
}

export function UsersPage() {
  const {refresh, wid, mutate} = useWorkspace();
  const [drawer, setDrawer] = useState(false);
  const [form] = Form.useForm();
  const {data: rows, loading, error, reload} = useData(() => api('/users'), [refresh]);

  async function createUser() {
    const v = await form.validateFields();
    await mutate(() => api('/users', 'POST', {...v, workspace_ids: [wid]}), '成员已创建');
    form.resetFields();
    setDrawer(false);
    reload();
  }

  return (
    <>
      <PageHeader
        title="成员与权限"
        description="维护工作空间账号与角色；开发者可编辑资源，只读成员支持查询、浏览与数据服务消费身份。"
        extra={
          <Space>
            <Button icon={<RefreshCw size={14}/>} onClick={reload} loading={loading}>刷新</Button>
            <Button type="primary" icon={<Plus size={15}/>} onClick={() => setDrawer(true)}>添加成员</Button>
          </Space>
        }
      />
      <ErrorBanner error={error} onRetry={reload}/>
      <Panel flush>
        <Table {...tableProps(rows || [], {
          loading,
          columns: [
            {title: '成员', width: 240, render: (_, r) => <NameCell icon={Users} title={r.display_name} sub={r.username}/>},
            {title: '角色', width: 130, render: (_, r) => <Tag color="blue" bordered={false}>{{admin: '管理员', developer: '开发者', viewer: '只读成员', guest: '访客'}[r.role] || r.role}</Tag>},
            {title: '状态', width: 110, render: (_, r) => <StatusTag value={r.enabled ? 'active' : 'missing'} label={r.enabled ? '可用' : '停用'}/>}
          ]
        })}/>
      </Panel>

      <Drawer
        title="添加工作空间成员"
        open={drawer}
        onClose={() => setDrawer(false)}
        width={460}
        extra={<Space><Button onClick={() => setDrawer(false)}>取消</Button><Button type="primary" onClick={createUser}>创建</Button></Space>}
      >
        <Alert type="info" showIcon style={{marginBottom: 14}} message="非管理员成员将自动加入当前工作空间；初始密码至少 12 位。"/>
        <Form form={form} layout="vertical" initialValues={{role: 'developer'}}>
          <Form.Item label="账号" name="username" rules={[{required: true}]}><Input autoComplete="off"/></Form.Item>
          <Form.Item label="显示名称" name="display_name" rules={[{required: true}]}><Input/></Form.Item>
          <Form.Item label="初始密码（≥ 12 位）" name="password" rules={[{required: true}, {min: 12, message: '密码至少 12 位'}]}>
            <Input.Password autoComplete="new-password"/>
          </Form.Item>
          <Form.Item label="角色" name="role">
            <Select options={[{value: 'developer', label: '开发者'}, {value: 'viewer', label: '只读成员'}, {value: 'admin', label: '管理员'}]}/>
          </Form.Item>
        </Form>
      </Drawer>
    </>
  );
}

export function AboutPage() {
  const {wid} = useWorkspace();
  return <>
    <PageHeader title="关于平台" description="OntoDataWorks · 本体数语"/>
    <div className="two-col">
      <Panel title="系统信息" extra={<Tag color="blue" bordered={false}>v1.4</Tag>}>
        <KeyValue columns={2} items={[
          ['工作台', 'React 18 · Ant Design 5 · Vite 5'],
          ['后端服务', 'FastAPI · SQLAlchemy · SQLGlot'],
          ['持久化存储', 'PostgreSQL 16'],
          ['经典版入口', <a key="c" href={`/classic.html?workspace=${wid}`} target="_blank" rel="noreferrer">打开经典版</a>]
        ]}/>
      </Panel>
      <Panel title="使用提示">
        <ul style={{margin: 0, paddingLeft: 18, lineHeight: 1.9}}>
          <li>按 Ctrl + K 或 ⌘ + K 搜索页面。</li>
          <li>在数据地图选择表，查看字段、预览和血缘。</li>
          <li>智能问数支持核对口径、预览 SQL 和单次执行授权。</li>
        </ul>
      </Panel>
    </div>
  </>;
}
