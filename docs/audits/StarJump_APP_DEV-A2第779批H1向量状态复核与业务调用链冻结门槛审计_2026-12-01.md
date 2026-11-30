# 第779批｜H1向量状态复核与业务调用链冻结门槛审计

- 日期：2026-12-01
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-779
- 状态：H1_VECTORS_01_TO_07_VERIFIED / H1_PROFILE_NOT_FROZEN / BUSINESS_CALLER_MISSING
- APP候选HEAD：b9841d5e0c62cd2f2752d6e096db50671481fb03
- APP CI：Run #171 / 46529808716 / SUCCESS
- Worker候选HEAD：7c98184bfc0f830ab8dbb87a0dbec2639cd8c73f
- Worker H1 CI：Run #76 / 46520776119 / SUCCESS
- Worker lifecycle CI：Run #328 / 46520776000 / SUCCESS

## 1. 本批目标

复核H1-01..07的最新双端golden evidence、APP/Worker当前候选CI，以及第775-778批后APP实际Groups V2→Planner→H1业务入口变化；明确哪些证据足以支持冻结、哪些仍阻塞。

本批只读审计和协议状态归档；不修改APP/Worker业务代码、API、Room schema/DAO、DDL或workflow；不写Room、不ACK、不cleanup、不连接真实D1、不读Secrets、不部署、不merge/cherry-pick。

## 2. H1-01..07向量状态

当前main中的hash-vectors/pending/H1-01.json至H1-07.json均标记status=verified，且各文件包含APP与Worker独立实现/测试commit、test name与expected canonical bytes/SHA。

| Vector | canonical bytes | SHA-256 | 状态 |
|---|---:|---|---|
| H1-01 | 457 bytes | 9b84b179f52e3f9f9935a64a3a798406787d5f8ba855cd82a3863c939736216f | verified |
| H1-02 | 616 bytes | 048ac3abaac20ac72dc4445ec3262c3b27fe633c3b0b5ed1b693af0ef85b49ba | verified |
| H1-03 | 488 bytes | 560bb5d3116e9e461d3b257a000fd3e9a6957b3e5cacdd959b50723d5fe39eef | verified |
| H1-04 | 457 bytes | e2128df7b42daf1b43daf00cd916de17f0d48cc8ceea46e623a3b3ba334c869a | verified |
| H1-05 | 464 bytes | 8d3d429a4ce1157a2f343a9a8d37a6d242bc20baa2869af9c4f45729d820130f | verified |
| H1-06 | 930 bytes | 832bc9d048c84b04dc95d424c188729bb52d2fbb778d9b9d72cf35b302946290 | verified |
| H1-07 | 930 bytes | 832bc9d048c84b04dc95d424c188729bb52d2fbb778d9b9d72cf35b302946290 | verified |

H1-06/07为相同语义数据的数组顺序反转对，canonical bytes和SHA完全相同。

### APP当前证据

- APP DEV-A2 Run #171：46529808716；Job 142240600980；HEAD b9841d5e0c62cd2f2752d6e096db50671481fb03；SUCCESS。
- JUnit总计106/106；StarJumpH1CanonicalizerTest 11/11，0 failures/errors/skipped。
- Room/KSP schema、Release Kotlin compile-only、source/patch round-trip、ZIP integrity和Artifact upload成功。
- Candidate Artifact 15432650152已核验；它是源码ZIP/PATCH，不是APK。

### Worker当前证据

- Worker Auth49 Run #76：46520776119；Job 142208629180；HEAD 7c98184bfc0f830ab8dbb87a0dbec2639cd8c73f；SUCCESS。
- 日志明确输出H1-01..07 canonical bytes与expected SHA：
  - H1-06/H1-07 permutation pair test通过；
  - H1-01..05 golden bytes test通过；
  - H1 canonicalizer Node tests 14/14。
- 同一run的adapter mock tests 15/15、Worker handler integration 173/173、SQLite ACK compatibility tests 6/6。
- Worker lifecycle Run #328 / 46520776000同HEAD SUCCESS；SQLite-only schema/immutable H2-H3 conflict guards及其他候选步骤成功。
- 这些都是候选CI/Node/SQLite证据，不是生产Cloudflare Worker runtime或D1验证。

