# AI-B 会话记录｜2026-12-01 20:00–20:20｜DEV-A2 H2 回执持久化 + H3 24 小时清理

> 类型：AI-B（DEV-A2 客户端）批次实施
> 分支：`ai/room-apply`（父提交 `39e11aa`，写入链路 JVM 门禁 success）
> 本批提交：`d4b76fe`（H2）、`168a9e1`（H3）、`548da27`（所有权标记修复）、`696a0b0`（节点清理归属守卫）
> 时间：Asia/Shanghai 2026-12-01 20:01–20:2x
> 授权：用户直接指示「在分支 ai/room-apply 上实现 DEV-A2 的 H2 ACK 持久化，然后是 H3 24 小时清理」；只推自己分支，`main` 由守门角色合并

---

## 1. 本批目标

接 `39e11aa`（`StarJumpCatalogApplier` + `StarJumpLocalRoomStores` 写入链路）之后，按 DEV-A2 分阶段计划
推进 P3 的提交后 H2 与 P4 的 24 小时墓碑清理；不接网络 ACK、不改 Worker/D1、不动 `main`。

用户新增要求（本批直接生效）：

1. 只在 `ai/room-apply` 上实施；不推 `main`。
2. CI 结论以 `ci-status-build` / `ci-status-tests` / `ci-status-jvm` 三条状态分支为准，Actions 日志不可读。
3. 顺序：先 H2 ACK 持久化，再 H3 24 小时清理。
4. 用户在本批中再次确认产品规则：新版星跃 APP 的动态节点分组由 **VIP 管理员创建的卡密**产生，
   旧的**固定 5 个分组已取消**；实现不得恢复固定槽位或静态订阅 URL。本批所有改动均只作用于
   管理员作用域动态目录（`device + admin + remote group/node`）的映射与清理，未引入任何固定槽位。

## 2. 实际执行

### 2.1 读取（成功）

- 根目录 `STATUS.md`、`COORDINATION.md`、`docs/handoffs/sessions/2026-12-01-gate-coordination-signing.md`。
- DEV-A2 overlay 现状：`StarJumpCatalogPreflight`（H1 回执已生成）、`StarJumpCatalogApplier`、`StarJumpLocalRoomStores`、
  `StarJumpDynamicCatalogEntity`（DAO 事务原语）、`SagerDatabase`（v11）、`StarJumpSnapshotApplyPlanner`、
  `StarJumpRemoteOwnershipStore`、`StarJumpApi`、`IMPLEMENTATION-PLAN.md`、DEV-A1 基线 `ProxyGroup`/`ProxyEntity`。
- CI 状态分支：`ci-status-jvm` 在 `39e11aa` 为 `jvm_tests=success`。

### 2.2 H2（`d4b76fe`）

新增：

- `app/.../starjump/StarJumpCatalogCommit.kt`
  - `StarJumpH2Write`（INSERTED/UPDATED/REPLAYED）、`StarJumpH2ReceiptStore`（seam）。
  - `StarJumpH2ReceiptWriter`：`classify()` 先校验整组回执（admin 作用域、generation 与 plan 一致、
    hash 64 位小写 hex、canonicalizationVersion > 0），再逐 admin 比较现有行；代次回退
    `H2_GENERATION_ROLLBACK`、同代异 hash `H2_RECEIPT_HASH_CONFLICT` 在任何写入前 fail closed；
    完全相同的重放返回 REPLAYED 且不写。
  - `StarJumpCatalogCommit`：`classify → apply → persist` 顺序，返回 apply 结果 + H2 写入结果。

修改：

- `StarJumpCatalogApplier.kt`：`StarJumpRoomCatalogApply` 增加 `StarJumpH2ReceiptStore` 实现与 `commit(...)`，
  整个流程仍在同一个 `db.runInTransaction` 内；保留原 `apply(...)`。
- 新增 `app/src/test/.../StarJumpCatalogCommitTest.kt`（11 项）。

### 2.3 H3（`168a9e1`）

新增：

- `app/.../starjump/StarJumpTombstoneLifecycle.kt`
  - `StarJumpTombstoneStatus`（pending/superseded/cleaned）、`StarJumpCleanupOutcome`、`StarJumpTombstoneStore`（seam）。
  - `StarJumpTombstoneEvidence`：稳定 outcome JSON（`schema/outcome/resource_type/group_id[/node_id]`）。
  - `StarJumpTombstoneBookkeeper`：服务端墓碑保留服务端 `created_at/delete_after`；完整快照中消失的本设备映射
    登记本地合成墓碑，期限 `max(server_time, now) + 24h`；已在快照中出现的资源取消（supersede）待清理证据；
    重复登记不移动原期限；资源再次消失时重开（`resultHash` 非空则 `H3_TOMBSTONE_REOPEN_REFUSED` fail closed）。
  - `StarJumpTombstoneCleanup`：只处理 `status='pending'` 且 `deleteAfter <= now` 的行
    （`ALREADY_ABSENT` / `DELETED` / `RETAINED_NEWER` / `RETAINED_FOREIGN`）。
