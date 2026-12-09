# 公网开关启动恢复修复

日期 2026-12-03（Asia/Shanghai）。实际平台服务健康，旧 Cloudflare Quick Tunnel 进程仍运行，连接器 readiness 返回 503，日志持续提示 Unauthorized: Tunnel not found。启动脚本此前仅依据 PID 存在复用隧道，默认未检查公网健康，导致开关显示启动成功而原网址不可访问。

启动脚本增加连接器 readiness 检查，并在多次失败后核对进程身份、关闭本部署失效连接器、重新申请临时网址。API 按当前网址同步 Origin，公网 API health 验证通过后才报告成功。部署目录的公网快捷方式和状态文件同步保存当前地址。健康连接器继续复用已有网址。

在实际部署通过 Windows PowerShell 5.1 验证了失效隧道恢复及再次 Start 复用健康隧道，快捷方式内容与当前网址一致。公网 v1.3.1 静态资源与本地构建哈希一致，管理员登录、Secure Cookie、知识库、问数会话、评测接口及带 CSRF 注销通过。仓库检查和 20 组后端离线测试通过。

Quick Tunnel 地址由服务商临时分配，连接器重建后会变化。本机可使用 https://localhost，公网访问使用部署目录快捷方式或 local/public-domain-url.txt 中的当前地址。
