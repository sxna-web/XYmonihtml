# 2026-11-29｜StarJump APP 6.00.50 签名暂缓与 Compile-only 工作流调整

- 项目：StarJump APP 6.00.50 DEV
- 仓库：`sxna-web/XYmonihtml`
- 分支：`main`
- 本次用户决定：签名密钥生成/备份先跳过，继续推进不依赖密钥的工作。
- 本记录性质：真实工作记录；不代表本轮重新运行了 Android 构建。

## 1. 开始前读取资料

已从 GitHub main 读取并核对：
- `AGENTS.md`，blob SHA `52c0ef7f432d587c156083f325647abadc666f39`
- `README.md`，blob SHA `5f44ae8abb27bc9539e1cd53d1ee4aaffc984cc5`
- `docs/handoffs/StarJump_V2.5_最新AI接手卡_2026-11-29.md`，blob SHA `48d2a1f7fb5a54923a21d572766bf7a43da05071`
- `docs/星跃管理平台V2.5_功能基线与权限验收规范.md`，blob SHA `dc8f6fcc0f3e2f8ac18ccdb638e34ace1fd1386e`
- `docs/星跃管理平台V2.5_开发进度与测试验收记录.md`，读取时 blob SHA `e29ce0eca0400cb1b8f44cea255ba662c1a0ec9f`
- 工具可靠性总方案，blob SHA `bc574c337386910bd6b160aa89fc429768cd95af`
- APP 未签名 CI 审计记录，blob SHA `ad732e3ba5f20832df617acf3e3582b6e6201059`
- 6.00.50 DEV 基线报告，blob SHA `22028bd1c3db31666c0142801d3b27010bbb4a11`
- 当前工作流原始 blob SHA `a157bf3657982cfe3791c916aa6f5f85e37d6645`

## 2. 用户决定

- 用户明确表示签名密钥可以先跳过。
- 因此本轮不生成、不配置或上传任何签名密钥；不创建 GitHub Secrets；不执行签名构建。
- 签名仍是未来交付可安装 APK 的必要条件。本轮继续其他工作，但不得把未签名 APK 交付或称为可安装版本。

## 3. 实际修改

修改文件：
- `.github/workflows/starjump-app-650-build.yml`

变更：
1. 保留 6.00.50 固定源码 ZIP 路径校验与解压。
2. 保留 Java 21、Go、Android SDK、LibCore AAR 初始化和 `app:assembleOssRelease` 编译步骤。
3. 保留 APK 元数据断言：package `com.xingyue.app`、versionName `6.00.50`、versionCode `360`、label `星跃`。
4. 删除 `actions/upload-artifact@v4` APK 上传步骤。
5. 增加 GitHub Step Summary 与 notice，明确当前工作流是 compile-only，签名暂停，不导出 APK Artifact。
6. 修正 shell `printf '%s\\n'` 转义，复读确认实际文件为标准 `printf '%s\n'`。

提交：
- 首次调整 commit：`e246d03f8495a5e5c035933d2fbb85e6365476dc`
- shell 转义修正 commit：`ec48f01ffbe79e1770573ebe98bd21f9251379cb`
- 最终工作流 blob SHA（read-back）：`334673d12758161887763ee399bf68d148be1548`

## 4. 核验与测试

已执行：
- GitHub update_file 修改工作流。
- GitHub fetch_file 重新读取修改后的工作流。
- Read-back 确认：
  - 不再包含 `actions/upload-artifact`；
  - 包含 compile-only/no APK export 说明；
  - 包含 signing paused 说明；
  - 6.00.50 / versionCode 360 元数据断言仍存在；
  - `printf '%s\n'` shell 转义正确。

未执行：
- 本轮未重新运行 GitHub Actions。
- 未重新执行 Gradle 编译。
- 未生成/签名/验签 APK。
- 未做真机安装、Room instrumentation、Keystore runtime 测试。
- 未读取或修改 GitHub Secrets。
- 未修改 Worker、D1、Cloudflare；未执行 DDL/DML；未部署生产；未合并后端 PR。

因此当前只证明工作流文本已更新并 read-back 核对，不证明新工作流运行成功。

## 5. 当前阻塞与风险