## 3. 第775-778批后的APP真实代码调用链

从Run #171最终DEV-A2源码ZIP 807 entries解包后检索完整app/src/main与app/src/test：

已存在的可调用preflight路径：
1. StarJumpCatalogSyncCoordinator.prepare(context, base, deviceId)
2. EntitlementStore.readAllStrict()
3. StarJumpRemoteOwnershipStore.readAllStrict(deviceId)
4. StarJumpApi.groups(base, deviceId, tokens)
5. StarJumpCatalogSyncCoordinator.prepareFrom(...)
6. StarJumpCatalogPreflight.prepare(...)
7. StarJumpSnapshotApplyPlanner.build(...)
8. StarJumpH1Canonicalizer.canonicalBytes()/sha256Hex()
9. 返回PreparedSnapshot，包含snapshot、Plan、H1 receipts、完整只读ownership rows。

关键边界：
- API/凭证/ownership/Planner/H1在Coordinator/Preflight中已接线；不再只是孤立canonicalizer单元测试。
- StarJumpCatalogSyncCoordinator在app/src/main只出现定义，无Activity/Worker/Repository生产调用者；测试仅调用prepareFrom seam。
- StarJumpH1Canonicalizer在生产代码中由StarJumpCatalogPreflight调用；实际Coordinator.prepare没有业务调用者。
- 尚无StarJump专用WorkManager/CoroutineWorker调度器。
- 尚无Room原子应用器；PreparedSnapshot未写入Room。
- 尚无H2 receipt/outbox持久化调用链或ACK发送调用者。
- 尚无H3清理调度/调用者；H3保持BLOCKED。

因此当前真实状态是“API→严格预检→Planner→H1的可调用协调器已实现，但尚未被应用业务入口调用；没有本地应用/ACK闭环”。

## 4. H1冻结状态判定

**H1-01..07向量互操作：VERIFIED。**

**H1 profile：仍为CANDIDATE / NOT FROZEN。**

理由：
1. APP/Worker golden bytes与SHA证据已齐，H1 canonicalizer负向/边界测试已有双端证据。
2. APP coordinator/Preflight已生成同一validated snapshot对应的H1 receipts，但没有生产调用者。
3. 没有Room原子应用、last-known-good提交边界、H2 durable receipt/outbox与commit后ACK路径。
4. H1 candidate profile明文冻结门槛还要求完整业务调用链审计；目前只有preflight coordinator，没有真正同步Worker/应用流程。
5. Worker H1 canonicalizer模块由独立Node测试验证；Worker.js未调用它。候选协议将H1定义为APP侧根据完整目录生成并提交的摘要，Worker目前接收/持久化调用方hash，不重算H1。是否把这一点明确为最终协议决定，仍需协议负责人确认，不能擅自改变API。

## 5. 协议文档历史陈述冲突

H1-CANONICALIZATION-PROFILE-CANDIDATE-v1.md的第12.4/12.5历史段落仍写“H1-01..05 pending”或早期Run状态；这些是第772批以前的历史陈述，与第773批向量verified状态及当前Run #171/#76不一致。

本批建议追加一节明确“当前状态覆盖历史阶段状态”，不删除历史记录、不把profile改成FROZEN。实施契约文档顶部的APP/Worker branch HEAD和“canonicalizer尚不存在”描述也需要补充当前Coordinator状态。

## 6. 下一步

1. 修订H1 profile/implementation contract的历史状态说明：明确H1-01..07均verified；当前APP Coordinator有API→H1 preflight路径，但没有生产调用者；H1仍NOT FROZEN。
2. 明确协议决策：H1由APP生成、Worker只验证格式并持久化调用方hash，还是Worker还需独立重算。当前不改API/Worker.js。
3. 完成Room instrumentation基础、ownership snapshot事务内重验、备份恢复策略决策。
4. H1 profile负责人批准冻结后，才可将H1 receipt用于正式Room apply/H2 ACK；H3仍需独立门禁。

## 7. 永久安全边界

不连接真实D1、不执行SQL/PRAGMA/DDL/DML、不读Secrets、不部署、不merge/cherry-pick；不把CI/Node/SQLite说成生产runtime；不写Room业务数据、不ACK、不cleanup；H1保持NOT FROZEN。
