# 自动评测运行与维护

独立「自动评测」使用平台身份、工作空间、Ant Design页面和问数会话；Meridian扩展保存任务/批次/评分/标注。平台PostgreSQL只新增 `wb_evaluation_binding` 同步绑定，不另建任务主库。

## 当前本机启动

本机专用服务为 `onto-auto-mysql` 和 `onto-auto-meridian`，不操作原 `meridian-cloudai-*` 容器或卷。MySQL数据卷 `onto-auto-mysql-data` 持久化所有任务和评分。专用后端只监听本机38580端口，内部网络别名 `ontodataworks-evaluation`；浏览器通过平台BFF访问。

在源码仓库执行：

```powershell
.venv\Scripts\python.exe scripts\manage_automatic_evaluation.py start
.venv\Scripts\python.exe scripts\manage_automatic_evaluation.py status
```

`start`复用现有专用容器，并启动隐藏的真实模型executor（127.0.0.1:19292）。随后按平台既有启动方式启动 `api`、`worker`、`evaluation-worker` 和 `web`。未增加系统计划任务；电脑重启后需要再次执行。完成在途批次后可用同一脚本的 `stop` 停止专用服务，保留数据卷和参考部署。

本地受忽略的 `local/automatic-evaluation/secrets.json` 保存独立internal/integration令牌和数据库密码，`meridian.env`、`mysql.env` 是容器配置；这些文件不进入Git。真实模型进程读取 `local/windows-runtime.json` 的Codex路径，使用已配置的本机模型身份，`PYTHONPATH`由启动脚本设置。不输出或在命令行传入密钥。

`judge.pid` 用于安全停止该脚本创建的进程；脚本核对PID对应的完整executor路径后才停止。`judge.stdout.log`、`judge.stderr.log`用于诊断，`receipts/judge-*.json`保存实际模型、传输、thread/turn、token、耗时和评分回执。不要提交原始回执。

## 新环境安装

1. 使用[Meridian集成包](../../integrations/meridian/README.md)说明的基线和外部适配补丁，在独立源码副本准备后端；`scripts/prepare_meridian_auto.py --source <适配源码> --target <新的构建目录>`安装任务扩展与增量schema。新构建目录必须尚不存在，参考源码不被修改。使用JDK17/Maven构建 `backend/pom.xml`。
2. 为此后端准备独立MySQL8数据库和持久卷、独立随机令牌和 `CLOUDAI_SECRET`。按 `.env.example` 与集成包配置 `CLOUDAI_ONTODATAWORKS_SPACE`、internal/integration令牌、数据库及executor。需要Codex适配器时 `CLOUDAI_EXECUTOR_URL` 指向容器可达的宿主机19292端口；也可使用Meridian原有模型provider/executor。
3. 在专用空间配置实际judge provider/model；当前验收为 `codex/gpt-6.2-sol`。任务选择的模型必须由Meridian解析成功，不能填写一个不可调用的显示名称。密文数据库备份需要同时保管原 `CLOUDAI_SECRET`。
4. 平台配置 `MERIDIAN_INTEGRATION_URL`（Meridian后端origin，例如本机的 `http://ontodataworks-evaluation:8580`，不附加API路径）、`MERIDIAN_INTERNAL_TOKEN`、`MERIDIAN_INTEGRATION_TOKEN`。执行 `python -m app.migrate_evaluation` 增量建表，构建并启动API及evaluation-worker。只操作本平台部署。
5. 打开平台的「自动评测」，检查裁判选项、候选预览，创建未启用的手动任务先验收。定时/实时仅在用户启用后运行；同步清单超过90秒没有更新时停止新评分。

## 更新、恢复与定位

- 先保留数据库备份、密钥及旧JAR，在批次完成或明确停止后替换专用后端。启动时执行幂等 `CREATE TABLE IF NOT EXISTS`，不清库。已完成评分可回读；原生Meridian轮询时将持续RUNNING超过15分钟的attempt标为INTERRUPTED，再显式重评。未过期的在途attempt可能需等租约到期；本轮重启在批次完成后执行。
- 平台同步循环每15秒更新当前身份有权读取的终态会话；Meridian每5秒检查触发器及队列。候选最多500条，任务详情最多1000项、100批次，页面在已返回范围分页；当前不是无限历史检索。
- 日志评测使用冻结问题、澄清、计算口径、参数化执行事实、结果表/列标签/校验、引用与版本。问数界面交付结构化结果表，没有额外生成自然语言答案；judge按实际交付格式评价。无独立金标时业务正确性仍为UNKNOWN。
- 数据重放创建独立运行并保留新澄清/口径确认/授权门禁。需要人工操作时显示「待交互」，打开对应重放会话完成；后台随后读取真实终态接续评分。不能复用旧授权自动执行生产查询。知识重放可直接完成。评分重试沿用该attempt固定证据，不重新查询。
- 20条验收脚本为 `scripts/validate_automatic_evaluation_live.py`：从实际可访问目录字段与日期覆盖构造问句，独立SQL生成金标，真实问数会话执行后评分。金标不提供给被测模型或judge；独立比较容差1e-9。脚本默认本机电商合成数仓工作空间3，不代表生产业务数据验收。

临时浏览器验收代理只用于读取本机已构建UI，验收结束即停止，不属于产品部署或登录方式。

## 平台API契约

下表相对 `/api/workspaces/{wid}/evaluation/automatic`。所有请求沿用平台cookie、CSRF和工作空间权限；任务按workspace+actor分域。创建/执行命令要求 `Idempotency-Key`，编辑使用任务 `revision` 进行CAS。

| 方法/路径 | 输入或返回 |
| --- | --- |
| `GET /options` | 实际可用裁判模型、默认模型、task_api能力 |
| `POST /candidates` | Filters；返回records/total；按权限同步后预览，无任务执行副作用 |
| `POST /sync` | 同步当前有权访问的终态原始会话；排除评测重放，防止实时递归 |
| `GET /tasks`、`GET /tasks/{id}` | 列表与详情；详情包含runs/results及统计；结果再次核对当前来源权限 |
| `POST /tasks`、`PUT /tasks/{id}` | TaskInput；创建返回201，编辑需要当前revision，冲突409 |
| `POST /tasks/{id}/run` | 创建冻结任务修订的批次；无候选返回skipped/total=0 |
| `POST /tasks/{id}/enabled`、`/archive` | enabled布尔值；归档停止后续触发，保留已有结果 |
| `POST /runs/{id}/stop` | 取消未完成项，保留已完成项 |
| `POST /items/{id}/rerun` | 固定证据追加评分attempt；待重放交互项409，完成会话后由worker接续 |
| `POST /cron-preview` | 五段cron和IANA timezone；返回next_fire_at |
| `GET /tasks/{id}/export` | 经过来源权限检查的UTF-8 BOM CSV，转义公式前缀 |

TaskInput包含name/description/judge_model/mode、replay_model_selection、filters、criteria、pass_score(0–100)、max_cases(1–100)、skip_evaluated、trigger(manual/schedule/realtime)、cron/timezone/enabled；未知字段拒绝。Filters包含keyword/source_ids/statuses/interaction_modes、time_mode(all/range/recent)、recent_hours及from/to；指定范围需带时区且from早于to，all/recent不误用旧范围值。

原会话人工标注继续使用 `/api/workspaces/{wid}/evaluation/sources/{source_run_id}/annotations`，绑定实际attempt和原/重放运行。模型分、人工分与独立SQL核验保持不同字段与含义。
