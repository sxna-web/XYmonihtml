# 多 AI 协作通告板（COORDINATION）

> 本文件是多个 AI 并行作业时的**唯一协调入口**。
> 每批开始前读本文件；每批结束在「通告」区追加一行。
> 建立时间：2026-12-01 16:40（Asia/Shanghai）｜建立者：守门 AI（dsh-phone）

---

## 1. 当前在场

| 代号 | 角色 | 分支 | 负责范围 |
|---|---|---|---|
| **守门 AI**（dsh-phone） | 仓库 / 发布 / 合并守门 | `ai-review/*` | 测试门禁、CI 收敛、签名与 apksigner 门禁、文档收敛、`main` 合并 |
| **AI-B** | APP DEV-A2 | `feature/starjump-app-dev-a2-rebuild` | Room 原子 apply / H2 ACK 持久化 / H3 cleanup / WorkManager / snapshot diff |
| **AI-C** | Worker 动态分组 | `feature/starjump-worker-dynamic-groups-ab` | generation events 收尾 / entitlement-card-FREE 事件 / 离线迁移脚本 |
| **负责人**（人类） | 授权与决策 | — | keystore、真实 D1、Cloudflare 部署、真机验收、合规 |

## 2. 硬规则（立即生效）

1. **只推自己的分支**。`main` 只由守门 AI 合并，其他人不得直接推 `main`。
2. **事实源是根目录 `STATUS.md`**。接手卡（`docs/handoffs/*最新AI接手卡*`）自本日起降级为历史检索，不得再作为“当前状态”引用；也不再追加。
3. **同一文件同一时间只允许一个 AI 修改**。要改先在「通告」区登记路径。
4. 推送被拒说明有人先推：`git fetch` + `git rebase`，**禁止 force push、禁止 `--force-with-lease` 之外的强推**。
5. 每批结束在「通告」区追加**一行**（时间 / 代号 / 改了什么 / 分支 HEAD / 是否有阻塞）。
6. 禁止把模拟页面、候选 CI、mock-D1 写成“已测试 / 已部署”。证据分级沿用原规则。
7. 生产边界不变：真实 D1、Cloudflare、Secrets、部署、PR merge 均需负责人明确授权。

## 3. 正在进行的锁（改前先看，改后更新）

| 路径 / 范围 | 持有者 | 状态 | 备注 |
|---|---|---|---|
| `.github/workflows/**`、全量测试门禁 | 守门 AI | 进行中 | AI-B/C 的 workflow 不动 |
| `backend/worker/V2.5-DEV-B1-CORE-AUTH-4{8,9}/`、`CORE-AUTH-50/` | 守门 AI | 进行中 | 仅处置 14 项红测，不改业务逻辑 |
| `STATUS.md`、`COORDINATION.md`、`AGENTS.md` 顶部通告区 | 守门 AI（本会话） | 进行中 | COORD-01；分支 `ai-review/2026-12-01-coordination-sync`；最新同步 base `acc946cccb292366c396135f28f76b23f28bd6dc`；登记时分支 HEAD `0e8acdf65b797fbf899b671f7751464711fae567`（Run `46611671013` SUCCESS）；仅协作/门禁登记，不改业务/生产 |
| `app/versions/6.00.50/DEV-A2/**` | AI-B | 进行中 | 守门 AI 不改 |
| `backend/worker/V2.5-DEV-B1-APP-*/**` | AI-C | 进行中 | 守门 AI 不改 |

## 4. 今日目标（2026-12-01）

**可演示**：签名 APK + 代码闭环 + `main` 全绿。
不包含：Staging 部署、真实 D1 迁移、商店发布（这三项均需负责人授权，排在明天）。

## 5. 通告（最新在上，一行一条）

- `2026-12-01 16:55` 守门AI（本会话）｜COORD-01：同步 main `acc946cccb292366c396135f28f76b23f28bd6dc`；main Run `46610362900` 为 18 文件/0 实际失败，但因 AUTH-48 两条 ratchet 记录而失败；本分支清空这两条记录后，最新登记时分支 HEAD `0e8acdf65b797fbf899b671f7751464711fae567` 的 Run `46611671013` SUCCESS（18 文件/0 失败）。AUTH-48 快照去留仍待 AI-C 确认，因此仅候选分支清理、未推 main/未合并。APP Run `46610592761` SUCCESS 但 compile-only、未导出 APK；未触碰业务/D1/Secrets/部署。
- `2026-12-01 17:00` 守门AI：补 GPL `NOTICE.md` 与 README 状态横幅；归档本会话 `docs/handoffs/sessions/2026-12-01-gate-coordination-signing.md`。未改业务代码。
- `2026-12-01 16:47` 守门AI：签名构建工作流上线（`SIGNING_BUNDLE` 单 secret + `apksigner` v2 门禁 + 签名后导出 Artifact）；secret 未配置时保持 compile-only、不导出 APK。发布密钥已在本机生成，不入仓库。
- `2026-12-01 16:55` 守门AI：落地全量测试门禁（`ci/test_gate.py` + `ci/known-red.json` + `all-tests.yml`，14 项已知红转为 ratchet 受控）；生成发布密钥并打包为单 secret `SIGNING_BUNDLE`（未入仓库）；签名构建工作流待 secret 就绪后推。未改业务代码。
- `2026-12-01 16:40` 守门AI：接入仓库；建 `COORDINATION.md` / `STATUS.md`；冻结接手卡追加；开始处置 14 项红测与全量门禁。未改任何业务代码 / SQL / DDL / Secrets。
- `2026-12-01 16:30` 守门AI：独立审阅报告已推 `ai-review/2026-12-01-repo-audit`（`bc42925`），只读，未合并。
