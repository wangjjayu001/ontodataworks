import React from 'react';
import {Button, Skeleton, Space, Tag, Tooltip} from 'antd';
import {
  Activity, ArrowRight, ArrowUpRight, Database, FolderTree, Gauge, Layers3,
  MessagesSquare, Plus, SquareTerminal, Webhook
} from 'lucide-react';
import {
  EmptyState, ErrorBanner, PageHeader, Panel, StatCard, fmtNum, fmtTime, fromNow, useData, useWorkspace
} from '../ui.jsx';

const ACTION_LABELS = {
  'sql.execute': ['执行 SQL 查询', 'blue'],
  'domain.create': ['新建业务域', 'green'],
  'domain.update': ['更新业务域', 'blue'],
  'domain.delete': ['删除业务域', 'red'],
  'model.create': ['新建数仓模型', 'green'],
  'model.update': ['更新数仓模型', 'blue'],
  'metric.create': ['新建指标口径', 'green'],
  'metric.update': ['更新指标口径', 'blue'],
  'datasource.collect': ['采集元数据', 'purple'],
  'datasource.test': ['测试数据源连接', 'cyan'],
  'agent.execute': ['发起智能问数执行', 'geekblue'],
  'agent.execute.complete': ['智能问数执行完成', 'green'],
  'agent.authorize': ['授权问数执行', 'orange'],
  'login.success': ['登录工作空间', 'default']
};

function formatAction(action) {
  return ACTION_LABELS[action] || [action, 'default'];
}

