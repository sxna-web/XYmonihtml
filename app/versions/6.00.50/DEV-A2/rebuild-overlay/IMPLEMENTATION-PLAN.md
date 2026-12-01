# DEV-A2 重建实施计划（隔离候选）

日期：2026-11-30  
APP 基线：6.00.50 DEV；实际构建输入为恢复后的 DEV-A1 源码 Artifact  
候选分支：`feature/starjump-app-dev-a2-rebuild`  
性质：实施计划与候选代码目录说明，不是已完成的 DEV-A2。

## 1. 输入基线与版本身份

- DEV-A1 恢复来源：Actions Run `46362492204` / Artifact `15351530659`。
- 内层恢复源码 ZIP SHA-256：`aec684469db825c323fc90851b386a4c9530e24f3215e69996065c3cdc1d361c`。
- Workflow 每次从该 Artifact 重新取干净副本，验证 SHA 后才叠加本目录候选文件。
- DEV-A1 原始历史归档和 6.00.50 原始 ZIP 均不覆盖。
- 新 DEV-A2 ZIP/PATCH 必须使用新 SHA，不复用遗失历史包 SHA。

## 2. 影响范围

### APP 源码候选

第一阶段已加入的 overlay：
- `app/src/main/java/io/nekohasekai/sagernet/starjump/StarJumpCatalogV2.kt`：Worker49 schema_version=2 response DTO/parser；拒绝错误类型、越权管理员组、重复身份和非法墓碑；不完整快照不可应用。
- `app/src/main/java/io/nekohasekai/sagernet/database/StarJumpDynamicCatalogEntity.kt`：Room 动态组/节点映射、管理员同步代次、墓碑和 ACK outbox 实体/DAO。
- `app/src/main/java/io/nekohasekai/sagernet/database/SagerDatabase.kt`：Room v9→v10→v11 additive migrations。
- `app/src/test/java/io/nekohasekai/sagernet/starjump/StarJumpCatalogV2Test.kt`：parser tests。
- `app/build.gradle.kts`：只在原工程未声明 JUnit 4.13.2 时补 test dependency。

后续仍须实施的主链路（当前尚未完成）：
- API 请求/响应与 entitlement token 集合管理；
- 多管理员 catalog 原子写入、generation 单调性、同代内容冲突门禁；
- last-known-good 保护与快照提交后 H2 ACK；
- tombstone 精确资源身份、24 小时期限、管理员/设备 scope 隔离；
- H3 cleanup outcome/hash 在同一 Room 事务持久化，WorkManager 重启后复用原 hash；
- ACK 100 条分批、逐事件确认与失败重试；
- FREE/CARD/过期授权语义、手动节点/历史本地节点保护；
- 同步触发点、唯一 WorkManager 周期任务和退避。

### 数据库影响

- 仅 APP 本地 Room 从 v9 增量至 v11；v9→v10 新增 5 张表及索引，v10→v11 增加 canonical ACK bytes BLOB。
- 不重写旧分组、节点、规则、entitlement 数据。
- 映射键包含 deviceId + adminUserId + remote resource ID；pending tombstone/ACK 以 deviceId + eventId 区分设备。
- 删除映射时必须显式按 device/admin/resource scope 操作；禁止 `OnConflictStrategy.REPLACE`，避免 SQLite REPLACE 删除父行并触发级联删除。
- 尚未生成/验收 Room exported schema 与真实 Room instrumentation migration report。
- 不连接 Cloudflare D1，不执行 SQL/PRAGMA/DDL/DML。

### API / Worker 影响

- 目标契约为候选 Worker49 GET `/api/app/groups?schema_version=2` 与 POST `/api/app/groups/ack`。
- Worker 候选已增加 body credential transport v1：POST `/api/app/groups/snapshot`、POST `/api/app/links` 与 POST ACK JSON body 使用 `transport_version=1`、`device_id`、`tokens`；保留旧 query 路由兼容，并拒绝 URL/body 凭证混用。Worker 隔离 CI 已通过。
- APP 客户端仍未切换到 body transport；后续须在 APP 候选中改造网络请求并联测，不得单边移除旧 query 兼容。
- H1/H2/H3 canonicalization 尚未双端冻结；禁止猜测字段白名单/排序/Unicode/数字编码，禁止把整个 HTTP response 直接 hash。
- Worker 候选 ACK 已增加 H2/H3 immutable conflict triggers 与 409 映射，并通过隔离 SQLite/mock CI；尚未在真实 D1 验证 trigger error wrapping、batch rollback 与 D1 SDK 的实际异常文本。APP 不得提前清除 pending。

