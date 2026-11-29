# StarJump APP 6.00.50 与 Worker 旧式接口 / APP v2 协议兼容性差距审计

- 日期：2026-11-29
- APP 唯一研发基线：6.00.50 DEV
- APP ZIP：`app/versions/6.00.50/StarJump-6.00.50-source.zip`
- APP ZIP SHA-256：`1a031e2dc18115e2448b42873d9ace957dc256a2daeb050468fbb9ec3bcbe018`
- 仓库：`sxna-web/XYmonihtml`
- 原始 Worker 归档：`原始StarJump_V1点0_Final-zip-26-11-25-14:56/Worker.js`
- 原始 Worker blob：`5da7aa3582558d9da2c2a0ad25a63c5e95e9fe63`
- 候选分支：`release/v2.5.0-rc1-converge`
- 候选分支 head：`a14cf0b90c05fa9547d458aeac59c75ed65efac1`
- APP v2 Protocol 64 handler blob：`e283a20dd954d814494b5ab01c01715e267bead7`
- APP v2 Protocol 64 adapter blob：`1843e460b024c0dbf252c7b5b049c7f5cc7a5242`
- APP v2 Protocol 64 README blob：`9b6452c5a210a267b54823bca37f9bf5066a1314`
- 本轮源码只读 job：Run `46208599877` / Job `141176933967`；通过日志输出核验实际 6.00.50 Kotlin 源码。
- 本文仅为静态源码/协议对照，不代表 Staging 或生产 Worker/D1 已运行验证。

## 1. 6.00.50 APP 当前真实请求行为

从锁定 ZIP 解包后的真实源码（通过只读 GitHub Actions job log 输出）核对：

### StarJumpApi.kt
- `DEFAULT_BASE = https://starjump-api-staging.synahcoo.workers.dev`。
- `redeem()`：POST `/api/app/redeem`，body 包含 `code`、`device_id`。
- 成功响应读取 `data.entitlement.id`、`data.entitlement.expires_at`、`data.admin_user_id`、`data.token`。
- `links(base, deviceId, tokens)` 会为每个 token 追加重复 query 参数 `&token=...`，请求 `GET /api/app/links?device_id=...&token=A&token=B...`。
- 此函数仍把 token 放在 URL query，而非 Authorization Header。
- 当前客户端没有使用 Protocol 64 的 `/api/app/v2/entitlements/:entitlementId/{groups|nodes|links|status}` 路径，也没有发送 `X-App-Device-ID` + 每授权 Bearer 的新协议请求。
- `ActivationActivity.checkUpdate()` 仍传 `current=60047`；语义未核实，保持不动。

### StarJumpEntitlementStore.kt
- 每条授权独立保存 `entitlementId/adminUserId/cardId/expiresAt/status/tokenCiphertext`。
- `readAll()` 仅按 `status == "active"` 过滤，然后解密；未按 expiresAt 本地过滤。
- `saveRedeemed()` 保存新授权后调用 `migrateLegacyToken(context)`，忽略 Boolean 返回值。
- `readAll()` 也调用迁移并忽略 Boolean 返回值。
- 迁移失败时旧 SharedPreferences 明文 token 不会被删除，这是安全的数据保留行为；但缺少可见迁移失败状态。

### StarJumpGate.kt
- 使用 `SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.US)`，未设置 UTC 时区，也未严格验证整个字符串。
- 旧 Worker 的 D1 `CURRENT_TIMESTAMP` 生成 SQL 时间文本。Android 设备若处于日本等非 UTC 时区，按设备默认时区解释同一文本会产生时差。
- 目前 Gate 只用于提示，不等于链接请求已排除过期 token。

## 2. 原始 Worker 旧接口的真实行为

原始归档 Worker 的代码位置：
- `appRedeemRoute`：约第 3863 行。
- `appLinksForDevice`：约第 4405 行。
- `appGroupsForDevice`：约第 4584 行。
- 路由注册：约第 5393–5407 行。

