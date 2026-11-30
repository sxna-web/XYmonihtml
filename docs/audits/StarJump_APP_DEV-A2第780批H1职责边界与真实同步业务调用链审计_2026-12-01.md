# 第780批｜H1职责边界与真实同步业务调用链审计

- 日期：2026-12-01
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-780
- 状态：H1_VECTOR_INTEROP_VERIFIED / APP_PRODUCER_IMPLEMENTED_NOT_CALLED / WORKER_OPAQUE_RECEIPT_CURRENT / H1_PROFILE_NOT_FROZEN
- APP候选分支：feature/starjump-app-dev-a2-rebuild
- APP HEAD：b9841d5e0c62cd2f2752d6e096db50671481fb03
- APP CI：Run #171 / 46529808716 / SUCCESS；106/106 JUnit
- Worker候选分支：feature/starjump-worker-dynamic-groups-ab
- Worker HEAD：7c98184bfc0f830ab8dbb87a0dbec2639cd8c73f
- Worker H1 CI：Run #76 / 46520776119 / SUCCESS；H1 canonicalizer 14/14
- 本批范围：只读源码/协议审计与文档补充；无业务代码、API、DDL、Room schema、workflow修改。

## 1. 本批目标

承接第779批未决事项：
1. 明确H1由APP生成、Worker只存储调用方hash，还是Worker在ACK时重新计算并验证。
2. 重新核对APP真实Groups V2→H1调用链与Worker ACK实际语义。
3. 将推荐职责边界、信任模型、冻结前剩余门槛写入协议文档；不擅自冻结H1。

## 2. APP侧源码事实

从APP候选分支读取：
- `StarJumpApi.kt`
- `StarJumpCatalogSyncCoordinator.kt`
- `StarJumpCatalogPreflight.kt`
- `StarJumpH1Canonicalizer.kt`
- `StarJumpRemoteOwnershipStore.kt`

确认路径：
1. `StarJumpCatalogSyncCoordinator.prepare(context, base, deviceId)`先校验deviceId。
2. `StarJumpEntitlementStore.readAllStrict(context)`读取完整保留凭证；任何读取失败整体拒绝。
3. `StarJumpRemoteOwnershipStore.readAllStrict(deviceId)`读取device-scoped显式remote group/node map和本地group flags/proxy parent关系；异常/不完整整体fail closed。
4. `StarJumpApi.groups(base, deviceId, tokens)`以POST body transport_version=1请求`/api/app/groups/snapshot`，schema_version=2；tokens不进入URL query。
5. `StarJumpCatalogV2.parseResponse`解析并执行完整性门禁；`StarJumpCatalogPreflight.prepare`校验credential/admin/catalog scope、ownership snapshot与Planner keys一致。
6. `StarJumpSnapshotApplyPlanner.build`生成纯内存plan；Preflight按admin从plan中的validated remote groups生成H1 canonical bytes与SHA-256。
7. 返回`StarJumpPreparedSnapshot`，包含snapshot、plan、只读ownership snapshot及每admin H1 receipt。

边界：
- H1计算发生在APP preflight；receipt仅在内存中，尚未写Room。
- Coordinator仅有定义和测试seam；在app/src/main没有Activity、Repository、Worker或WorkManager生产调用者。
- 没有Room atomic apply、H2 durable receipt/outbox、ACK业务调用者或H3 cleanup caller。
- 当前Coordinator是“可调用准备器”，不是已运行的同步服务。

## 3. Worker侧源码事实

从Worker候选分支读取：
- `app-groups-h1-canonicalizer.mjs`
- `Worker.js`中的`appCatalogV2Response`、`appGroupsForDeviceV2`、`appGroupsAckForDevice`和路由分发。

确认：
1. Worker目录响应构造`catalogs[]`（admin_user_id、generation、groups），没有返回H1 hash或canonical bytes。
2. `app-groups-h1-canonicalizer.mjs`独立实现H1规范并由Node golden tests调用；Worker.js没有import或调用该模块。
3. ACK body接收`applied_generations[].snapshot_hash`，校验64位小写hex、设备授权scope与generation范围，然后写入`app_device_admin_sync_state`。
4. ACK handler不接收canonical bytes/完整客户端目录，也不调用H1 canonicalizer重算内容。
5. 当前ACK允许generation不大于服务端当前generation；若服务端目录已推进，Worker无法仅凭当前状态重建旧generation的完整目录hash。
6. 同代不同hash保护来自候选DB guards/冲突测试；它能阻止同一receipt被静默改写，但不证明调用方提交的hash对应真实目录内容。
7. Groups snapshot/ACK使用body transport v1并拒绝混用query凭证；旧query兼容路由仍存在。

## 4. H1职责建议（尚待项目负责人确认）

**推荐维持APP生成H1、Worker接收并持久化opaque caller hash，不在当前ACK路径内增加Worker重算。**

