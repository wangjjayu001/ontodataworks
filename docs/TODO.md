# 已确认待办

## 待完成

- **2026-12-07 · 热刷新进一步提速**：本轮模型连接及访客/实际账号工作台冷加载达到耗时减半；缓存刷新测得登录入口 501→463 ms、访客 662→663 ms、账号 632→613 ms，尚未减半。后续按热刷新独立目标优化身份恢复、工作台初始化和组件开销，并补充更多设备/网络及长期分位数。来源：[性能验收](reports/2026-12-07-performance.md)。
- **2026-12-07 · 本机登录资料核对**：既有 local/credentials.json 的管理员资料在真实登录测试中返回 401，现有平台账号密码未修改；本轮使用可清理的专用账号完成验证。需由本机管理员核对保存的登录资料与实际账号，避免重复使用过期口令。来源：[性能验收环境](reports/2026-12-07-performance.md)。

- **2026-12-04 · 自动评测规模化与重放交互脚本**：本轮已完成任务型页面/后端及20条真实模型评测。仍需服务端无限历史分页、标准题集和受控交互脚本、多成员共享审核/裁决、服务身份与生产政策；当前每actor独立任务，候选最多500条、详情1000项/100批次，数据重放需要新的确认/授权。见[运行范围](deployment/automatic-evaluation.md)及[实现验收](reports/2026-12-04-automatic-evaluation-acceptance.md)。

- **2026-12-01 · v1.3 Meridian 深度集成与完整验收**：已实现结构化知识技术发布、关联指标召回、会话重跑、独立断言及 Meridian 标注和评分。待补齐多源清洗、Meridian 向量投影、标准数据包和题集、批量运行与治理回流，随后对获授权业务数据运行完整验收。见[实施计划](plans/2026-12-01-v13-knowledge-evaluation-loop-plan.md)、[验收矩阵](validation/v13-meridian-acceptance.json)和[已执行验收](reports/2026-12-01-v13-implementation-acceptance.md)。

- **2026-11-23 · DataWorks 适配**：当前仅实现对应能力体系，未接入阿里云 DataWorks OpenAPI/SDK、MaxCompute 或 OpenDataWorks MCP。后续按连接器身份、权限、元数据和实例状态契约设计独立适配及真实验收。来源：[能力映射](features/dataworks-capabilities.md)。
- **2026-11-23 · 生产模型与数据执行**：现有 bridge 使用本地开发者 CLI，production Agent 禁用。需要独立服务身份、OS/网络隔离、真实行列政策、资源预算和受控数据端到端验收。来源：[配置范围](deployment/configuration.md)、[发布设计](design/2026-11-23-github-publication-design.md)。
- **2026-11-23 · 高级计算与检索**：单表目录口径已支持多期分别计算及固定基期变化；跨表临时计算、复杂派生公式尚未支持。Vector 关闭，需独立设计可重建向量索引与验收。来源：[语义与 Agent](features/semantic-agent.md)。
- **2026-11-23 · 公共许可证选择**：源码沿用原 LICENSE，未选择公共开源再分发授权。由有权许可的所有者决定授权后单独变更，不覆盖第三方声明。来源：[LICENSE](../LICENSE)。
- **2026-11-23 · 共享入口进一步拆分**：main.py、db.py、Workbench.jsx 仍承担多个业务域；2026-12-07 已将登录入口与工作台分离，并按路由加载业务页。已有模块路径归属和 CI；后续有实际变更需求时先补行为测试，再按接口做小 PR，避免一次性大搬迁。来源：[模块维护](maintenance/modules.md)、[性能优化](reports/2026-12-07-performance.md)。

## 已完成

- **2026-12-07 · 模型连接与页面冷加载**：两个单次预热 CLI 会话、轻量登录入口、业务页面按需加载、Nginx gzip 和指纹缓存生效。5 组同条件样本中，模型连接中位耗时降低 96.11%，访客/实际账号工作台冷加载降低 55.31%/55.52%；热刷新单独列为待完成。见[验收报告](reports/2026-12-07-performance.md)。

- **2026-12-04 · 自动评测任务接通智能问数**：数据平台独立自动评测与人工审核入口，Meridian持久任务/批次、候选、日志/重放、定时/实时、停止/重评、完整五维评分和复核；真实表字段生成20条会话，18条查询对账一致、2条库存治理阻断，20条真实模型评分及重启回读完成。见[验收报告](reports/2026-12-04-automatic-evaluation-acceptance.md)。

