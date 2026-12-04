# 2026-12-04｜APP 6.00.93 补丁 07：后台保活 + 通知栏

- 批次：APP 6.00.93 patch 07（承接 01 更新 / 02 免费接口 / 03 免费时长 / 04 弹窗广告 / 05 连通检测+离线缓存 / 06 节点位广告）
- 分支 `ai/app-693-ads`，提交 `778e4de`
- 状态：构建 run14 SUCCESS，APK 已交付；**未真机验证**

## 1. 目标

用户路线里的「后台保活 + 通知栏」：锁屏/切后台/划掉任务/重启后连接不要断；通知栏常驻并可一键重连。

## 2. 现状核查（改动前）

- 已有：前台服务 + VPN 通知（节点名/速率/断开/切换/重置连接）、`wakeLock`、`BootReceiver`（依赖 `persistAcrossReboot`，默认关）、`REQUEST_IGNORE_BATTERY_OPTIMIZATIONS` 权限声明但**没有申请入口**。
- 缺：划掉任务后无恢复路径；电池优化白名单没有提示；通知可被滑掉（未 `setOngoing`）；通知栏没有「重连」。

## 3. 改动文件（补丁 07）

| 文件 | 改动 |
|---|---|
| `starjump/StarJumpKeepAlive.kt`（新增） | 开关存文件（`:bg` 进程也要读，避免 SharedPreferences 跨进程缓存）；默认开；开启时写入 `persistAcrossReboot` 并启用 `BootReceiver`；`onTaskRemoved` 后 3 秒 AlarmManager 拉起服务；每天一次电池优化提示 |
| `StarJumpRestartReceiver.kt`（新增） | 闹钟接收器：保活开且已选节点才 `SagerNet.startService()`；服务还活着时 `onStartCommand` 直接返回，不会重复连接 |
| `bg/VpnService.kt`、`bg/ProxyService.kt` | 覆写 `onTaskRemoved` 调用保活调度 |
| `bg/ServiceNotification.kt` | `setOngoing(true)`（不可滑掉）+ 新增「重连」动作（广播 `Action.RELOAD`） |
| `ui/MainActivity.kt` | 连接成功后按天提示加入电池优化白名单 |
| `ui/ConfigurationFragment.kt` + `menu/add_profile_menu.xml` + `values/strings.xml` | 节点页菜单「后台保活：开/关」 |
| `AndroidManifest.xml` | 注册 `StarJumpRestartReceiver`（`:bg` 进程，不导出） |

## 4. 决策与边界

- 开关用文件而不是 SharedPreferences：主进程写、`:bg` 服务进程读，跨进程缓存不可靠。
- 只在 `onTaskRemoved` 调度一次重启；服务仍存活时是空操作，不会形成重启循环；不做周期唤醒（省电）。
- 电池优化只弹系统对话框，不伪造「已优化」；每天最多提示一次，用户点「以后再说」当天不再打扰。
- 保活默认开；开启时顺带打开开机自启（与设置里的「自动连接」共用同一偏好键 `isAutoConnect`，已在代码注释说明）。
- 通知仍保持低优先级，不抢焦点；重连只做核心重启，不改用户选择。

## 5. 验证

- 原始 ZIP + `01..07` 顺序应用全部成功；07 单独 `patch --fuzz=0` 零偏移，结果与工作树一致。
- 构建 run `47343880139`（run14，head `778e4de`）：Build + Sign 全 success。
- 产物：`starjump-6.00.93-dev-a2-run14-arm64-v8a.apk`，17,212,096 bytes，SHA-256 `e58950d5add54dc8cc882927caba92f2758df88c26657c7f5207e5ea72a239f2`。
- 交付：手机 `Download/DSH-Go/starjump-6.00.93-keepalive.apk`；`artifacts/starjump-693` 分支同步。
- APK 抽查：dex 含 `StarJumpKeepAlive`、`StarJumpRestartReceiver`、`maybePromptBatteryOptimization`、「保持后台连接」「重连」。
- 未执行：真机划掉任务/重启恢复、电池优化对话框、通知按钮实测。

## 6. 回滚

删除 `app/versions/6.00.93/patches/07-keepalive-notification.patch` 后重新构建即回到 01–06；无 Worker/D1 改动。

## 7. 下一步

1. 真机验收：连接后划掉任务 → 3 秒内恢复；重启手机 → 自启；通知栏「重连」；电池优化对话框。
2. 剩余路线：APP 下载页、真实环境 VIP/邮件验证；05/06 的真机验收仍未做。
