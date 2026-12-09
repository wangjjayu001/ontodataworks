# v1.3 Meridian 集成方案核查与验证记录

日期：2026-12-01（Asia/Shanghai）。验证对象：方案依据、文档链路与现有代码回归。**新增集成仍未实现，真实数据评测、Meridian 外部目标、迁移、模型、浏览器及故障演练尚未执行。**

## 1. 本轮实际完成

- 修订主方案和实施计划，改为直接集成 Meridian 服务；删除独立日志评测建设路线。
- 新增外部目标/runner/scorer/模型阶段/标注回流/知识投影接口适配规格，以及真实数据快照、清洗对账、独立金标、多模型矩阵、人工更正与发布回归方案。
- 补充清洗集成与 checkpoint 协议；形成14个工作包和45项带输入、步骤、期望、证据要求的验收场景。
- 只读核对15项源码约束，记录文件 SHA-256、实际行号及最小引用，见[源码核查数据](../validation/v13-source-audit.json)。

本轮没有修改 Meridian 源码、模型配置或现有运行部署，没有连接/导出业务数据，没有执行付费模型调用或外部消息发送。保留仓库已有未提交修改。

## 2. 源码证据与对应适配

证据根为平台当前工作树和本机 D:/meridian-cloudai。Meridian 部署说明记录上游919d735f1c04dae970caacb2061f0378227b60e1；当前文件hash才对应本轮实际读取。源码核查只确认实现约束，不确认运行健康或新增功能通过。源码hash对应当时调研工作树，不是本次GitHub提交的构建指纹。

| ID | 源码位置（相对对应根目录） | 本轮确认的约束 |
| --- | --- | --- |
| S01 | meridian: `backend/src/main/java/com/cloudai/service/EvalService.java:404` | 原生重放使用Meridian自身运行链，外部目标需要独立RunnerAdapter |
| S02 | meridian: `backend/src/main/resources/db/schema.sql:558` | 原生结果要求session_id非空，需要显式迁移而非只增加HTTP入口 |
| S03 | meridian: `backend/src/main/java/com/cloudai/web/EvalController.java:133` | 原生统计按session_id去重，外部目标必须改用item身份 |
| S04 | meridian: `backend/src/main/java/com/cloudai/service/EvalService.java:303` | 原生重评覆盖旧结果，外部目标须追加attempt |
| S05 | meridian: `backend/src/main/java/com/cloudai/service/EvalService.java:107` | 原生恢复将未完成项置失败，外部路径需先查询真实job状态 |
| S06 | meridian: `backend/src/main/java/com/cloudai/web/AnnotationController.java:243` | 失败/取消外部目标需要显式扩展标注资格 |
| S07 | meridian: `backend/src/main/java/com/cloudai/web/AnnotationController.java:232` | 原生标注当前头更新，需要额外修订历史 |
| S08 | meridian: `executor/app/convert.py:7` | Markdown转换预览行数有限，不能代替全量清洗 |
| S09 | meridian: `executor/app/convert.py:41` | Excel读取缓存值，公式/缓存状态需要保真解析 |
| S10 | meridian: `backend/src/main/java/com/cloudai/service/MemoryService.java:145` | 索引异步，需要逐文档indexed/hash/探针就绪回执 |
| S11 | meridian: `executor/app/knowledge.py:190` | 重建先删旧向量，候选发布采用独立版本store |
| S12 | meridian: `backend/src/main/java/com/cloudai/web/MemoryController.java:274` | 现有搜索提供库范围，首版用ACL/版本分库并在检索前限制 |
| S13 | platform: `backend/app/agent.py:279` | 现有production受限，真实评测要显式新增受控eval上下文 |
| S14 | platform: `backend/app/agent.py:333` | 现有目录刷新行为需在eval固定模型语义和variant时约束 |
| S15 | platform: `backend/app/model_runtime.py:209` | 模型阶段也有运行范围限制，不能仅改create_run请求绕过 |

## 3. 已执行验证与证据等级

| 检查 | 结果 | 适用范围 |
| --- | --- | --- |
| 15项源码定位/文件hash | SOURCE_VERIFIED，15/15 | 验证方案使用的源码事实；不是功能运行验收 |
| 方案350.00/365.00示例独立Decimal计算 | PASS | 输入5行、去重后4行、选中2行；仅说明样例算术，不是真实业务金标 |
| scripts/run_tests.py | PASS，19组，合计181项 | 当前平台已有后端离线测试；无新增集成实现 |
| node --test tests/*.test.mjs | PASS，52项 | 当前平台已有前端测试；不证明Meridian嵌入交互可用 |
| scripts/check_repository.py | PASS，364文件、220个本地链接、8模块 | 本轮文档链接/JSON/模块及仓库规则 |
| 方案交叉引用与45项验收结构 | PASS，6文档、37个本地链接、2个章节锚点、14工作包、45场景 | 检查文件/章节定位、工作包/场景覆盖、状态真实性；不模拟产品通过 |

后端日志仅保存在被忽略的 scratch/v13-backend-check.txt，原始数据或凭据不进入仓库。文档变更没有增加产品实现测试。前端源码未修改，未为文档重复执行产品构建。

## 4. 新增功能验收状态

[验收矩阵](../validation/v13-meridian-acceptance.json)：45项 NOT_RUN、0项PASS，其中29项明确标为发布关键场景。L1服务/鉴权/迁移、L2新增整链、L3真实数据/实际模型/浏览器、L4故障与运营演练均待对应实现后执行；源码核查和现有测试不能用于将这些状态改成PASS。

T1首次真实验收还需要：获授权真实快照与业务范围、Owner/Steward签收及独立金标、独立集成测试环境、Meridian外部目标/模型阶段适配、至少两个实际模型和judge、可验证隔离与真实交互。缺项在实现验收时显式BLOCKED，不用合成数据或旧日志替代。

## 5. 建设风险已落实到方案的位置

- session_id/agent_id 非空、NULL统计折叠、会话查找与权限：纳入外部目标迁移及查询适配，AC03/AC31。
- 原生覆盖重评、标注更新和重启置失败：追加attempt/修订与恢复对账，AC05–AC09/AC30。
- Markdown行列限制、公式缓存和异步索引：全量保真清洗及新版本store就绪验证，AC12–AC15。
- 真实数据变化、错误清洗与金标共因、隐藏答案泄漏：一致快照、独立原始计算、权限与上下文隔离，AC18–AC22。
- 不同provider及多轮交互：阶段Schema/能力校验、逐项variant、本次评测身份与槽位脚本，AC23–AC27/AC39。
- 规则高风险失败被judge高分掩盖、标注直接入库：规则/评分/人工分离及原职责审核发布，AC28/AC32/AC34/AC36。

## 6. 后续验收回执格式

每次场景执行记录scenario_id、level、run/attempt、真实/合成标识、两侧代码/服务/迁移版本、fixture/context/variant/候选包hash、输入/步骤、实际输出、证据受控引用与hash、PASS/FAIL/BLOCKED/NOT_APPLICABLE、执行人/复核人与时间。组合场景按格式/故障分子项留证，关键子项未跑不能整体PASS。实现完成再更新功能手册和发布说明。