- `app/.../starjump/StarJumpTombstoneRoomStore.kt`：Room 适配；删除顺序与 FK 级联对齐（先删映射代理，
  独占分组最后删；分组内仍有用户代理时保留分组、取消远端标记并单独删映射行）。
- 测试：`FakeTombstoneStore.kt`（模拟 FK 级联）、`StarJumpTombstoneLifecycleTest.kt`（25 项）。

修改：

- `StarJumpDynamicCatalogEntity.kt`：新增 `tombstonesForDevice`、`dueTombstones`、`insertPendingTombstonesIgnore`、
  `markTombstoneStatus`、`reopenTombstone`、`groupMap`、`nodeMap`；未改表结构（仍是 v11）。
- `StarJumpCatalogCommit.kt`：commit 增加墓碑登记，结果增加 `tombstones` 报告。
- `StarJumpCatalogApplier.kt`：`commit(...)` 组合 bookkeeper；新增 `cleanupTombstones(...)`（独立事务）。
- `StarJumpCatalogCommitTest.kt`：适配新构造签名。

### 2.4 文档（本批）

- `app/versions/6.00.50/DEV-A2/rebuild-overlay/IMPLEMENTATION-PLAN.md`：P3/P4 状态 + 第 763 批记录。
- `app/versions/6.00.50/DEV-A2/rebuild-overlay/README.md`：已实现/未实现清单更正。
- 本会话记录。

## 3. 测试证据

| 项 | 环境 | 结果 |
|---|---|---|
| 本机编译检查（seam 桩） | Ubuntu 24.04 proot / OpenJDK 21.0.13 / kotlinc-embeddable 2.0.21 | 真实新文件 + 桩依赖编译 **COMPILE OK** |
| JUnit4（seam 桩） | 同上 + JUnit 4.13.2 | `StarJumpTombstoneLifecycleTest` + `StarJumpCatalogCommitTest` + `StarJumpCatalogApplierTest`：**OK (42 tests：25 tombstone + 11 H2 + 6 applier)** |
| CI `DEV-A2 JVM Gate` | GitHub Actions，真实 KSP/Room + `testOssDebugUnitTest` + release Kotlin 编译 | `d4b76fe` → `jvm_tests=success`；`168a9e1` → `success`；最终 `897c71a` → `success`（见「7. CI 复核」） |

本机桩编译/桩单测的边界（必须如实）：桩替代了 Room/DAO/实体/Android 依赖，只验证纯逻辑与 API 形状；
不是 Room instrumentation、不是真机、不是 Gradle 全量构建。

本批**未执行**：

- Room instrumentation / 真实迁移（无模拟器；上游流水线本就跳过）。
- 真机安装、真实 APK、端到端 APP↔Worker 联调。
- 真实 D1 查询/迁移、Worker 运行时、Cloudflare Secrets/bindings。
- WorkManager 调度验证。

## 4. 关键决策

1. **H2 hash 只取 preflight 已有 H1 回执**，不在这里重新计算或发明 canonicalization；`StarJumpApi.acknowledge()` 仍只发送调用方给的值，本批不接发送。
2. **H2 先 classify 后写**：refuse 在写映射之前发生（JVM 可测），事务仍是最终保证（Room 回滚）。
3. **24h 期限：服务端墓碑用服务端 `delete_after`；本地合成墓碑用 `max(server_time, now)+24h`**。
   理由：设备时钟超前只会推迟清理，不会提前删数据；时钟落后则按离线补偿语义立即到期（与「服务端已过 24h」一致）。
4. **资源仍在完整快照里 → 一律取消待清理证据**（服务端墓碑同样），而不是按「更高代次才恢复」保留。
   理由：删掉服务端本次仍返回的分组/节点会破坏同步语义；墓碑只作为清理证据。同代矛盾由防御性逻辑偏向保留可见资源。
5. **重新出现后又消失 → 重开同一 event**（不新增事件），已带 `resultHash` 的行拒绝重开并 fail closed，
   避免覆盖已发出的 H3 证据；`resultHash` 本批始终为 NULL（canonicalization 未冻结）。
6. **清理只删映射表拥有的行**：映射节点删其映射代理（先确认代理仍属于该映射分组的本地组、且该组
   `starJumpRemote=true && starJumpBuiltIn=false`，否则 `RETAINED_FOREIGN` 不删）；分组仅当本地行
   `starJumpRemote=true && starJumpBuiltIn=false` 且删除映射代理后组内无代理时删除整组；否则保留分组、
   取消远端标记、单独删映射行。用户自建代理、被用户移动过的代理与历史本地数据不被清理。
7. **不改 Room 版本**：只加 DAO 查询，不新增列/表，避免额外 v12 迁移与真机风险。
8. **不接调度**：`StarJumpCatalogSyncCoordinator` 仍停在 prepare；WorkManager 触发、LKG 提升、ACK 发送保持未实施。

