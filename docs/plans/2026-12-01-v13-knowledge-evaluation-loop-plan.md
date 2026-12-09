# v1.3 Meridian 集成实施与功能链路验收计划

日期 2026-12-01（Asia/Shanghai）。首批实现已进入隔离验收，完整计划仍在实施。已执行场景见[验收报告](../reports/2026-12-01-v13-implementation-acceptance.md)。

对应[主方案](../design/2026-12-01-v13-knowledge-evaluation-loop-design.md)、[接口规格](../design/2026-12-01-v13-meridian-integration-spec.md)、[真实数据测评](../design/2026-12-01-v13-real-data-evaluation-spec.md)、[清洗规格](../design/2026-12-01-v13-multisource-cleaning-spec.md)。

2026-12-04范围纠正：自动评测按Meridian `/evals`的[AE01–AE24对齐清单](../reports/2026-12-04-automatic-evaluation-parity-audit.md)逐项交付，包含日志/重放双模式、三类触发、完整任务/批次/筛选/详情/统计。现有单会话重放和手动评分仅为部分实现；不能按“新建评测任务”按钮名称或已配裁判认定完整任务能力已接通。

## 1. 分阶段落地与退出条件

先打通 Meridian 外部执行和标注，再扩大清洗来源/格式。P0/P1 表示先后；下表全部属于完整 v1.3，P2 才是后续范围。周期按真实数据授权、金标、研发和模型资源评估，不承诺未经验证的上线日期。

| 阶段 | 交付 | 退出证据 |
| --- | --- | --- |
| S0 契约与隔离底座 | 锁版本、身份/空间映射、迁移、能力握手、题集/夹具/上下文、外部目标适配骨架 | 原生兼容用例通过；隔离 MySQL/平台库迁移可重入与恢复；平台提交外部案例并持久返回同一 job_ref |
| S1 首条真实纵向闭环 | 核心来源清洗、一个业务定义、联合召回、两个被测模型、Meridian 任务/judge/标注、独立金标、修复回归 | 获授权真实快照实际跑完整链；至少一个错误被业务规则发现，标注后修复并复测；日志审阅与真实数据重放的成绩和用途分开 |
| S2 多源多模型完整能力 | 格式矩阵 A/B、模型/recipe/检索对比、多轮交互、失败直接打标、分歧裁决、题集/版本统计 | 多格式与多个模型的相同条件对比；失败/未知不丢失；各沉淀目标独立审核 |
| S3 稳定性与运营发布 | 定时/持续抽样、并发预算、断点/水位、重启/对账、撤权/回滚、全部浏览器流程 | L1–L4 矩阵全执行；关键项通过；真实数据与模型证据完整；Publisher 显式激活完整候选包 |

P2：音视频/专有格式、额外评测框架深度集成、模型微调、大规模细粒度向量 ACL 等。Meridian 现有向量索引作为复用能力纳入 v1.3，不因旧方案“向量后置”而禁用集成；其收益、ACL、索引版本和故障行为需真实验收。

## 2. 工作包与代码承接

M 表示 Meridian 开发 checkout，P 表示平台；路径均为建议新增或适配位置，不声称已实现。具体源码归属按现有八模块登记，必要时运行 sync_modules.py；不改运行中的 Meridian 部署。

