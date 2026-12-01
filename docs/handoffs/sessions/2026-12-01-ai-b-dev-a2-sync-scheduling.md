# AI-B 会话记录｜2026-12-01 20:57–｜DEV-A2 同步执行与 WorkManager 调度

> 类型：AI-B（DEV-A2 客户端）批次实施
> 分支：`ai/room-apply`；父提交 `6a5e7ed`（H2/H3 批次）
> 本批提交：`73ace15`（同步执行 + 调度 + 触发点）
> 需求依据：`docs/release/星跃管理平台V2.5_完整实施验收与最终上线参考指导书_V1_2026-12-01.md`
> （位于 `ai-review/2026-12-01-complete-release-guide`，尚未合并 main）
> 授权：用户「继续，一些要求可以查看 github 里面的记录和指导书」；只推自己的分支

---

## 1. 本批目标

上一批（`d4b76fe` / `168a9e1` / `548da27` / `696a0b0`）实现了 H2 回执与 H3 24h 清理，但**没有任何调用方**：
`StarJumpCatalogSyncCoordinator` 只做到 prepare。指导书 9.2 要求完整顺序（…→ Room 原子 apply →
同事务 H2 → 提交后 ACK → 失败重试 → 24h cleanup → WorkManager 负责后台重试/恢复/过期清理），
3.5.4 要求「卡密激活和 FREE 领取成功后触发即时同步；前台启动/恢复触发同步；后台周期同步」。
本批补齐**执行与调度**这一段，不发送 ACK（H1 profile 未冻结，指导书 9.3）。

## 2. 实际执行

新增：

| 文件 | 作用 |
|---|---|
| `starjump/StarJumpCatalogSync.kt` | `StarJumpSyncDisposition`（COMMITTED/RETRY/WAIT_FOR_USER/NEXT_CYCLE）、`StarJumpCatalogSyncPolicy`（稳定码→处置）、`StarJumpCatalogSyncRun.execute`（拒绝→不进入；commit→cleanup；清理失败只重试清理） |
| `starjump/StarJumpRoomCatalogSync.kt` | Room 绑定：`commit`（apply+H2+墓碑）→ `cleanupTombstones`，每阶段独立事务 |
| `starjump/StarJumpCatalogSyncWorker.kt` | `:bg` 进程 `CoroutineWorker`：读 api_base/设备身份 → coordinator.prepare → 同步执行 → 按处置返回 success/retry |
| `starjump/StarJumpCatalogSyncScheduler.kt` | 唯一周期任务 15 分钟（`UPDATE`）+ 唯一即时任务（`KEEP` 合并），网络约束 + 指数退避，`RemoteWorkManager` |
| `starjump/StarJumpForegroundCatalogSync.kt` | 启动时安装周期任务并注册 `ActivityLifecycleCallbacks`，前台恢复时节流（10 分钟）触发即时同步 |
| `starjump/StarJumpGate.kt` | **overlay 新增**：DEV-A1 原文 + 一行 `StarJumpForegroundCatalogSync.install(activity)`（APP 现有启动钩子） |
| `test/StarJumpCatalogSyncTest.kt` | 10 项 JVM 单测 |

修改：

- `starjump/ActivationActivity.kt`：卡密激活保存成功后 `ensurePeriodic` + `requestImmediate`。

## 3. 关键决策

1. **不发送 ACK**：指导书 9.3「H1 profile 未正式冻结前，不应写入依赖它的 Room 业务数据或发 H2 ACK」。
   本批只做本地闭环；`StarJumpApi.acknowledge()` 仍无调用方。**遗留张力**：H2 回执本身把 H1 hash 写进
   Room（上一批用户明确要求），是否需要在 H1 冻结前把回执写入改为可选，需协议负责人/用户确认。
2. **清理只在 commit 成功后执行**：避免不完整/被拒绝快照触发任何删除（3.5.4）。
3. **重试分级**：网络/本地库故障 → RETRY（退避）；身份/凭证 → WAIT_FOR_USER（停到下一次周期）；
   H1/H2/H3/planner 与未知码 → NEXT_CYCLE（绝不热重试）。避免把 fail-closed 变成重试风暴。
