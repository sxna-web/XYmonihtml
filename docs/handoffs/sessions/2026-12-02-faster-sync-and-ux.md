# 2026-12-02｜加快同步、激活回主页、侧边栏卡密入口、当前分组绿点（6.00.83）

## 起因（负责人 6.00.82 实测反馈）

- 获取节点有点慢。
- 激活成功后要能直接回主页，并加「到主页」按钮。
- 侧边栏「我的卡密」第二次点击不再跳转激活页，只回到首页。
- 连接超时要在不重启的情况下自动切换（同地区优先，全挂则最低延迟）并提示“当前节点不可用”。
- 多分组时正在使用的分组名要有绿点（背景同色则换色）。

## 改动（commit `a91c64e`）

### 1. 同步提速：主进程内联执行

- 新增 `StarJumpCatalogSyncRunner`：把 worker 的完整流程（prepare → Room commit → cleanup）抽成 `runOnce()`，
  并提供 `request()` 在主进程 IO 协程里立即执行；`AtomicBoolean` 合并并发请求。
- `StarJumpCatalogSyncScheduler.requestImmediate()` 不再等待 RemoteWorkManager 唤醒 `:bg`，直接内联执行；
  只在“内联失败/需要重试”时 `enqueueImmediate()` 交给 WorkManager 兜底。周期任务不变。
- `StarJumpCatalogSyncWorker` 改为调用同一个 `runOnce()`，保持后台行为一致。
- `StarJumpSyncWatcher` 轮询间隔 2.5s → 1.5s（兜底刷新更快）。

### 2. 激活页回主页

- `activity_activation.xml` 新增黑色「回到主页」按钮（`homeBtn`）。
- 激活卡密成功、领取免费分组成功后 2.2 秒自动 `finish()` 回主页；按钮可立即返回。

### 3. 侧边栏「我的卡密」二次点击

- 根因：NavigationView 把 `nav_card` / `nav_tutorial` 当成可选页签，第一次点击后菜单项保持 checked；
  第二次点击走 `if (item.isChecked) 只关抽屉` 分支，不再调用 `displayFragmentWithId`。
- 修复：`StarJumpGate.check()` 里把这两个动作项设为 `isCheckable = false` 并清掉持久化的 checked 状态，
  使每次点击都进入“打开 Activity”分支。

### 4. 当前分组绿点

- `GroupPagerAdapter.tabTitleFor()`：当前“使用中”的分组（已连接取 `currentProfile`，未连接取 `selectedProxy`）
  标签前加 `●`，绿色 `ForegroundColorSpan`；若标签背景正好是同款绿色则改用白色。
- TabLayoutMediator、`groupUpdated(group)`、`reload()` 统一使用该方法；`groupUpdated(groupId)` 触发
  `refreshTabTitles()`，节点选择/连接状态变化后绿点会跟着移动。

### 5. 不可用节点切换提示

- 自动切换时弹 Toast：同地区替换提示“当前节点不可用，已切换到同地区可用节点”；
  跨地区按最低延迟替换提示“当前节点不可用，已切换到延迟最低的可用节点”。

## 验证

- JVM Gate：commit `a91c64e` **SUCCESS**（`ci-status-jvm` 的 `status/dev-a2-jvm-latest.txt`）。
- Signed APK：Run `46877270225`（run 39）**SUCCESS**，版本 **6.00.83**，
  Artifact `starjump-6.00.50-dev-a2-run39-arm64-v8a-signed`（ID `15601406218`）。
- 备注：查询期间 GitHub API 触发 60/小时限流，后续状态改用 `raw.githubusercontent.com` 的
  `ci-status-jvm` 分支与 Actions 运行页 HTML 核对。

## 未验证 / 风险

- 真机未验证：内联同步的实际耗时、激活后自动回主页、侧边栏二次点击、绿点位置与可见性、切换 Toast。
- 主进程与 `:bg` 周期任务可能同时提交快照；Room 事务与 generation 校验会 fail-closed，不会写坏数据，但会多一次请求。
- 未改 D1 / Worker / Secrets / 生产环境，未 merge。

## 负责人真机反馈（2026-12-02 20:27）

- 安装 6.00.83 后反馈：“可以了，丝滑体验”。
- 视为对本批（同步提速、激活回主页、侧边栏卡密入口、当前分组绿点、切换提示）的整体验收；未逐项单独记录数据。

