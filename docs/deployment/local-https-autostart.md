# 本地 HTTPS 与登录后自动运行

默认入口为 `https://localhost` 和 `https://127.0.0.1`，仅监听本机 IPv4。原 `http://127.0.0.1:19090` 以 308 跳转到 HTTPS，并保留路径和查询参数。证书 SAN 含 localhost、127.0.0.1、::1，但默认不发布 IPv6 或局域网端口。

## 公网访问

免费 Cloudflare Quick Tunnel 无需域名或 Cloudflare 账号，每次启动随机分配临时 `trycloudflare.com` 网址。它会直接提供 HTTPS 页面；电脑关机、休眠、断网时不可访问，隧道重启后网址会改变。

该应用包含管理员功能。公网 URL 可被互联网访问，工作区数据仍受既有登录、Secure Cookie、CSRF 和 Origin 校验保护；请勿复用弱密码。不要把公网 URL 当成已经完成生产隔离或正式生产部署。

首次启用临时公网入口：

```powershell
New-Item -ItemType File -Path local/public-domain.enabled -Force
.\Manage-Workbench.ps1 -Action Start
Get-Content local/public-domain-url.txt
```

Cloudflare Quick Tunnel 程序位于 `local/bin/cloudflared.exe`。隧道 PID、临时网址、启用标记和日志保存在 Git 忽略的 local 目录。Start 和登录后计划任务维护隧道，并在每次新网址分配后更新 API 允许来源。Stop 同时关闭公网隧道并暂停自动恢复，再次 Start 获取新网址。移除启用标记并执行 Stop-PublicDomain.ps1 可仅关闭公网访问。

Start 会同时检查连接器和公网 API。公网失效而本机 API 正常时会重新创建隧道。Cloudflare 返回 429 时会等待后重试两次。启动成功前还会核对公网 API health，成功后将当前网址同步到部署目录的公网快捷方式。浏览器中收藏的旧网址需替换为 `local/public-domain-url.txt` 中的最新地址。恢复与登录验收见[修复记录](../reports/2026-12-03-public-tunnel-recovery.md)。

## 证书

首次 Start/Restart 调用 `scripts/Initialize-LocalHttps.ps1`，需要含 cryptography 的 Python 3.12+。可先运行：

```powershell
.\scripts\Initialize-LocalHttps.ps1 -PythonPath "$PWD\.venv\Scripts\python.exe"
```

本机 CA 和私钥存放在 Git 忽略的 `local/tls`；Nginx 仅挂载其中 `server` 子目录内的叶证书/私钥，不能读取 CA 私钥。根证书安装到 CurrentUser Root，其他 Windows 用户和设备不会自动信任。浏览器若已打开，可能需要重启浏览器。证书只用于本机，不能作为公网域名证书。

Start 会在叶证书剩余 30 天时续签，随后 `nginx -s reload` 才能使已运行 Nginx 采用新证书；自动模式也每天执行一次这一维护。正常 Restart 会重新启动 Nginx。CA 到期或证书/密钥不匹配时明确失败，不会悄悄替换信任根。不要上传 local、证书私钥或 runtime 配置。

## 自动启动和恢复

在完整模型模式启动、Verify 通过后安装当前用户计划任务：

```powershell
.\scripts\Install-WorkbenchAutostart.ps1
```

自定义 Docker 安装目录可传 `-DockerPath` / `-DesktopPath`；CLI 可传 `-CodexPath`，Python 可传 `-PythonPath`。安装时校验 Python 3.12+ 并将解释器路径记录到忽略的 `local/windows-runtime.json` 与 `local/codex-bridge-python.txt`，防止计划任务缺少终端 PATH。模型凭据仍由当前用户的既有 Codex/CC Switch 配置提供。

任务 `OntoDataWorks-LocalRuntime` 在当前用户登录和每分钟运行。任务动作使用 Python 的 `pythonw.exe`，通过 CREATE_NO_WINDOW 启动管理进程，不弹出命令窗口。健康时不重启；Docker 不可用时启动 Docker Desktop，并按数据库→API→Web 的健康依赖恢复容器。日志位于 `local/autostart.log`，失败检查只记录阶段和异常类型，不记录凭据。

这是 Windows 登录后自动启动；依赖当前用户 CLI 登录和 Docker Desktop，不承诺未登录时运行。Windows 已关机或休眠期间服务不可访问。Docker/CLI 更新后若原可执行路径失效，重新运行安装命令更新路径。

```powershell
Get-ScheduledTask -TaskName OntoDataWorks-LocalRuntime
Get-ScheduledTaskInfo -TaskName OntoDataWorks-LocalRuntime
.\Manage-Workbench.ps1 -Action Verify
.\Manage-Workbench.ps1 -Action Stop
.\Manage-Workbench.ps1 -Action Start
.\scripts\Install-WorkbenchAutostart.ps1 -Remove
```

Stop 会写 `local/autostart.paused`，自动任务尊重暂停；手动 Start/Restart 恢复自动运行。请通过管理入口停止服务，单独 `docker stop` 会被自动恢复。移除任务保留运行中的服务、数据卷与证书；若要清理信任根，在当前用户证书管理器中核对本项目 `local/tls/root-ca.crt` 的指纹后删除对应根证书。

登录 Cookie 使用 Secure/HttpOnly/SameSite Strict，写请求仅接受本机两个 HTTPS Origin 和已配置的公网 Origin。HTTP 跳转不能替代为脚本配置正确的 HTTPS URL；旧脚本的 POST 请改用 HTTPS，避免携带旧 Origin。

客户端发现服务商分配了随机子域时会立即关闭并每 15 秒重试请求名称。`local/public-domain-state.json` 记录 connecting/retrying/connected；connected 表示名称已分配，公网 API health 返回 ok 才表示端到端可达。
