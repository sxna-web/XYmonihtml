# AI-B 会话记录｜2026-12-01 21:36–｜DEV-A2 后台同步 → 主进程刷新

> 类型：AI-B（DEV-A2 客户端）批次实施
> 分支：`ai/room-apply`；父提交 `3e3fb9c`
> 本批提交：`44c43fe`
> 需求依据：指导书 3.5.4「后台 `:bg` 进程提交同步结果后，须通过应用内非导出通知机制使主进程刷新
> 分组、节点和选择状态」

---

## 1. 目标

上一批把同步执行与调度接通，但 `:bg` 提交后主进程没有被告知刷新；APP 自己用 `GroupManager` 监听器
刷新分组/节点，不依赖 Room LiveData。本批补上跨进程刷新信号。

## 2. 实际执行

新增：

| 文件 | 作用 |
|---|---|
| `starjump/StarJumpCatalogSyncNotify.kt` | `:bg` 提交后发应用内非导出广播（`setPackage` + `RECEIVER_NOT_EXPORTED`），只带本地分组 id；主进程收到后重读 Room 并调用 `GroupManager.postUpdate/postReload/groupRemoved` |
| `starjump/StarJumpCatalogRefreshPlan.kt` | 纯逻辑：从清理报告区分「真正删除的本地分组」与「仅需重绘」 |
| `test/StarJumpCatalogRefreshPlanTest.kt` | 7 项 JVM 单测 |

修改：

- `StarJumpTombstoneCleanup.Cleaned` 增加 `localGroupId`；「分组因含用户代理而保留」改用新结果
  `UNMAPPED`（不再复用 `DELETED`）。
- `StarJumpCatalogSyncWorker`：committed 后 `publish(...)`（best-effort，不影响结果）。
- `StarJumpForegroundCatalogSync.install`：同时安装接收器（主进程一次）。

## 3. 关键决策

1. **不改 UI 源码、不新增 Manifest receiver**：接收器从 `StarJumpGate`（APP 现有启动钩子）注册，
   刷新走 APP 自身的 `GroupManager` 通知 API，行为与订阅更新一致。
2. **广播只带本地分组 id**：不带 token、管理员身份、节点内容；主进程自行重读 Room。
3. **删除与重绘分离**：`removed` 只来自 `group` + `DELETED` 且本地行确实被删；`UNMAPPED`/`RETAINED_*`/
   节点清理只计入 `touched`，避免把保留下来的本地分组从 UI 移除。
4. 广播/注册/刷新全部 `runCatching`，失败不影响同步结果。

## 4. 测试证据

- 本机桩编译 + JUnit4：**OK (59 tests)**（新增 7 项 refresh plan；生命周期测试同步更新 UNMAPPED）。
- CI `DEV-A2 JVM Gate`：见第 6 节。

未执行：真实 `:bg`/主进程广播投递、UI 刷新、真机、Room instrumentation。

## 5. 风险 / 未完成

- 未在真机验证 `ContextCompat.registerReceiver(..., RECEIVER_NOT_EXPORTED)` 在目标 SDK 下的投递；
  Android 14+ 的 flag 语义已按 androidx 兼容 API 使用。
- 已删除分组的 UI 移除依赖 `groupRemoved`；若某个 UI 组件未实现该回调的移除逻辑，需真机核对。
- `[ ]` FREE 领取接口、空占位分组 UI、备份恢复策略 A/B、ACK 发送器仍未实施（见总计划）。

## 6. CI 结果

- `ci-status-jvm`：**`44c43fe` → `jvm_tests=success`**（真实 KSP/Room + 单测 + release Kotlin 编译，
  覆盖新增接收器/通知代码）。

## 7. 回滚

`git revert 44c43fe`；无 schema 变更，无 WorkManager 数据迁移。
