import {resolveNavigation, navigationHash} from '../navigation.js';
import {
  Activity, BarChart3, Boxes, ClipboardCheck, Database, FlaskConical, FolderTree, Gauge, History, Info,
  KeyRound, LayoutDashboard, Layers3, Library, Map as MapIcon, MessagesSquare, Network, ShieldCheck,
  SquareTerminal, Users, Webhook, Workflow
} from 'lucide-react';

/**
 * 导航按“业务工作流”重组：问数与语义（核心价值）→ 资产 → 开发运维 → 治理安全。
 * 每个入口一个独立图标；roles 为空表示所有角色可见。
 */
export const NAV = [
  {key: 'overview', label: '工作台', icon: LayoutDashboard, desc: '空间健康度、落地进度与待办'},
  {group: 'ask', label: '问数与语义', children: [
    {key: 'agent', label: '智能问数', icon: MessagesSquare, desc: '自然语言取数，受控 NL2SQL'},
    {key: 'semantic', label: '语义资产', icon: Network, desc: '指标/维度/实体的版本化语义资产'},
    {key: 'knowledge', label: '知识库', icon: Library, desc: '业务知识来源与发布', roles: ['admin']}
  ]},
  {group: 'assets', label: '数据资产', children: [
    {key: 'assets', label: '数据地图', icon: MapIcon, desc: '表、字段、预览与血缘'},
    {key: 'datasource', label: '数据源', icon: Database, desc: '连接管理与元数据采集'},
    {key: 'domain', label: '业务域', icon: FolderTree, desc: '业务边界与归属'},
    {key: 'model', label: '数仓建模', icon: Layers3, desc: 'ODS/DWD/DWS/DIM/ADS 分层模型'},
    {key: 'dimension', label: '维度', icon: Boxes, desc: '一致性维度与业务主键'},
    {key: 'metric', label: '指标', icon: Gauge, desc: '原子/派生指标口径'}
  ]},
  {group: 'dev', label: '开发与运维', children: [
    {key: 'sql', label: 'SQL 工作台', icon: SquareTerminal, desc: '只读查询与执行历史'},
    {key: 'pipelines', label: '数据任务', icon: Workflow, desc: '采集、同步与 SQL 加工任务'},
    {key: 'runs', label: '运行中心', icon: Activity, desc: '运行记录、对账与异常治理'},
    {key: 'services', label: '数据服务', icon: Webhook, desc: 'SQL 发布为契约化 API'},
    {key: 'analyses', label: '保存分析', icon: BarChart3, desc: '可重跑的分析与图表'}
  ]},
  {group: 'gov', label: '治理与安全', children: [
    {key: 'quality', label: '质量规则', icon: ShieldCheck, desc: '质量检查任务与规则'},
    {key: 'policies', label: '数据授权', icon: KeyRound, desc: '对象与行列级访问策略'},
    {key: 'autoeval', label: '自动评测', icon: FlaskConical, desc: '问数链路自动评测任务', roles: ['admin', 'developer']},
    {key: 'evaluation', label: '人工审核', icon: ClipboardCheck, desc: '人工标注与评测复核', roles: ['admin', 'developer']},
    {key: 'audit', label: '操作记录', icon: History, desc: '成员与资源操作审计'},
    {key: 'users', label: '成员与权限', icon: Users, desc: '账号、角色与空间成员', roles: ['admin']}
  ]}
];
export const ABOUT = {key: 'about', label: '关于平台', icon: Info, desc: '版本与技术栈'};

export const FLAT = [...NAV.flatMap(n => n.children ? n.children.map(c => ({...c, groupLabel: n.label, group: n.group})) : [{...n}]), ABOUT];
export const byKey = Object.fromEntries(FLAT.map(i => [i.key, i]));

export function visibleNav(role) {
  const ok = item => !item.roles || item.roles.includes(role);
  return NAV.map(n => n.children ? {...n, children: n.children.filter(ok)} : n).filter(n => !n.children || n.children.length);
}

export function parseHash(hash = location.hash) {
  let value;
  try { value = decodeURIComponent(hash.replace(/^#\/?/, '')); }
  catch { value = ''; }
  const {page, view} = resolveNavigation(value);
  return Object.hasOwn(byKey, page) ? {page, sub: view} : {page: 'overview', sub: ''};
}

export function classicUrl({page, sub}, workspace) {
  const search = workspace ? '?workspace=' + encodeURIComponent(workspace) : '';
  return '/classic.html' + search + '#' + navigationHash({page, view: sub});
}