## 3. 风险与兼容门槛

1. Room v11 migration 若实体 schema 与 SQL 不一致，Room 校验会失败；必须以 Gradle Room compiler 与 exported schema 为证据。
2. Room 10 没有已批准 downgrade migration；未完成备份/升级回滚策略前不得作为可发布 APK。
3. 多管理员必须以 (device, admin, resource) 作为完整作用域，不能只用名称或全局 ID 映射。
4. 快照不完整或 card_groups_error 必须保留 last-known-good，不能把缺组当删除。
5. H2 只能在对应管理员完整快照 Room transaction commit 后发送。
6. H3 hash 必须和精确 cleanup outcome 在同一事务固定；重启后只能读取旧 hash，不可重新计算替换。
7. 24h deadline 未到不得清理/ACK；更高 generation 已恢复的资源不得被旧 tombstone 删除。
8. 过期 entitlement scope 只用于授权清理与 ACK，不恢复 CARD 节点读取；FREE grant 独立处理。
9. 手动节点、其他订阅来源、旧本地组不得被动态目录清理。
10. token 不得写入日志、源码、明文持久化或测试 artifact。

## 4. 回滚与保护

- 候选分支独立保存；main、DEV-A1、原始 ZIP 和 Worker49 候选分支不做 merge/cherry-pick。
- 源码阶段回滚：丢弃本分支 overlay commit，重新从已校验 DEV-A1 Artifact 构建干净副本。
- Room v11 已安装设备的数据库回滚尚无安全 downgrade 方案；发布前必须准备向前修复/备份恢复策略，不能通过清空用户数据作为默认回滚。
- 本轮不部署、不签名、不发布、不改生产 Worker/D1/Secrets。

## 5. 分阶段验收门槛

| 阶段 | 验收项 | 状态 |
|---|---|---|
| P0 | 恢复 DEV-A1 Artifact、SHA、ZIP、原有 6 项测试 | 已完成 |
| P1 | V2 parser、Room v11 additive schema、迁移 SQLite test、DAO scope 与非级联写策略 | 候选编码完成；Python/SQLite、KSP/Room schema、Kotlin test 与 Release Kotlin compile PASS；源码/补丁 round-trip PASS |
| P2 | H1/H2/H3 双端冻结与固定向量 | 阻塞/待协议证据；不猜测 |
| P3 | 原子快照/LKG/代次单调/提交后 H2 | 部分完成：apply+映射+H2 receipt 同事务，JVM 单测通过（`d4b76fe`，CI `jvm_tests=success`）；LKG 调度与 H2 网络发送未实施 |
| P4 | 24h tombstone/H3持久化/WorkManager/逐事件 ACK | 部分完成：墓碑登记（服务端+快照差异）、24h 到期清理、outcome 持久化（`168a9e1`）；H3 hash/ACK 发送、WorkManager 调度未实施 |
| P5 | FREE/CARD/expiry/手动节点保护与触发点 | 部分完成：同步执行/重试分级/WorkManager 周期与前台触发、`:bg`→主进程刷新、分组命名、节点置顶/徽标/自动滚动（含连接中/已连接/连接失败）、H2 版本升级、备份自愈、FREE 领取、空占位组显示规则 |
| P6 | 完整 Gradle、Room instrumentation、设备/进程恢复测试 | 未完成（JVM 门禁只覆盖编译 + 单测） |
| P7 | 新 DEV-A2 ZIP/PATCH 生成、apply round-trip、SHA 和 clean archive | 已完成（Run 46422188244 SUCCESS；Artifact 15378628805 已下载复验） |