- 上一轮 Actions run `46184869195` 编译成功，但 APK 未签名；该历史 Artifact 不可作为安装包。
- 新工作流不会上传 APK Artifact。即使 Actions 编译成功，也只代表 compile-only。
- Gradle 源码配置尚未从 ZIP 中完整读取，故没有臆测 signingConfig 属性或改动 APK Gradle 文件。
- 本轮未能从当前工作环境恢复 ZIP 的本地解压副本；GitHub binary ZIP text fetch 不提供可读源码内容。需要后续通过可用的文件读取/解包路径恢复真实源码后，再审查 `app/build.gradle.kts`。
- 签名密钥生成和备份由用户决定暂缓，尚不存在任何 keystore/password/certificate/Base64 backup 文件或 GitHub Secrets。

## 6. 回滚

如需恢复旧的 APK Artifact 上传行为，可将 workflow 回滚到本轮之前版本，但不建议这样做，因为旧流程会上传未签名 APK。
- 回滚前 blob：`a157bf3657982cfe3791c916aa6f5f85e37d6645`
- 当前安全版 blob：`334673d12758161887763ee399bf68d148be1548`

## 7. 下一步

1. 先确认本次 workflow push 是否产生 Actions run，并检查其结论和 job 日志；若不能取得运行证据，不标记为通过。
2. 找到可读取/解包 6.00.50 ZIP 的工具路径，审查 Gradle release variant、Room migrations、EntitlementStore token expiry/filtering 与 legacy migration error handling。
3. 不依赖签名密钥的情况下继续补充离线测试和源码修复。
4. 签名密钥、GitHub Secrets、apksigner verify 和真机安装验收仍保留为上线前阻断项。

数据库/API/Worker/APP 部署状态：本轮没有 D1/API/Worker 运行测试，没有生产部署。


## 8. 后续只读源码审计补充（同一会话继续）

### 8.1 审计工作流与实际证据
- 新增 `.github/workflows/starjump-app-650-source-audit.yml`，只读验证固定 ZIP SHA/ZIP integrity，导出 Gradle、Kotlin、Manifest、backup XML 与配置命中行；只上传 source audit report，不上传 APK。
- 初版审计 Run `46190771840` success，Artifact `15281651029`。
- 扩展审计以加入 backup descriptor 和 Helpers.kt 后，Run `46191040588` success，Artifact `15281711410`（19,214 bytes，SHA-256 `23f064c12141193ebd5a4c83c4f8fd569b8f0118560637b9638519f7d51ae0dc`）。
- 源码 ZIP 复核：2,355,724 bytes，SHA-256 `1a031e2dc18115e2448b42873d9ace957dc256a2daeb050468fbb9ec3bcbe018`，757 entries，ZIP integrity PASS。
- 新增静态审计报告：`docs/app/versions/6.00.50/APP_6.00.50_源码静态安全审计_2026-11-29.md`，commit `15e50f3f5530153a16a59bf958434d0cad5fdc07`。

### 8.2 审计发现
1. **Gradle 签名真实契约已查明**：`buildSrc/src/main/kotlin/Helpers.kt` 使用项目根目录 `release.keystore`，并从 Base64 `LOCAL_PROPERTIES` 读取 `KEYSTORE_PASS`、`ALIAS_NAME`、`ALIAS_PASS`。未来签名流程必须按此契约实现；本轮用户已决定暂缓，不创建任何密钥/Secrets。
2. **过期 token 风险**：`StarJumpEntitlementStore.readAll()` 仅筛 `status == active`，未按 expiresAt 排除已过期 token，过期 token 可能仍被送入 links 请求。
3. **旧 token 迁移状态未上报**：`saveRedeemed()` 与 `readAll()` 忽略 `migrateLegacyToken()` 的 Boolean 结果；迁移失败时旧 SharedPreferences 明文保留（未被删除，避免数据丢失），但没有明确的迁移失败状态。
4. **时间解析契约待冻结**：`StarJumpGate.daysLeft()` 只解析 `yyyy-MM-dd HH:mm:ss`，使用设备默认时区；RC1 的 APP v2 resolver（isolated DEV、未接入 Worker）会将 SQL datetime/ISO offset 统一按 UTC 解析。当前 APP 调用旧式 `/api/app/redeem`，其实际返回格式/空值语义尚未被真实 Worker 证明，故不能据隔离 helper 擅改。
5. **Android Backup/Keystore 风险**：Manifest `allowBackup=true`；两套备份规则均包含 `sager_net.db`，其中现在包含 entitlement ciphertext；AndroidKeyStore key 不随数据库备份导出；`device_id` 存在未被规则 include 的 SharedPreferences。换设备/重装恢复时可能无法解密且设备绑定 ID 不一致。当前 readAll 对解密失败静默跳过。不能排除整个 `sager_net.db`，否则会影响用户节点/分组/规则数据。
6. Room 主配置 DB version 8，显式 6→7、7→8 迁移；全 ZIP 另发现 `TempDatabase`、`PublicDatabase` 有 destructive fallback，但不是本轮主配置 DB builder。
7. DAO 实际声明在 `StarJumpEntitlementEntity.kt` 内；初版报告显示单独文件 NOT FOUND 是命名误差，不代表 DAO 缺失。