被否决/未采用：

- 用服务端 `applied_generation` 之外的本地计数作 H2 依据（无协议依据）。
- 在 APP 侧自造 H3 canonical bytes/resultHash（双端未冻结，明确禁止）。
- 按分组 generation 判断节点是否“复活”（分组每次同步都会 bump，会误留或误删）。
- 删除分组时连带删除组内全部代理（会误删用户自建代理）。

## 5. 未完成 / 阻塞 / 风险

- [ ] H1/H2/H3 双端 canonicalization 冻结与固定向量；H3 `resultHash`、ACK 分批发送、per-event 确认。
- [ ] WorkManager 周期/延迟任务、重启后 outbox 重放、失败退避。
- [ ] `StarJumpCatalogSyncCoordinator` → Room commit 的接线（同步触发点）；当前 commit/cleanup 无调用方。
- [x] 已修（`548da27`）：`StarJumpLocalRoomStores.create` 未设置 `starJumpRemote`，会让
      `StarJumpRemoteOwnershipStore` 在下次读取时判 `OWNERSHIP_GROUP_LOCAL_ROW_INVALID`，也让 H3 清理判
      `RETAINED_FOREIGN`。现创建时写 `starJumpRemote=true`/`starJumpBuiltIn=false`，并对已映射但丢标记的
      分组做修复；保留内建保留组不被认领。仍待补 Room instrumentation 断言与真机验证。
- [ ] Room instrumentation / 真机 / 真实 Worker 联调均未做。
- [ ] `STATUS.md`、`COORDINATION.md`、最新接手卡由守门 AI 维护，本批未改；`docs/星跃管理平台V2.5_开发进度与测试验收记录.md`
      未在本分支追加（避免与守门 AI 同步追加冲突），由守门 AI 合并时统一记录。

风险：

- 本批 API 尚未接线，因此不会影响现有用户路径；但接线时若跳过 `commit` 而直接 `apply`，H2 回执不会写。
- H3 清理依赖 FK 级联（Room 打开 `foreign_keys=ON`）；若某设备数据库的级联被破坏，映射行可能残留，清理会以
  `ALREADY_ABSENT`/显式删除兜底，但需真机迁移验证。

## 5.1 所有权标记修复（`548da27`）

- 修改：`StarJumpLocalRoomStores.kt`（`create` / `decideLocalGroupId`）。
- 理由：所有权读取与 H3 清理都只信 `starJumpRemote` 显式标记，不按名称/URL 推断；不修则 H2/H3 在真机上
  无法闭环。分组类型仍为 BASIC，仍是一远端分组对应一本地分组，无固定槽位、无静态订阅 URL。
- 验证：本机桩编译通过；`StarJumpRoomAtomicTransactionTest` 既有用例已按 `starJumpRemote=true` 造组，
  修正后与其一致；Room instrumentation 与真机仍未执行。

## 6. 回滚

| 对象 | 方式 |
|---|---|
| 本批代码 | `git revert 168a9e1 d4b76fe`（纯新增 + 小改，无数据迁移） |
| Room | 未改版本；回退代码后 v11 数据库仍可用 |
| 文档 | revert 对应提交 |

## 6.1 CI 复核（以状态分支为准）

- `ci-status-jvm` / `status/dev-a2-jvm-latest.txt`：
  - `39e11aa`（父提交）`success`
  - `d4b76fe`（H2）`success`，`2026-12-01T12:15:14Z`
  - `168a9e1`（H3）`success`，`2026-12-01T12:19:32Z`
  - `9f995f6` `cancelled` —— 同一 ref 的后继推送被 `concurrency: cancel-in-progress` 取消，不是失败
  - **`897c71a`（最终 HEAD）`success`，`2026-12-01T12:28:06Z`**
- 结论：本批 overaly 代码（H2 + H3 + 所有权标记 + 节点清理守卫）在 GitHub Actions 上完成真实
  KSP/Room 编译、`testOssDebugUnitTest` 与 release Kotlin 编译。**这仍不是 Room instrumentation、
  真机、Worker runtime 或生产验证。**
- `ci-status-tests`（`GATE PASSED (no new failures)`，18 文件 / 0 失败）与 `ci-status-build`（`build=success` /
  `sign=failure`，`4f5352e`）反映的是 main 侧门禁与既有签名作业问题，与本分支无关，本批未改动。

## 7. 下一会话第一优先

1. 核对 `168a9e1` 的 `ci-status-jvm`（`jvm_tests=success` 才可写“CI 通过”）。
2. 修 `StarJumpLocalRoomStores` 未设置 `starJumpRemote` 的所有权漏洞（补 JVM/Room 断言）。
3. 再考虑把 `commit`/`cleanupTombstones` 接到 `StarJumpCatalogSyncCoordinator`（同步触发点、LKG、WorkManager），
   在此之前不做 ACK 发送。
