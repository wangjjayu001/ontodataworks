# v1.3 Meridian 能力集成与外部目标适配规格

日期：2026-12-01（Asia/Shanghai）。状态：待实施契约。以下标为“新增”的接口、字段和适配器均不是 Meridian 当前已有能力。对应[主方案](2026-12-01-v13-knowledge-evaluation-loop-design.md)与[真实数据测评](2026-12-01-v13-real-data-evaluation-spec.md)。

## 1. 集成方式与修改范围

选择“平台 BFF + Meridian 增量外部目标适配 + 平台 runner/scorer”。保留原生任务、调度、judge、标注和知识检索实现；在输入目标、执行器、证据上下文、版本保存、权限和统计处增加显式扩展点。通用能力继续由 Meridian 维护，问数业务实现留在平台。

| 层 | 新增或修改内容 | 不可省略的适配 |
| --- | --- | --- |
| 平台 React/BFF | 质量改进工作区、外部引用映射、任务向导、案例详情、对比和治理动作 | 列表与详情使用 Meridian API；不维护第二个可写的任务/标注主库 |
| Meridian Java | ExternalTargetController、TargetProvider/RunnerAdapter/EvidenceProvider、集成鉴权、外部目标映射、修订/attempt/Outbox | EvalController、EvalService、AnnotationController 的目标查询、校验、停止、重评、统计、导出均按目标类型分派 |
| Meridian Python | 版本化结构化模型调用适配；知识投影 hash/就绪回执 | 复用现有 provider、embedding、Milvus；结构化响应执行严格 Schema 校验 |
| 平台 FastAPI/worker | ingestion、projection、EvalCase/Dataset、EvaluationContext、runner、scorer、门禁、投递和对账 | 调用原 agent/planner/query；候选部署及隔离数据绑定由可信服务注入 |

新增文件名仅表示落点，开发前按源码约定拆分。原始 Meridian 目录只读调研；真正实施在单独开发 checkout 和独立测试环境完成，先锁定上游提交及本地补丁，不直接修改正在使用的部署。

## 2. 身份、网络与权限

浏览器 → 平台使用已有登录 cookie/CSRF；平台 BFF → Meridian 使用独立、可轮换的集成服务身份和短时委托上下文。Meridian 先实现并验收该鉴权，不能假设现有内部端点天然支持 SSO 或服务令牌。

服务端预登记 workspace_id 与 Meridian space_id 的一一绑定，以及可调用动作、模型、投影库、runner_id 和有效期。请求携带 actor_ref、目标、请求/追踪 ID、时间戳、受众及作用域；Meridian 核验签名、有效期、空间与动作，并保留服务主体和实际操作者。回调按相同原则核验，防重放记录 event_id。用户不能自行声明任意 space_id 或 actor_ref。

runner 地址来自服务端白名单注册；任务只能选 runner_id，不能提交任意 callback_url。数据源凭据只在平台查询服务内使用；Meridian 仅获得作业引用、授权证据和任务允许的结果摘要。明细下载、原文、轨迹、标注、导出均重新鉴权。平台访问拒绝后不得用集成账号扩大范围。

## 3. 外部目标与持久对象

### 3.1 平台维护

| 对象 | 最小字段与约束 |
| --- | --- |
| EvalCaseRevision | case_ref/revision/hash、task_kind、输入和上下文、交互脚本、fixture_ref、预期状态、gold_ref、split/group_id、审批；冻结后不可改 |
| DatasetRevision | 固定 case_revision 列表、分组切分、覆盖标签、审批与 hash |
| FixtureManifest | 来源修订、数据范围、一致性方法、表/文件清单、hash/计数/控制总额、脱敏修订、schema、时区、data_as_of、复核回执 |
| EvaluationContext | release/index/知识投影 manifest、目录/数据夹具、运行身份与策略、模型/提示词/检索/runner 构建、交互脚本版本；只由服务端创建 |
| BusinessAssertionReceipt | run_item_ref/attempt/result_hash、规则版本、PASS/FAIL/UNKNOWN/NOT_APPLICABLE、差异与证据；独立存储，不覆盖 judge |
| IntegrationBinding/Inbox/Outbox | 本地引用、Meridian ID、外部修订、投递/消费回执、幂等键、最后核对游标 |
| ReviewDecision/Promotion | 引用确切 Meridian annotation_revision；业务裁决、依据、修订草稿/用例/工单去向及各自状态 |

### 3.2 Meridian 维护

沿用 eval_task/run/result/annotation；增加外部目标绑定、不可变任务修订、run manifest、矩阵执行项、标注修订历史和可靠事件。平台展示缓存是只读投影。

现有 DDL 中 eval_result.session_id、agent_id 与 eval_annotation.session_id 非空。迁移方案：