## 6. 当前验证证据

- DEV-A1 本地：`python3 -m unittest discover -s app/versions/6.00.50/dev-a1-tests -v`，6/6 PASS。
- DEV-A2 候选 Actions：Run `46422188244`（commit `82c2dc9dd5bc60033fabf6e208a2cb0a76643f57`）全部步骤 SUCCESS；DEV-A1 与 v11 migration Python tests、Room v11 KSP schema、Kotlin unit tests、Release Kotlin compile、patch apply-check/apply/round-trip、source ZIP integrity 与 SHA-256 checks 均通过。Run `46419394130` 是上一轮基线验收。
- 更新 DAO 后的最新源码 commit：`e4e9fabd9d132ad7b0241937ee3b78851dbacf98`；parser tests commit：`e1cf1a2fb36e80fbe027e90ef8e109d622b56c54`；最新 workflow/clean packaging commit 见候选分支 HEAD。
- DAO 已移除 REPLACE，改为 ABORT + 显式 Update；墓碑和 ACK 查询按 device/admin 双 scope。
- 最新 workflow 加入 concurrency group，并在 round-trip diff 前清除 Python bytecode，避免测试副产物污染 patch。

**当前结论：P1 候选代码与源码/补丁交付包已完成隔离 CI 验收；DEV-A2 全功能尚未重建，不是可发布 APK。**


### Roomigrant 兼容性补充（2026-11-30）

- 源码核对发现 DEV-A1 的 `SagerDatabase` 使用 `@GenerateRoomMigrations`（Roomigrant 0.3.4）生成历史迁移/Schema 辅助代码。
- DEV-A2 overlay 必须保留该 import 与 annotation；不能因为显式增加 `MIGRATION_9_10` 就顺手删除原有生成钩子。
- 已在 overlay 的 `SagerDatabase.kt` 恢复该 annotation，并在 `test_room_v10_migration.py` 增加静态断言；最终以KSP/Roomigrant/Room compiler成功为准。


### 第761批 APP Room H2/H3 持久化基础（2026-11-30）

候选分支：`feature/starjump-app-dev-a2-rebuild`

本批新增：
- Room 数据库版本从 10 提升至 11，增加显式 `MIGRATION_10_11`，只向 `starjump_ack_outbox` 添加可空 `canonicalAckBytes BLOB`；旧 outbox 行保留为 NULL，禁止在尚无原始 canonical bytes 时擅自发送或重新计算。
- `persistAppliedGenerationReceipt` 以 Room transaction 保存 H2：generation 不允许回退；同代重放必须同时匹配 snapshot hash 与 canonicalization version；冲突抛出 `H2_RECEIPT_HASH_CONFLICT`。
- `persistCanonicalAckEvidence` 以 Room transaction 一次性保存 H3 原始 canonical ACK bytes、result hash 与版本；重放仅在 bytes/hash/version 完全一致时幂等，冲突抛出 `H3_ACK_EVIDENCE_CONFLICT`。
- 更新离线 SQLite migration test，检查 v10→v11 列、旧行 NULL 保留、原始 bytes 可持久化；Workflow Room schema 生成/验收目标同步到 11。

提交：
- `9a87d837c1cbcb858c1885553f79470dd5bad772`：Room v10→v11 migration。
- `d10551f9e45e0b2c9de883e1800006631c65aebc`：H2/H3 immutable persistence DAO primitives。
- `11aca9b5c17b5943620443710db1e9ac8e8bbdb4`：SQLite migration test updates。
- `c4c15c744b3e822582684c79cb877e7988d0f3e1`：DEV-A2 workflow Room schema version 11.
- `0e447daabd70e2aeff662cf90ac1bfd7c7cb1d87`：README status update.

边界：以上是 Room schema/DAO 基础设施，不代表快照 apply transaction、last-known-good、真实 H2 发送、tombstone cleanup、WorkManager 重启重放或 ACK sender 已完成。H1/H2/H3 canonicalization 双端协议仍未冻结；本批不产生或猜测任何 canonical bytes/hash。须以最新 GitHub Actions 的 Python、KSP/Room compiler、Kotlin test 和 clean patch round-trip 结果为准；不是真机 APK 验证。


