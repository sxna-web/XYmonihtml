# 2026-12-02｜顶部状态胶囊 + 自动测速后自动连接（DEV-A2 UI 第 3 批）

## 本批目标（来自负责人 2026-12-02 需求 19/20/21）

- 主页工具栏下方显示状态胶囊：获取节点 → 测速 n/m → 自动连接，完成打勾。
- 全部完成或手动连接成功 → 胶囊淡出隐藏；任一步失败 → 保留并显示原因与“点此重试”。
- 测速完成后，未连接设备自动连接最优可用节点（不用重启、不用手点）。

## 实际改动（代码 commit `d54f950`）

新增：

- `app/versions/6.00.50/DEV-A2/rebuild-overlay/app/src/main/java/io/nekohasekai/sagernet/starjump/StarJumpStartupStatus.kt`
  - 主进程内存态 `StarJumpStartupPhase{WAITING,RUNNING,DONE,FAILED}` + `StarJumpStartupState`。
  - 监听器为纯函数引用，View 分离时移除；已连接时禁止再次显示；手动连接（服务进入 Connected）立即隐藏。
  - `retry()`：重新请求同步 + 重跑启动测速/自动连接，受现有 `tryStartRunningTest` 门禁串行化。
- `.../widget/StarJumpStartupCapsule.kt`
  - 白底 22dp 圆角 + 1dp `#EEEEEE` 描边胶囊；三个步骤 chip（等待灰 / 进行橙 / 完成绿 / 失败红，浅色底）。
  - 失败行 `⚠ 原因 · 点此重试`；整条胶囊淡入 150ms / 淡出 200ms。
- `.../res/layout/layout_profile_list.xml`
  - 根改为纵向 LinearLayout：胶囊 + 原 `FastScrollRecyclerView`（id/属性不变，高度 0dp + weight=1）。

修改：

- `bg/AutoNodeStartup.kt`：上报测速开始/进度 n/m/完成；空分组按正常态隐藏；测速后若未连接且有可用节点，调用 `SagerNet.startService()` 自动连接。
- `bg/SagerConnection.kt`：`StarJumpConnectionState.onServiceState` 把 Connecting/Connected/Stopped 同步给胶囊。
- `starjump/StarJumpCatalogSyncScheduler.kt`：前台/激活请求同步时进入“获取节点”阶段（不重绕正在进行的测速）。
- `starjump/StarJumpCatalogSyncNotify.kt`：同步提交广播到达时结束“获取节点”阶段。

## 设计取舍

- 胶囊只放在 `GroupFragment` 的列表页内（`layout_profile_list.xml`），不改 `MainActivity`/`layout_main.xml`：
  避免覆盖 DEV-A1 基线中未由本覆盖层托管的文件。
- 未采用“在 adapter 内直接触发 pingTest”的方案（6.00.79 前次因该改动编译失败已回退）；同步完成仍走
  `StarJumpCatalogSyncNotify → AutoNodeStartup` 的既有触发链。
- 自动连接对“用户手动断开后再次回到 App”同样生效（负责人要求“未连接时自动连接”）；如需“手动断开后
  一段时间内不自动重连”，需负责人确认后再加抑制窗口。

## 验证状态（必须如实区分）

- 本地：XML well-formed、改动文件括号配平、diff 逐行复核：PASS。
- 本机没有 Android SDK/NDK，未在本机运行 Gradle/JVM 门禁；也未做真机安装与 VPN 连接验证。
- GitHub Actions：
  - DEV-A2 JVM Gate：Run `46854495961`（commit `d54f950`）在步骤 13（Room schema KSP）27 秒内失败，但状态分支上的失败日志仍是旧提交
    `7084b43` 的 ActivationActivity 报错（该文件早已修复），属于日志未更新，不能作为本次证据。
  - 为取得真实错误，本批改进了 `.github/workflows/dev-a2-jvm.yml`：步骤 13 输出 tee 到 `$RUNNER_TEMP/gradle.log`、失败尾部写入
    step summary、状态分支推送改为重试。该改动提交 `ddbbe10` 后触发 Run `46856219681`：**SUCCESS**，
    步骤 7/8/13/14 全部通过（Room v11 schema、Kotlin 单测、`compileOssReleaseKotlin`、Release manifest 检查）。
    因此同一套 APP 覆盖层代码（与 `d54f950` 相比只多了该 workflow 改动）已通过 JVM 门禁；Run 44 的早期失败按环境抖动处理，
    不下“代码编译失败”的结论。
  - DEV-A2 Signed APK：Run `46854497542`（commit `d54f950`）**SUCCESS**，unsigned build + apksigner 签名 + v2 校验 + zipalign
    全部通过；版本号按 run36 = **6.00.80**（versionCode 由 `VERSION_CODE + run` 计算）。Artifact 名
    `starjump-6.00.50-dev-a2-run36-arm64-v8a-signed`。
  - 安装包下载：Run 页面 Artifact 需要 GitHub 登录；仓库未生成公开 prerelease（workflow 的 `gh release create`
    在只读默认 token 下被 `continue-on-error` 跳过，API 查询 `dev-a2-run35/36` 均 404）。
- 未验证：真机安装、VPN 授权、自动连接成功、胶囊实际显示/重试、连接后 ↑↓、机场域名回退。

## 未完成 / 风险

- JVM 门禁若报编译错误，优先检查 `StarJumpStartupCapsule` 的 `View.post`/`GradientDrawable` 用法与
  `StarJumpStartupStatus` 的协程导入。
- 自动连接首次会触发系统 VPN 授权（若用户未授权过），属预期。
- 胶囊为每个分组页各有一份（同一状态源），仅当前可见页可见；未做全局单例视图。
- 底部 `StatsBar` 的 ↑↓ 仍只反映代理速率（既有问题，未在本批改动）。

## 回滚

- 回退 commit `d54f950` 即可（仅覆盖层文件；无 DDL/Worker/配置改动）；`ddbbe10` 只改 JVM 门禁日志，可单独保留。
- 不含任何真实 D1、Worker 部署、Secrets、生产环境操作。