理由：
- H1描述的是APP完成本地完整目录应用所对应的内容摘要；APP必须在本地快照与Planner输入一致的边界计算。
- 当前ACK只携带admin/generation/hash，不携带canonical bytes或目录内容；Worker没有可直接验证的客户端应用结果。
- Worker当前目录GET响应不附带H1；Worker canonicalizer模块已独立通过golden vectors，可作为跨实现一致性测试器，但目前不是Worker.js生产运行路径。
- 若要求Worker重算，必须先重新设计：Worker如何取得与APP完全相同的目录投影、如何验证同一generation、如何避免ACK时目录并发变更、如何处理客户端应用了旧generation而服务端已推进，以及相应的D1 batch CAS/性能/兼容测试。不能只在现有ACK handler中临时调用canonicalizer。
- H1 hash不是身份凭证、授权令牌或服务器证明；在此建议模型下它是APP报告的本地应用摘要。Worker的授权与清理门禁仍必须依靠服务端device/admin scope、generation/event约束和独立H3结果协议，不得把caller hash当作安全证明。

该建议不等于已经获得协议冻结批准。项目负责人确认前，H1 profile与implementation contract保持CANDIDATE / NOT FROZEN；不改API行为、不部署、不写Room、不ACK。

## 5. 真实业务调用链下一阶段设计

冻结前/实施前应形成以下明确分层：

`Scheduler/Worker`
→ 调用Coordinator.prepare（凭证、ownership、Groups V2、Parser、Planner、H1）
→ Room transaction开始
→ 在事务内重新读取并核对ownership映射完整行，防止prepare后本地数据竞态
→ 按显式remote ID map更新/新增本地group/node及ownership maps；只处理服务端明确tombstones；保留手动/其他来源/其他admin资源
→ 在同一事务内持久化H2 applied receipt与可靠重放所需outbox状态
→ transaction commit
→ commit成功后才发送ACK；响应需核对device_id与回执计数/范围
→ ACK超时/进程重启时从durable receipt/outbox原样重放，不重算覆盖hash。

失败边界：
- H1完整性门禁失败：不进入Room事务，保留last-known-good。
- ownership revalidation失败：整批回滚。
- 任一Room写入/receipt持久化失败：整批回滚，不ACK。
- Room commit成功但ACK失败：本地receipt/outbox保留，后续幂等重放。
- H3 cleanup独立于H1/H2；H3未完成其独立profile、严格Chain BLOB扫描和跨进程选择保护前继续BLOCKED。

当前尚无生产Scheduler/Worker caller、Room apply、H2 outbox/ACK或H3 caller；上述仅是目标调用链，不是已实现功能。

## 6. Room instrumentation与备份恢复门槛

- 现有候选CI有JUnit、Room/KSP schema与Release Kotlin compile证据；未证明真实Room transaction rollback、外键级联、进程重启、并发和AtomicFile多进程锁。
- 需建立Android instrumentation/Room testing环境，至少覆盖：事务中途注入异常全回滚、H2 receipt不泄漏、group/node map与本地父子行一致、prepare与apply间映射被修改时拒绝、两个进程并发首次创建device identity只得到同一ID、AtomicFile写入中断恢复。
- 旧profile backup import会reset proxy_groups/proxy_entities并通过FK级联删除ownership maps；sync_state/pending/outbox可能残留。策略A（阻止旧profile reset并提供明确恢复拒绝/提示）与策略B（完整导出/导入ownership与ID remap）尚待用户确认。未确认前不得改backup import，不得按name/URI重新认领。
- noBackupFilesDir AtomicFile identity仅有候选CI编译/JUnit证据；多进程文件锁和崩溃恢复尚未instrumentation验证。

## 7. 测试与验证证据

本批未新运行测试。引用既有候选CI：
- APP Run #171：106/106 JUnit通过；H1CanonicalizerTest 11/11；Room/KSP与Release Kotlin compile成功；源码ZIP/PATCH round-trip与Artifact上传成功。
- Worker Run #76：H1 canonicalizer Node tests 14/14；H1-01..07 golden bytes/SHA一致；adapter 15/15、handler integration 173/173、SQLite ACK compatibility 6/6。
- Worker lifecycle Run #328 SUCCESS。
- 所有以上均为候选分支CI/Node/SQLite证据，不是生产Cloudflare Worker、真实D1、真机或APP↔Worker生产E2E验证。

## 8. 结论与下一步

- H1-01..07 golden vectors：VERIFIED。
- APP/Worker canonicalizer候选实现：候选CI VERIFIED。
- 推荐职责：APP生成H1，Worker把hash作为opaque caller receipt存储；Worker独立canonicalizer用于互操作测试，不在Worker.js运行时重算。
- 职责推荐待项目负责人确认；H1仍NOT FROZEN。
- APP真实业务调用者、Room atomic apply、H2 durable receipt/commit后ACK、Room instrumentation均未实现。
- 旧profile backup恢复策略A/B待用户决定。
- 下一批优先：记录/取得H1职责决策；然后补齐Room instrumentation与backup restore决策；在H1冻结前不写Room业务数据/H2 ACK，H3继续BLOCKED。

## 9. 安全边界

本批未修改APP/Worker业务代码、API、DDL、migration、Room schema、workflow；未连接真实D1、未执行SQL/PRAGMA/DDL/DML、未读取Secrets、未部署、未merge/cherry-pick；未写Room、未发送ACK、未执行H3 cleanup；未生成APK。