### 第761批 CI 与候选源码包验收结果（2026-11-30）

- 最终 Actions Run：`46419394130`，commit `835cf7b1471929e4f5bac22d7d28b417f5287282`，结论 **SUCCESS**。
- 通过步骤：DEV-A1 原有测试；Room v11 离线 SQLite migration test；KSP 生成并校验 Room `11.json`；Kotlin unit tests；`app:compileOssReleaseKotlin`；DEV-A1→DEV-A2 patch apply-check/apply；应用后目录 diff round-trip；source ZIP unzip integrity；SHA256SUMS。
- 候选 Artifact：`StarJump-6.00.50-DEV-A2-Rebuilt-Candidate`，Artifact ID `15378094254`，Actions run 页面：`https://github.com/sxna-web/XYmonihtml/actions/runs/46419394130/artifacts/15378094254`。
- Artifact bundle SHA-256：`1154195b8c35320695cc99f83e6c897ef964455583707f95afd3e782c29e2548`。
- Artifact 内 source ZIP：`StarJump-6.00.50-DynamicGroups-AB-DEV-A2-source.zip`，2,398,838 bytes，SHA-256 `f1fb9af9b238bac8eaad08ff73684d1ade2ede20295c63b9318e8116da0bf817`。
- Artifact 内 patch：`StarJump-6.00.50-DynamicGroups-AB-DEV-A1-to-DEV-A2.patch`，69,174 bytes，SHA-256 `687a95adf36b25f7fbbaf4309e91e680b190f3db45537a798ea611c47e8eee97`。
- 已由 Actions 上传 artifact 后再次下载到隔离检查环境，验证 bundle 内两份 SHA256SUMS 均匹配，source ZIP 可完整解压，并确认包含 Room schema `11.json`。
- 早期 run `46418089837` 的唯一失败是 packaging step 仍引用旧 `10.json` 路径；已在 commit `835cf7b...` 修正为 `11.json`，最终 run `46419394130` 全绿。
- 该 Artifact 是源码 ZIP + patch + checksums，不是 APK；未做真机安装、Room instrumentation 或生产环境验证。


### 第762批 APP body credential transport v1（2026-11-30）

- APP `StarJumpApi.kt` 已加入纯 Kotlin body credential validator 与 JSON body serializer。
- Snapshot：POST `/api/app/groups/snapshot`；Links：POST `/api/app/links`；ACK：POST `/api/app/groups/ack`。三类凭证不再放入 URL query；ACK 仍只发送调用方提供的 hash，不在 APP 侧自行推导。
- Kotlin 单测覆盖 token 去重、非法 device ID、超限 token 集合、空白 token。
- Run `46422188244` / commit `82c2dc9dd5bc60033fabf6e208a2cb0a76643f57`：**SUCCESS**；Kotlin unit tests、Release Kotlin compile、Room v11 schema、patch round-trip、ZIP/SHA256 全部通过。
- Artifact `15378628805`（候选源码 ZIP + patch + checksums）；不是 APK。
- 注意：此批只完成 API client transport 层；尚未接入目录快照持久应用、Room transaction、last-known-good、tombstone cleanup、WorkManager ACK replay。H1/H2/H3 canonicalization 未冻结，禁止生成/猜测 hash。


### 第761批后续：APP body credential transport v1 与重新验收（2026-11-30）