| 工作包 | 优先级/依赖 | 实施内容与位置 | 验收组 |
| --- | --- | --- | --- |
| WP01 契约/身份/迁移 | P0，起点 | P platform/infrastructure：BFF、绑定、Inbox/Outbox、Schema；M integration/auth、显式 target_kind 与 nullable 迁移、任务/标注修订、能力握手 | AC01–AC05 |
| WP02 Meridian 外部目标 | P0，WP01 | M TargetProvider/RunnerAdapter/EvidenceProvider；扩展 EvalController/EvalService/AnnotationController 查询、统计、停止、重评、恢复和导出；保留原生模式 | AC03、AC06–AC09、AC31 |
| WP03 真实夹具/题集/金标 | P0，WP01 | P evaluation_fixtures/datasets/scorers：一致快照、隔离装载、对账、审批、hash、分组切分、隐藏权限 | AC18–AC22、AC38 |
| WP04 问数 runner/模型 | P0，WP02/03 | P evaluation_context/runner，复用 agent/planner/query；M model-stages 适配实际 provider；逐项固定模型/参数，候选包与脚本注入 | AC23–AC27、AC39 |
| WP05 核心清洗 | P0，WP01 | P ingestion_connectors/content_parsers/cleaning，复用 pipeline/quality/DataBatch；HTTP JSON、CSV/JSONL/XLSX、MD及业务库引用形成首闭环 | AC10–AC14 |
| WP06 知识治理/投影 | P0，WP05 | P semantic/knowledge_projection + M MemoryService/search：知识审核、发布分库、ACL、固定定位映射、indexed 探针、回滚 | AC15–AC17、AC34 |
| WP07 评测与质量改进 UI | P0，WP02/03/04 | P MeridianBff、EvaluationWorkbench/CaseDetail：代理原生任务、批次、评分、筛选、对比；聚合独立业务断言 | AC28、AC35、AC40 |
| WP08 标注与治理回流 | P0，WP02/07 | M 外部目标/结构化更正/历史/事件；P ReviewDecision/Promotion/GovernanceItem、Owner/Steward/Publisher 既有职责 | AC29–AC33、AC36 |
| WP09 用户确认/历史候选 | P0/P1，WP01/08 | P agent.py/SmartQuery：确认快照与 Outbox、轻量结果更正、处理回执；历史回补仅组题/候选，不重执行历史 | AC33、AC37 |
| WP10 清洗模型与格式扩展 | P1，WP04/05 | M 抽取模型/Skill 调用；P parser/recipe registry，飞书Docx/Wiki、DOCX/PDF等A格式和B格式；固定原件清洗对比 | AC12–AC14、AC41–AC43 |
| WP11 持续维护与连接器 | P1，WP05/06 | P 飞书/HTTP增量、对象存储、MCP/SLS/Webhook、游标/Schema漂移/删除对账、人工patch冲突、依赖影响 | AC10、AC11、AC17、AC42、AC43 |
| WP12 调度/恢复/资源 | P0/P1，WP02/04 | M 唯一评测调度器；P 采集与执行持久队列；双向对账、预算、独立池、取消终态；先覆盖最小故障再扩大 | AC06–AC09、AC26、AC27、AC44 |
| WP13 回归/门禁/发布 | P0/P1，WP03/06/08 | P semantic gate：固定候选构建、回归、审批与 CAS，绑定报告及标注修订，完整包回滚 | AC21、AC32、AC34、AC36 |
| WP14 联合验收/兼容 | P0/P1，全程 | P/M 独立服务契约、原生回归、真实数据和实际模型/浏览器、故障演练与证据整理 | AC01–AC45 |

S1 中 WP05/06 仅做纵向样板必需来源/格式；S2 再覆盖清洗矩阵全部 A/B，不要求等待所有格式才验证 Meridian 核心适配。所有新增实现先有契约和有效测试，再接入现有入口。

## 3. 两套系统的数据对象与接口权威

| 维护方 | 主对象 | 不重复维护的边界 |
| --- | --- | --- |
| 平台 | 原件/解析/recipe/运行/隔离/DataBatch；AssetRevision/Release/Deployment；Fixture/Case/Dataset/Gold/Context；业务断言、裁决和沉淀 | 平台不另建可写的 eval_task/run/judge/annotation 主库；展示缓存带 Meridian revision |
| Meridian | eval_task/run/result/annotation，外部目标绑定、任务修订、矩阵执行项、标注历史、事件；记忆库与索引投影 | 不保存另一套业务口径批准，不获得平台数据源执行权；隐藏 gold 不随案例正文同步 |
| 双侧独立维护 | ID 映射、服务身份、Inbox/Outbox、投递与对账游标 | 同一业务事实只在维护方写入；跨系统事件是副本/回执，不使用跨库事务或数据库直连写入 |

