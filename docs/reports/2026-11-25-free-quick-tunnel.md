# 免费临时公网入口验收

当前公网入口由 Cloudflare Quick Tunnel 提供，网址每次启动随机变化；使用官方 `cloudflared` Windows 二进制连接到本机 HTTPS 443。客户端校验本地根证书，不关闭源站 TLS 校验。数据库、API、模型桥接端口没有新增公网监听。

最终实测网址：<https://off-bone-story-painted.trycloudflare.com>。计划任务 `OntoDataWorks-LocalRuntime` 触发后，隧道停止成功恢复到新随机网址；服务端按该 URL 更新 `PUBLIC_ORIGIN`，仅重建 API。首页中文 HTML、HTTPS health、管理员登录、安全 Cookie、模型目录、CSRF 拒绝与注销均通过，API schema 维持版本 5，模型目录保持 11 项。原 PostgreSQL 持久卷未删除。

临时 Cloudflare URL 在隧道重新启动后改变。每次启动打印新 URL，并写入 local/public-domain-url.txt；需再次分享该文件中的网址。电脑休眠或离线期间无法访问。

验证：17 组后端离线测试、41 项前端测试、repository check、Compose 校验、PowerShell parser、本地 HTTPS 和 Quick Tunnel 公网认证验收。隧道断线恢复后公网认证验收仍通过。