- APP `StarJumpApi.kt` 新增 Worker49 schema v2 snapshot POST、ACK POST 和 links POST；设备 ID 与全部 entitlement tokens 放入 JSON body，`transport_version=1`，不拼接到 URL query。
- links 原调用签名保持兼容，因此 ActivationActivity 既有 `StarJumpApi.links(base(), deviceId(), tokens)` 调用自动走 POST body；groups/ACK API 已提供，但尚未接入完整 Room apply/cleanup/ACK 业务链。
- 新增纯数据凭证 envelope 校验（不依赖 Android mock JSON），验证设备 ID、token 数量、空值和去重。
- 首次测试发现 JVM Android mock 的 `JSONObject.put()` 不可用；已抽出纯 Kotlin `bodyCredentials()` 并修正测试，避免把测试环境限制误判为接口错误。
- 最终 Actions Run：`46422188244`，commit `82c2dc9dd5bc60033fabf6e208a2cb0a76643f57`，结论 **SUCCESS**；Kotlin unit tests、`app:compileOssReleaseKotlin`、patch apply/round-trip、source ZIP 与 SHA 校验均通过。
- Artifact：`StarJump-6.00.50-DEV-A2-Rebuilt-Candidate`，ID `15378628805`，页面 `https://github.com/sxna-web/XYmonihtml/actions/runs/46422188244/artifacts/15378628805`。
- 下载复验后的外层 Artifact SHA-256：`82ba25acd24325eae1d0f4eadb77631251a297a4ca56c3f81adc6fb31aa272a5`。
- 内层 source ZIP：2,399,951 bytes，SHA-256 `96c0e75ef5038cec033fced20eb19d3638519f4a803968f33a1ef3bf59bb41a1`。
- 内层 patch：77,810 bytes，SHA-256 `1b8011324ea4200c075fd7bcf229eb5c5523803aba2a4a8082c575eae773ece6`。
- 外层 ZIP 完整性、内层 SHA256SUMS、source ZIP 完整性均在隔离环境再次验证通过。
- 本 Artifact 仍是源码 ZIP + patch + checksum，不是 APK；没有完成真机安装、Room instrumentation、动态分组实际应用/重启恢复或生产环境验证。

### 第 763 批（`ai/room-apply`）：H2 回执与 H3 24 小时清理（2026-12-01）

- 分支：`ai/room-apply`；父提交 `39e11aa`（写入链路 JVM 门禁 success）。
- `d4b76fe`：H2。新增 `StarJumpCatalogCommit` / `StarJumpH2ReceiptWriter` / `StarJumpH2ReceiptStore`，
  把 preflight 已算好的 H1 回执（generation、snapshot hash、canonicalization version）写入
  `starjump_admin_sync_state`；`classify → apply → persist` 全在一个 Room 事务内，代次回退与同代异
  hash 在写任何行之前 fail closed，完全相同的重放不重写。`StarJumpRoomCatalogApply.commit(...)` 暴露该事务。
- `168a9e1`：H3。新增 `StarJumpTombstoneBookkeeper` / `StarJumpTombstoneCleanup` /
  `StarJumpRoomTombstoneStore`：服务端墓碑保留服务端 `delete_after`；完整快照里消失的本设备映射登记
  本地合成墓碑，期限 `max(server_time, now) + 24h`；资源回归即 supersede（不删除、保留证据），再次消失
  则重新打开（带 H3 resultHash 的行拒绝重开并 fail closed）；到期清理只删除映射表仍然拥有的映射代理，
  独占分组最后删，分组内出现用户自建代理时保留分组并取消远端标记。outcome JSON 稳定（schema/outcome/
  resource/ids），`resultHash` 保持 NULL。
- 未实施：H1/H2/H3 双端 canonicalization 冻结与固定向量；H3 `resultHash`/ACK 发送；WorkManager 触发与
  重启重放；LKG 提升与同步触发点接线（`StarJumpCatalogSyncCoordinator` 仍只到 prepare）。
- 验证：本机离线 Kotlin 2.0.21 编译 + JUnit4（seam 桩）40 项通过（22 tombstone lifecycle + 11 H2 + 6
  applier）；CI `DEV-A2 JVM Gate` 在 `d4b76fe` 上 `jvm_tests=success`（真实 KSP/Room 编译 + 单测）。
  这不是 Room instrumentation、真机、Worker runtime 或生产验证。

### 第 764 批（`ai/room-apply`）：同步执行与 WorkManager 调度（2026-12-01）

需求依据：`docs/release/星跃管理平台V2.5_完整实施验收与最终上线参考指导书`（9.2 同步顺序、9.3 H1 冻结门槛、
3.5.4 同步保护与触发点）。

