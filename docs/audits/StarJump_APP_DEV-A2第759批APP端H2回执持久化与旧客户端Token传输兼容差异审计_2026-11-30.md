# 第759批｜APP端H2回执持久化与旧客户端Token传输兼容差异审计

- 日期：2026-11-30
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-759
- 状态：APP_SOURCE_REVERIFIED / H2_APP_IMPLEMENTATION_BLOCKED / TRANSPORT_MIGRATION_NOT_IMPLEMENTED / P2_BLOCKED
- 仓库：`sxna-web/XYmonihtml`
- main基线：`43f376aec8ec5622f2204c7b92da7b640bfc4265`
- APP P1候选分支/提交：`feature/starjump-app-dev-a2-rebuild` / `9c52444f684d58e3e4c685cffd0e4e5f67b423eb`
- Worker候选分支/HEAD：`feature/starjump-worker-dynamic-groups-ab` / `69e6d87861c065d03075be92b98b7bd32f7e8679`

## 1. 源码身份与完整性

重新下载GitHub Actions Artifact 15356875728：
- 外层Artifact ZIP SHA-256：`4fd83d145a93cd8d924828f98549178e22806ae08c21b3b0c9c4ca47008a5374`，与历史记录一致。
- 内层源码ZIP SHA-256：`229ab65f28777d64ac9a84f020f5e58d84d4fbdb35d9c564b5a48cf6230d57d6`，与历史记录一致。
- Artifact内含source ZIP、DEV-A1→DEV-A2 patch和SHA256SUMS；内层源码ZIP解包后复核目标文件。
- 本批没有修改源码ZIP或APP候选分支。

## 2. APP API真实实现

源码：`app/src/main/java/io/nekohasekai/sagernet/starjump/StarJumpApi.kt`

实际方法只有：
- `redeem()`：POST旧式redeem JSON body；
- `resolve()`：GET resolve query；
- `links()`：GET `/api/app/links`，device_id与重复token均放URL query；
- `version()`：GET版本信息。

确认没有：
- Groups V2 snapshot API；
- Groups ACK POST API；
- applied_generations / event ACK DTO；
- transport_version / body credential模式；
- Authorization Bearer或其他header凭证迁移；
- ACK 409专用冲突解析与重试。

`links(base,deviceId,tokens)` 会过滤空白token并distinct后拼入重复`token=` query。故当前客户端仍存在Bearer凭证进入URL query的暴露面；本批不单边更改，以免破坏旧Worker兼容。

## 3. APP H2回执持久化核验

源码：`app/src/main/java/io/nekohasekai/sagernet/database/StarJumpDynamicCatalogEntity.kt`、`SagerDatabase.kt`。

Room v10已新增：
- `starjump_admin_sync_state`：device/admin主键，保存appliedGeneration、snapshotHash、canonicalizationVersion及时间字段；
- `starjump_pending_tombstones`：device/event主键，保存墓碑scope、status、cleanupOutcomeJson、resultHash、canonicalizationVersion；
- `starjump_ack_outbox`：device/event主键，保存admin/generation/resultHash/canonicalizationVersion/cleanupOutcomeJson/attempts/status。

这些属于数据结构预留，不等于H2业务链已实现。全源码调用点检索确认：
- `insertPendingTombstones`、`insertAckOutbox`、`pendingAckOutbox`、`updateTombstoneOutcome`、`updateAckAttempt`只有DAO声明，没有业务调用方。
- 没有Groups V2同步Repository或应用快照事务；
- 没有在同一Room transaction中提交完整目录映射与admin sync state的实现证据；
- 没有H2回执发送与ACK响应处理链；
- 没有WorkManager H2 retry/replay worker或进程启动恢复入口。

H2最重要的事务语义尚未被APP实现证明：完整快照写入失败时不能推进generation/写回执/发送ACK；只有完整Room transaction commit之后才允许持久化并发送H2；网络超时或进程重启必须从已提交Room状态重放同一(device,admin,generation,H1 snapshot_hash)，不能重新生成并覆盖。

## 4. ACK outbox不可变重放缺口

现有outbox仅保存`resultHash`、`canonicalizationVersion`和`cleanupOutcomeJson`，没有专门的canonical UTF-8 bytes/原始请求字节列，也没有不可变重放API/worker。

`cleanupOutcomeJson`是普通文本字段，当前没有源码证明它必然是JCS canonical bytes，也没有证明重启/升级后会原样重放同一字节序列。因此不能把“存了JSON和hash”当成精确重放已实现。

DAO的`updateTombstoneOutcome`与`updateAckAttempt`按device/admin/event更新，但没有expectedStatus/rowVersion条件；当前也没有原子claim/lease，尚未证明多进程/重复Worker时同一事件只有一个执行者。

## 5. H1 parser边界与测试

源码：`app/src/main/java/io/nekohasekai/sagernet/starjump/StarJumpCatalogV2.kt`。

