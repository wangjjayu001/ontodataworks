# 自有域名与 Cloudflare Tunnel

本指南仅适用于需要固定自有域名的情况。若接受每次启动随机变化的免费网址，请用[Cloudflare Quick Tunnel](local-https-autostart.md#公网访问)，无需域名、Cloudflare 账号或 Tunnel token。

## 准备域名与账号

已有域名时可直接使用子域，例如 app.你的域名；没有域名时可在 [Cloudflare 域名注册](https://domains.cloudflare.com/) 或其他注册商搜索 ontodataworks.com。公开 RDAP 查询的未注册结果不是购买承诺。购买在用户自己的账号中完成；检查首年与续费价。其他注册商的域名需添加到 Cloudflare，并按面板指示修改 nameserver，直到站点状态 Active。

## 创建隧道

在 [Cloudflare One](https://one.dash.cloudflare.com/) 的网络/连接器区域创建 Cloudflared Tunnel，例如 ontodataworks-local。界面名称可能变化。保存安装命令中的 Tunnel token 到本机 local/cloudflare-tunnel.token，文件只包含 token，不能包含整条命令。不要把 token、账号密码或安装命令贴到聊天。

为隧道添加 Published application route / Public hostname：hostname 设成已持有的根域或 app 子域，Service 选 HTTPS，URL 填 127.0.0.1:443。Origin 配置中 Origin Server Name 设 localhost，CA Pool 填运行连接器电脑上 local/tls/root-ca.crt 的绝对路径。保持 TLS 校验开启。确认 Cloudflare 创建了该 hostname 对应的 Tunnel DNS 记录；不要给同名地址保留冲突的 A/AAAA 记录。仅配置这个应用入口，不代理本机模型桥接或数据库端口。

当前实际部署的 CA 路径为：

```text
D:\BaiduNetdiskDownload\qData开源版\independent-platform\local\tls\root-ca.crt
```

本机二进制来自 [Cloudflare 官方发布](https://github.com/cloudflare/cloudflared/releases)，存入 local/bin/cloudflared.exe。2026-11-25 准备版本为 2026.11.2；SHA256 为 555B46C85582461D189CAC30D14AD05480D612613801BE9F110B8CE08C5B2113。此 hash 是下载文件的本机记录，未独立验证发布方校验和。

## 激活与验收

已创建域名路由且 token 已保存在本机后，在实际部署根目录运行，用自己的 hostname 替换示例：

```powershell
.\scripts\Configure-CloudflareDomain.ps1 -Hostname 'app.你的域名.com' -TokenFile '.\local\cloudflare-tunnel.token'
```

使用 ASCII 域名；国际化域名使用注册商提供的 punycode。脚本会备份已有本机配置，切换 PUBLIC_ORIGIN，停止旧隧道，更新 API 容器并启动 Cloudflare 连接器，检查 loopback readiness 与公网 API health。既有计划任务从本机 provider 配置读取 Cloudflare 模式；Stop 关闭连接器，Start 恢复。

进一步运行认证验收：

```powershell
.\.venv\Scripts\python.exe scripts/validate_public_domain_live.py --base 'https://app.你的域名.com'
```

不要仅根据连接器进程存在或 Tunnel 面板显示 Healthy 就报告网站可用。还需核对浏览器全中文首页、正确 TLS 证书、工作台登录、CSRF、模型目录与启停后恢复。

账号、域名、token 尚未提供时只准备脚本，不创建 DNS、激活入口或声称已开通。Cloudflare 模式无需 Localtunnel 及其 Node 依赖；旧临时域名在切换时会关闭。
