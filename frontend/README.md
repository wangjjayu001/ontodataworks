# 前端开发

React 18 / Vite，Node 22 LTS / pnpm 10.11.0。根目录运行：

```powershell
pnpm --dir frontend install --frozen-lockfile --config.node-linker=hoisted
pnpm --dir frontend test
pnpm --dir frontend build
pnpm --dir frontend dev
```

开发代理把 `/api` 转发到本机 19090；静态部署构建产物由 Nginx 挂载。默认入口为 `src/workspace/main.jsx`，由 `App.jsx` 恢复会话并按路由加载页面。`Shell.jsx` 提供工作空间切换、深浅主题、移动导航和 Ctrl+K 搜索。直接访问 `/#agent` 可打开智能问数。用户菜单可在同一站点打开 `/classic.html`，经典版以 `src/main.jsx` 启动。两套入口共用同源 API、问数请求契约和语义模型。详见[模块表](../docs/maintenance/modules.md)。

生产 Nginx 对静态文本启用 gzip；带构建指纹的 `/assets/` 缓存一年，HTML 继续重新验证。不要把全部第三方依赖重新合并为单一 vendor，否则登录入口又会被迫下载完整业务依赖。构建生成 `.vite/manifest.json` 供资源分析使用。[性能设计](../docs/design/2026-12-07-performance-design.md)说明验证口径和边界。

UI 不持有平台或数仓密钥；模型目录为后端实时获取，文件中的历史目录不是运行时能力证明。

界面采用 Ant Design 5.29.3，默认工作台使用中文语言包和 `src/workspace/theme.js`。经典版中文语言包与主题由 `UiProvider` 配置。基础交互统一通过 `UiControls.jsx`、`WorkspaceUi.jsx` 维护，页面样式只负责布局；不要覆盖 Ant 内部输入框、按钮或选择器的结构样式。选择器保留原业务事件中的字符串值和多选 `selectedOptions`，长文本使用两行选项与完整悬停提示，必填状态仍参与表单校验。

开发服务器中的 `/tests/fixtures/ui-controls.html` 可检查必填、多选、零值与禁用行为。验收界面不进入生产构建。