- 当前是严格schema parser，不是H1/H3 canonicalizer；
- integer使用`BigDecimal.toBigIntegerExact()`，然后仅检查Long bitLength；
- 因而数值等价的`1.0`、`1e2`会被接受，不符合只允许JSON整数词法；
- 未限制JavaScript safe integer ±(2^53−1)，APP可接受Worker JS无法精确表达的数值。

现有`StarJumpCatalogV2Test.kt`包含12个parser测试，覆盖字符串generation、分数port、Long overflow、重复身份、管理员越权和快照完整性等；没有发现H2事务、rollback/no ACK、同代异H1冲突、Room重启重放、ACK outbox原样字节重放或token body transport测试。历史P1 CI的12/12只证明现有parser测试，不是H2验收。

## 6. WorkManager与多进程

- 源码搜索发现的WorkManager业务任务为订阅自动更新`SubscriptionUpdater`；没有H2 receipt retry、H3 cleanup或ACK outbox replay Worker。
- Manifest中QuickToggleShortcut、后台Service、BootReceiver等运行在`:bg`进程；存在Room MultiInstanceInvalidationService，但它不是跨进程业务锁。
- selectedProxy相关多进程选择协调仍缺SelectionCoordinator；本批不实施H3清理。

## 7. APP↔Worker旧客户端传输兼容矩阵

| 能力 | APP 6.00.50 DEV-A2 P1 | Worker候选49 | 状态 |
|---|---|---|---|
| Groups V2 snapshot | 无API方法 | GET `/api/app/groups?schema_version=2`，device_id/token来自query | APP未接线 |
| Groups ACK | 无API/DTO | POST `/api/app/groups/ack`，凭证来自query，applied/acks在JSON body | APP未接线 |
| Links | GET，重复token query | GET query兼容处理 | 已有旧式调用，凭证仍在URL |
| 新body凭证模式 | 无 | 无transport_version/body credentials协商 | 未实现 |
| 旧query兼容退役策略 | 当前APP仍依赖query links | Worker保留query模式 | 不得单边删除 |
| 409冲突重试 | 无ACK 409处理 | H3异hash尚无稳定专用409 | 未实现 |

协议候选v0.1提出新模式：
- Groups snapshot：`POST /api/app/groups/snapshot`，body携带transport_version/device_id/tokens；
- Groups ACK：保留POST ACK，body携带transport_version/device_id/tokens及applied/acks；
- Links：新增`POST /api/app/links` body模式；
- 旧query入口兼容保留；新body模式若query同时出现凭证必须拒绝，不能fallback。
但这些只是候选协议设计。当前APP与Worker源码均未实现新路由、transport_version协商或body凭证读取。

必须按“先Worker兼容新增、后APP切换、最后单独退役旧query”的顺序推进。旧APP持续query调用期间不得移除旧入口；未证明最低APP版本和调用量前不得臆定退役时间。Links partial-token、Groups完整token-set、ACK过期token tombstone scope及FREE grant scope必须分别保留，不能统一成一种授权逻辑。

## 8. 本批端到端阻塞清单

1. APP Groups V2 GET API/DTO/响应解析调用；
2. H1 RFC 8785 JCS canonical bytes与SHA-256；
3. 完整目录Room原子快照应用和last-known-good保护；
4. H2 commit-after-transaction receipt持久化与同代异hash本地冲突；
5. Room rollback/no receipt/no ACK与进程重启原样重放；
6. ACK outbox持久化canonical bytes、immutable replay与多进程claim/lease；
7. APP ACK POST、逐事件ACK、稳定409解析与重试；
8. Worker同代异H1原子冲突保护、H3异hash保护与专用409；
9. Groups/ACK/Links body transport双端兼容协商；
10. JSON整数词法和JS safe integer边界测试；
11. D1/workerd、Room instrumentation、APP真机端到端测试。

## 9. 授权、风险与回滚边界

本批为只读源码复核和文档归档：
- 未修改APP业务源码、Worker、API、DDL、Room migration、Secrets；
- 未连接真实D1、未执行SQL/PRAGMA/DDL/DML；
- 未部署、merge、cherry-pick；
- 未更改旧客户端query行为；
- 无代码回滚事项。

APP-GROUP-SYNC-003、APP H2/H3业务实现和Worker handler改动此前被明确列为需单独授权。本次“继续”仅用于只读审计和文档归档，没有扩大解释为业务代码修改授权。

## 10. 下一步

- 首先需要用户明确授权：是否允许在隔离候选分支实施APP Groups V2/H1/H2与Worker body transport/H2/H3冲突保护（不含真实D1/生产部署）。
- 获得授权后先拆分最小可验证批次：A. APP API/DTO与body transport；B. H1 canonicalizer和固定向量；C. Room原子快照/H2回执；D. ACK outbox原始canonical bytes与durable replay；E. Worker原子冲突保护与409；F. 双端隔离E2E。
- 未获授权时只可继续文档与静态核查；P2/H1/H2/H3保持BLOCKED / NOT FROZEN，H3 cleanup保持BLOCKED。
