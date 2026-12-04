# 2026-12-04｜APP 6.00.93 补丁 05：真实连通检测 + 离线缓存

- 批次：APP 6.00.93 patch 05（承接同一批的 01 更新弹窗 / 02 免费接口 / 03 免费时长 UI / 04 弹窗广告）
- 分支：`ai/app-693-ads`；补丁提交 `59c0f16`，横幅持久化修正提交 `9ee96c8`
- 用户选择：在「节点位置广告 / 真实连通检测 + 离线缓存 / 后台保活 / APP 下载页 / 真实环境验证」中选 **真实连通检测 + 离线缓存**
- 状态：补丁已推送并触发签名构建（结果见第 6 节），本机无 JDK/Android SDK，未做本地编译

## 1. 问题与目标

1. 旧逻辑只有启动测速和手动测速是真实的 `UrlTest`；连上之后徽标「已连接」只代表服务在跑，节点是否真的能出网没有复查。
2. 同步失败（断网或服务端不可达）时列表仍来自 Room，但界面没有说明数据是旧的，用户看到的是「加载失败/没反应」；网络恢复后也不会自动重试。

目标：连上后按真实 URL 测试复查当前节点，连续失败自动按既有规则切换；同步失败时保留旧数据并显示「离线/同步失败 · 数据来自 X 前」，联网后自动重试。

## 2. 改动文件（补丁 05）

| 文件 | 改动 |
|---|---|
| `starjump/StarJumpConnectivity.kt`（新增） | 连接后 3s 首检、之后每 60s；仅主界面在前台时执行；使用与启动测速相同的 `UrlTest` 和共享测速闸门；连续 2 次失败调用 `StarJumpNodeSelection` 切换节点并 `reloadService()` |
| `starjump/StarJumpOfflineStatus.kt`（新增） | 记录最后成功同步时间与 stale 标志（`starjump` 偏好持久化）；`ageText` 纯函数；`isNetworkAvailable` 仅用于文案 |
| `widget/StarJumpOfflineBanner.kt`（新增） | 节点页横幅：离线/同步失败 + 数据年龄 + 点此重试；挂载时读取持久化状态 |
| `starjump/StarJumpCatalogSyncRunner.kt` | `runOnce` 包一层状态记录：提交成功 → `recordSuccess`；`CATALOG_FETCH_FAILED` → `recordFailure` |
| `starjump/StarJumpCatalogSyncNotify.kt` | `:bg` 提交广播到达主进程时也 `recordSuccess`，后台同步成功同样能隐藏横幅 |
| `starjump/StarJumpForegroundCatalogSync.kt` | 安装 `DefaultNetworkListener`，网络恢复且数据 stale 时自动 `request` |
| `ui/MainActivity.kt` | `changeState` 里调 `StarJumpConnectivity.onServiceState`；`onStart/onStop` 维护前台标记 |
| `ui/ConfigurationFragment.kt` + `menu/add_profile_menu.xml` + `values/strings.xml` | 新增「检测当前连通」菜单：未连接提示先连接，已连接立即真实检测并 Toast 结果 |
| `res/layout/layout_profile_list.xml` | 胶囊下方加入离线横幅 |
| `app/src/test/.../StarJumpOfflineStatusTest.kt`（新增） | `ageText` 边界（未同步/刚刚/分钟/小时/天/时钟回拨） |

## 3. 关键决策

- 只用既有能力：不新增依赖、不改 Worker/D1/接口；复用 `UrlTest`、`DataStore` 测速闸门、`StarJumpNodeSelection`、`SagerNet.reloadService()`。
- 只在主界面前台测：每次检测都会起一个 sing-box 测试实例，后台每分钟测会耗电；`onStop` 后停止。
- 失败阈值 2 次再切换：一次失败可能只是瞬时抖动；切换沿用「同地区优先 → 最低延迟」与既有提示文案。
- 离线状态持久化：重启后仍能显示「数据来自 X 前」，而不是假装刚同步。
- 文案区分：无网络显示「离线」，有网络但请求失败显示「同步失败」。

## 4. 与既有行为的关系 / 边界

- 启动链路（获取 → 测速 → 自动连接）不变；补丁只在服务进入 `Connected` 后开始复查。
- `AutoNodeStartup` 的失败切换仍在测速后执行；两者不会并发（同一测速闸门）。
- `UrlTest` 从 APP 进程直接起测试实例（Android 不允许应用自身流量进入自己的 VPN），因此验证的是「节点能直接出网」，不是「隧道内端到端」；真正的隧道内校验需要服务端/核心侧配合，未做。
- 离线横幅只出现在节点页；其它页面的真实数据仍按各自接口失败提示。

## 5. 验证

- 本地按 CI 步骤复现：解压原始 `starjump-6.00.93-dev-a2-run49-source.zip`，顺序应用 `01..05` → 全部干净应用；`patch -p1 --fuzz=0` 对 05 单独验证零偏移。
- 新增单测 `StarJumpOfflineStatusTest`（5 项）已写入补丁，但本机没有 JDK/Android SDK，**未在本机运行**；CI 工作流只跑 `assembleOssRelease`，不跑单测。
- 未执行：真机安装、连接后断网/恢复实测、自动切换实测、横幅实测。
- CI 构建：run `47336407032`（head `9ee96c8`）SUCCESS；随后因加入产物发布步骤重建 run `47338492544`（run_number 11，head `b0278b3`）SUCCESS。

## 6. 构建结果

- 工作流：`StarJump 6.00.93 Signed APK`，run `47338492544`（run_number 11，head `b0278b3`），Build + Sign 两个 job 全部 success。
- 构建步骤：Extract 源码 → 应用 01–05 补丁 → LibCore AAR（缓存命中）→ `assembleOssRelease` → aapt 校验 `com.xingyue.app / 6.00.93 / 星跃` → 上传 → 签名 + `apksigner verify` v2 → 发布。
- 签名产物：`starjump-6.00.93-dev-a2-run11-arm64-v8a.apk`，17,208,000 bytes，SHA-256 `68a31026842ea1298b3b4170581a1cf7da1cbab4d9b9f3806a4cc343c1d41791`。
- 交付：已复制到手机 `Download/DSH-Go/starjump-6.00.93-livecheck-offline.apk`；同时自动推送到仓库 `artifacts/starjump-693` 分支（匿名可下载，走 git 协议）。
- APK 内容抽查（解包 dex/resources.arsc）：`StarJumpConnectivity` / `StarJumpOfflineStatus` / `StarJumpOfflineBanner` 类名存在，「连通正常」「实时连通检测失败」「已切换到同地区可用节点」「点此重试」字符串存在，`检测当前连通` 存在于 resources.arsc。
- 说明：首次 run `47336407032` 的 `gh release create` 步骤显示 success 但线上未生成 Release（`app-6.00.93-run10` 404）；因此新增「Publish APK to artifacts branch」步骤，改由 git 分支交付，Release 步骤保留但未依赖。
- 仍未执行：真机安装与断网/切换/横幅实测。

## 7. 回滚

- 删除 `app/versions/6.00.93/patches/05-live-check-and-offline-cache.patch` 后重新构建，即回到 01–04（弹窗广告版）。
- 无 Worker/D1/接口改动，不涉及数据库回滚。

## 8. 未完成 / 下一步

1. 真机验证：连接后拔网/关飞行模式，确认横幅出现、恢复后自动隐藏；手动「检测当前连通」结果。
2. 连续两次失败自动切换的真机观察（含同地区与最低延迟两种文案）。
3. 待做仍在清单里：节点位置广告、后台保活+自动切换+通知栏、APP 下载页、真实环境 VIP/邮件验证。
