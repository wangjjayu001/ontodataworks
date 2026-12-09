# 自动评测与智能问数真实模型验收

日期：2026-12-04。平台：https://localhost，工作空间3「电商数仓验证」。参考Meridian部署保持原状，扩展在独立后端及独立MySQL中运行。

## 结果

任务 `cd25b67ccb664451886724f1a0b850fa`，批次 `ec37f6a35f09414daafa09c9eea87c72`。20条实际表字段生成的问句完成问数流程及真实模型评分，20条attempt均为SUCCEEDED，批次success；平均89.0分，及格线75分，通过率90%（18/20）。重启专用后端和平台API后，20条评分可持久回读；CSV导出含表头共21行。

[打开本机评测任务](https://localhost/#autoeval/task_cd25b67ccb664451886724f1a0b850fa)。前端沿用数据平台导航、Ant Design、UiControls与workspace组件，独立「自动评测」和「人工标注与审核」入口。

问数模型和裁判均使用实际 `gpt-6.2-sol`，通过不同调用执行。20条裁判回执合计input 288196 tokens、output 16564 tokens，模型调用耗时合计498675ms。分数来自实际回执，五维权重30/25/15/15/15重新计算，未使用固定裁判响应。

## 样本与独立核验

脚本从实际可访问目录读取表和字段，并查询MIN/MAX日期覆盖、行数后构造20条问句。包含4个月订单去重、会话去重、发货去重、评价分平均，以及2个单日库存快照求和、2个月评价行数。独立SQL金标在模型执行前计算，未传给问数模型或裁判。查询通过原Agent的确认、澄清、口径、预览、门禁、单次授权及执行接口完成。

18条实际查询交付，18/18与独立SQL一致（整体交付率18/20）。平均值比较采用绝对容差1e-9。2条库存问句被SEMANTIC_GOVERNANCE_REQUIRED阻断：既有指标的单位、粒度/快照策略待治理；保留为负面样本，未跳过治理规则、未执行SQL、未将阻断当作0或无数据。20条评分成功不等于20条查询成功。

下表为合成数仓验收摘要，完整问句和逐步运行引用保留在本机受忽略的local回执及平台会话中。

| 案例 | 实际表及统计字段 | 2025年日期 | 查询结果 | 独立SQL核对 | 模型分 |
| --- | --- | --- | --- | --- | --- |
| Q01 | dwd.dwd_fct_orders / order_id | 1月 | 2356 | 一致 | 92.7 |
| Q02 | dwd.dwd_fct_orders / order_id | 2月 | 2128 | 一致 | 94.8 |
| Q03 | dwd.dwd_fct_orders / order_id | 3月 | 2356 | 一致 | 94.1 |
| Q04 | dwd.dwd_fct_orders / order_id | 4月 | 2280 | 一致 | 92.3 |
| Q05 | dwd.dwd_fct_sessions / session_id | 1月 | 5611 | 一致 | 91.8 |
| Q06 | dwd.dwd_fct_sessions / session_id | 2月 | 5068 | 一致 | 89.4 |
| Q07 | dwd.dwd_fct_sessions / session_id | 3月 | 5611 | 一致 | 88.4 |
| Q08 | dwd.dwd_fct_sessions / session_id | 4月 | 5430 | 一致 | 89.0 |
| Q09 | dwd.dwd_fct_shipments / shipment_id | 1月3–31日 | 1869 | 一致 | 94.5 |
| Q10 | dwd.dwd_fct_shipments / shipment_id | 2月 | 1810 | 一致 | 93.2 |
| Q11 | dwd.dwd_fct_shipments / shipment_id | 3月 | 2005 | 一致 | 95.1 |
| Q12 | dwd.dwd_fct_shipments / shipment_id | 4月 | 1932 | 一致 | 92.8 |
| Q13 | dwd.dwd_reviews / review_score | 1月 | 3.0000000000000000 | 一致 | 90.0 |
| Q14 | dwd.dwd_reviews / review_score | 2月 | 3.1375108790252393 | 一致 | 95.5 |
| Q15 | dwd.dwd_reviews / review_score | 3月 | 3.1268057784911717 | 一致 | 93.9 |
| Q16 | dwd.dwd_reviews / review_score | 4月 | 3.1079967023907667 | 一致 | 94.0 |
| Q17 | dwd.dwd_fct_inventory_daily / on_hand_qty | 1月1日 | 治理阻断，未执行 | 不计准确率分母 | 54.4 |
| Q18 | dwd.dwd_fct_inventory_daily / on_hand_qty | 1月2日 | 治理阻断，未执行 | 不计准确率分母 | 51.0 |
| Q19 | dwd.dwd_reviews / COUNT_ROWS | 1月 | 598 | 一致 | 96.5 |
| Q20 | dwd.dwd_reviews / COUNT_ROWS | 2月 | 1149 | 一致 | 95.8 |

时间字段分别为purchased_at、started_at、shipped_at、reviewed_at、snapshot_date。问句明确实际表/字段、日期、聚合、不分组和无其他筛选；日期采用源系统存储时间。

## 功能与控制验收

已部署任务创建/编辑/归档、修订冲突、日志/重放模式、裁判及重放模型选择、候选过滤/分页预览、rubric/及格线、手动/定时/实时、启停、批次进度/停止、统计、分数范围/状态/批次/标注筛选、CSV、完整五维评分/严重度/建议/改写、耗时/token、原/重放证据、人工打标和保存并下一条。

专用后端的隔离控制scope通过13项真实接口检查：创建幂等、候选、状态过滤、修订更新/冲突、Cron预览、停止取消、显式重试、失败可见、实时忽略启用前来源、实时触发及失败版本去重、暂停、页面关闭时定时触发。此控制夹具故意缺少评分材料分类，executor在模型调用前拒绝，用于验证失败/控制状态；它与20条真实模型质量评分分开。夹具任务已归档。

独立数据重放验收：任务 `7af03dbc1a0a4898bdd354fe5747d0e6` 创建新运行 `run_e8bfdedb1b494be5aebf18bb46839cfd`，最初needs_interaction；经新的确认/授权后DELIVERED，返回2356与独立SQL一致。后台自动接续真实裁判，attempt SUCCEEDED，92.0分。没有复用旧查询授权。

人工标注API在pilot任务保存一条显式标记为“接口联调测试、不代表真实用户已完成业务审核”的undetermined记录，绑定原会话真实模型attempt，可回读并计入pilot覆盖统计。主20条任务人工标注仍为0，等待真实用户审核。

浏览器实际观察20条/89分/90%统计、结果行、五维评分、问题与建议、耗时/token、原会话证据和人工复核表单；表单包含保存并下一条。另检查日志/重放、模型、Cron及390px视窗布局，DOM无横向溢出。UI验收通过临时仅GET的本机代理访问真实构建及API，未验证浏览器登录/表单POST；写操作另经真实认证API验收。代理已停止。

## 修复与检查

- 保留目录模型上下文的namespace/physical_name/physical_locator，避免逻辑表名与实际物理表映射丢失。
- 筛选完整性检查使用原始用户输入和澄清答案，排除系统澄清提问污染；精确识别“不分组/无其他筛选”等形状说明，继续保留真实状态/类目/排除约束。时间覆盖规则未放宽。
- 裁判证据补齐确认口径、参数化执行事实、结果表/列标签/数据覆盖，明确界面实际交付格式；早期证据不足的pilot和批次仍保留。
- 修复任务修订并发、实时失败版本重复触发、暂停后触发检查、重放待交互后的接续评分、评分重试及批次状态。
- 21组后端离线测试通过；60项前端Node测试通过；Vite构建、Meridian Maven构建通过。Vite仍提示vendor chunk较大，Pydantic仍有from别名schema警告，范围别名与顺序校验已有通过的实际单测。

## 运行范围与后续

当前使用已有本地合成电商数仓的真实物理表和模型，数据范围为local_validation。judge评分衡量已提供证据支持程度，不能替代业务批准；独立SQL核验仅覆盖本轮18个可执行样本。实际SQL的非空策略与用户“无额外筛选”字面要求存在解释差异，judge已记录；结果核对一致。

数据重放仍需新的交互/授权，当前无无人值守的通用交互脚本。任务按actor隔离；历史服务端分页、多人裁决、完整生产政策、任意API/文件格式持续清洗、确认内容自动进入待审核知识队列和正式知识回流仍见[待办](../TODO.md)。

专用服务启动、迁移、停止、持久卷和密钥维护见[部署说明](../deployment/automatic-evaluation.md)。原始JSON、凭据、数据库、模型回执及临时UI代理均位于受忽略的local目录，未纳入可发布文件。
