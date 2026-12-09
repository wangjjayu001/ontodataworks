# 自有域名接入 Cloudflare Tunnel

准备远程管理的 Cloudflare Tunnel 固定域名方案后，用户改选免费 Quick Tunnel。Quick Tunnel 路由随机 trycloudflare.com HTTPS URL 到 https://127.0.0.1:443，使用本机根证书验证源站；不需要账号或自有域名。

本机 local/public-domain.json 保存 provider=cloudflare-quick 和本次随机 URL；不持久化 Tunnel token。现有管理入口和计划任务按 provider 调度并联动启停，本机 metrics 端口 20243 提供连接器 readiness。新 URL 分配后 API 容器的允许来源随之更新。

ALLOWED_ORIGINS 由 Compose 中 PUBLIC_ORIGIN 参数指定，默认保留现有会话子域。切换脚本备份本机配置，再应用精确自有域名 Origin、关闭旧隧道并启动新连接器。没有 token 或域名时只能完成脚本和本地检查，不能宣称 DNS、证书或公网已成功。