### 8.3 用户决策/限制
- 用户明确允许跳过签名密钥，故本轮不生成密钥，不配置 Secrets。
- 设备恢复后是否接受重新激活尚未确认；不改备份规则、不迁移数据库位置，避免误伤主配置备份。
- 旧式 redeem/links 时间字段与集成 Worker 状态尚未冻结；不猜改日期 parser/null 语义。
- 本批未修改 Kotlin/Gradle/Manifest/backup XML/源码 ZIP。

### 8.4 compile-only CI 实际结果
- 修改后工作流 Run `46190512250`，Job `141119982783`，结论 success。
- Gradle ARM64 assemble success；APK metadata step success；signing hold step success。
- Run `46190512250` Artifact 列表为空；未上传 APK。
- 另一个早期触发 Run `46190492653` 也 success、Artifact 为空。以最终修正版本 Run `46190512250` 为主证据。

### 8.5 下一步
1. 先冻结旧式 redeem/links 时间格式、null expiry 语义和 Worker 实际接入情况。
2. 请用户确认换设备/备份恢复时是否接受重新激活。
3. 为 expiry parser 与 legacy migration status 建测试，再做最小修复。
4. 补 Android Room instrumentation、Keystore restore failure 与真实设备测试。
5. 签名、验签、真机安装仍是正式 APK 交付阻断项。


## 9. GitHub 文档最终复读索引

以下文件已在 main 重新 fetch/read-back：
- Compile-only workflow：`.github/workflows/starjump-app-650-build.yml`，blob `334673d12758161887763ee399bf68d148be1548`；确认无 APK upload action。
- Read-only audit workflow：`.github/workflows/starjump-app-650-source-audit.yml`，blob `42f4bb8f34ad959a725a4a21634ef8906cc4c68e`。
- 源码审计报告：`docs/app/versions/6.00.50/APP_6.00.50_源码静态安全审计_2026-11-29.md`，blob `b4baacf1929f31a0394fbc3c35f887faed57c26f`。
- 本会话记录当前 blob：`45addc219ca1020463d00cfa3e0bea0c2028b0dc`（本节追加后将产生新 blob）。
- 总进度当前 blob：`1f9691a86d923b89c2e611d784289d47b4a12e15`。
- 最新接手卡当前 blob：`c5d4493139d49ced71eec361918f2d0c5c51dbeb`。
- 总进度更新 commit：`91d806cbb47cf4267a497bcc8e3c61ab205f10ba`。
- 最新接手卡更新 commit：`49de07832f9a5340b610ce6a58229055395a7b19`。
- 文档复读确认：报告、总进度、最新接手卡、会话记录和两个 workflow 路径均存在且内容与本轮记录一致。


## 10. APP ↔ Worker 兼容性继续核查

- 新增审计报告：`docs/audits/StarJump_APP_6.00.50与Worker旧式接口及APPv2协议兼容性差距审计_2026-11-29.md`，commit `48782003f849ef995ad4f37364425cee380d1eb4`。
- 为读取真实 ZIP 源码，审计 workflow 增加只读源码到 job log 输出，commit `b83855ea42929f15f2aef40f0c51c7f4625272f6`；Run `46208599877` / Job `141176933967` success。
- 已核验 6.00.50 实际客户端调用：
  - redeem: `POST /api/app/redeem`，取回 entitlement.id/expires_at、admin_user_id、token。
  - links: `GET /api/app/links?device_id=...&token=A&token=B`，通过重复 query token 发送多授权；尚未使用新 v2 API。
  - Gate 使用 SimpleDateFormat SQL 时间但未设置 UTC。
  - Store readAll 仅筛 active，不按 expiresAt 排除过期；迁移 Boolean 被忽略。
