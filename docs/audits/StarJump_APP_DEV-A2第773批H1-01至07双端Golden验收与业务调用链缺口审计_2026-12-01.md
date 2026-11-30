# 第773批报告｜H1-01至H1-07双端Golden验收与业务调用链缺口审计

- 日期：2026-12-01
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-773
- 状态：H1_VECTOR_SET_VERIFIED / H1_PROFILE_NOT_FROZEN / BUSINESS_PATH_BLOCKED
- 仓库：sxna-web/XYmonihtml

## 1. 本批目标与结论

本批在第772批H1-06/07互操作基础上，完成H1-01..05双端golden canonical bytes/SHA固定，并继续审计APP真实源码与Worker入口是否已将canonicalizer接入业务调用链。

结论：
1. H1-01..07七个向量均已在main标记verified，且每个向量都包含APP与Worker实现/测试证据。
2. APP、Worker独立CI均成功；官方Draft 2020-12 schema/fixture workflow成功。
3. H1整体仍不得冻结：完整APP业务路径尚未接入；Room原子应用/H2 receipt/outbox/ACK与H3 cleanup仍未形成调用闭环。
4. 本批没有修改候选业务代码、API、Room schema/DAO、Worker.js、DDL或生产环境；仅完成验证、只读源码审计与本报告/归档。

## 2. 分支、提交与CI证据

### APP候选

- 分支：feature/starjump-app-dev-a2-rebuild
- HEAD：49d72c94729a41dd8698e9e530c8a28923693d9c
- Actions Run #136：46469036930
- Job：142025764769
- 结果：SUCCESS。
- JUnit报告Artifact：15402313926，7,912 bytes；解包后四个测试套件合计58/58，failures=0、errors=0、skipped=0：
  - StarJumpCatalogV2Test 24/24
  - StarJumpH1CanonicalizerTest 11/11
  - StarJumpRemoteNodeParserTest 10/10
  - StarJumpSnapshotApplyPlannerTest 13/13
- Release Kotlin compile-only成功；Room schema 11生成与校验成功；DEV-A2 source/patch apply-check、round-trip、ZIP完整性和SHA校验成功。
- 候选Artifact：15402767843，2,316,112 bytes，Artifact digest e11b4ab537ad9001c82bc2f02b6587037e9b6e1f726645d0a55c9412e0b4e1fd。
- 内层源码ZIP：2,424,121 bytes，SHA-256 5e97f1fe81850a6f03097b34c9def0d410a1a46ec5b8e70e329753fbc25391ad。
- Patch：155,123 bytes，SHA-256 61d889f32bc3ff5be394b6ddfd8197fecda072f4503746b188282791f211e24a。
- Artifact内容为源码ZIP、DEV-A1→DEV-A2 patch与校验文件，不是APK。

### Worker候选

- 分支：feature/starjump-worker-dynamic-groups-ab
- HEAD：ed6be2e785c16fe8be21b375d8fbe851dd4227cc
- Worker Auth49 Run #75：46469026607
- Job：142025525108
- 结果：SUCCESS。
- H1 canonicalizer Node suite 14/14；adapter suite 15/15；Worker handler integration 173/173；SQLite本地兼容测试6/6；Worker syntax检查成功。
- H1-01..05输出与main已固定向量逐项一致；H1-06/07排列对照继续通过。

### Main官方Schema/fixture

- Run #57：46470051344
- Job：142029174038
- HEAD：133868eb919d6709cc445be04871945896c46002
- 结果：SUCCESS。
- Draft 2020-12 meta-schema：2/2。
- Fixtures：10项H1/H3 + 7项H2，共17/17。
- Schema负向变异：14/14。
- H1语义负向检查：7/7。
- H1向量状态：7 verified、0 pending。

## 3. H1-01..07最终向量

| 向量 | canonical bytes | SHA-256 | 状态 |
|---|---:|---|---|
| H1-01 | 457 bytes | 9b84b179f52e3f9f9935a64a3a798406787d5f8ba855cd82a3863c939736216f | verified |
| H1-02 | 616 bytes | 048ac3abaac20ac72dc4445ec3262c3b27fe633c3b0b5ed1b693af0ef85b49ba | verified |
| H1-03 | 488 bytes | 560bb5d3116e9e461d3b257a000fd3e9a6957b3e5cacdd959b50723d5fe39eef | verified |
| H1-04 | 457 bytes | e2128df7b42daf1b43daf00cd916de17f0d48cc8ceea46e623a3b3ba334c869a | verified |
| H1-05 | 464 bytes | 8d3d429a4ce1157a2f343a9a8d37a6d242bc20baa2869af9c4f45729d820130f | verified |
| H1-06 | 930 bytes | 832bc9d048c84b04dc95d424c188729bb52d2fbb778d9b9d72cf35b302946290 | verified |
| H1-07 | 930 bytes | 832bc9d048c84b04dc95d424c188729bb52d2fbb778d9b9d72cf35b302946290 | verified |

APP JUnit从共享main golden fixture读取expected bytes/SHA并逐项断言；Worker Node tests也独立读取相同语义fixture并断言expected bytes/SHA。H1-06/07为同一业务集合的数组顺序反转，canonical bytes相同。以上证明每个向量的两端独立输出匹配同一固定字节串，不以单端SHA代替字节比较。

