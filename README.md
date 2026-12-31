# OntoDataWorks · 本体数语

> **大家都在疯传的 Palantir 本体论，网上有各种各样解释本体业务的概念；我这边直接把本体落成了实践。**  
> 把 DataWorks 能力体系的数据平台，和「本体论」语义取数 Agent 做在一起：先定好业务口径与数据血缘，再让 AI 先确认、再查数、全程可溯源——**专治大模型问数“一本正经胡说八道”。**

![React 18](https://img.shields.io/badge/Frontend-React%2018-61DAFB?logo=react&logoColor=white)
![FastAPI](https://img.shields.io/badge/Backend-FastAPI-009688?logo=fastapi&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/Database-PostgreSQL-336791?logo=postgresql&logoColor=white)
![Workbench](https://img.shields.io/badge/UI-Next%20Workbench-0F1729)
![Release](https://img.shields.io/badge/Source-v1.4%2B-2563EB)

[30 秒在线体验](#30-秒在线体验免注册免账号) · [解决什么痛点](#说人话这项目到底解决什么痛点) · [本体论怎么干活](#大白话看懂这里的本体论ontology怎么干活) · [核心功能](#核心功能一览对应新版工作台-4-大分区) · [本地部署](#本地源码部署与开发验证) · [文档导航](#文档导航) · [English](README.en.md)

---

## 30 秒在线体验（免注册、免账号）

不想搭环境？直接点开下面任意入口，**免账号、零配置**即可上手试玩：

| 入口 | 地址 | 适用场景 |
| --- | --- | --- |
| **推荐通用入口（IPv4）** | [https://18.163.6.10:8443/](https://18.163.6.10:8443/) | 手机流量、家庭/公司宽带通用 |
| **IPv6 直达智能问数** | <https://[2406:da1e:134:1200:75a8:5fdb:7299:7c0a]:8443/?workspace=2#agent> | IPv6 网络直达 `#agent` 问数界面 |

> 若当前网络不支持 IPv6，请直接使用上方 IPv4 通用入口。

### 3 步零门槛上手

1. **免账号一键进入**：打开体验地址后，无需注册，直接点击登录页的 **「免账号访客体验」**。
2. **进入独立沙箱空间**：系统会自动带你进入隔离的 **「电商数据验证 · 访客独立空间」**——内置合成电商数仓（`9` 张分层表、`44` 个中文释义字段、`8` 个逻辑模型、`5` 个核心指标、`13` 条血缘记录），**无任何真实客户隐私**。访客会话 1 小时自动过期并隔离，放心试玩。
3. **推荐直接体验这 4 个亮点页面**：
   - **智能问数（`#agent`）**：直接点页面预设指标卡片（**净实付金额**、**下单量**、**实付金额**、**实付订单量**）或输入自然语言问题，感受「拆解意图 → 澄清确认 → 对齐口径 → 预览只读 SQL → 单次授权执行 → 证据溯源」全过程。
   - **语义资产（`#semantic`）**：直观看到指标、实体和物理映射如何做版本化管理，并与底层物理表强绑定。
   - **数据地图（`#assets`）**：点开任意表（例如 `demo_dwd.orders`），在同一工作页/抽屉里切换中文释义、实时数据预览、表级血缘与字段级血缘。
   - **工作台 / SQL 工作台 / 数据服务**：体验全新 Next Workbench（左侧 4 组工作流、`Ctrl+K` 全局快速跳转、浅色/深色双主题切换，并保留同源经典版入口）。

---

## 说人话：这项目到底解决什么痛点？

很多团队接了大模型做 ChatBI / Text2SQL，Demo 看着很炫，一上真实业务就翻车。本质原因是**大模型根本不懂你公司的业务规则和口径边界**。

下面这张表看懂 **裸奔的普通 Text2SQL** 和 **带本体论护栏的 OntoDataWorks** 差在哪：

| 常见翻车场景 | 普通 Text2SQL（裸奔大模型） | OntoDataWorks（带本体论护栏的 Agent） |
| --- | --- | --- |
| **口径歧义**：老板问“销售额是多少”，到底是退款前 GMV 还是净实付？按下单日还是支付日？ | 直接瞎猜一个，每次问法稍变算出的数还不一样 | 先查本体语义资产，发现模糊或缺失条件就**逐项追问确认**，不靠猜 |
| **表名字段像天书**：库里全是 `amt_01`、`order_flag`，关系错综复杂 | 大模型硬拼多表 JOIN，语法对了但业务逻辑全错 | 通过 **Binding** 把业务指标和目录快照里的物理表、字段、粒度版本化锁死，由**后端确定性编译只读 SQL**，模型输出绝不直接当执行 SQL |
| **查无此数 / 陷阱题**：比如库里压根没有“税后真实净利润”或“省份”字段 | 为了讨好用户，偷换概念硬拿“销售额”或“毛估”交差 | 在安全闸门阶段**明确阻断**并列出具体字段缺口，绝不用总额冒充利润或增长率 |
| **黑盒结果不敢汇报**：老板反问“这个数哪来的？怎么算的？” | 只甩一个数字，没人敢签字背书 | 每次执行必经**单次授权**；结果连同 SQL 预览、语义修订版本、物理表字段、数据批次和来源证据一起交付 |

---

## 大白话看懂：这里的「本体论（Ontology）」怎么干活？

大家都在疯传的 Palantir 本体论，网上有各种各样解释本体业务的概念；**我这边直接把本体落成了实践。** 别被“本体论”这三个字吓到——在这里它不是什么玄学或 PPT 概念，说白了就是：**给公司数据建一本「人和 AI 都能看懂、而且必须遵守的业务字典与规则说明书」。**

平台把业务世界拆成 **10 类结构化、带版本、不可随便篡改的语义资产**：

`domain（业务域）` · `term（术语）` · `entity（实体）` · `dimension（维度）` · `relation（关系）` · `metric（指标）` · `binding（物理映射）` · `source（来源）` · `claim（主张）` · `evidence（证据）`

整个问数闭环就像下面这样跑：

```mermaid
flowchart LR
  A["数据接入与数仓分层<br/>(ODS / DWD / DWS / DIM / ADS)"] --> B["数据地图与血缘<br/>(表级 / 字段级)"]
  B --> C["本体语义治理与版本发布<br/>(核验 · 审核 · Release/Index)"]
  C --> D["AI 意图拆解与澄清<br/>(有歧义就先问)"]
  D --> E["确定性 SQL 编译<br/>& 安全闸门校验"]
  E --> F["单次授权只读查询"]
  F --> G["可信结果与证据溯源<br/>(SQL · 版本 · 批次 · 原文)"]
```

**一句话总结核心铁律**：大模型只负责“听懂人话”和“按规矩提议”；真正决定**能查哪张表、怎么算、能不能跑**的，是背后已经治理好的本体语义资产、权限边界和确定性编译器。

---

## 核心功能一览（对应新版工作台 4 大分区）

新版 **Next Workbench** 按真实数据工作流重排为 **4 大分区**，支持 `Ctrl+K` 快速跳转与浅色/深色主题切换：

| 分区 | 核心模块 | 你能做什么 |
| --- | --- | --- |
| **问数与语义** | 智能问数、语义资产、知识库 | 自然语言查数与知识查询；多期同比/环比时间卡可改可换基期；缺已发布语义时按权限安全下探单表目录；语义资产走「草稿 → 核验 → 审核 → Release / Index / Deployment」完整治理链 |
| **数据资产** | 数据地图、数据源、业务域、数仓建模、维度、指标 | PostgreSQL 元数据采集与结构指纹；数据地图支持中文释义、实时数据预览及表级/字段级血缘（1–3 层展开）；ODS/DWD/DWS/DIM/ADS 分层建模与 DDL 发布 |
| **开发与运维** | SQL 工作台、数据任务、运行中心、数据服务、保存分析 | IDE 对象树与只读护栏（支持 CSV 导出）；批量采集/同步/SQL 加工任务；持久 Cron 调度与批次对账；SQL 一键发布为带契约与限流的数据服务 API |
| **治理与安全** | 质量规则、数据授权、自动评测、人工审核、操作记录 | 版本化质量检查与阻断；对象与行列级访问策略；接入 Meridian 裁判模型的 5 维自动评测（日志/重放双模式）；人工标注复核；连续输错 5 次密码锁定 30 分钟、Cookie/CSRF 全链路防护 |

### 近期工程优化亮点（实测数据）

- **模型连接提速 96%**：通过预热独立 CLI 会话桥接，稳定状态模型连接中位数耗时从 `797 ms` 降至 `31 ms`（见[性能验收报告](docs/reports/2026-12-07-performance.md)）。
- **页面加载提速 2.2 倍**：登录与工作台按需分包、压缩缓存，冷加载从 `~4.3 s` 降至 `~1.9 s`（见[性能验收报告](docs/reports/2026-12-07-performance.md)）。
- **规划页请求减半**：业务域/建模/维度/指标 4 页合计请求数从 `20` 次降至 `9` 次，本机三轮加载耗时中位数从 `1.98 s` 降至 `1.04 s`（见[工作台验收报告](docs/reports/2026-12-14-workbench-ui.md)）。
- **新版工作台上线**：已切换为全新 Next Workbench 默认入口，同时保留同站同源的经典版页面以便对照回退；访客登录体验与最近对话逐条删除均已完善（见 [v1.4 发布说明](docs/releases/v1.4.md)）。

---

## 当前能力边界与开源说明

我们尽量把“已做到的”和“还没做的”说清楚，不吹牛、不画饼：

- **DataWorks 定位说明**：“DataWorks”指数据开发与治理能力体系参考，**阿里云 DataWorks OpenAPI/SDK 与 MaxCompute 目前尚未接入**；当前核心数据源连接器为 PostgreSQL，详见[能力映射](docs/features/dataworks-capabilities.md)。
- **检索与运行边界**：当前语义召回采用 `Exact + BM25 + 依赖图补链`，**向量检索当前关闭**；本项目当前定位为本地/演示技术验证工作台，**生产级 Agent 自动执行默认禁用**，详见[配置及运行边界](docs/deployment/configuration.md)。
- **源码许可说明**：本仓库源码公开可见，原创代码沿用 [LICENSE](LICENSE) 中的授权说明，**尚未选定公共开源再分发许可证**；第三方组件保留[各自许可](THIRD_PARTY_NOTICES.md)。

---

## 本地源码部署与开发验证

### 1. 环境要求

- Windows 10/11、PowerShell、Docker Desktop Linux 引擎及 Docker Compose `2.24.4+`。
- Python `3.12`；Node.js `22 LTS`、`pnpm 10.11.0`。
- 完整模型模式另需已安装、已登录并能独立使用的 Codex CLI；**仅平台模式无需模型认证**。

默认 HTTPS 入口仅监听 `127.0.0.1:443`，原 HTTP `127.0.0.1:19090` 跳转到 HTTPS，API/数据库不映射宿主端口。免费的 Cloudflare Quick Tunnel 会生成随机临时公网网址，启动后可在 `local/public-domain-url.txt` 查看。操作步骤见[本地 HTTPS 与自动启动](docs/deployment/local-https-autostart.md)。

### 2. 获取源码与准备配置

```powershell
git clone https://github.com/wangjjayu001/ontodataworks.git
cd ontodataworks
python -m venv .venv
.\.venv\Scripts\python.exe scripts/prepare_local.py
corepack enable
corepack prepare pnpm@10.11.0 --activate
pnpm --dir frontend install --frozen-lockfile --config.node-linker=hoisted
pnpm --dir frontend build
```

配置生成器只使用 Python 标准库，会创建独立随机密码、Fernet 密钥、桥接令牌与被 Git 忽略的 `.env` / `local/`（已有配置不覆盖）。管理员账号为 `admin`，本机密码在 `local/本机登录信息.txt` 查看。

Docker 应在 `PATH` 中；若使用自定义安装目录，在当前终端先设置：

```powershell
$env:ONTODATAWORKS_DOCKER = 'D:\Docker\resources\bin\docker.exe'
```

### 3. 首次初始化数据库

先启动 Docker Desktop 的 Linux 引擎，再执行：

```powershell
.\Manage-Workbench.ps1 -Action Initialize
```

该步骤会构建 API 镜像、建立基础表，并顺序执行显式 v4/v5 增量迁移。不会导入原电脑的电商数仓、不会自动批准语义资产，也不会开启生产 Agent。已有部署升级前请先[备份](docs/deployment/operations.md)。

### 4. 启动服务

**仅平台模式**（使用数据平台、建模、语义维护等功能，无需模型认证）：

```powershell
.\Manage-Workbench.ps1 -Action Start -WithoutModel
.\Manage-Workbench.ps1 -Action Verify -WithoutModel
```

**完整模型模式**（启用智能问数真实模型链路）：先确认 `codex --version` 与 CLI 认证可用，再启动桥接与平台。

> 若使用 CC Switch，启动桥接会自动读取当前选中的 Codex 服务商、模型与推理强度；后续在 CC Switch 切换配置只需执行 `Manage-Workbench.ps1 -Action Restart`，详见 [CC Switch 配置说明](scripts/CODEX-RUNTIME.md#cc-switch-配置与重启)。

```powershell
.\scripts\Start-CodexBridge.ps1 -PythonPath "$PWD\.venv\Scripts\python.exe"
.\Manage-Workbench.ps1 -Action Start
.\Manage-Workbench.ps1 -Action Verify
```

打开 [https://localhost](https://localhost) 或 [https://127.0.0.1](https://127.0.0.1)。首次 `Start` 会生成本机证书并将根证书安装到当前 Windows 用户信任库（Python 环境需包含 `backend/requirements.txt`）。仅平台模式不会验证模型或受理真实问数的完整模型链路；完整模式会从 API 和 Agent worker 分别验证实时模型目录。

首次工作空间为空；请按[功能手册](docs/features/README.md)登记数据源、采集目录、维护模型与语义资产。冻结 metadata seed 仅用于专项开发回归，不自动导入默认空间。

### 5. 日常管理

如需随 Windows 登录与 Docker 恢复自动启动，在完整模式验证通过后运行 `./scripts/Install-WorkbenchAutostart.ps1`（详见[本地 HTTPS 与自动启动](docs/deployment/local-https-autostart.md)）。

```powershell
.\Manage-Workbench.ps1 -Action Status
.\Manage-Workbench.ps1 -Action Build
.\Manage-Workbench.ps1 -Action Restart -WithoutModel
.\Manage-Workbench.ps1 -Action Stop
```

前端修改后重跑 `pnpm --dir frontend build`；后端修改后重建并更新 `api`、`worker`、`pipeline-worker`。停止保留数据卷。Compose 项目名沿用 `independent-workbench`，持久卷为 `independent-workbench_platform-postgres`；并行部署需独立项目名与端口，详见[运维](docs/deployment/operations.md)。

### 6. 开发验证

```powershell
.\.venv\Scripts\python.exe -m pip install -r requirements-dev.txt
.\.venv\Scripts\python.exe scripts/check_repository.py
.\.venv\Scripts\python.exe scripts/run_tests.py
pnpm --dir frontend test
pnpm --dir frontend build
```

CI 会自动运行上述离线检查。真实 PostgreSQL、Cookie/CSRF、模型调用与取数须在隔离环境单独验收，详见[测试说明](docs/maintenance/testing.md)。

### 7. 目录与贡献

```text
backend/app/            平台、目录、建模、数据工程、语义和 Agent 业务代码
frontend/src/           React 页面、新版 Next Workbench 与经典版入口
infra/                  Nginx 与数据库结构参考
scripts/                初始化、模型桥接、离线测试与专项验收
project/modules.json    八个模块的文件归属及 GitHub 标签
modules/                各模块维护入口
docs/features/          功能与应用介绍
docs/deployment/        配置、升级、备份与恢复
docs/maintenance/       PR、文件管理与测试规范
docs/design/            中大型变更设计
docs/plans/             与设计配对的实施计划
docs/reports/           验证与性能报告
third-party-licenses/   第三方许可原文
```

参与贡献请从 [CONTRIBUTING.md](CONTRIBUTING.md) 开始，每个 PR 对应明确模块与验收结果。

---

## 文档导航

| 主题 | 文档 |
| --- | --- |
| 产品功能与使用流程 | [功能与应用介绍](docs/features/README.md) · [DataWorks 能力映射](docs/features/dataworks-capabilities.md) |
| 本体语义与智能问数 | [本体语义资产与取数 Agent](docs/features/semantic-agent.md) · [数据地图与血缘](docs/features/data-map-lineage.md) |
| 知识库与自动评测 | [知识库与问数评测](docs/features/v13-knowledge-evaluation.md) · [自动评测维护](docs/deployment/automatic-evaluation.md) |
| 系统架构与发布 | [架构与权威边界](docs/architecture/README.md) · [v1.4 发布说明](docs/releases/v1.4.md) |
| 演示部署与安全运维 | [访客电商演示空间](docs/deployment/guest-demo.md) · [本地 HTTPS 与自动启动](docs/deployment/local-https-autostart.md) · [配置及运行边界](docs/deployment/configuration.md) · [运维](docs/deployment/operations.md) |
| 协作与测试规范 | [模块与 PR](docs/maintenance/modules.md) · [测试说明](docs/maintenance/testing.md) · [CONTRIBUTING.md](CONTRIBUTING.md) |
| 验收与性能报告 | [GitHub 发布报告](docs/reports/2026-11-23-github-publication.md) · [v1.2 数据地图血缘验收](docs/reports/2026-11-26-v12-data-map-lineage.md) · [性能验收报告](docs/reports/2026-12-07-performance.md) · [工作台验收报告](docs/reports/2026-12-14-workbench-ui.md) |
| 模型桥接与许可 | [Codex Bridge 说明](scripts/CODEX-RUNTIME.md) · [LICENSE](LICENSE) · [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) |