## 追加：激活页改版（P2，6.00.84，commit `8fc6dbd`）

- 负责人需求清单 P2：免费使用入口移到右上角、点击先看卡片详情；背景渐变、卡片与按钮层级统一。
- 实现：
  - 新 `bg_activation_gradient.xml`（品牌粉 → 浅粉 → 白的竖向渐变）、`dialog_free_use.xml`（免费使用卡片）。
  - `activity_activation.xml` 重排：标题 + 右上角「免费使用」粉色胶囊；卡密卡片 18dp 圆角 + 3dp 阴影；
    主按钮 14dp 圆角；「回到主页」保留。
  - `ActivationActivity`：`showFreeUseCard()` 展示管理员编号、免费分组（已领取/未领取）、有效期（长期有效）；
    「绑定并领取」在管理员编号校验通过后自动领取；「更换管理员」清掉旧管理员的领取标记；
    领取成功后写入 `free_granted_at` 并自动回主页。
- 验证：JVM Gate run `46882115918` SUCCESS；Signed APK run `46882115916`（run 40）= **6.00.84**，
  Artifact `starjump-6.00.50-dev-a2-run40-arm64-v8a-signed`（ID `15602689103`）。
- 真机未验证：渐变背景观感、免费使用卡片、绑定并领取流程。

## 追加：失败的第三方订阅分组保留（6.00.87，commit `38c5253`）

- 负责人反馈：粘贴第三方订阅总是失败；即使失败，订阅分组也要保留，下次能直接刷新。
- 根因：`StarJumpGroupVisibility` 与 base `GroupFragment` 的可见性规则把“0 节点的非星跃分组”过滤掉，
  失败的订阅分组因此从主界面标签和侧边栏「分组」页消失，看起来像没有保存。
- 修复：新增共享扩展 `ProxyGroup.isUserSubscription()`（类型为 SUBSCRIPTION、非星跃托管、订阅链接非空），
  该类型分组**即使 0 节点也保持可见**：
  - `StarJumpGroupVisibility.Candidate.userSubscription` + 可见性分支；
  - `ConfigurationFragment` 的 reload/groupAdd/groupUpdated；
  - overlay 新增 `ui/GroupFragment.kt`（来自 DEV-A1 基线）并同步该规则。
- 单测：`StarJumpGroupVisibilityTest` 增加“失败订阅仍可见”“当前分组为该订阅时优先选中”两项。
- CI：期间两次失败（`GroupFragment` 少一个类结束括号、扩展函数未导入），已修复；
  最终 JVM Gate commit `38c5253` SUCCESS；Signed APK run 43 = **6.00.87**，
  Artifact `starjump-6.00.50-dev-a2-run43-arm64-v8a-signed`（ID `15608372435`）。
- 未验证：订阅失败的真实网络原因（需负责人提供失败提示文本）；分组保留与再次刷新的真机表现。

## 追加：主界面刷新按钮修复（6.00.88，commit `8b620f4`）

- 负责人反馈：放大镜右边的刷新图标只弹“组类型不是订阅”，不能用。
- 修复 `ConfigurationFragment.onMenuItemClick(action_update_subscription)`：
  当前组是星跃组 → 触发动态目录同步；是用户订阅 → 刷新该组；是本地/手动组 → 刷新全部用户订阅分组；
  没有任何订阅时提示“当前组不是订阅，也没有可刷新的订阅分组”。
- CI：JVM Gate（`8b620f4`）SUCCESS；Signed APK run 44 = **6.00.88**（Artifact ID `15609253404`）。
- 未解决：第三方订阅请求本身的失败原因（需失败提示文本）；购卡入口所需的后台下发接口尚未存在。

## 追加：侧边栏卡片与购卡入口（6.00.89，commit `1d081dc`）

- 需求：侧边栏上部卡片区（放「我的卡密」、齿轮设置）；购卡入口常驻；卡密未激活时主页顶部常驻购卡入口；为以后登录入口预留位置；未激活用后台公共百度链接（超管可改）。
- 实现：
  - 新 `layout/nav_header_starjump.xml`（粉色卡片：我的卡密 + 齿轮 + 购卡/续费按钮），`layout_main.xml` 两个 NavigationView 加 `app:headerLayout`。
  - `StarJumpGate.wireDrawerHeader()` 绑定：卡片→激活页、齿轮→设置页、购卡→浏览器。
  - `layout_profile_list.xml` 新增 `purchaseBanner`，未激活时显示；`GroupFragment.onResume` 依据 `StarJumpEntitlementStore` 是否为空切换，点击打开购卡链接。
  - 新 `StarJumpPurchase`：优先读取 `starjump` 偏好里的 `purchase_url`，否则使用已确认的公共百度链接 `https://www.baidu.com/`。