- `StarJumpCatalogSyncRun`：执行一次完整快照 —— commit（apply + H2 回执 + 墓碑登记）→ H3 24h 清理；
  被拒绝/不完整快照不进入 commit，也不触发清理；清理失败保留已提交结果只重试清理。
- `StarJumpCatalogSyncPolicy`：稳定错误码 → 处置分级（RETRY / WAIT_FOR_USER / NEXT_CYCLE），
  未知码一律等下一周期，不做热重试。
- `StarJumpRoomCatalogSync`：Room 绑定（每阶段独立事务）。
- `StarJumpCatalogSyncWorker` + `StarJumpCatalogSyncScheduler`：`:bg` 进程唯一周期任务 15 分钟
  （`ExistingPeriodicWorkPolicy.UPDATE`）+ 唯一即时任务（`KEEP` 合并），沿用现有订阅更新器的
  `RemoteWorkManager` 模式；网络约束 + 指数退避。
- 触发点：卡密激活成功后即时同步；`StarJumpGate`（APP 现有启动钩子）安装周期任务并注册节流的
  前台恢复触发。未修改 StarJump 包以外的 Activity/Application 源码。
- **不发送 ACK**：H1 profile 未冻结（指导书 9.3），本批只持久化 H2 回执；`StarJumpApi.acknowledge`
  仍无调用方。
- 验证：本机离线编译 + JUnit（seam 桩）52 项通过；CI `DEV-A2 JVM Gate` 对 `73ace15` 的结论见会话记录。
  不是 Room instrumentation、真机、Worker runtime 或生产验证。

### 第 765 批（`ai/room-apply`）：`:bg` → 主进程刷新通知（2026-12-01）

需求依据：指导书 3.5.4「后台 `:bg` 进程提交同步结果后，须通过应用内非导出通知机制使主进程刷新分组、
节点和选择状态」。

- `StarJumpCatalogSyncNotify`：`:bg` 提交成功后发应用内非导出广播；只带本地分组 id，不带 token/管理员身份/
  节点内容；主进程收到后重读 Room，并用 `GroupManager.postUpdate/postReload/groupRemoved`（APP 自身在订阅
  更新后使用的同类通知）刷新。
- `StarJumpCatalogRefreshPlan`（纯逻辑）：区分「24h 清理真的删除的本地分组」与「仅需重绘」（节点清理、
  保留用户代理而保留的分组、retained 结果）；7 项 JVM 单测保证保留下来的本地分组不会被 UI 移除。
- 清理报告新增 `localGroupId`；「分组因含用户代理而保留」改用独立 `UNMAPPED` 结果，不再复用 `DELETED`。
- 接收器只在主进程安装一次（复用 `StarJumpGate` 启动钩子），不新增 Manifest receiver、不改 UI 源码。

未验证：`:bg`/主进程真实跨进程投递、UI 刷新效果（真机）；未做 Room instrumentation。

### 第 766 批（`ai/room-apply`）：已确认产品规则落地（命名/节点规则/H2 升级）（2026-12-01）

用户 22:21–22:40 拍板：分组名 APP 本地生成（`星跃N` 每管理员从 1、`星跃免费`、多管理员后缀 `·id后两位`）；
手选节点一直置顶、最低延迟第二、刷新自动滚到置顶项；状态标识彩色圆点+文字（已选中/连接中/测速中/
已连接·测速中/连接失败）；H2 冻结前允许同代版本升级；备份恢复改用同步入口自愈；FREE 领取入口放激活弹窗；
ACK 发送器等冻结。规则全文见 `docs/app/versions/6.00.50/APP_动态分组A+B_已确认产品规则与后续AI实施指引_2026-12-01.md`。

本批代码：`StarJumpGroupNaming` + applier 接线、`StarJumpNodeRanking`（纯排序/状态）、`StarJumpH2ReceiptWriter`
的 `preFreezeVersionUpgrade` + Room 覆盖路径；19 项新增单测（命名 5、节点 7、H2 2、applier 免费组等）。
未落地：节点列表 UI（需 overlay `ConfigurationFragment`）、备份自愈、FREE 领取。

