# 交接：星跃 DEV-A2 现状与下一批 UI 工作（2026-12-02）

## 已完成并验证

- 后端：Worker `starjump-api-staging` + D1 `starjump-staging`，自定义域名
  `https://api.xingchi.work` 已绑定并返回 200；`xingchi.work` 已托管 Cloudflare。
- App：领取免费分组（KSX3YF）成功、快照同步成功、节点出现在列表、延迟显示。
- 已发布版本：6.00.76 / 6.00.77 / 6.00.79（构建 run32/33/35）。
- 关键修复：域名优先 + workers.dev 回退（`StarJumpApi.PREFERRED_BASE`）、
  FakeDNS 启动时关闭（`StarJumpGate`）、请求 3 次重试 + IPv4 优先、激活页重做、
  领取成功后的“正在同步节点…”提示。
- 构建流水线：`.github/workflows/dev-a2-signed-apk.yml`（资源下载容错、Gradle 缓存）。

## 未完成（按优先级）

1. **↑↓ 恒为 0**：`MainActivity.cbSpeedUpdate(stats)` → `binding.stats.updateSpeed(txRateProxy, rxRateProxy)`；
   该处只显示代理速率。先确认用户访问国外站点时是否变化；若要显示总速率需改 Stats 组件。
2. **顶部状态胶囊**（规格与配色见 `APP_后续改进需求清单_2026-12-02.md`）：
   - 视图需加在 `layout_main.xml`（fragment 根是 RecyclerView，插不进去），
     或 overlay `MainActivity` + `layout_main.xml`。
   - 状态源：`StarJumpCatalogSyncNotify`（获取完成）、`AutoNodeStartup`（测速进度）、
     `DataStore.serviceState`（连接）。
3. **节点行 ↑↓**：`ConfigurationFragment.ConfigurationHolder.bind`，`trafficData` 已有；
   单行小字，勿撑高（上一版多行导致行高变大已回退）。
4. **自动测速 + 自动连接**：
   - 列表刷新后触发测试：`ConfigurationFragment.reloadProfiles` 里调 `pingTest(false)`（需节流）；
   - 注意：上一版在 adapter 内直接调用导致编译失败，需先过 JVM 门禁；
   - 连接：`SagerNet.startService()`（未连接时）。
5. **激活页改版**：右上角「免费使用」入口 + 卡片详情 + 渐变背景（规格见需求文档）。
6. **购买入口 + 超管可配置入口**：后台下发入口配置（标题/图标/跳转/排序/条件/开关）。
7. **多域名池**：超管可增删域名，App 按序切换（当前已有 2 个硬编码候选）。

## 关键代码位置

- `starjump/StarJumpApi.kt`：域名池、重试、日志
- `starjump/StarJumpGate.kt`：启动检查 + 关闭 FakeDNS
- `starjump/ActivationActivity.kt`：激活/领取、同步提示
- `starjump/StarJumpCatalogSyncNotify.kt`：同步完成后的主进程刷新
- `ui/ConfigurationFragment.kt`：列表、徽标、点击连接（不要重复定义 onResume！）
- `bg/AutoNodeStartup.kt`：启动测速（空分组已静默）
- `bg/SagerConnection.kt`：连接状态 → 徽标

## 构建注意

- 一次只改一个文件面，先看 `ci-status-jvm` 分支的 `status/dev-a2-jvm-failure.txt`
  （注意：该文件可能滞后，最新状态看 `status/dev-a2-jvm-latest.txt` 的 sha）。
- 版本号 = `50 + run_number - 6`；失败构建也占号。
- Artifact 名仍是 `starjump-6.00.50-dev-a2-run<N>-arm64-v8a-signed`。

## 测试清单（每版必附）

- 版本号、领取提示、同步后节点出现、自动测速、连接后 ↑↓、断开/重连、域名回退。
