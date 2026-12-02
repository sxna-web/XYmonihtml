# 2026-12-02｜同步后刷新、测速显示、不可用节点自动切换（6.00.82）

## 起因（负责人 6.00.80 实测反馈）

1. 领取/同步后节点不自动出现，要重启或打开侧边栏才有。
2. 胶囊可用，但只有重启才自动测速；测速后能自动连接。
3. 上下行 ↑↓ 仍不显示。
4. 选中不可用节点，重启后仍自动连上该节点；应优先切同地区可用节点，同地区都不可用时切最低延迟节点；连接失败节点时显示“已连接·不可用”。

## 根因与修复（代码 commit `f054453` + `d721620`）

### A. 同步完成后列表不刷新 / 不测速

- `StarJumpCatalogRefreshPlan` 只从 24h 清理报告里取 `touched` 组；正常快照只新增节点时该列表为空，于是
  `StarJumpCatalogSyncNotify.refresh()` 既不重绘列表也不触发测速，只能等下次启动。
- 修复：`refresh()` 对当前分组无条件 `GroupManager.postReload`，并**无条件**触发 `AutoNodeStartup`。
- 兜底：新增 `StarJumpSyncWatcher`——`requestImmediate()` 后在主进程每 2.5s 比对一次“分组数+节点数”签名，
  60s 内变化就执行与广播相同的刷新+测速（跨进程广播此前存在丢失）。
- `GroupFragment.onResume` 改为每次都 `reloadProfiles()`，不再只在列表为空时刷新。

### B. ↑↓ 恒为 0

- 根因：`DataStore.speedInterval` 的默认值只写在 `global_preferences.xml`（1000），但应用用
  `RoomPreferenceDataStore` 读取时未持久化的键返回委托默认值 **0**；`TrafficLooper.loop()` 在
  `delayMs == 0L` 时直接 return，导致底部速率和节点行 ↑↓ 全部为 0。
- 修复：`StarJumpGate.check()` 在键完全不存在时写入 1000（用户手动设为 0 不会被覆盖），
  若服务已连接再 `SagerNet.reloadService()` 让流量循环用新间隔重启。

### C. 不可用节点仍被连接

- 新增 `StarJumpNodeSelection`：可用 = `status == 1 && ping >= 0`；
  替换顺序：同地区可用节点（按 ping）→ 全组最低延迟可用节点。
- `AutoNodeStartup` 测速后：只要当前选中节点不可用且用户在测速期间没有改选，就切换并把
  `selectedProxyManuallyChosen=false`；已连接时 `SagerNet.reloadService()` 热切换/重启隧道，未连接则随后自动连接。
- 徽标新增 `CONNECTED_UNUSABLE`「已连接·不可用」（橙色），连接中/已连接但节点不可用时不再显示绿色“已连接”。
- 注意：负责人提示“最低延迟不一定体验最好”，因此同地区优先于更低延迟的外区节点；仅使用 URL 测速验证过的节点。

## 验证

- 单元测试新增 `StarJumpNodeSelectionTest`（6 项：同地区优先、无同地区取最低延迟、失败/未测节点排除、
  两字母代码整词匹配等）；`StarJumpNodeRankingTest` 增加“已连接·不可用”断言。
- JVM Gate Run `46865001319`（run 48，commit `d721620`）**SUCCESS**：Room schema、Kotlin 单测、
  `compileOssReleaseKotlin`、Release manifest 检查全通过。
- Signed APK Run `46865001218`（run 38，commit `d721620`）**SUCCESS**：unsigned 构建、apksigner v2、zipalign 通过，
  版本 **6.00.82**；Artifact `starjump-6.00.50-dev-a2-run38-arm64-v8a-signed`（ID `15594244838`）。
- 首次构建（run 37 / JVM run 47）失败于 `StarJumpSyncWatcher.kt` 把 `proxyDao` 当属性调用，已修为 `proxyDao()`。

## CI 诊断链路修复（重要）

- JVM 门禁的“失败日志”步骤此前把新日志写在仓库 `status/` 下，随后 `git checkout -B ci-status` 覆盖成旧提交内容，
  导致失败日志从 7084b43 起一直是旧的 ActivationActivity 报错。
- 现已改为先在 `$RUNNER_TEMP` 生成、再检出状态分支后拷贝提交，并在推送失败时 reset 到远端重试。
  commit `ddbbe10`（tee + 步骤摘要）、`f6d7edc`（彻底修好日志覆盖问题）。

## 未验证 / 风险

- 未做真机验证：胶囊、自动测试、自动连接、↑↓ 实际数值、热切换后延迟表现。
- 同步请求若本身未入队（RemoteWorkManager 静默失败），`StarJumpSyncWatcher` 只会超时且不报错；下一版可加
  “同步请求超时”提示。
- 每 15 分钟周期同步现在都会无条件重测并可能自动连接；若用户手动断开后不希望自动重连，需要加抑制窗口（待确认）。
- 未触碰 D1 / Worker / Secrets / 生产环境，未 merge。