4. **唯一任务 + `:bg` 进程**：沿用 `SubscriptionUpdater` 的 `RemoteWorkManager` 模式（APP 既有工作方式，
   配置里默认 worker 进程是 `:bg`）；周期 `UPDATE`、即时 `KEEP`，不会堆积重复任务。
5. **不改 StarJump 包以外的源码**：启动钩子复用 `StarJumpGate.check`（MainActivity 已调用）。
   `StarJumpGate.kt` 因此进入 overlay（原文 + 一行），后续 DEV-A1 若改该文件需要同步。
6. **前台触发节流 10 分钟**，避免每次 resume 都拉快照。

## 4. 测试证据

| 项 | 环境 | 结果 |
|---|---|---|
| 本机桩编译 | Ubuntu 24.04 proot / OpenJDK 21.0.13 / kotlinc-embeddable 2.0.21 | 纯逻辑新文件编译 **COMPILE OK** |
| JUnit4（seam 桩） | 同上 + JUnit 4.13.2 | `StarJumpCatalogSyncTest` + 生命周期 + H2 + applier：**OK (52 tests)** |
| CI `DEV-A2 JVM Gate` | GitHub Actions（真实 KSP/Room + `testOssDebugUnitTest` + release Kotlin 编译，覆盖 Worker/Scheduler/Gate/Activity） | 见第 6 节 |

未执行：Room instrumentation、真机、WorkManager 实际调度（Doze/约束）、`:bg` 进程运行、
Worker 真实网络同步、Worker→主进程 UI 刷新、真实 D1/Worker runtime/生产。

## 5. 未完成 / 风险

- `[ ]` ACK 发送器（分批 ≤100、每批确认后标记、outbox 重放）——等 H1/H2/H3 双端冻结。
- `[ ]` `:bg` 提交后通知主进程刷新分组/节点/选择状态（3.5.4 要求）；目前只有 Room 多实例失效通知。
- `[ ]` FREE 领取接口与「FREE 领取后即时同步」：本 overlay 没有 free-grant 路由（原始 DEV-A2 记录有）。
- `[ ]` 空占位分组隐藏/保留（有手动节点时保留）与「星跃1/星跃2/星跃免费分组」显示规则——本批未涉 UI。
- `[ ]` 备份恢复策略 A/B 未决定（指导书 9.6）：旧 profile 导入可能留下 sync state/pending/outbox。
- `[ ]` 真机验证 WorkManager 周期/退避与 `:bg` 进程数据库并发。
- 风险：`StarJumpGate.kt` 进入 overlay 后与 DEV-A1 该文件分叉；`ActivationActivity` 也属 overlay，合并时注意。
- 风险：`RemoteWorkManager` 需要多进程 WorkManager 初始化正常；若某设备初始化失败，`runCatching` 会静默跳过，
  同步会退化为只在下次启动/激活时触发。

## 6. CI 结果

- `ci-status-jvm` / `status/dev-a2-jvm-latest.txt`：**`73ace15` → `jvm_tests=success`**（`2026-12-01T13:06:46Z`）。
- 该作业从已校验的 DEV-A1 Artifact 重建工程，执行 Python/SQLite 测试、KSP 生成 Room v11 schema、
  `app:testOssDebugUnitTest`、`app:compileOssReleaseKotlin` 与 release manifest 探针 —— 因此本批新增的
  Worker/Scheduler/Gate/ActivationActivity 与纯逻辑文件都通过了真实 Android 编译。
- 仍不是 Room instrumentation、`dev-a2-rebuild-validation` 全流水线、真机或生产验证。
- `ci-status-tests`（`GATE PASSED (no new failures)`）与 `ci-status-build`（`build=success`、`sign=failure`）
  属于 main 侧门禁/签名作业，与本分支无关，本批未改动。

## 7. 下一会话第一优先

1. 若 CI 通过：核对 `73ace15` 的 JVM 门禁结论后再写“通过”。
2. 决定 H2 回执在 H1 冻结前的写入策略（与用户/协议负责人确认）。
3. 实现 `:bg` → 主进程刷新通知（非导出广播/明确 receiver），再补 Room instrumentation。
4. ACK 发送器必须等 H1/H2/H3 双端冻结与固定向量后再动。

## 8. 回滚

- `git revert 73ace15`：纯新增 + ActivationActivity 两行 + gate 一行；回退后行为回到“无调用方”。
- 无 Room schema 变更；无 Worker 数据迁移。