1. 为 task/result/annotation 增加 target_kind，原数据回填 NATIVE_SESSION；外部值 EXTERNAL_CASE。
2. 新增外部 target_ref/case_revision/variant_revision/manifest_hash/attempt 绑定表；会话/agent 字段对外部目标允许 NULL，原生路径仍以应用约束要求非空。
3. task 的 agent_ids 在外部模式固定为空列表，外部应用/模型通过任务修订表表达，不伪造 Agent；两种模式使用不同字段校验。
4. 结果身份采用 run_item_ref，不能用 NULL session_id 参与去重；修改所有按 session_id 去重的候选筛选、latest 统计、队列、详情、导出和权限检查。统计分“最新可比结果”和“所有执行尝试”，显式披露失败/取消分母。
5. 外部重评生成新 attempt/result，旧行和被引用的标注不覆盖。原生路径保留既有行为，关闭外部功能后仍能运行原生回归。
6. 外部标注允许未成功的执行结果和独立候选；增加结构化字段、无法判定与版本历史。保留 native eval/session 两种模式，新增 external_case 模式，不借用 session 参数。
7. 每次外部任务修订持久保存完整配置；在途 run 不读取任务最新值。启动恢复先区分原生/外部，不能由现有 recover() 无差别改写外部已接收作业。

先做 expand/backfill/校验，再打开新路由；收缩迁移另行安排。应用回滚时关闭外部写入口、等待/取消在途项、保留新表与可空列，再回旧构建。含外部 NULL 数据的库不能直接恢复旧 NOT NULL 约束；恢复只在经验证的备份/迁移流程执行。

## 4. 接口目录与调用责任

下列 /integrations/ontodataworks/v1 路由为新增集成协议，不能直接拿当前 /api/evals 的会话字段调用。平台浏览器路由以 /api/workspaces/{wid} 为前缀，由 BFF 代理并做权限检查。

| 提供方 | 新增接口草案 | 行为 |
| --- | --- | --- |
| Meridian | GET /api/integrations/ontodataworks/v1/capabilities | 协议/Schema/外部目标/runner/模型/索引能力、构建摘要；不满足阻止启用 |
| Meridian | PUT /api/integrations/ontodataworks/v1/targets/{target_ref} | 接收不可变外部案例描述、允许展示的证据引用；同修订不同 hash 返回 409 |
| Meridian | POST /api/integrations/ontodataworks/v1/tasks | 固定题集引用、variant、judge/rubric、预算、触发、runner；返回 native task_id 与 task_revision |
| Meridian | POST .../tasks/{id}/runs；GET .../runs/{id}；POST .../runs/{id}/stop | 持久创建矩阵项、进度/错误/attempt；停止只标记取消请求，待各执行器确认 |
| Meridian | POST .../items/{id}/attempts | 显式追加重评；不调用原生原地覆盖 rerun 处理外部对象 |
| Meridian | GET/POST .../annotations；GET .../annotations/{id}/revisions | 外部案例标注、乐观并发版本、历史、统计及授权导出 |
| Meridian | POST .../projections；GET .../projections/{id} | 写入固定发布内容，复用 MemoryService 索引；返回逐文档 hash/状态与检索探针 |
| Meridian | POST .../search | 仅检索授权 projection/store 列表，复用 embedding/search；附固定来源映射 |
| Meridian | POST .../model-stages | provider/model_ref、输入/输出 Schema、参数、预算；复用 executor 模型调用并严格校验；供平台阶段模型和清洗抽取使用 |
| 平台 | POST /api/integrations/meridian/v1/executions | 校验委托、fixture/context/variant/权限，持久写作业后返回 202 + job_ref |
| 平台 | GET .../executions/{job_ref}；POST .../executions/{job_ref}/cancel | 查询真实执行与取消状态；取消幂等；已终态返回既有终态 |
| 平台 | POST /api/integrations/meridian/v1/events | 收评分/标注修订事件，先 Inbox 持久化再确认，异步更新展示和治理待办 |
| Meridian | POST /api/integrations/ontodataworks/v1/execution-receipts | 接收平台结果/断言引用，按 run_item/attempt/hash 幂等；回调丢失可用 GET 补偿 |

平台 /evaluations/tasks、/runs、/annotations 返回来源系统与 revision，但用户不必理解双系统；/datasets、/fixtures、/business-assertions、/decisions、/promotions 由平台处理。原生已有 /api/evals、/api/annotations、/api/vector/search 等是复用实现依据，不是新增外部协议已完成的证明。

