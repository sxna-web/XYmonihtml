# AI-B 会话记录｜2026-12-01 23:36–｜空占位分组显示规则

> 分支 `ai/room-apply`；父提交 `b45ef53`
> 规则依据：指导书 3.5.3；`APP_动态分组A+B_已确认产品规则与后续AI实施指引_2026-12-01.md` 3.3 节

## 1. 实施

- `StarJumpGroupVisibility`（纯规则）：
  - 远端分组（`isStarJumpManagedGroup`）始终可见（空远端分组也显示）；
  - 本地空占位组：有远端分组时隐藏，`proxyCount > 0`（用户手动节点）时保留；
  - 其它本地/历史分组：有节点才显示；
  - 结果为空时回退占位组/第一个分组，保证永远有页面；
  - 当前选中组消失时的优先顺序：有节点的远端组 → 任一远端组 → 占位组 → 第一个可见组。
- `ConfigurationFragment.GroupPagerAdapter.reload()`（overlay）改用该规则，替换原先“占位组恒显示”的逻辑。
- 10 项 JVM 单测。

## 2. 测试证据

- 本机桩编译 + JUnit4：**OK (94 tests)**。
- CI `DEV-A2 JVM Gate`：见第 4 节（会真实编译 overlay UI）。

## 3. 风险 / 未完成

- `GroupFragment` 内另一处分组过滤仍保留“占位组恒显示”的旧语义（该列表当前不驱动主 Tab）；未改，避免扩大 UI 改动。
- 未做真机视觉验收：隐藏占位组后 Tab 数量/选中动画需要真机核对。
- 手动节点判定用 `countByGroup`（与既有逻辑一致）；未区分“手动/其他来源”节点。

## 4. CI 结果

- `ci-status-jvm` / `status/dev-a2-jvm-latest.txt`：**`ece90974e9a12bfd44166e40e7b9729034ea54b3` →
  `jvm_tests=success`**（`2026-12-01T15:42:00Z`）。overlay（含 `ConfigurationFragment`）在真实
  Room/KSP + `testOssDebugUnitTest` + release Kotlin 编译/资源处理下通过。
- 本机桩编译 + JUnit4：**OK (94 tests)**。
- 仍不是真机视觉验收或 Room instrumentation。

## 5. 回滚

删除 `ConfigurationFragment` overlay 中该段替换即回到旧行为；纯规则文件无副作用。