接口和迁移具体约束见[适配规格第3–7节](../design/2026-12-01-v13-meridian-integration-spec.md#3-外部目标与持久对象)。WP01 必须先冻结 OpenAPI/JSON Schema 和错误码，提交请求/响应正反例、模型阶段契约与迁移 dry-run；文档中的字段示意不能替代可执行契约。

## 4. 真实数据首次验收的执行清单

| 顺序 | 操作与责任人 | 完成证据 |
| --- | --- | --- |
| 1 | Owner/Steward 选真实业务域、指标、时间、允许行列与模型提供方 | 授权范围、数据截止、明确的口径/映射、源连接修订 |
| 2 | 数据工程师导出一致真实快照，固化文档/原始页面 | 原件清单、hash、一致性方法、解析/规则版本，隔离装载回执 |
| 3 | Steward 对账、Owner 审口径，独立验收人员计算金标 | 行数/键/总额/边界对账与签收，黄金SQL/代码/结果 hash |
| 4 | 评测管理员冻结题集、脚本、身份、候选包及A/B variant | Dataset/Fixture/Context/Variant manifest；隐藏集权限验证 |
| 5 | 平台向导创建 Meridian 外部任务并实际执行 | native task/run/item、平台 job_ref、实际模型回执、真实查询与结果 |
| 6 | Meridian judge、平台 scorer、标注者双标关键样本 | 三类结论并列、差异定位、人工分歧裁决；失败/取消可标注 |
| 7 | 责任人修复映射/知识/recipe/提示词，Owner/Steward 复核 | 固定修订、受影响题集、实际重跑及配对差异 |
| 8 | Publisher 检查门禁并激活候选，运维故障演练 | 完整部署包和CAS回执、旧包回滚、撤权/中断/重复投递验证 |

任何步骤证据缺失则保持待完成，不用合成数值、mock模型或旧运行替代 T1。执行数据、凭据和原始 HTTP 留在受控存储；仓库报告仅放脱敏摘要与不可变证据引用。

## 5. 功能与链路验收矩阵

[验收 JSON](../validation/v13-meridian-acceptance.json)是验收场景清单，含 ID、工作包、层级、前置、输入/步骤、预期、证据和当前状态。它不是自动测试结果；初始所有新增场景均为 NOT_RUN。下表便于评审覆盖范围。

| 场景 | 必须观察到的行为 |
| --- | --- |
| AC01–AC05 集成底座 | 协议/权限/空间拒绝、MySQL迁移与原生兼容、幂等/修订/CAS |
| AC06–AC09 执行可靠性 | 异步回执、重启查询而不重复执行、judge失败独立重试、取消后迟到不复活 |
| AC10–AC14 数据清洗 | 分页/水位/业务失败、类型/金额/数组、表格超限/公式、格式定位、多目标提交与断点 |
| AC15–AC17 知识与召回 | 发布索引就绪、候选隔离与权限、撤权/更新冲突/来源失效 |
| AC18–AC22 真实数据与金标 | 一致快照与对账、原始独立金标、隐藏泄漏防护、版本固定与不可比阻断、真实范围准入 |
| AC23–AC28 多模型问数 | 每项模型固定、真实查隔离数据、交互脚本与新分支、故障分母、重复稳定性、judge与规则分离 |
| AC29–AC33 标注与回流 | 成功/失败直接标注、无法判定、并发/历史、外部统计导出、裁决/审批、确认回流幂等 |
| AC34–AC38 回归与产品 | 候选评测再激活与回滚、统一UI、修复闭环、历史候选、题集覆盖及分组 |
| AC39–AC43 扩展链路 | provider契约、不同judge校准、清洗模型对比、工具/事件与复杂格式 |
| AC44–AC45 运营联合验收 | 预算/并发/限流/队列隔离、真实样板和原生Meridian完整兼容 |

### 层级与执行环境

- L0：源码核对、文档/契约/场景覆盖检查；本轮可执行。
- L1：独立平台库/MySQL、Meridian API/executor 与平台 runner 的真实协议、鉴权、迁移、并发测试。
- L2：合成多格式夹具、至少两个实际模型的整链测试，故障注入；mock 仅可标为局部测试。
- L3：获授权真实快照、独立金标、实际provider/模型/judge、真实浏览器全流程。
- L4：来源变化/撤权、kill/restart、回调丢失、重复/乱序、预算/取消、索引失败、升级恢复及回滚演练。

L1–L4 在新建独立测试项目/容器/卷与数据范围进行；现有原电脑部署不作为可随意修改的测试环境。通过源码扫描或文档检查不能把对应功能场景改成 PASS。

## 6. 发布门禁与停止条件

门禁绑定题集/夹具/候选语义与知识包、模型/提示词/检索/runner构建、断言和评审修订。关键规则及关键金标全部通过；其他阈值先基线后冻结，包含覆盖率、错误拒绝、UNKNOWN和失败分母。验收输入或候选有变化必须新跑，过期门禁不批准新版本。

发生越权、隐藏gold进入模型、错误数据包、关键金额/口径错误、不能对账的水位/部分输出，暂停受影响功能并处理。停止自动采集或评测不删除已有证据，恢复后按游标和幂等键补偿。发布动作由原职责审核和Publisher执行，集成账号不得自动批准。

## 7. 本轮交付与后续实现状态

本轮交付修订主方案、接口适配、真实数据测评、清洗集成补充、分阶段工作包、45项验收矩阵及源码/既有回归核查报告。运行 scripts/check_repository.py、scripts/run_tests.py 与适用前端测试；真实新增服务/迁移/模型/UI/数据联调在对应实现完成后执行。

现有运行部署、模型配置和业务数据库没有修改；新增能力仍在[TODO](../TODO.md)待完成。不得将本轮方案核查结果写成 v1.3 已上线或真实业务评测已通过。