2026-12-04自动评测对齐补充：task/候选预览/编辑启停删除、批次/停止、结果分页筛选/详情/重评、模型与rule选项、Cron预览、统计和消耗等均需在平台BFF与Meridian外部路径承接，具体见[AE01–AE24](../reports/2026-12-04-automatic-evaluation-parity-audit.md)。任务模式LOG_REVIEW/REPLAY分别绑定EvidenceProvider或RunnerAdapter，再共用judge与标注。当前`/api/internal/ontodataworks/v1/cases/...`补丁只有案例级attempt/annotation，不是这些完整任务API的实现。

### 4.1 执行命令示意

以下为字段示意，ref/hash 在运行时解析到不可变对象，不含真实数据或凭据。完整 JSON Schema 由 WP01 在实现前冻结，版本与指纹进入握手回执。

```json
{
  "protocol_version": "ontodataworks-meridian/1.0",
  "task_kind": "QUESTION_ANSWERING",
  "run_item_ref": "item-example-01",
  "attempt": 1,
  "case_revision_ref": "case-example@1",
  "variant_revision_ref": "variant-model-a@1",
  "evaluation_context_ref": "context-example@1",
  "manifest_hash": "resolved-sha256",
  "origin": "EVAL",
  "runner_id": "platform-question-runner",
  "idempotency_key": "resolved-execution-key"
}
```

可信服务从引用加载问题、交互脚本、模型、候选包、隔离数据源与运行策略，不接受客户端替换为任意生产连接。QUESTION_ANSWERING/CLEANING/RETRIEVAL/JUDGE_CALIBRATION 各有独立输入 Schema。runner 禁止读取 gold_ref，scorer 使用单独权限读取金标。

### 4.2 回执和错误

执行回执至少含 run_item_ref、attempt、job_ref、源/评测需求项引用、实际 model/provider/参数、context/manifest hash、结果 hash、预期/实际终态、阶段耗时、result_ref、query/引用证据、业务断言引用、usage/已知性和错误码。结果大于预算保存受控引用与长度/计数，不能把截断输出记成完整。

错误分 DOMAIN_BLOCKED、NEEDS_INTERACTION、CONTRACT_MISMATCH、FIXTURE_UNAVAILABLE、MODEL_UNAVAILABLE、RATE_LIMITED、EXECUTION_FAILED、JUDGE_FAILED、INTERRUPTED、CANCELLED、UNKNOWN；未知 token/费用为 NULL + reason。独立保存工程状态与业务成绩，例如“执行完成、业务 FAIL、judge 92 分”必须可同时展示。

## 5. runner、模型与交互适配

EvaluationContext 由平台可信工厂校验，传入原 agent 应用服务；现有公开 create_run 只接受 local_validation/production，且 production 禁用，不能直接靠请求增加 execution_mode 绕过。新增隔离 eval 服务路径和上下文工厂，继续调用原状态机、planner、Gate、授权与查询服务。

配置两个被测模型时，每项 variant 固定 model_ref、provider、reasoning/temperature 等实际支持参数、提示词/阶段 Schema 及输出预算。当前平台目录支持的 Codex 模型沿已有 bridge 调用；其他 Meridian provider 通过新增 model-stages 适配到同一版本化阶段接口。不支持 schema/tools/参数则预检失败，不能静默换模型、修改全局 CLI 或用通用聊天回答冒充问数执行。现有 refresh_run_model_selection 只能在相同能力/配置可证明未变时刷新目录元信息；评测遇模型语义变化必须新建 variant。

交互脚本使用语义槽位与适用条件，允许预定义的时间范围、指标口径和维度回答。匹配到相同槽位及上下文才提交澄清，并由评测服务身份生成本次意图/口径确认和执行授权；不复用原用户批准。新分支返回 NEEDS_INTERACTION，可进入人工续答形成新脚本版本。不得让模拟用户读取金标后补正确答案。

Meridian TargetProvider 负责从冻结题集取案例，RunnerAdapter 负责异步执行/取消/查询，EvidenceProvider 为 judge 提供本次允许证据和版本化 rubric。原 EvalService 的调度与 judge 调用保留，外部路径不再调用 RunService.replay，也不以原回答为正确参考。

## 6. 知识投影、清洗与索引就绪

平台保存原件、类型化解析、recipe 及 Source/Claim/Evidence；只把发布候选中的合格知识片段投影给 Meridian。首版一份固定 fragment 对应一个不可变文档路径，关联 source_revision、locator、fragment_hash、asset_revision、release、ACL group、有效期和 Meridian store/doc_id。chunk_index 只是检索位置，不能充当永久来源身份。

路径与库按 release 分离；候选库只供授权回归身份访问。现有 MemoryService 更新文件就会异步索引，因此草稿不能与正式库混写；查询也不能省略 store 列表后搜索全空间。每次投影验证内容 hash、逐文档 indexed、条目计数以及固定探针检索，之后生成知识投影 manifest。索引任务失败保留旧库，不能用“上传成功”直接激活。

