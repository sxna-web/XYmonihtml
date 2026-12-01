# AI-B 会话记录｜2026-12-01 23:10–｜节点列表置顶 / 状态徽标 / 自动滚动

> 分支 `ai/room-apply`；父提交 `525d84d`
> 规则依据：`docs/app/versions/6.00.50/APP_动态分组A+B_已确认产品规则与后续AI实施指引_2026-12-01.md` 第 3 节
> 用户拍板：手选置顶到改选、最低延迟第二、自动滚到置顶、彩色圆点+文字、失败状态

## 1. 实施

### 1.1 纯逻辑（可单测）

- `StarJumpNodePinning.pinSelected`：把手选节点移到最前，其余顺序不动。
- `StarJumpNodeRanking`：`order`（延迟升序 + 置顶 + 未测速最后 + 同延迟按 id）；`status` 优先级
  `FAILED > CONNECTING > CONNECTED_TESTING > TESTING > CONNECTED > SELECTED > NONE`；新增 `已连接` 文案。
- `StarJumpNodeLiveStatus`：主进程内 `ConcurrentHashMap` 注册表（TESTING/CONNECTING/CONNECTED/FAILED），
  不做持久化，进程重启即空。

### 1.2 UI overlay

- `app/src/main/res/layout/layout_profile.xml`：`profile_name` 旁新增 `starjump_badge`（`● 文案`）。
- `app/src/main/java/.../ui/ConfigurationFragment.kt`：
  - `reloadProfiles()`：按 `StarJumpNodePinning` 置顶手选节点；滚动优先到置顶行。
  - `ConfigurationHolder.bind()`：用 `StarJumpNodeRanking.status(...)` 计算徽标（选中=蓝、连接中=橙、
    测速中=青、已连接/已连接·测速中=绿、失败=红），隐藏 `NONE`。
  - 点选节点时 `StarJumpNodeLiveStatus.markConnecting`，并 `GroupManager.postReload` 让行先显示“连接中”；
    连接成功后由流量更新触发重绑显示“已连接”。
- `app/src/main/java/.../bg/AutoNodeStartup.kt`：启动自动测速时逐节点发布“测速中”（先持久化一次触发重绑），
  测完清除；批次开始清空注册表。

## 2. 测试证据

- 本机桩编译 + JUnit4：**OK (84 tests)**（新增 pinning 4、live status 2、ranking 新状态断言）。
- CI `DEV-A2 JVM Gate`（会真实编译 overlay 的 UI/资源）：见第 4 节。

## 3. 未完成 / 风险

- 手动测速有测试对话框遮挡，未发布“测速中”；连接失败暂无事件源（Phase.FAILED 保留未接）。
- “已连接/连接中”依赖重绑时机（点选后主动重载 + 流量更新），未在真机核对闪烁与滚动体验。
- overlay 覆盖 `ConfigurationFragment`（1723 行）、`AutoNodeStartup`、`layout_profile.xml`：DEV-A1 后续改这三个文件需合并。
- 未做真机视觉验收、无障碍/色弱复核。

## 4. CI 结果

- `ci-status-jvm` / `status/dev-a2-jvm-latest.txt`：**`b08294b1a415eac6d6f99b1def8649b899e6a742` →
  `jvm_tests=success`**（`2026-12-01T15:26:34Z`）。
  该校验从已校验 DEV-A1 源重建工程、叠加 overlay（含 `ConfigurationFragment`、`AutoNodeStartup`、
  `layout_profile.xml`），执行 Room/KSP、`testOssDebugUnitTest`、release Kotlin 编译与资源处理 ——
  因此本批 UI overlay 至少**编译通过**。
- 本机桩编译 + JUnit4：**OK (84 tests)**。
- 仍不是真机视觉验收、无障碍/色弱复核或 Room instrumentation。

## 5. 回滚

删除 overlay 中这三个文件即可回到 DEV-A1 原行为；纯逻辑文件无副作用。