### 第 767 批（`ai/room-apply`）：备份自愈 + FREE 领取（2026-12-01）

用户拍板（22:40）：备份恢复 **B 自愈**、FREE 领取入口 **A 激活弹窗**。

- `StarJumpSyncMetadataRecovery` + `StarJumpRoomCatalogSync.recoverRestoredProfile`：仅当「本设备远端映射为 0 且
  存在同步元数据」时，在 commit 前清理本设备的 sync state / tombstone / outbox；不触碰代理、分组、规则、手动节点。
  DAO 增加按设备计数与删除语句；事务内二次判定。
- `StarJumpApi.freeGrant`：POST `/api/app/free-grant`（body `{code, device_id}`），按 Worker 候选契约解析
  `admin_user_id/admin_name/already_granted`，错误码透传（`ADMIN_SHARE_CODE_NOT_FOUND`、`FREE_GROUP_DISABLED` 等）。
- `ActivationActivity`：管理员弹窗新增「领取免费分组」，成功后 `ensurePeriodic` + `requestImmediate`。
- 验证：本机桩编译 + JUnit **78 项**；CI 见会话记录。未做真机与真实 Worker 联调。

### 第 768 批（`ai/room-apply`）：节点列表置顶/状态徽标/自动滚动（2026-12-01）

用户拍板（22:40）：手选节点一直置顶、最低延迟第二、刷新自动滚到置顶项、彩色圆点+文字状态标识。

- 纯逻辑：`StarJumpNodePinning`（置顶，其余顺序不变）、`StarJumpNodeRanking`（延迟序 + 状态优先级
  `失败>连接中>已连接·测速中>测速中>已连接>已选中`，新增 `已连接`）、`StarJumpNodeLiveStatus`
  （主进程内的逐节点 测速中/连接中/已连接 注册表，重启即清空）。
- UI overlay：`layout_profile.xml` 增加 `starjump_badge`（彩色圆点+文字）；`ConfigurationFragment`
  的 `reloadProfiles()` 置顶手选节点并滚到该行，`ConfigurationHolder.bind()` 按
  `StarJumpNodeRanking.status(...)` 渲染徽标；点选节点时标记“连接中”，连接后由流量更新触发重绑显示“已连接”。
- `AutoNodeStartup`：测试前后发布/清除“测速中”并持久化一次以触发行重绑；批结束时清空注册表。
- 边界：手动测速有测试对话框遮挡，不额外发布状态；连接失败徽标暂无连接失败事件源（保留 Phase.FAILED）；
  未做真机视觉验收。

### 第 769 批（`ai/room-apply`）：空占位分组显示规则（2026-12-01）

- `StarJumpGroupVisibility`（纯规则）：远端分组始终可见；本地空占位组在远端分组出现后隐藏，但含手动节点时保留；
  其它空本地/历史分组有节点才显示；选中组消失时优先有节点的远端组。
- `ConfigurationFragment.GroupPagerAdapter.reload()` 使用该规则（overlay 内）。
- 10 项 JVM 单测；本机桩编译 + JUnit **94 项**。

### 第 770 批（`ai/room-apply`）：连接状态徽标（连接中/已连接/连接失败）（2026-12-01）

- `StarJumpNodeLiveStatus`：连接相位改为“单节点”语义——同一时间只有一个节点处于 连接中/已连接/失败，
  设置新相位时清除其它节点的连接相位但保留“测速中”；`markTested` 只清测速标记。
- overlay `SagerConnection.kt`（181 行 DEV-A1 原文 + 钩子）：`stateChanged` 时把
  `Connecting/Connected/Stopped(msg!=null)` 映射为连接中/已连接/连接失败（正常 Stopped 清除连接相位），
  并请求分组列表重绘。连接失败此前无事件源，现由该钩子提供。
- 测试：live status 新增 2 项（单连接相位、测速完成不覆盖连接态）；本机 96 项通过。
- 仍未验证：真机上的重绘时机与徽标闪烁；连接失败文案以服务端错误为准（现有 `profileStatus` 显示）。
