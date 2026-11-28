# StarJump APP 6.00.50 源码静态安全审计

- 日期：2026-11-29
- 基线：6.00.50 DEV
- 仓库：`sxna-web/XYmonihtml` / `main`
- 源码 ZIP：`app/versions/6.00.50/StarJump-6.00.50-source.zip`
- ZIP Git blob：`176f88023962f27c759157f456cb85e0b295b563`
- ZIP 大小：2,355,724 bytes
- ZIP SHA-256：`1a031e2dc18115e2448b42873d9ace957dc256a2daeb050468fbb9ec3bcbe018`
- 只读审计工作流：`.github/workflows/starjump-app-650-source-audit.yml`
- 审计 Run：`46191040588`（success）
- 审计 Artifact：`15281711410`，`StarJump-6.00.50-ReadOnly-Source-Audit`，19,214 bytes
- 审计 Artifact SHA-256：`23f064c12141193ebd5a4c83c4f8fd569b8f0118560637b9638519f7d51ae0dc`

## 1. 审计范围与方法

通过 GitHub Actions 对锁定 ZIP 做只读 SHA-256 与 ZIP integrity 校验，并导出实际 Gradle/Kotlin/AndroidManifest/backup XML 代码及全仓相关配置命中行。ZIP 共 757 entries，完整性 PASS。审计未修改源码 ZIP、未修改 APP 代码、未读取 Secrets、未连接 Worker/D1、未部署。

## 2. 签名配置的真实契约（已确认）

实际配置位于 `starjump_work/buildSrc/src/main/kotlin/Helpers.kt`：

- `requireLocalProperties()` 优先读取环境变量 `LOCAL_PROPERTIES`（Base64 编码的 Java properties）；若为空才读取项目根目录 `local.properties`。
- 签名参数名称是 `KEYSTORE_PASS`、`ALIAS_NAME`、`ALIAS_PASS`。
- keystore 固定读取项目根目录 `release.keystore`。
- 当 `KEYSTORE_PASS` 存在时创建 release signingConfig，并将它赋给 release/debug buildType。
- 缺少 keystore password 时不创建 release signingConfig，使用 Android Gradle Plugin 默认 debug key（当前 Release APK 审计显示实际产物未签名）。
- 版本 helper 将 `VERSION_CODE=72` 乘以 5，得到 APK versionCode 360。

因此未来恢复签名时，不能只创建一个任意命名的 .p12 文件或只配置密码 Secret。必须按实际 Gradle 契约提供根目录 `release.keystore`，并让 `LOCAL_PROPERTIES` 解码后包含上述三个属性。工作流应从 Secrets 解码 keystore、临时生成 Base64 properties 环境值，签名后运行 `apksigner verify --verbose --print-certs`。本批按用户决定暂缓密钥，不实施这些步骤。

## 3. 多授权保存与迁移风险

源码：
- `app/src/main/java/io/nekohasekai/sagernet/starjump/StarJumpEntitlementStore.kt`
- `app/src/main/java/io/nekohasekai/sagernet/starjump/StarJumpGate.kt`
- `app/src/main/java/io/nekohasekai/sagernet/starjump/ActivationActivity.kt`

确认事实：
1. entitlement 表以独立记录保存管理员、卡片、有效期、状态与 token ciphertext；DAO 实际声明在 `StarJumpEntitlementEntity.kt` 内，不是单独 DAO 文件。
2. `readAll()` 目前仅筛选 `status == "active"`，然后尝试解密；没有按 `expiresAt` 在本地排除已过期记录。因而过期 token 仍可能被送入 `/api/app/links` 的重复 token 参数列表。
3. `saveRedeemed()` 保存新 entitlement 后调用 `migrateLegacyToken(context)`，但不检查该函数的 Boolean 结果；`readAll()` 也调用迁移但忽略 false。迁移失败时旧 SharedPreferences 明文 token 会保留（这避免了失败时删数据），但调用方不会明确报告“旧 token 迁移未完成”。
4. `ActivationActivity` 会检查新 entitlement 的保存 Boolean，但该 Boolean 当前不反映旧 token 迁移是否成功。
5. `StarJumpGate.daysLeft()` 只用 `SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.US)`，且使用设备默认时区；ISO-8601 带 Z/offset 的字符串可能无法解析，SQL UTC 时间字符串也可能按设备本地时区解释。
6. 当前 APP 使用的是旧式 `/api/app/redeem` 与 `/api/app/links` 调用。RC1 分支 APP v2 resolver 是隔离 DEV helper、尚未接入生产 Worker；它支持 SQL datetime 与 ISO/offset 时间解析并 fail-closed，但不能据此推断旧式 redeem API 的实际返回格式。

处理原则：
- 过期过滤与时间解析修复前，先冻结旧式 redeem/links 的真实响应时间格式及“无 expires_at 是否允许”的契约；不得仅凭隔离 DEV helper 推断。
- 迁移 Boolean 应被显式处理，区分“新卡保存成功”和“旧 token 迁移成功/失败”，不能在新授权已落库后简单返回整体失败造成 UI 状态不一致。
- 增加可测试的时间解析单元测试，覆盖 SQL UTC、ISO Z、ISO offset、无效字符串、过期边界和 null 语义；未确认 null 契约前不自行设为永久有效或立即失效。