当前 knowledge.py 重建文档时会删除旧向量再插入；新发布使用独立 store，避免修改在线库时出现缺口。老版本按运行引用/保留策略回收；撤权先在检索门面与源读取检查阻断，再异步删索引。授权过滤在检索前执行，返回后再次检查；权限状态未知不得继续发出私有检索。

Excel/CSV 的原生 Markdown 转换用于浏览；全量明细、Decimal/长 ID、公式/缓存状态、分页数据和嵌套数组由[清洗规格](2026-12-01-v13-multisource-cleaning-spec.md)处理。复用 Skill 必须固定版本/依赖/输入输出 Schema/超时与资源预算；有副作用的工具不作为清洗执行器。

## 7. 一致性、重试、恢复与取消

| 情况 | 固定行为 |
| --- | --- |
| 创建任务超时、响应丢失 | 同一 key 查询映射后重试；返回同一 task/run，不创建平行任务 |
| 命令重复 | 唯一键含空间、任务修订、case/variant/repeat/attempt；同 key 不同 manifest 返回 409 |
| 任务定时与实时触发重复 | Meridian 负责唯一调度；平台只投递候选事件，不另建第二 cron；EVAL origin 不再触发评测 |
| 接收作业后服务中断 | 平台作业及 job_ref 持久化；Meridian 重启按绑定查询真实状态，不盲目再执行 |
| 回调丢失 | Outbox 重投 + 接收 Inbox 去重；Meridian 周期轮询超时项；每日按游标对账 |
| 乱序/旧标注事件 | 按对象 revision/CAS 应用；旧版只归档，缺中间版本主动补查 |
| 停止与迟到回执竞争 | 记录 cancel_requested；取消确认后终态不回到 success，迟到结果只归档；已完成项保留 |
| 执行成功、judge 失败 | 保留执行结果和业务断言，只重试 judge；重跑问数由用户显式新 attempt |
| 业务断言失败 | 作为完整测评发现保存，不当基础设施错误重试到通过 |
| 清洗/投影输出未知 | 按原件/发布 hash 与回执对账；确认后补写或恢复，禁止先推进不可恢复的水位 |
| 平台或 Meridian 升级 | 能力/Schema 握手、双版本兼容、独立契约测试，关闭对应功能开关即可停止新任务 |

交付语义采用至少一次传递 + 幂等处理，不承诺未经验证的端到端 exactly-once。重试总预算、每模型并发、队列长度、judge 池、在线优先级均可配置。评测输入、候选回流、投影、持续抽样有独立开关，关闭不删除已发生证据。

初始配置建议如下，仅用于独立试点校准，不代表当前部署已有配置或已验证的生产 SLA。上线前用 AC44 测量并冻结空间级配置修订，所有任务引用该修订。

| 配置 | 试点初值 | 超限/失联行为 |
| --- | --- | --- |
| 离线问数并发 / judge 并发 | 各2；单 provider 先1 | 排队，不抢占在线问数池；按 provider 配额调整 |
| 清洗/索引并发 | 各1–2，按来源串行提交 checkpoint | 同源更新按修订排序；大文件分块，不把全表载入预览转换 |
| 作业租约 / 心跳 | 120秒 / 30秒 | 过期先核对下游 job；单纯失联不能认定未执行 |
| 回执对账周期 | 60秒，按游标增量 | 超过任务最大时限转人工/INTERRUPTED；不无限轮询或自动重跑 |
| 传输重试 | 最多3次，指数退避加抖动；尊重 Retry-After | 仅重试幂等请求；金额/口径等业务FAIL不自动重试 |
| 执行超时 | 每次受控SQL先30秒；整项问数先15分钟 | 发取消请求并核对终态；不能仅HTTP超时就另开重复作业 |
| 费用预算 | 每任务/每日必须显式填写；无成本计量时可限制调用数/token | 超预算停止新项并保留已完成；未知费用不能记成0 |
| 积压与死信 | 试点待执行项先限制1000，重试耗尽转死信 | 回压新触发；负责人可查、认领、修复后复投；不丢弃事件 |

## 8. 兼容性与完成条件

原生 Meridian 用例与外部路径共同验收：任务创建/编辑/启停、调度、评分、停止、重评、直接标注、统计、导出、知识上传/索引/检索；检查原有页面不因 nullable 字段、external 模式或统计分母变化报错。外部启用前必须跑独立 MySQL 迁移与真实 API/worker/模型/浏览器测试。

平台接口契约、Meridian 扩展版本、executor 版本、数据库迁移、模型目录与索引 manifest 写入构建清单。每个变更尽量局限扩展点；涉及共享查询/取消/鉴权的改动单独回归。验收输入、步骤、证据与当前 NOT_RUN 状态见[验收矩阵](../validation/v13-meridian-acceptance.json)。
