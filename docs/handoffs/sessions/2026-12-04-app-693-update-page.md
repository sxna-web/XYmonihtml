# 2026-12-04｜APP 6.00.93 补丁 09：版本与下载页

- 批次：APP 6.00.93 patch 09（承接 01–08）
- 分支 `ai/app-693-ads`，提交 `7307f60`
- 状态：构建 run16 SUCCESS，APK 已交付；未真机验证（手机操控仍被中断状态锁住）

## 1. 背景

用户路线里「APP 下载页」一项。核查发现：
- 后台（1.4.72）已有「APP 概览 / 下载」配置页与 `v1-app-downloads`；
- APP 内只有启动弹窗（01 补丁），没有独立页面可随时查看版本与下载；
- `/api/app/version` 实际返回字段是 `version_name`，而 01 补丁读的是 `version`，导致弹窗里版本号为空（真 bug）。

## 2. 改动（补丁 09）

| 文件 | 改动 |
|---|---|
| `starjump/UpdateActivity.kt`（新增） | 「版本与下载」页：当前版本/versionCode、检查最新版本、更新说明、下载按钮（浏览器打开管理员配置的 URL）、重新检查；检查失败只提示重试，不阻断 |
| `res/menu/main_drawer_menu.xml` | 侧边栏「我的卡密」下方新增 `nav_update`（版本与下载） |
| `ui/MainActivity.kt` | 导航处理打开 `UpdateActivity` |
| `AndroidManifest.xml` | 注册 `UpdateActivity`（不导出） |
| `values/strings.xml` | `nav_update` = 版本与下载 |
| `starjump/StarJumpUpdate.kt` | 修复版本号字段：优先 `version_name`，回退 `version`（兼容旧服务端） |

## 3. 决策与边界

- 只在 APP 内展示与跳转浏览器下载；不做应用内下载/静默安装（Android 限制，也避免安全风险）。
- 强更阻断仍由启动弹窗负责（`force`），这个页面是查询与下载入口，不改变阻断逻辑。
- 复用现有 `/api/app/version`，Worker/后台无改动、无 DDL。

## 4. 验证

- 原始 ZIP + `01..09` 顺序应用成功；09 单独应用零偏移，结果与工作树一致。
- 构建 run `47363581149`（run16，head `7307f60`）Build + Sign 全 success。
- 产物：`starjump-6.00.93-dev-a2-run16-arm64-v8a.apk`，17,212,096 bytes，SHA-256 `1e99134fbb33d0fe314148a3cd96d3ebc2eff000ac0146a814af9bfb8cc18cd3`。
- APK 抽查：dex 含 `UpdateActivity`、「版本与下载」「下载最新版」「重新检查」；资源含 `nav_update`。
- 未执行：真机打开页面、检查更新、下载跳转。

## 5. 回滚

删除 `app/versions/6.00.93/patches/09-update-download-page.patch` 重新构建即回到 01–08。

## 6. 下一步

真机验收 05–09（手机操控恢复后）；真实环境 VIP/邮件验证仍待账号与邮箱。