### 2.1 redeem 时间格式与 Token
- `app_cards.expires_at`、`app_entitlements.expires_at` 使用 SQLite/D1 `datetime('now', ...)` / `CURRENT_TIMESTAMP` 生成。
- 成功核销响应为 `data.entitlement = { id, expires_at, purge_at, status }`，并返回 `data.token`。
- `expires_at` 的实际格式是 SQL datetime 文本 `YYYY-MM-DD HH:MM:SS`，不是 ISO 字符串；其语义按 D1/SQLite UTC 时间。
- 旧 Worker 的 HMAC 输入是 `entitlementId|deviceId`，但密钥读取 `SESSION_PEPPER || "starjump-app"`。该固定默认值不满足新协议的专用 Secret 安全要求。

### 2.2 links/groups 只解析单个 token
- `appLinksForDevice()` 调用 `url.searchParams.get("token")`，只取一个 token。
- `appGroupsForDevice()` 同样只取一个 token。
- 两者都按 `device_id` 选择 `status='active'` 且 `expires_at > now` 的最近一条 entitlement（`ORDER BY created_at DESC LIMIT 1`），随后只验证这条 entitlement 的 HMAC token。
- 因此 APP 传入重复 `token=A&token=B` 时，旧 Worker 不会逐个验证两条授权，也不会按管理员/授权分别加载数据；它只读取第一个 token，再对最近一条授权进行验证。
- 如果第一个 token 不属于最近一条授权，返回 BAD_TOKEN；即使恰好匹配，也只返回最近一条授权管理员的链接/分组。
- `/api/app/nodes` 同样按设备取最近一条有效 entitlement，只验证单个 token。
- 这与 6.00.50 的“同设备多管理员授权互不影响”目标不兼容。

### 2.3 免费分组与未授权路径
- 旧 `appGroupsForDevice()` 在设备没有有效 entitlement 时，会按 `device_id` 读取 `app_free_grants` 并返回免费分组；这一路径没有在该函数内验证 entitlement token。
- 该路径已在既有 API 安全审计中登记为需整改的访问边界，不能视为 Protocol 64 新授权机制已覆盖。

## 3. 候选分支 APP v2 Protocol 64 的真实状态

候选分支中的：
- `backend/worker/V2.5-DEV-B1-APP-PROTOCOL-64/app-v2-read-handler.mjs`
- `backend/worker/V2.5-DEV-B1-APP-PROTOCOL-64/entitlement-token-adapter.mjs`
- `README.md`

契约：
- GET `/api/app/v2/entitlements/:entitlementId/{groups|nodes|links|status}`。
- `Authorization: Bearer <entitlement-token>`。
- `X-App-Device-ID: <device-id>`。
- 每次请求显式携带一个 entitlementId 和该授权自己的 token；由服务端按 entitlementId + deviceId 精确查询，不选择“最近一条”。
- HMAC 使用专用 `APP_ENTITLEMENT_SECRET`（至少 32 字符）；缺失/过短 fail-closed，不回退 SESSION_PEPPER 或固定默认值。
- Handler 对 group、node、link 的管理员归属和 allowlist 做二次校验。
- 单条授权过期由 resolver fail-closed。

**但 Protocol 64 README 明确标记：isolated DEV implementation; not wired to the existing Worker; not deployable。** 因此它是可供集成的协议/边界实现，不是 Staging 或生产已接入接口。其 Node mock D1 测试也不代表真实 D1/Cloudflare 运行验证。

## 4. 当前已确认的兼容性阻断