- CI：JVM Gate（`1d081dc`）SUCCESS；Signed APK run 45 = **6.00.89**（Artifact ID `15612816895`）。
- 未完成（下一批）：Worker 侧下发「每个 VIP 管理员的购卡链接 / 超管公共链接」的接口与后台配置打通；App 目前统一用公共百度链接。第三方代理 App 检测提示（次要项）。

## 追加：侧边栏卡片美化 + 按管理员预置购卡入口（6.00.90，commit `44a59c3`）

- 卡片：加高、加宽到侧边栏宽度；「我的卡密」做成按钮行（礼卡图标 + 箭头 + 点击水波纹）；
  移除设置齿轮（设置仍在侧边栏菜单）；处理状态栏 inset，避免卡片被状态栏遮挡。
- 按管理员预置：`StarJumpPurchase.applyPrefill()` 在首次启动读取 `assets/starjump_prefill.properties`
  的 `purchase_url`，写入偏好（只写一次，不覆盖后续后端值）；购卡按钮优先用它。
- 构建入口：`dev-a2-signed-apk.yml` 新增 `workflow_dispatch.inputs.purchase_url`，手动运行并填入
  某 VIP 的购卡链接，就产出该管理员专属分享包（用户未绑定也能看到他的购卡入口）。
- CI：JVM Gate（`44a59c3`）SUCCESS；Signed APK run 46 = **6.00.90**（Artifact ID `15616636720`）。
- 未完成：单一份公共 APK 按管理员动态显示的方案需要 Worker 公开查询接口（按管理员编号），待做。

## 追加：激活页购卡、更新后自动测速、源码 ZIP 留档（6.00.91，commit `0870c91`）

- 激活页新增「购卡 / 续费 ›」入口（首次打开也能购卡）。
- 侧边栏卡片图标 30dp → 44dp。
- 订阅更新后自动测速：工具栏刷新（当前订阅/全部订阅）与分组页更新按钮改为
  `executeUpdate` 完成后调用 `AutoNodeStartup.refreshAndTestSelectedGroup()`。
- 构建留档：APK 工作流每次构建额外打包源码 ZIP（`starjump-dev-a2-runN-source`，保留 90 天）。
- 手动为单个 VIP 构建分享包：Actions → DEV-A2 Signed APK → Run workflow → `purchase_url` 填该管理员链接；
  产物里 `assets/starjump_prefill.properties` 已写入，首次启动生效（不需要绑定）。
- CI：JVM Gate SUCCESS；Signed APK run 47 = **6.00.91**（APK Artifact `15619670729`，源码 ZIP Artifact `15619860471`）。
- 下一步（用户选定公共包方案）：Worker 公开接口按管理员编号返回购卡入口 + 超管公共链接；App 按预置/分享编号拉取，
  一份公共 APK 服务所有管理员。

## 追加：节点行徽标精简（6.00.92，commit `1a0b413`）

- 负责人截图：绿色「已连接 · 67ms · ↑/↓」在窄行里逐字竖排、遮挡卡片。
- 修复：徽标只显示「● 已连接」等状态（singleLine/ellipsize）；上下行数据保留在卡片底部 traffic 行，
  已连接节点显示绿色，其它保持次要色。
- CI：JVM Gate SUCCESS；Signed APK run 48 = **6.00.92**（Artifact `15629930780`，源码 ZIP `15630215439`）。

## 2026-12-03｜后台 HTML 改版与正式版清理（进行中）

- 以 `星跃模拟后台 1.4.61.html` 为基线生成 `1.4.62`（旧版本不改），转换结果由三列改为单列卡片。
- 正式版要求：部署前移除所有“模拟/演示/不可真实订阅”等模拟版提示词，只保留真实状态说明。
- 后续：HTML 全量审阅（布局/数据隔离/超管入口独立页面）、对照 GitHub 历史要求、Worker 购卡接口。
