# 自动检查命令窗口修复

每分钟计划任务原来直接启动控制台 PowerShell，隐藏参数仍可能出现窗口闪现。后台环境容器完整 JSON 解码抛出 ArgumentException，使正常环境反复进入完整 Start；完整 JSON 包含中文宿主路径。普通前台诊断不能复现该错误，已通过后台实际任务日志定位。

以 pythonw.exe 作为任务入口，通过 CREATE_NO_WINDOW 和隐藏 STARTUPINFO 启动管理进程。健康检查只读取 ASCII Service/State/Health 三字段，避免后台 JSON 路径解码。失败日志仅记录阶段和异常类型。保留登录及一分钟恢复、手动停止暂停、公网与模型进程。验收确认自动检查不再进入完整 Compose up、不改变容器/模型/公网连接器 PID，计划任务退出码为零。