| 编号 | 问题 | 影响 | 状态 |
|---|---|---|---|
| APP-WORKER-650-01 | APP 重复 token query 与旧 Worker 单 token 读取不兼容 | 多管理员授权请求失败或只返回一个管理员的数据 | 已证实 |
| APP-WORKER-650-02 | 旧 Worker 按设备选最近一条 entitlement，而非显式 entitlement ID | 不能保证每个管理员授权独立处理 | 已证实 |
| APP-WORKER-650-03 | APP 仍使用旧 query token；Protocol64 要求 Bearer + device header + entitlement path | 新旧认证协议不兼容 | 已证实 |
| APP-WORKER-650-04 | Protocol64 尚未接入 Worker 路由与可信 D1 loader | 新接口尚不能声称可调用 | 已证实（README/源码状态） |
| APP-WORKER-650-05 | 旧 Gate 将 SQL datetime 按设备默认时区解析 | 日本等非 UTC 时区设备的到期提示可能偏差 | 已证实 |
| APP-WORKER-650-06 | readAll 不过滤过期记录 | 过期 token 仍可能发送到链接接口 | 已证实 |
| APP-WORKER-650-07 | 旧 token migration Boolean 被调用方忽略 | 迁移失败没有明确恢复提示 | 已证实 |
| APP-WORKER-650-08 | 旧 HMAC 有固定默认密钥回退；新 adapter 使用独立 APP_ENTITLEMENT_SECRET | 迁移必须同时处理 Secret 配置与旧 Token 兼容窗口 | 已证实 |

## 5. 不能采用的错误修复方式

1. 不能只把 APP 的 `searchParams.get` 改成重复 token，旧 Worker 仍只取一个。
2. 不能让 Worker 将同一设备所有 token 合并成一个管理员上下文；每条授权必须分别授权、分别加载、分别校验 owner/group scope。
3. 不能把新 Protocol64 helper 标记为生产已接入；当前 README 明确说明未接入。
4. 不能在未冻结旧 Token 兼容策略前直接更换 HMAC Secret，否则已激活的旧 token 可能全部失效。
5. 不能仅修改客户端日期提示，而忽略链接/分组服务端对授权的选择错误。
6. 不能为了修复 Keystore 迁移而排除整个主配置数据库备份。

## 6. 修正后的集成顺序（尚未全部执行）

1. 当前 6.00.50 links 多 token 请求与候选 RC1 Batch49 Worker 的 query-token 处理方式源码兼容；优先以 Worker49 作为当前客户端兼容目标，不把 Protocol64 设为本次上线必需前置。
2. 已在 Worker49 集成测试补充 links 多 token 多管理员聚合与单 token 不跨管理员两项测试，Run `46208889726` 全部通过。下一步需确认候选 Worker49 是否部署到目标 Staging hostname、目标 Secret 是否兼容、真实 D1 schema 是否匹配；在用户批准前不部署。
3. 保留并核验 Worker49 HMAC 兼容约束：`APP_HMAC_SECRET` 若设置必须与现有 `SESSION_PEPPER` 一致；不得直接轮换 SESSION_PEPPER，也不得把 Protocol64 的 APP_ENTITLEMENT_SECRET 与旧 query-token HMAC 混用。
4. APP 6.00.50 当前实际只调用 redeem、links、resolve、version；未调用 `/api/app/groups` 或 `/api/app/nodes`。需单独设计并实现 APP 分组同步/展示调用，不得声称 Worker 后端 groups 功能已形成端到端闭环。
5. 修复 APP 日期处理：已知 Worker49 返回 SQL datetime 文本且语义 UTC；解析器必须将 SQL datetime 按 UTC 解释，严格校验无效值，并对未知/null expiry fail-closed 或按明确契约处理。
6. `readAll()` 仅应向 links 请求提供未过期且可解密的 active entitlement；解析失败应产生明确可恢复状态，不能静默伪装成未激活。
7. 旧 token migration 状态要与新授权保存状态分开上报，保证新授权保存成功不因旧 token 迁移失败被误报失败，同时提供重试/告警。
8. 补 Room instrumentation、Keystore 恢复、设备迁移与真机多管理员 links/groups 隔离测试。
9. Protocol64 可作为未来显式 entitlement Bearer API 方向单独评审；当前 helper 未接入 Worker，不是当前 6.00.50 links 的必要接口。

## 7. 本轮操作边界

