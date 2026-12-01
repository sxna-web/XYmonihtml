# AI-B 会话记录｜2026-12-01 23:46–｜连接状态徽标（连接中/已连接/连接失败）

> 分支 `ai/room-apply`；父提交 `e6f97af`
> 规则依据：`APP_动态分组A+B_已确认产品规则与后续AI实施指引_2026-12-01.md` 3.2 节（防呆状态）

## 1. 实施

- `StarJumpNodeLiveStatus`：
  - 连接相位（CONNECTING/CONNECTED/FAILED）改为**单节点语义**：设置新相位时清除其它节点的连接相位，
    保留“测速中”相位；
  - `markTested` 只清除测速标记，不会误删连接态；
  - 新增 `clearConnectionPhase`（正常断开）。
- overlay `bg/SagerConnection.kt`（181 行 DEV-A1 原文 + 钩子）：
  - `stateChanged` 更新 `DataStore.serviceState` 后调用 `StarJumpConnectionState.onServiceState`；
  - `Connecting → 连接中`、`Connected → 已连接`、`Stopped + msg != null → 连接失败`、
    `Stopped + msg == null → 清除连接相位`；
  - 变更后请求 `GroupManager.postReload(currentGroupId)` 让可见列表重绘。
- 这样“连接失败”这一状态终于有了事件源（此前只有模型没有接线）。

## 2. 测试证据

- 本机桩编译 + JUnit4：**OK (96 tests)**（live status 新增单连接相位、测速不覆盖连接态）。
- CI `DEV-A2 JVM Gate`：会真实编译 overlay（含 `SagerConnection`）；结论见第 4 节。

## 3. 风险 / 未完成

- overlay 了 `SagerConnection`（DEV-A1 后续修改需合并）。
- 连接失败徽标与现有 `profileStatus` 红字“不可用/错误”可能同时出现（两者语义不同：徽标=连接事件，
  红字=测速结果），真机确认是否冗余。
- 重绘由 `GlobalScope + postReload` 触发，未在真机核对闪烁与滚动位置。
- 手动测速（测试对话框）仍不发布“测速中”。

## 4. CI 结果

- `ci-status-jvm` / `status/dev-a2-jvm-latest.txt`：**`b8ce265a259b9d136ad4b16d91055581eeecfc64` →
  `jvm_tests=success`**（`2026-12-01T15:58:56Z`）。overlay（含 `SagerConnection`）在真实 Room/KSP +
  `testOssDebugUnitTest` + release Kotlin 编译/资源处理下通过。
- 本机桩编译 + JUnit4：**OK (96 tests)**。
- 仍不是真机行为验证或 Room instrumentation。

## 5. 回滚

删除 `SagerConnection` overlay 即回到 DEV-A1 行为；`StarJumpNodeLiveStatus` 仅是内存状态。