- 原始 Worker `5da7aa3582558d9da2c2a0ad25a63c5e95e9fe63` 实际 appLinksForDevice/appGroupsForDevice 只取 `searchParams.get("token")` 第一个值，并按 device_id 选择最近一条 active 未过期授权，只验证这一条；nodes 同样只取最近一条。故重复 token 客户端不能实现管理员授权并行隔离。
- 原始 Worker redeem 返回 expires_at 由 D1/SQLite `CURRENT_TIMESTAMP`/datetime 产生，SQL datetime 文本 `YYYY-MM-DD HH:MM:SS`，语义 UTC。日本时区设备若按本地时区解析，会产生偏差。
- 候选分支 Protocol64 路由为 `/api/app/v2/entitlements/:entitlementId/{groups|nodes|links|status}`，Bearer + X-App-Device-ID + APP_ENTITLEMENT_SECRET，精确授权解析；但 README 明确未接入 Worker、不可部署。该 helper 目前仅隔离 DEV。
- 发现正式阻断：旧 APP 多 token query 与旧 Worker 单 token/最近 entitlement 语义不兼容；必须先把 exact-entitlement API 集成候选 Worker 并测试，再逐 entitlement 改 APP 客户端。不得仅改 APP token query 或 Gate 日期逻辑就宣称多授权完成。
- 未修改 APP Kotlin、Worker 业务代码、备份 XML/Gradle/ZIP；未配置 APP_ENTITLEMENT_SECRET/Secrets；未做真实 Worker/D1/Cloudflare 测试；未部署、未执行 DDL/DML、未合并 PR。
- 总进度更新 commit：`0c4d6cbc6341b8c743fee3ab6abeea7515593731`；最新接手卡更新 commit：`71e84b4fbf1150942cb646e1ea7453cc29fa3a3c`。


## 11. 候选 Worker49 真实多 token 实现复核与 links 测试补强

### 11.1 关键纠正
- 先前核对的 main 历史归档 Worker（blob `5da7aa3582558d9da2c2a0ad25a63c5e95e9fe63`）只读单 token；但 RC1 候选分支实际打包的 Batch49 Worker 并非如此。
- 候选 Worker49：`backend/worker/V2.5-DEV-B1-CORE-AUTH-49/Worker.js`，blob `a5710637ec03e9a40045de50d825b7f87f4dceb5`。
- `appLinksForDevice` 和 `appGroupsForDevice` 都用 `url.searchParams.getAll("token")`，去重，最多 100 个；查询设备所有 active entitlement 并 JOIN 卡密，检查 entitlement expiry、card status='used'、manual_disabled=0、card expiry；逐条 entitlement 验证 token，只返回匹配授权管理员范围的数据。
- groups 已按 admin/group identity 去重 free group，并保留 card_ids；现有测试覆盖多卡多管理员合并、单 token 不可读其他管理员 card groups、手动停用/过期卡密拒绝。
- 结论：6.00.50 的重复 token query 形态与候选 Worker49 的 links/groups 源码相符。无需仅为该客户端马上迁移 Protocol64。
- Protocol64 仍为 isolated DEV helper，PR convergence bundle 只打包 Batch49 Worker.js，不包含 Protocol64。

### 11.2 Secret 兼容
- Batch49 Worker `entToken()` 使用 `APP_HMAC_SECRET || SESSION_PEPPER`；若设置 APP_HMAC_SECRET，源码注释要求其与现有 SESSION_PEPPER 原值一致；SESSION_PEPPER 不可直接轮换。
- Staging/生产真实 Secret 尚未核验；不能因候选源码存在 APP_HMAC_SECRET 分支就声称 Secret 已配置。

### 11.3 新增 links 集成测试
- 在 `backend/worker/V2.5-DEV-B1-CORE-AUTH-49/worker-handler.integration.test.mjs` 新增：
  1. 多 token 匹配多个 entitlement 时返回两个管理员各自的 links；
  2. 只有 admin A token 时不返回 admin B links。
- commit `6cee41626fcb48135e4f6e76880a222df3fedba7`；blob `941adb7afbf74ea01fe79aec37065404e60d930f`。
- 触发 RC1 convergence Run `46208889726`；提交 head 为新增测试 commit；需等待并读取最终结果。
- 更正后的兼容性审计报告 commit `2ad3cb935428fcb98db55f1f64026babf20f7c7b`。
- 总进度更新 commit `2a338738c23ed25f63e71b5731b7fcb0b9fdccfa`；最新接手卡更新 commit `4aeb60a6cec2a2631fca45a992013b4003541547`。