- 只读取 GitHub 源码与 Actions 日志；新增本审计文档。
- 未修改 APP Kotlin、Gradle、Manifest、备份 XML 或原始源码 ZIP。
- 未修改候选 Worker 业务代码；未配置 APP_ENTITLEMENT_SECRET 或其他 Secrets。
- 未连接真实 Worker/D1；未执行 DDL/DML；未部署 Staging/生产；未合并 PR。
- 用户尚未选择换设备恢复时采用“重新激活”还是“尽量保留授权”；本轮未更改备份规则。
- 签名密钥继续按用户决定暂缓。


## 8. 重要补充：候选发布分支 Worker 49 与原始归档 Worker 不同（已复核）

前文第 2 节描述的是 main 上历史归档 `Worker.js`（blob `5da7aa3582558d9da2c2a0ad25a63c5e95e9fe63`），它确实只读取单个 token。**不能把该历史归档行为直接等同于当前候选发布分支。**

继续检查 `release/v2.5.0-rc1-converge` 中实际打包的：
- `backend/worker/V2.5-DEV-B1-CORE-AUTH-49/Worker.js`，blob `a5710637ec03e9a40045de50d825b7f87f4dceb5`；
- `appLinksForDevice()` 约第 4933 行；
- `appGroupsForDevice()` 约第 5251 行；
- `appRedeemSuccess()` / `entToken()` 约第 4209–4250 行。

确认候选 Worker 49 已实现：
1. links/groups 使用 `url.searchParams.getAll("token")`，去重并限制最多 100 个 token。
2. 查询设备所有仍有效的 entitlement，并 JOIN 对应 app_cards；过滤 entitlement expiry、card status='used'、manual_disabled=0 和 card expiry。
3. 对每条 entitlement 分别尝试匹配 token，只有该 entitlement 对应的 token 才授权该 entitlement 的管理员数据。
4. links 按每个授权管理员分别读取 enabled links，响应附 admin_user_id。
5. groups 合并所有匹配授权，按管理员与 group ID 去重；同一管理员 free group 只显示一次，不同管理员独立保留；每个 card group 保留 card_ids 来源。
6. 只有一个管理员的 token 时，不返回另一个管理员的 card groups；现有集成测试已有这一边界断言。

因此：
- 6.00.50 `StarJumpApi.links()` 的重复 token query 参数与候选 Worker 49 的 links/groups 读取方式**源码层面兼容**。
- 当前不需要为了多授权立刻迁移到 Protocol64。Protocol64 是独立的未来方案，不是当前 6.00.50 query-token 客户端的必需前置。
- 但候选分支 PR #2 仍 Draft/Open/Unmerged，未证明已部署到 Staging/生产；Staging Worker 当前实际运行代码、Secrets 和 D1 结构尚未核验。不能把候选代码兼容说成真实环境已兼容。

### 8.1 候选 Worker 49 HMAC Secret 契约
- `entToken()` 使用 `APP_HMAC_SECRET || SESSION_PEPPER`，要求最终 Secret 长度至少 32 字符。
- Worker 顶部注释明确：若设置 APP_HMAC_SECRET，首次兼容部署前必须确认它与现有 SESSION_PEPPER 原值一致；SESSION_PEPPER 必须保留，不可直接轮换。
- 因此现有 token 的兼容关键是保护原 SESSION_PEPPER；不能在未核验所有现有 token 与 Secret 的情况下设置一个不同的 APP_HMAC_SECRET。
- Protocol64 使用专用 APP_ENTITLEMENT_SECRET 的逻辑与当前 Worker49 query-token 逻辑不是同一条签名契约，不得混用。

