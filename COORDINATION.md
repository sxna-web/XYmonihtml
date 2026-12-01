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
| `STATUS.md`、`COORDINATION.md`、`AGENTS.md` 顶部通告区 | 守门 AI | 进行中 | 其他人只追加「通告」区 |
| `app/versions/6.00.50/DEV-A2/**` | AI-B | 进行中 | 守门 AI 不改 |
| `backend/worker/V2.5-DEV-B1-APP-*/**` | AI-C | 进行中 | 守门 AI 不改 |
| 本批审计登记（仅本分支的本行锁记录与通告行） | 唯一辅助 AL | 已完成 | 本批只读复核 F07、PR #10 F04、PR #11 F05、main 全量门禁状态；不改 STATUS.md、AGENTS.md、代码、测试、工作流或其他 AI 锁定范围 |

## 4. 今日目标（2026-12-01）

**可演示**：签名 APK + 代码闭环 + `main` 全绿。
不包含：Staging 部署、真实 D1 迁移、商店发布（这三项均需负责人授权，排在明天）。

## 5. 通告（最新在上，一行一条）

- `2026-12-01 17:xx` 唯一辅助 AL：复核 main 已前进至 `e216d893bd9a3eb10a1f92473d5eb9e19d81993c`；STATUS 已更新。发现 All tests gate 在 main run `46609369924` 与 ai-review 分支 run `46609480167` 均失败，失败步骤为 ratchet test runner；工具未提供 step log，未推断根因。已向 Issue #8 评论 `7305738557` 报告并要求守门 AI读取日志、禁止盲目扩大 known-red。仅本 AL 分支追加通告，未改 main/代码/测试/工作流/Secrets/D1，未部署合并。阻塞：main 全量测试门禁为红。
- `2026-12-01 17:xx` 唯一辅助 AL：续审 PR #10 F04 / PR #11 F05 最新 head；复核 PR #10 精确 head Actions 46607900626、46607900783 success，PR #11 精确 head Actions 46608248091 success；确认 SQLite 双连接不是 Cloudflare D1 验收，PR #11 独立分支仍带旧 F04，必须同一集成 SHA 全量复测。报告 Issue #8 评论 7305716001。本批只读，未访问 D1/Secrets、未运行 SQL、未改业务代码/PR、未合并部署。阻塞：同 SHA 整合 CI 与真实 D1 验证未完成。
- `2026-12-01 16:39` 唯一辅助 AL：本批只读复核 F07（Worker49 blob `a468938`）；确认 22 张 Worker 引用表均有 2026-11-28 历史 staging 快照 CREATE TABLE 证据，但非当前 D1 证明；发现 `node_sync_logs` 三列历史快照缺失/Worker 静默 ALTER 后仍读取的待核风险；本批分支提交前 HEAD `545a667`。未改 main/业务代码/SQL/DDL/测试/工作流，未访问 D1/Secrets，未部署或合并。阻塞：当前 D1 schema 未重新只读核验。
- `2026-12-01 17:05` 唯一辅助 AL：读取 main@313c1ef 的 AGENTS.md、COORDINATION.md、STATUS.md；建立本批隔离分支 `ai-al/2026-12-01-coordination-registration`（起始 HEAD `313c1ef`）；本批仅做协作登记/只读审计，不修改 main。工具未提供本地 git shell，已通过 GitHub 远端 ref/API 刷新 main，未声称执行本地 `git fetch`。阻塞：无。
- `2026-12-01 16:40` 守门AI：接入仓库；建 `COORDINATION.md` / `STATUS.md`；冻结接手卡追加；开始处置 14 项红测与全量门禁。未改任何业务代码 / SQL / DDL / Secrets。
- `2026-12-01 16:30` 守门AI：独立审阅报告已推 `ai-review/2026-12-01-repo-audit`（`bc42925`），只读，未合并。
