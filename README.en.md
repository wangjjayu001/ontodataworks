# OntoDataWorks · 本体数语

> **Everyone is buzzing about Palantir's Ontology with endless conceptual explanations — here we turned Ontology into a working data platform and semantic query agent you can try live.**  
> Define business metrics and data lineage first — then let AI clarify before querying, run read-only SQL safely, and cite every piece of evidence. Built to stop LLM Text2SQL hallucinations.

![React 18](https://img.shields.io/badge/Frontend-React%2018-61DAFB?logo=react&logoColor=white)
![FastAPI](https://img.shields.io/badge/Backend-FastAPI-009688?logo=fastapi&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/Database-PostgreSQL-336791?logo=postgresql&logoColor=white)
![Workbench](https://img.shields.io/badge/UI-Next%20Workbench-0F1729)
![Release](https://img.shields.io/badge/Source-v1.4%2B-2563EB)

[Live Demo](#live-demo-no-account-required) · [Why Ontology](#why-ontology-fixes-text2sql-hallucinations) · [Core Capabilities](#core-capabilities) · [Current Boundaries](#current-boundaries--licensing) · [Docs](#documentation) · [中文说明](README.md)

---

## Live Demo (No Account Required)

Try the live workspace directly in your browser — **no sign-up, no local setup**:

| Entry | URL | Best For |
| --- | --- | --- |
| **Recommended (IPv4)** | [https://18.163.6.10:8443/](https://18.163.6.10:8443/) | Works across mobile and broadband networks |
| **IPv6 Direct to `#agent`** | <https://[2406:da1e:134:1200:75a8:5fdb:7299:7c0a]:8443/?workspace=2#agent> | Jump straight to the smart query page on IPv6 networks |

1. Open the demo URL and click **「免账号访客体验」** (Guest Demo Experience) on the login page.
2. You enter an isolated **synthetic e-commerce sandbox** (`9` warehouse tables across `ODS/DWD/DWS/DIM/ADS`, `44` documented fields, `8` models, `5` metrics, and `13` lineage records — zero real customer data; guest sessions expire after 1 hour).
3. Explore **智能问数 (`#agent`)** using the built-in metric prompts, inspect **语义资产 (`#semantic`)** for versioned metric bindings, open **数据地图 (`#assets`)** for previews and table/column lineage (e.g., `demo_dwd.orders`), or press `Ctrl+K` to jump across the Next Workbench.

---

## Why Ontology Fixes Text2SQL Hallucinations

Most Text2SQL demos fail in real businesses because an LLM tries to guess cryptic table schemas and ambiguous KPIs from scratch.

OntoDataWorks puts a **governed ontology** between natural language and your database — think of it as a **versioned business dictionary and rulebook that both humans and AI must follow** (covering 10 asset types: `domain`, `term`, `entity`, `dimension`, `relation`, `metric`, `binding`, `source`, `claim`, and `evidence`).

| Pain Point | Naive Text2SQL | OntoDataWorks |
| --- | --- | --- |
| Ambiguous KPIs ("sales" = GMV or net paid?) | Guesses silently | Checks governed semantic assets and asks clarifying questions first |
| Cryptic schemas & risky JOINs | LLM writes raw SQL directly | Versioned `Binding` locks metrics to catalog snapshots; backend compiles deterministic read-only SQL |
| Missing data / unanswerable questions | Fabricates proxies (e.g., revenue as net profit) | Gate blocks execution and reports exact field gaps |
| Black-box answers | Returns a number with no audit trail | Requires one-time approval and returns SQL preview, semantic revision, physical tables, data batch, and source evidence |

---

## Core Capabilities

Organized in the **Next Workbench** (with classic view fallback and light/dark themes):

- **Ask & Semantics (`问数与语义`)**: Smart Query Agent (multi-period comparison cards, permission-scoped catalog fallback, knowledge + data queries), versioned semantic governance (`Draft → Verify → Approve → Release / Index / Deployment`), and structured Knowledge Base.
- **Data Assets (`数据资产`)**: PostgreSQL metadata ingestion, Data Map with Chinese descriptions, live preview, table- & column-level lineage (1–3 hops), business domains, layered modeling (`ODS/DWD/DWS/DIM/ADS`), dimensions, and metrics.
- **Dev & Ops (`开发与运维`)**: Read-only SQL Workbench (object tree + CSV export), bounded batch sync/SQL tasks, Cron scheduling & reconciliation, contract-versioned Data Service APIs, and saved analyses.
- **Governance & Security (`治理与安全`)**: Quality rules, row/column access policies, Meridian-backed 5-dimension automatic evaluation (log/replay modes), human review annotations, audit logs, 5-attempt / 30-min login lockout, and cookie/CSRF protection.

Verified recent optimizations: pre-warmed Codex bridge cut median model connection latency from `797 ms` to `31 ms` (-96%, [performance report](docs/reports/2026-12-07-performance.md)); cold workbench loads run ~2.2× faster, and planning-page requests dropped from `20` to `9` ([workbench UI report](docs/reports/2026-12-14-workbench-ui.md)).

---

## Current Boundaries & Licensing

- **DataWorks scope**: "DataWorks" refers to the data engineering capability model. Alibaba Cloud DataWorks APIs, MaxCompute, and OpenDataWorks MCP are **not** connected yet; PostgreSQL is the primary connector ([capability mapping](docs/features/dataworks-capabilities.md)).
- **Retrieval & runtime**: Exact, BM25, and dependency-graph retrieval are implemented; **vector retrieval is currently disabled**. Model execution runs through a local Codex bridge for validation/demo use, and **production Agent auto-execution remains disabled** ([configuration](docs/deployment/configuration.md)).
- **License**: The source is publicly visible under the existing [license notice](LICENSE); an open-source redistribution license has not yet been selected. Third-party notices remain in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

---

## Documentation

- [Full Chinese README & Local Deployment Guide](README.md)
- [Features & Use Cases](docs/features/README.md) · [Semantic Assets & Agent](docs/features/semantic-agent.md)
- [Data Map & Lineage (v1.2)](docs/features/data-map-lineage.md) · [Knowledge & Evaluation (v1.3)](docs/features/v13-knowledge-evaluation.md)
- [Architecture](docs/architecture/README.md) · [Release Notes v1.4](docs/releases/v1.4.md)
- [Guest Demo Space](docs/deployment/guest-demo.md) · [Automatic Evaluation](docs/deployment/automatic-evaluation.md) · [Operations](docs/deployment/operations.md)
- [Module & PR Guide](docs/maintenance/modules.md) · [Testing](docs/maintenance/testing.md) · [Contributing](CONTRIBUTING.md)
- [Codex Bridge Notes](scripts/CODEX-RUNTIME.md) · [DataWorks Capability Mapping](docs/features/dataworks-capabilities.md)