### 8.2 测试覆盖缺口与本轮新增测试
- 现有 Worker49 集成测试已覆盖：多卡多管理员 groups 合并、每管理员 free group 去重、单 token 不可跨管理员读取 card groups、卡密停用/过期过滤、无效 token 拒绝。
- 现有集成测试此前未直接覆盖 `/api/app/links` 的多 token 多管理员聚合和单 token 不跨管理员边界。
- 本轮在候选分支新增两项集成测试：
  1. 多个 token 分别命中多个管理员时，links 返回两管理员各自的链接；
  2. 仅有管理员 A 的 token 时，links 不返回管理员 B 的链接。
- 测试文件：`backend/worker/V2.5-DEV-B1-CORE-AUTH-49/worker-handler.integration.test.mjs`。
- 提交：`6cee41626fcb48135e4f6e76880a222df3fedba7`；blob `941adb7afbf74ea01fe79aec37065404e60d930f`。
- CI Run：`46208889726`；在本报告补充时仍在运行，最终结果需随后读取。不得提前宣称新增测试通过。

### 8.3 修正后的结论
- 历史归档 Worker：重复 token 不兼容。
- 候选发布 Worker49：links/groups 已支持重复 token 和逐 entitlement HMAC 匹配，符合当前 APP query-token 多授权请求的主要接口形态。
- 当前尚未确认：候选 Worker 是否已部署到目标 Staging Worker、目标环境 SESSION_PEPPER/APP_HMAC_SECRET 是否正确、真实 D1 是否满足 JOIN/字段/索引契约、真实 APP 对 groups 的调用与 UI 聚合路径。
- Protocol64：独立 DEV helper，当前候选 Worker49 构建步骤没有将其 bundle 进去；不应将其误称为已部署的当前协议。
- 下一步应先完成 Worker49 links 多授权回归测试、核对 APP 的实际调用点，再继续 expiry/timezone/migration 修复；Staging 接入仍需用户明确批准与真实环境核验。


### 8.4 新增 links 回归测试的实际 CI 结果

- RC1 convergence Run `46208889726`，head `6cee41626fcb48135e4f6e76880a222df3fedba7`，最终结论 **success**。
- Job `141177868093` 所有步骤成功：Batch49 Worker bundle、Cron/static checks、离线 SQLite migration verifier、Batch49 auth adapter tests、Batch49 Worker handler integration tests、APP v2 contract tests、candidate artifact upload。
- Worker handler integration test suite：`# tests 92`、`# pass 92`、`# fail 0`。新增两个 links 子测试均通过：
  - `APP links merge every matching active entitlement across administrators`；
  - `one APP link token cannot expose another administrator's links`。
- 其他本次 workflow test suites 日志分别报告 15/15、19/19、23/23、26/26、22/22、9/9、17/17、12/12 均通过。
- 候选 Artifact：`StarJump-V2.5.0-RC1-candidate`，Artifact ID `15288609077`，size 148,280 bytes，SHA-256 `b06c18e320fdb2e5ed7bdcecd7b91052262a3abc4509fa9666e7f622dc7d65a1`。
- 这些结果仅证明 GitHub Actions 上的 Worker49 bundle 与 Node/mock-D1/离线测试通过；不证明 Cloudflare Worker runtime、真实 D1、Staging Secrets 或生产环境已验证/部署。


### 8.5 6.00.50 APP API 调用点扫描（实际 ZIP 全量 Kotlin/Java 搜索）

- 新增只读扫描步骤后，Source Audit Run `46208984311` / Job `141178164773` success。
- 全量 Kotlin/Java 调用点结果：
  - `ActivationActivity.kt:69` 调用 `StarJumpApi.links(base(), deviceId(), tokens)`；
  - `ActivationActivity.kt:94` 调用 `StarJumpApi.redeem(base(), code, deviceId())`；
  - `ActivationActivity.kt:132` 调用 `StarJumpApi.resolve(base(), code)`；
  - `ActivationActivity.kt:149` 调用 `StarJumpApi.version(base(), 60047)`。
