# 按需启停

用户要求减少资源占用，改为手动启动、用完可关闭。移除当前部署的登录/分钟检查任务；Compose 五个容器 restart 设为 no，避免 Docker 启动时自动恢复。Start/Restart 不重新安装计划任务。Stop 先关闭该部署的公网隧道、模型桥接，再停止容器，保留持久卷。

关闭额外 Quick Tunnel 诊断进程时仅匹配该部署 cloudflared 绝对路径和本机 443 origin。其他 Compose 项目不改变；Docker Desktop 仍可能因其他项目而占用资源，不能宣称其占用归零。