export function OverviewPage() {
  const {request, refresh, go, session, workspace} = useWorkspace();
  const {data, loading, error, reload} = useData(async () => {
    const [overview, assets, pipe] = await Promise.all([
      request('/overview'),
      request('/assets').catch(() => []),
      request('/pipeline/overview').catch(() => null)
    ]);
    return {overview, assets, pipe};
  }, [request, refresh]);

  const counts = data?.overview?.counts || {};
  const layers = data?.overview?.layers || [];
  const activity = data?.overview?.activity || [];
  const assets = data?.assets || [];

  const layerCounts = assets.reduce((acc, a) => {
    const k = (a.layer || '').toUpperCase();
    if (k) acc[k] = (acc[k] || 0) + 1;
    return acc;
  }, {});

  return (
    <>
      <PageHeader
        title={`你好，${session.user.display_name}`}
        description={workspace?.description || '实时掌握当前工作空间的资产覆盖、分层规范、服务与近期活动。'}
        extra={
          <Space wrap>
            <Button icon={<SquareTerminal size={15}/>} onClick={() => go('sql')}>SQL 工作台</Button>
            <Button icon={<Webhook size={15}/>} onClick={() => go('services')}>数据服务</Button>
            <Button type="primary" icon={<MessagesSquare size={15}/>} onClick={() => go('agent')}>智能问数</Button>
          </Space>
        }
      />

      <ErrorBanner error={error} onRetry={reload}/>

      <section className="overview-hero">
        <div>
          <Tag color="blue" bordered={false} style={{marginBottom: 8, background: 'rgba(255,255,255,0.14)', color: '#dbeafe'}}>
            工作空间运行中 · {workspace?.name}
          </Tag>
          <h2>从元数据采集到语义与数据服务</h2>
          <p>按业务域组织模型与指标口径，在数据地图中核验血缘，通过 SQL 工作台与数据服务安全开放数据能力。</p>
          <div className="hero-actions">
            <Button type="primary" icon={<Plus size={15}/>} onClick={() => go('services')}>配置数据服务</Button>
            <Button ghost icon={<Database size={15}/>} onClick={() => go('assets')}>浏览数据地图</Button>
          </div>
        </div>

        <div className="hero-steps" aria-label="数据平台核心链路">
          {[
            ['数据源', counts.datasource ?? '—', 'datasource'],
            ['数据表', counts.asset ?? '—', 'assets'],
            ['模型', counts.model ?? '—', 'model'],
            ['指标', counts.metric ?? '—', 'metric'],
            ['查询', counts.query ?? '—', 'sql']
          ].map(([label, val, target], idx) => (
            <React.Fragment key={label}>
              {idx > 0 && <ArrowRight size={13} style={{opacity: 0.45}}/>}
              <button type="button" className="hero-step" onClick={() => go(target)}>
                <strong>{val}</strong>
                <span>{label}</span>
              </button>
            </React.Fragment>
          ))}
        </div>
      </section>

      <div className="stats-grid">
        <StatCard
          icon={FolderTree}
          label="业务域"
          value={fmtNum(counts.domain)}
          hint={<>定义业务过程边界 <ArrowUpRight size={12}/></>}
          tone="blue"
          loading={loading}
          onClick={() => go('domain')}
        />
        <StatCard
          icon={Layers3}
          label="逻辑模型"
          value={fmtNum(counts.model)}
          hint={<>覆盖 5 层数仓规范 <ArrowUpRight size={12}/></>}
          tone="purple"
          loading={loading}
          onClick={() => go('model')}
        />
        <StatCard
          icon={Gauge}
          label="指标口径"
          value={fmtNum(counts.metric)}
          hint={<>原子与派生指标定义 <ArrowUpRight size={12}/></>}
          tone="amber"
          loading={loading}
          onClick={() => go('metric')}
        />
        <StatCard
          icon={Database}
          label="已采集物理表"
          value={fmtNum(counts.asset)}
          hint={<>关联 {fmtNum(counts.lineage)} 条血缘记录 <ArrowUpRight size={12}/></>}
          tone="green"
          loading={loading}
          onClick={() => go('assets')}
        />
      </div>

      <div className="two-col">
        <Panel
          title="数仓分层架构"
          extra={<Button type="link" size="small" onClick={() => go('assets')}>进入数据地图 <ArrowRight size={13}/></Button>}
        >
          {loading ? <Skeleton active paragraph={{rows: 5}}/> : layers.length ? (
            <div>
              {layers.map(l => (
                <div key={l.code} className="layer-row" onClick={() => go('assets')}>
                  <span className={`layer-pill layer-${l.code}`}>{l.code}</span>
                  <div className="layer-meta">
                    <strong>{l.name}</strong>
                    <span>{l.description}</span>
                  </div>
                  <span className="layer-count">{layerCounts[l.code] || 0} 张表</span>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState compact icon={Layers3} title="暂无分层配置" description="采集数据源后可按 ODS / DWD / DWS / DIM / ADS 分层管理。"/>
          )}
        </Panel>

        <Panel
          title="最近活动"
          extra={<Button type="link" size="small" onClick={() => go('audit')}>全部审计记录 <ArrowRight size={13}/></Button>}
        >
          {loading ? <Skeleton active paragraph={{rows: 5}}/> : activity.length ? (
            <div className="activity-list">
              {activity.slice(0, 7).map(e => {
                const [label, color] = formatAction(e.action);
                return (
                  <div className="activity-item" key={e.id}>
                    <div className="activity-main">
                      <div className="activity-title">
                        <Tag bordered={false} color={color} style={{marginInlineEnd: 0, fontSize: 11.5}}>{label}</Tag>
                        <span style={{fontSize: 12.5, color: 'var(--text-secondary)'}}>{e.actor}</span>
                      </div>
                      <Tooltip title={e.detail} mouseEnterDelay={0.4}>
                        <div className="activity-detail">{e.detail || '—'}</div>
                      </Tooltip>
                    </div>
                    <Tooltip title={fmtTime(e.created_at)}>
                      <span className="activity-time">{fromNow(e.created_at)}</span>
                    </Tooltip>
                  </div>
                );
              })}
            </div>
          ) : (
            <EmptyState compact icon={Activity} title="暂无近期活动" description="执行查询、采集元数据或变更资源后，操作轨迹会记录在这里。"/>
          )}
        </Panel>
      </div>
    </>
  );
}