- 没有发现 APP Kotlin/Java 调用 `/api/app/groups` 或 `/api/app/nodes`，也没有发现 `StarJumpApi.groups()` 方法。
- 因此当前 6.00.50 已有的多 token 客户端调用实际用于 APP links；候选 Worker49 的多 token groups 能力虽然已存在，但 6.00.50 目前尚无对应 groups API 客户端调用/页面同步路径。不能声称 APP 端已经完成多卡分组同步。
- 6.00.50 的默认 API host 是 `https://starjump-api-staging.synahcoo.workers.dev`；用户可通过 activation prefs 的 `api_base` 覆盖。候选 Worker49 是否运行在该 Staging hostname 尚未核验。


## 9. APP 现有节点分组界面与静态订阅架构核查

通过只读 Actions Run `46209253105` / Job `141178988787`，读取锁定 ZIP 中 `ReferenceSubscription.kt`、`AutoNodeStartup.kt`、`GroupUpdater.kt`、`GroupInterfaceAdapter.kt`、`RawUpdater.kt`、`GroupFragment.kt`、`ProxyGroup.kt`、`SagerDatabase.kt`。

### 9.1 目前实际实现
1. APP 有现成的本地节点分组 UI：`GroupFragment`，使用 Room `ProxyGroup` 与 `ProxyEntity`，不是没有分组界面。
2. 当前 StarJump 专属组是 APK 内固定的 5 个保留订阅槽：`星跃节点 01` 至 `星跃节点 05`。
3. `ReferenceSubscription.kt` 当前只有 SLOT_01 配置了 Paste.gg HTTPS URL；SLOT_02 至 SLOT_05 仍是占位字符串 `PASTE_GG_URL_SLOT_02` 等，因不是 HTTPS 地址而被 `sourceUrlFor()` 拒绝。
4. `ensureGroups()` 幂等创建/修复五个保留组；会把旧单组/精确旧 URL 对应组迁移到 slot01，尽量保留旧 group ID 与节点；清空 Room 内订阅 URL，防止旧 URL/用户编辑串槽。
5. `AutoNodeStartup.refreshAndTestSelectedGroup()` 启动时调用 `ReferenceSubscription.ensureGroups()`，只刷新有 APK 内 HTTPS source URL 的保留组；不调用 `StarJumpApi.groups()` 或任何 APP groups API。
6. `RawUpdater.doUpdate()` 对保留组从 APK 固定源 URL 取订阅文本，解析完整有效后在 Room transaction 中按 displayName 匹配更新、插入、删除该组节点；失败时保留现有节点。该逻辑是订阅 URL 模型，不是服务端动态分组 ID/generation 模型。
7. UI/GroupManager 对保留组限制编辑、删除、拖动等普通操作；GroupInterfaceAdapter 对保留组使用简化成功/失败提示，不显示原始订阅细节。
8. AutoNodeStartup 保留有效的手动节点选择；只有不存在有效手动选择时才自动选择已验证可用节点。

### 9.2 与 V2.5 动态 APP 分组要求的差距
- 当前 5 个固定槽无法表达任意多个 VIP 管理员、每管理员独立 FREE 组、多张卡密的 CARD 组、同名不同卡密组、管理员身份 ID 与卡密来源标签。
- 当前静态 Paste.gg URL 不携带每个 entitlement 的独立授权 token，也不按服务端 admin/card/group identity 验证访问。
- 当前没有从 `/api/app/groups` 拉取动态组列表的客户端调用，也没有把服务端 group ID/admin/card provenance 持久化到本地 Room。
- 当前没有 generation/tombstone、设备级 applied generation、cleanup ACK、24h stale cleanup 的客户端闭环。
- RawUpdater 按节点显示名称匹配并删除订阅中已消失的节点；不能未经改造直接用于动态 APP 分组，因为必须按稳定 server node ID/group ID 管理，并确保用户手动节点不被误删。
- 不能简单把每个服务端 group 塞入现有 5 个静态槽；也不能删除/覆盖用户现有本地分组。