## 4. 完整APP源码调用链审计

本次下载并只读检查Run #136的DEV-A2源码Artifact：
- 外层Artifact ID：15402767843。
- 内层源码ZIP SHA-256与Artifact校验文件一致：5e97f1fe81850a6f03097b34c9def0d410a1a46ec5b8e70e329753fbc25391ad。
- ZIP含799个entries；解包后检查完整APP Kotlin/Java源码，而非只检查overlay片段。

### 4.1 API与Activity

- StarJumpApi.groups(base, deviceId, tokens)存在：POST /api/app/groups/snapshot，解析StarJumpCatalogV2并调用catalogResult。
- StarJumpApi.acknowledge(...)存在：POST /api/app/groups/ack；调用方提供snapshotHash/resultHash，本方法本身不计算hash。
- 全量APP主源码中没有StarJumpApi.groups()或StarJumpApi.acknowledge()的业务调用点。
- ActivationActivity当前只调用redeem、resolve、links、version；没有Groups V2目录同步调用。

### 4.2 Planner与H1

- StarJumpSnapshotApplyPlanner在生产源码中只有定义；引用仅出现在其JUnit测试中，没有Repository/Worker/Activity调用者。
- StarJumpH1Canonicalizer生产源码中只有定义；引用仅出现在其JUnit测试中。
- 因此目前没有真实的API snapshot → parser → Planner → H1 canonical bytes/SHA业务链。
- Planner仍是纯内存验证计划；canonicalizer仍是纯函数测试入口，不代表设备已实际应用目录。

### 4.3 Room、outbox与调度

- StarJumpDynamicCatalogDao已有映射、sync-state、tombstone、ACK-outbox基础DAO方法。
- persistAppliedGenerationReceipt只在自己的@Transaction中持久化一个admin/generation receipt；persistCanonicalAckEvidence只在自己的@Transaction中固定ACK evidence。
- 当前没有将完整snapshot的group/node映射变更、旧远端映射差异、admin applied state、H2 receipt和outbox生成合并到一个Room原子事务的业务入口。
- 全量APP主源码未发现StarJump专用WorkManager/CoroutineWorker、24h tombstone清理调度器或ACK outbox重试调用者。
- 这些DAO/Entity属于候选原语，不得描述为已实现原子快照或可运行同步任务。

## 5. Worker入口审计

- Worker候选独立模块app-groups-h1-canonicalizer.mjs及其Node测试存在。
- 在Worker49目录的JS/MJS源码引用扫描中，H1模块仅被自身Node测试导入；Worker.js未import该模块，也未调用canonicalizeH1Catalog。
- Worker.js的Groups V2 snapshot route返回admin catalogs/generation/tombstones；ACK route对snapshot_hash和result_hash执行64位小写SHA-256格式检查并持久化/处理对应进度与event ACK。
- 当前ACK handler不重算H1。现阶段协议候选由APP根据完整快照计算H1并在应用成功后提交；是否需要服务端重新计算或增加响应字段必须另行审查协议，不能擅自改变API。
- Worker H1模块当前证明独立canonicalizer与golden vectors，不代表Worker生产route已使用H1。

## 6. 当前阻塞与禁止越级

1. H1-01..07逐向量互操作证据已齐，但H1 profile整体仍为CANDIDATE / NOT FROZEN，因为业务调用链尚未接入和审计完成。
2. 不得写入新Room snapshot，不得推进H2 receipt/outbox，不得发送ACK。
3. H3仍BLOCKED；不得执行24h cleanup或构造result_hash。
4. 不得把源码Artifact称为APK；没有签名/真机安装验证。
5. 本批没有连接真实D1、没有执行SQL/PRAGMA/DDL/DML、没有读取Secrets、没有部署Worker/APP、没有merge/cherry-pick候选业务分支。

## 7. 下一批建议｜第774批

先形成并审核APP同步协调器实施设计，不直接开启Room写入：
1. 定义唯一入口的职责边界：取得当前device/admin entitlement scope → 调用Groups V2 → strict parse → completeness gate → StarJumpSnapshotApplyPlanner.build → 对每个admin catalog生成H1。
2. 明确Planner计划与H1输入的绑定关系，确保H1只来自本次已验证、同一admin/generation的完整snapshot，不允许调用方传入任意catalog/hash。
3. 设计Room单事务：组/节点本地实体与remote ownership mappings、generation state/H2 receipt、ACK outbox的原子边界；保留手动节点、其他来源、其他admin数据；不把设备级权限消失误当全局tombstone。
4. 设计事务提交后才允许ACK发送；网络失败只重试持久化outbox中固定的bytes/hash/version。
5. 定义last-known-good、partial snapshot、generation rollback/conflict、重复generation同hash/异hash、进程崩溃恢复和并发同步测试。
6. 明确H3 raw ChainBean BLOB scanner与跨进程SelectionCoordinator ownership proof仍未完成，cleanup保持BLOCKED。

本批没有批准Room写入、ACK、H3 cleanup、真实D1或部署。真实D1 default-deny；不执行生产SQL/PRAGMA/DDL/DML，不读取Secrets，不部署，不merge/cherry-pick。