## 4. Android Backup 与 Keystore 恢复风险（重要）

实际源码：
- `app/src/main/AndroidManifest.xml`
- `app/src/main/res/xml/backup_rules.xml`
- `app/src/main/res/xml/backup_descriptor.xml`
- `app/src/main/java/io/nekohasekai/sagernet/starjump/StarJumpTokenVault.kt`

确认事实：
1. Manifest 设置 `android:allowBackup="true"`。
2. Android 12+ data extraction rules 与旧 full backup descriptor 都包含主数据库 `sager_net.db`；该数据库现含 `starjump_entitlements` 表，因此备份包含 token ciphertext。
3. TokenVault 使用 AndroidKeyStore 中 alias `starjump.entitlement.token.v1` 的 AES-GCM key；该设备 Keystore 私钥/密钥不随普通应用数据库备份导出。
4. APP `device_id` 存在 `SharedPreferences("starjump")`；现有备份 XML 只 include 数据库，不 include 该 SharedPreferences 文件。
5. `readAll()` 对单条解密失败采用 `mapNotNull` 跳过，没有向 UI 提供“备份恢复导致本机 Keystore key 不存在”的明确状态。

风险结论：
- 在新设备/重装恢复场景，数据库 ciphertext 可能被恢复，但 Android Keystore key 与 device_id 不会同步恢复；token 可能无法解密，设备绑定也可能不匹配。用户可能被要求重新激活。
- 不得简单从备份规则中排除整个 `sager_net.db`，因为该数据库还包含代理节点/分组/规则等用户数据，整体排除会破坏现有数据备份价值。
- 当前未进行 Android 真实云备份/设备迁移演练，故这是静态确认的架构风险，不是已观察到的设备故障。

待用户确认/后续设计：
- APP 更换设备或从系统备份恢复时，是否接受重新激活卡密；
- 若要求授权可迁移，需设计安全的设备重新绑定/重新签发流程，不得备份导出 Android Keystore 私钥；
- 不论选择哪种策略，都应让解密失败产生明确可恢复状态，不能静默当作未激活。

## 5. Room 数据库状态

- `SagerDatabase` Room version 8。
- 主配置 DB 明确注册 `MIGRATION_6_7` 和 `MIGRATION_7_8`，没有对该数据库启用 `fallbackToDestructiveMigration()`。
- 6→7 新增 `proxy_groups.starJumpBuiltIn`；7→8 创建 `starjump_entitlements` 表及 admin/card/status 索引。
- 全 ZIP 搜索仍在其他独立 DB builder 中发现 `TempDatabase.kt`、`PublicDatabase.kt` 使用 destructive fallback；这不是本次主配置 DB builder，但应在后续判断它们的数据重要性与升级路径。
- 当前只有此前的 SQLite 合成迁移测试记录；没有真实 Android Room instrumentation 测试。

## 6. 工作流与构建验证

### Compile-only 工作流
- 文件：`.github/workflows/starjump-app-650-build.yml`
- 修改 commit：`ec48f01ffbe79e1770573ebe98bd21f9251379cb`
- 最终 blob：`334673d12758161887763ee399bf68d148be1548`
- 新增后实际运行：Run `46190512250`，Job `141119982783`，结论 success。
- Gradle ARM64 Release 编译成功；APK metadata 检查成功。
- Artifact 列表为空；没有 APK 上传。该结果只证明 compile-only 工作流成功，不代表 APK 可安装。

### Read-only source audit
- 审计工作流 Run `46191040588` success；报告 Artifact `15281711410`。
- ZIP SHA 与锁定值相符；ZIP integrity PASS。

## 7. 本批未执行事项

- 未修改 Kotlin/Gradle/AndroidManifest/backup XML 或原始源码 ZIP。
- 未生成签名密钥、密码文件、证书或 Base64 私钥备份；未配置 GitHub Secrets。
- 未做 Android Room instrumentation、Keystore runtime、真实云备份/恢复、设备迁移或真机安装。
- 未执行 Worker API/D1/Staging/生产测试；未修改 Worker/D1/Cloudflare；未执行 DDL/DML；未部署或合并 PR。

## 8. 下一步顺序

1. 冻结旧式 redeem/links API 的响应字段、时间格式、null/expiry 语义及 Worker 实际接入状态。
2. 由用户确认设备恢复时是否接受重新激活；在此之前不改变整个主数据库备份规则。
3. 为 entitlement expiry parser 与 legacy token migration result 建立单元测试，再做最小范围修复。
4. 补真实 Room instrumentation 迁移测试和 Keystore restore failure 测试。
5. 签名密钥按用户决定暂缓；正式可安装 APK 仍须完成签名、apksigner 验签和真机安装测试。