### 9.3 推荐客户端改造边界（设计建议，未实施）
1. 用户最新决策覆盖本审计此前建议：旧 5 个固定槽位及 APK 内静态订阅 URL/Paste.gg 机制彻底废弃，不保留为用户可用兼容入口、不复用、不恢复、不作为 fallback。只保留历史资料与原始本地数据，不继续让旧槽逻辑管理动态节点。
2. 新增独立的 StarJump 动态分组 Room 元数据/映射层，至少保存服务端 group ID、admin ID、card/source provenance、mode、generation、lastAppliedGeneration、tombstone/expiry state 与本地 ProxyGroup ID。
3. 每个服务端分组使用稳定身份键，不能用显示名称作为主键；同名不同管理员/卡密必须分开；每个管理员 FREE 组按服务端稳定身份只展示一次。
4. 服务端返回的每个 group/node 应以独立授权 token 请求并验证；APP groups API 目前尚未接入，候选 Worker49 已有 query-token groups 读取逻辑，但 APP 客户端缺少对应调用。
5. 对动态远程节点增加明确 server node ID/source marker；同步事务仅更新/删除由该服务端来源管理的节点，保留用户手动节点及其他订阅来源。
6. 采用服务端 generation + tombstone；本地 Room transaction 成功后才 ACK；24h 清理必须按 exact admin/card/group/node identity 执行，不能全组清空。
7. 先做纯数据映射与 Room migration 测试，再接入 GroupFragment UI，最后真机验证手动节点、手动选择、断网回滚、删除/重命名 tombstone。

本节是静态源码结构核查和建议，不是动态分组功能实现或设备测试。


## 10. 候选 Worker49 /api/app/groups 响应形态与 generation 缺口

继续读取候选 Worker49 appGroupsForDevice() 完整代码后确认：
- GET /api/app/groups?device_id=...&token=A&token=B 返回 data.entitled、admin_user_id（兼容旧单管理员）、admin_user_ids、free_admin_user_ids、entitlements[]、card_groups_ready、groups[]。
- entitlements[] 包含 entitlement id、admin_user_id、card_id、expires_at、purge_at、status。
- groups[] 包含 group id、admin_user_id、name、mode、locked、free、card_ids、nodes。
- 每个嵌套 node 有稳定数据库 id、name、protocol、server、port、uri、tier 等字段。
- Protocol66 card-group mapping 表存在时，按每个授权 entitlement 的 card_id 与管理员范围加载 card groups；表不存在时保留 legacy public/free/assigned group 行为，并将 card_groups_ready=false。不能把缺表时的 legacy response 说成卡密分组已启用。
- 当前该响应没有 catalog generation、tombstone ID、device applied generation 或 cleanup ACK 字段。
- 所以 Worker49 目前已具备多 token、多管理员/多卡组的基础聚合与来源字段，但还没有满足用户要求的 generation/tombstone/24h cleanup/ACK 闭环。

建议后续把 APP 客户端接入拆成两个阶段：
1. 先按当前 Worker49 response shape 完成只读拉取、稳定 group/node identity mapping、Room 原子 upsert/delete（只操作有远端映射的节点）、UI 展示与用户手动节点保护。
2. 再由 Worker 与 APP 一起扩展 generation/tombstone/ACK；在 ACK 协议上线前，客户端不能声称具备严格的 24h 删除确认闭环。离线超时清理策略必须由服务端 lease 和客户端持久化时间共同约束，不能由客户端自行延长授权。

## 11. 用户最新决策纠正（2026-11-29）

- 本审计 9.3 第 1 条原建议“保留五槽兼容入口”已被用户最新明确决定覆盖；不得继续引用旧建议。
- 旧五槽与 APK 固定订阅 URL 方法彻底废弃，不恢复、不复用、不作为动态分组容器或 fallback。
- 历史本地分组、节点、规则完整保留；不覆盖、不删除、不自动认领为远端动态组。动态组使用独立 Room 映射和稳定服务端 ID。
- 本文 9.1 仅描述锁定 ZIP 中当时存在的旧实现事实，不构成保留该旧方案的建议。