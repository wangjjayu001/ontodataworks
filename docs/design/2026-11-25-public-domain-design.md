# OntoDataWorks 免费公网子域

使用 Localtunnel 请求 ontodataworks.loca.lt，把公网 HTTPS 转发到当前 Docker 部署的本机 HTTPS 443。客户端验证本机证书链；不开放数据库、模型桥接或宿主监听地址。该子域由服务商按会话分配，不能宣称已购买、注册或永久预留。

依赖固定在 scripts/public-tunnel/package.json 和 pnpm-lock.yaml。公网 Origin 精确加入白名单，保留 Secure Cookie、CSRF、用户和空间授权。隧道通过既有登录后计划任务恢复，用户 Stop 关闭并暂停恢复，Start 恢复。本地模式无需默认向公网公开：以本机 local/public-domain.enabled 为显式启用标记。

实测区分应用 HTTP 200 与浏览器首次访问的上游 HTTP 511 提示。说明访客如何按服务商提示取得并输入 tunnel password，不能把绕过提示的自动化健康检查称为无提示浏览器体验。
