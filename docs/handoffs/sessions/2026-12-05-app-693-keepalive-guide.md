# 2026-12-05｜APP 6.00.93 补丁 10：后台保活引导（划掉任务未恢复的修复）

- 批次：APP 6.00.93 patch 10；分支 `ai/app-693-ads`，提交 `ea33264`
- 状态：构建 run17 SUCCESS，APK 已交付；待用户按引导设置后复测

## 1. 现象（用户真机反馈）

- 连接后用最近任务划掉星跃：**常驻通知一起消失**，VPN 断开，3 秒后没有任何恢复提示，一直未恢复。
- 说明：进程被系统整体杀掉（该机型把「划掉任务」按强制停止处理），补丁 07 的 `onTaskRemoved` → AlarmManager → `StarJumpRestartReceiver` → `startForegroundService` 链路没有机会执行；即使执行，Android 12+ 也限制后台启动前台服务。

## 2. 补丁 10 改动

| 文件 | 改动 |
|---|---|
| `starjump/StarJumpKeepAlive.kt` | 新增 `showSetupGuide(activity)`：说明必须放行的三项（忽略电池优化 / 自启动·后台高耗电 / 系统「始终开启 VPN」）和最近任务锁定；按钮「电池优化」打开请求页、「VPN 设置」打开系统 VPN 页 |
| `ui/ConfigurationFragment.kt` | 打开「后台保活」时弹出该引导（不再只给一句提示） |
| `AndroidManifest.xml` | 两个服务显式 `android:stopWithTask="false"` |

## 3. 结论与限制（重要）

- 被系统「强制停止」的应用无法自行拉起，这是 Android 的平台限制，不是补丁缺陷；任何靠闹钟/广播/WorkManager 的自动恢复在强制停止后都不会执行。
- 该机型上真正有效的是系统层开关：
  1. 允许忽略电池优化；
  2. 应用信息 → 耗电管理/自启动 → 允许后台运行；
  3. 系统 VPN 设置 → 星跃 → **始终开启 VPN**（系统自己会在被杀/重启后拉起 VPN）；
  4. 可选：最近任务里把星跃卡片锁定，避免一键清理。
- 补丁保留 3 秒重启作为其它 ROM 的兜底，不宣称在强制停止场景有效。

## 4. 验证

- ZIP + `01..10` 顺序应用成功，结果与工作树一致。
- 构建 run `47372017573`（run17，head `ea33264`）Build + Sign success。
- 产物：17,216,192 bytes，SHA-256 `69bcc30fe089f800e9cb24563e0c75d73a2856c7a6cb188602cad9ea9c5d8b2f`，手机 `Download/DSH-Go/starjump-6.00.93-keepalive2.apk`。
- APK 抽查：dex 含 `showSetupGuide`、「后台保活怎么才有效」「始终开启 VPN」。
- 未执行：按引导设置后的划掉复测（需用户在系统设置里开「始终开启 VPN/自启动」）。

## 5. 回滚

删除 `app/versions/6.00.93/patches/10-keepalive-setup-guide.patch` 重新构建即回到 01–09。