- **2026-12-03 · 公网开关复用失效隧道修复**：Start 检查连接器及公网 API 健康，自动重建失效隧道，并同步当前公网快捷方式。实际失效恢复、重复启动复用与公网管理员登录通过。见[修复记录](reports/2026-12-03-public-tunnel-recovery.md)。

- **2026-11-26 · v1.2 数据地图血缘与问数定位**：正式/访客共用表工作页，字段、预览、表信息与表级/字段级血缘页签；SQL 值依赖、表达式证据、上游跳表和问数确认后阶段定位完成。见[功能与契约](features/data-map-lineage.md)和[验收报告](reports/2026-11-26-v12-data-map-lineage.md)。

- **2026-11-26 · 访客电商编辑空间与智能问数历史**：访客可用常规工作台编辑独立电商空间；正式版问数历史克隆为 51 个会话、54 次运行、422 条事件，正式界面只读浏览，输入框禁用并提示，Agent 历史 GET 与所有模型/修改操作分离。会话列表改为批量读取；访客语义页跳过全局用户枚举，显示空间内资产。结果敏感字段清理。公网验收覆盖历史/运行/语义资产读取、工作空间增删改、只读 SQL 及跨空间拒绝。见[验收报告](reports/2026-11-26-guest-demo-acceptance.md)与[访客说明](deployment/guest-demo.md)。

- **2026-11-25 · 自动检查命令窗口修复**：计划任务改用 pythonw 和 CREATE_NO_WINDOW；后台容器状态从完整 JSON 改为 ASCII 三字段，避免解码异常导致每分钟进入完整启动。见[设计](design/2026-11-25-windowless-autostart-design.md)。

- **2026-11-25 · 免费随机公网网址**：Cloudflare Quick Tunnel 连接本地 HTTPS，自动更新随机 HTTPS Origin 并在登录后重连。中文首页、登录、安全 Cookie、CSRF、模型目录及计划任务断线恢复验收通过；每次启动网址会改变。见[公网验收报告](reports/2026-11-25-free-quick-tunnel.md)。

- **2026-11-25 · 本地 HTTPS 与免费公网子域**：本机 TLS、Secure Cookie、登录后模型及公网隧道自动恢复、Stop 暂停行为已实现；免费子域 ontodataworks.loca.lt 经公网登录和模型目录验收。服务商同名会话分配和浏览器首次访问提示的约束见[验收报告](reports/2026-11-25-public-domain.md)。

- **2026-11-23 · 无语义资产取数闭环与取消时区设置**：独立元数据作业、口径与字段澄清、真实可用性核对、单表多期 SQL、中文缺口和重查；真实源库五月/六月评价记录数及 ROI 缺费用分支通过，原运行已恢复。153 项后端、41 项前端及实测范围见[验收报告](reports/2026-11-23-query-metadata-completion.md)。

- **2026-11-23 · 问数识别进度及多时间段确认**：真实连接/识别/校验阶段、耗时与取消入口；按独立日期区间确认、修改、交换基期，保留后续澄清约束。139 项后端、39 项前端检查和实际模型/浏览器交互范围见[验收报告](reports/2026-11-23-agent-progress-time.md)。后续单表多期计算进展见下方目录闭环验收。
- **2026-11-23 · CC Switch 模型配置重载**：Restart 明确重新创建 bridge，读取本机当前 Codex provider 的模型、推理强度和凭据；CLI 实际配置及调用回执核对通过，API/worker 镜像同步为新协议。配置回归和真实合成连接测试见[验收报告](reports/2026-11-23-ccswitch-cli-reload.md)。
- **2026-11-23 · 智能问数模型契约、目录回退与来源展示**：统一 Codex CLI bridge/backend `semantic-model/1.2` 及阶段 Schema 指纹校验；无发布语义命中时按权限回查固定目录并支持澄清、用户确认与单表参数化只读预览；问数结果中文结构化展示检查、明细和可展开来源证据；补齐聚合空集与零值区分。设计与离线回归见[实现设计](design/2026-11-23-agent-metadata-recall-results-design.md)、[实施计划](plans/2026-11-23-agent-metadata-recall-results-plan.md)和[验收报告](reports/2026-11-23-agent-metadata-recall-results.md)。
- **2026-11-23 · 发布工程化**：独立导入当前工作树，拆分部署/功能文档，建立模块登记、PR/Issue 模板和检查流程。实际验证及 GitHub 状态见[发布报告](reports/2026-11-23-github-publication.md)。