### 11.4 新增 links 测试 CI 最终结果
- RC1 convergence Run `46208889726` / Job `141177868093` 最终 success，head `6cee41626fcb48135e4f6e76880a222df3fedba7`。
- Worker handler integration suite 92/92 PASS；新增多 token 多管理员 links 聚合与单 token 不跨管理员两项通过。
- 其他 suites 15/15、19/19、23/23、26/26、22/22、9/9、17/17、12/12 PASS；bundle 和 candidate artifact upload 成功。
- Artifact ID `15288609077`，SHA-256 `b06c18e320fdb2e5ed7bdcecd7b91052262a3abc4509fa9666e7f622dc7d65a1`。
- 仍只是 Node/mock-D1/离线 CI；没有真实 Cloudflare runtime、真实 D1、Staging Secret 或部署证据。
- 审计报告最终新增 CI 证据 commit：`5cf784215900dc11268669b1dad5e596beb1125e`；总进度更新 commit `a4ec75761c1f37a7651f077c656c7564551d4186`；最新接手卡更新 commit `864350f58a797569eda5c7b50fdb94f60c2f19ca`。


### 11.5 6.00.50 APP 调用点扫描结果
- Source Audit Run `46208984311` / Job `141178164773` success。
- 全量 Kotlin/Java 搜索确认：ActivationActivity 仅调用 links（line 69）、redeem（94）、resolve（132）、version（149）；未发现 groups/nodes 调用，也无 StarJumpApi.groups 方法。
- 结论：6.00.50 多 token 实际只用于 links；APP 分组同步客户端尚未实现。候选 Worker49 groups 多 token 后端已具备，但前后端未形成端到端路径。
- 默认 API host 是 `https://starjump-api-staging.synahcoo.workers.dev`；实际 Staging Worker revision 未核验。
- 审计报告更新 commit `b7036d2836d70a194950d9e25bdc890f18ea1f94`；总进度 commit `fd1e75b596f68fe69bed9e02d1a78423aa432229`；接手卡 commit `643bb2dd4652e3392fc36176de39c9f52e95dde0`。


### 11.6 APP 本地分组架构核查
- Read-only source audit Run `46209253105` / Job `141178988787` success。
- APP 具备 GroupFragment + Room ProxyGroup/ProxyEntity 本地分组 UI。
- 当前 StarJump 专属组为 5 个固定 APK 内保留订阅槽；SLOT_01 是 Paste.gg HTTPS URL，SLOT_02–05 是占位字符串。ReferenceSubscription.ensureGroups() 负责静态组初始化/迁移，AutoNodeStartup 只刷新已配置静态槽，不请求后端 groups API。
- RawUpdater 按订阅文本/displayName 对现有组节点做 Room transaction 更新/插入/删除，失败保留原节点；这不是动态 APP 服务端 group/node ID 同步机制。
- 现有保留组有编辑/删除/拖动保护；AutoNodeStartup 保留有效手动节点选择。
- 不能把5个静态槽直接当作动态多管理员/多卡分组。应保留历史槽，另建动态分组元数据/映射，保存 server group/node IDs、admin/card provenance、generation/tombstone/ack，且只操作服务端拥有的节点，不碰用户手动节点。
- 审计报告第9节更新 commit `c2bcd5cfcc95a6c0204f31c68e498cace65ca10e`；总进度 commit `2c9d26ad8ebf2a7416df974dc2f37be6ecd73cd7`；接手卡 commit `236ac9def588f6efe9d14010767e2731b09307ef`。


### 11.7 Worker49 groups payload 与 24h cleanup gap
- Worker49 appGroupsForDevice response static contract: entitlements[] id/admin/card/expires/purge/status; groups[] id/admin/name/mode/card_ids/nodes; node id/name/protocol/server/port/uri/tier。
- Protocol66 card mapping table absent → card_groups_ready=false and legacy groups response retained; do not claim card groups are live.
- Response currently has no catalog generation/tombstone/device applied generation/cleanup ACK. Strict 24h cleanup remains unimplemented end-to-end.
- Recommended sequence: APP first implements stable server group/node identity mapping, atomic Room upsert/delete restricted to remote-owned rows, UI and manual node protection; then Worker+APP add generation/tombstone/ACK and test 24h cleanup.
- Audit report section 10 commit `ae9867170108112aec4d7c623695189e57b2eb12`; progress commit `dfb3a2479ef41de4c65ebd5b47179548f9406bac`; handoff commit `82a3c24595d2e47886b94e03d6564d4a53511594`。
