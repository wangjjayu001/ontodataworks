# 本地 HTTPS 与模型随服务启动

现有入口为 loopback HTTP，Docker restart policy 无法恢复 Windows Codex bridge。本次保留 Compose 项目、镜像和数据卷，在 Nginx 终止本地 TLS，使用仅含 localhost/127.0.0.1/::1 的本机证书；HTTP 19090 跳转 HTTPS 443。API 使用 Secure cookie，并仅接受两个 HTTPS Origin。

证书在忽略的 local/tls 生成，根证书只安装到当前用户信任库；私钥不进入 Git。现有根证书保留，叶证书到期前自动续签。模型继续使用宿主 Windows CLI，不能把开发者登录迁入容器。

当前用户计划任务在登录时和每分钟执行自动 Start。管理命令以跨进程 mutex 串行化；自动模式先验证五个容器和认证模型 health，健康时无操作。Stop 写入持久暂停标记，手动 Start/Restart 清除，避免定时任务反复拉起用户停止的服务。任务使用当前用户交互身份，不保存密码，不在未登录时声称可用。

验收覆盖证书链/SAN、HTTP 跳转、HTTPS 登录与 Secure cookie/CSRF、两个容器的模型目录、模型实际调用、模型进程停止后自动恢复、计划任务与停止暂停行为。修改部署文件前保留本机备份，数据库卷和无关 Compose 项目不变。
