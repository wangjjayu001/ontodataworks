
# Meridian 适配

2026-12-04新增[automatic-evaluation任务扩展](automatic-evaluation/PlatformEvaluationService.java)，配合 `scripts/prepare_meridian_auto.py` 在独立构建目录安装。它复用下述外部case/attempt/annotation及原生judge，扩展任务修订、候选、批次、手动/定时/实时、停止/重评与统计。平台只通过BFF访问，专用空间与参考部署隔离。配置和维护见[自动评测运行说明](../../docs/deployment/automatic-evaluation.md)。以下为外部案例基础协议。

适配基线为 CloudAI 上游快照 919d735f1c04dae970caacb2061f0378227b60e1。在独立开发副本应用 [ontodataworks-v13.patch](ontodataworks-v13.patch)。补丁扩展 Meridian 后端，新增独立的外部案例、评测批次和标注修订表，使用原有裁判模型解析、提示模板和执行器调用。

在 Meridian 源码根目录检查并应用补丁，然后构建后端。

    git apply --check /path/to/ontodataworks-v13.patch
    git apply /path/to/ontodataworks-v13.patch
    mvn -f backend/pom.xml package

Meridian 后端需要配置 CLOUDAI_ONTODATAWORKS_TOKEN 和 CLOUDAI_ONTODATAWORKS_SPACE。前者使用独立随机令牌，后者填专用评测空间 ID。在空间内配置默认裁判模型。已有内部接口令牌仍由 CLOUDAI_INTERNAL_TOKEN 提供。新表使用后端启动时的 MySQL 初始化脚本增量创建。

平台 API 配置 MERIDIAN_INTEGRATION_URL、MERIDIAN_INTERNAL_TOKEN、MERIDIAN_INTEGRATION_TOKEN。URL 填平台服务端能访问的 Meridian 内部地址，两个令牌分别对应 Meridian 的内部和集成令牌。在 Compose 部署中使用受控的内部网络。浏览器请求只访问平台 API。

当前适配使用问数会话作为外部案例的来源，同一问题可创建多个新运行。平台对业务结果执行独立断言，Meridian 裁判接收模型标识、终态和查询过程结构。案例在 MySQL 中仅保留运行引用和操作者 ID。显式录入的人工标注由 Meridian 存储。详细操作和范围见[功能手册](../../docs/features/v13-knowledge-evaluation.md)。
