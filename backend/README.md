# 后端开发

FastAPI / SQLAlchemy / PostgreSQL，应用 1.2.0、Schema 6。API、Agent worker、pipeline worker 复用 app 目录，通过 compose.yml 独立启动。

模块定位见[模块表](../docs/maintenance/modules.md)，权威与引用见[架构](../docs/architecture/README.md)。首次数据库初始化使用 `python -m app.bootstrap`（在已配置环境的 api 容器中），不在正常请求里隐式执行升级。

依赖为 requirements.txt，开发测试依赖见根 requirements-dev.txt。根目录运行 `python scripts/run_tests.py`，在线专项验收另见[测试说明](../docs/maintenance/testing.md)。

认证契约：密码连续错误五次后锁定三十分钟，前五次返回 401，锁定期返回 429 与 `Retry-After`；成功或到期重置计数。访客通过 `POST /api/auth/guest` 获取一小时安全会话，只能编辑独立电商工作空间；智能问数输入、模型/外部服务调用、创建空间和跨空间访问被服务端拒绝。SQL 查询限定为私有副本上的只读事务；常规数据任务在副本内运行。权限范围和手动启停见[访客部署](../docs/deployment/guest-demo.md)。

数据地图只读表/字段血缘接口见[功能与 API 契约](../docs/features/data-map-lineage.md)。

自动评测BFF位于 `evaluation_tasks.py`，后台同步/重放协调为 `python -m app.evaluation_worker`。既有数据库执行 `python -m app.migrate_evaluation` 显式增量迁移；bootstrap已包含该步骤。任务、批次、评分和标注以专用Meridian为权威，平台只持有同步绑定。接口入口为 `/api/workspaces/{wid}/evaluation/automatic`，安装与状态语义见[运行说明](../docs/deployment/automatic-evaluation.md)。
