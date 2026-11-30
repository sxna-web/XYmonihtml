# 第752批｜H2回执向量拆分与H3缺失映射Fail-Closed协议修订

日期：2026-11-30
批次：SJ-APP-650-DYNAMIC-GROUPS-AB-752
状态：USER_DECISIONS_APPLIED / PROTOCOL_UPDATED / VECTORS_RESTRUCTURED / P2_NOT_FROZEN

## 1. 用户确认与本批决策

用户表示“不懂”，助手以通俗方式解释后，用户明确授权“继续按你做”。据此落实第751批推荐默认方案：

1. H2只作为(device_id, admin_user_id, generation, H1 snapshot_hash)应用回执，不计算独立H2 SHA，也不定义独立H2 hash canonical bytes。
2. H3首次处理缺失精确remote mapping时，必须blocked_by_mapping_conflict；不把already_absent作为可新生成的成功outcome。保留对象、不生成H3 result_hash、不ACK。
3. 同一event若已有terminal outbox，只能原样重放已持久化canonical bytes/hash；不得重新推断或重算already_absent。

## 2. H2向量目录拆分

- hash-vectors/vector.schema.json现仅接受H1/H3。
- 新建receipt-vectors/receipt-vector.schema.json与README。
- H2-01..04已迁入receipt-vectors/pending/，改为行为向量：首次接受、同值幂等、设备隔离、同代异H1冲突。
- receipt schema verified时要求APP与Worker独立证据；不要求expected_canonical_bytes_hex或expected_sha256。
- 原hash-vectors/pending/H2-01..04已删除，避免同一场景同时被误认作hash fixture与receipt fixture。
- 四个H2 receipt fixtures仍全部pending，尚无APP/Worker实现与行为测试证据。

## 3. H3缺失映射Fail-Closed

- H3候选成功outcome不再包含already_absent。
- 精确remote mapping缺失时不按名称、URI、服务器地址、相似配置或组内位置推断所有权；标记blocked_by_mapping_conflict。
- 原hash-vectors/pending/H3-02与H3-05已退役；相关负向语义写入rejection-cases.md。
- H3 hash向量只保留真实可证明的terminal outcome候选；blocked状态不产生H3 hash或ACK。
- 既有terminal outbox重试必须重放原始凭证，不能因当前mapping缺失另造一个结果。

## 4. 更新文件

- docs/protocols/app-groups-v2/P2-H1-H2-H3-Canonicalization-and-Transport-Candidate-v0.1.md
- docs/protocols/app-groups-v2/hash-vectors/README.md
- docs/protocols/app-groups-v2/hash-vectors/vector.schema.json
- docs/protocols/app-groups-v2/receipt-vectors/README.md
- docs/protocols/app-groups-v2/receipt-vectors/receipt-vector.schema.json
- docs/protocols/app-groups-v2/receipt-vectors/pending/H2-01.json 至 H2-04.json
- docs/protocols/app-groups-v2/rejection-cases.md
- docs/protocols/app-groups-v2/README.md

## 5. 测试与当前状态

实际完成：更新协议文字、拆分向量schema与fixture目录、退役旧H2/H3哈希fixture、增加H3负向拒绝规则。GitHub写入后需逐文件read-back。

未执行：JSON Schema官方validator、APP/Worker行为测试、canonicalizer/JCS/SHA互操作、Gradle/JUnit、Room instrumentation、Worker/SQLite/D1、WorkManager、真机或生产测试。

未修改APP/Worker业务代码、Room schema/migration、API、DDL、workflow或Secrets；未连接真实D1；未执行SQL/PRAGMA/DDL/DML；未部署、merge或cherry-pick。

## 6. 结论与第753批

H2语义矛盾已通过目录和schema拆分解决；H3 missing-map的安全规则已收敛。H1/H2/H3仍BLOCKED / NOT FROZEN，因为APP/Worker canonicalizer、ACK幂等冲突保护、Room/WorkManager实现与双端测试尚未完成。

第753批建议：先对更新后的H1/H3 hash schema、H2 receipt schema和所有active fixtures执行机器可读结构校验；再核对APP/Worker源码实现清单与能力协商/旧客户端兼容矩阵。只有通过后再安排业务代码实现，不能把文档修订等同功能完成。

### GitHub read-back 与结构检查补充

- 所有本批新增/更新的协议、schema、README、报告、会话、总进度、最新接手卡均已重新读取。
- active fixtures结构检查：H1-01..04、H3-01/03/04、H2-01..04共11/11通过基础JSON解析与字段/状态/目录归属检查。
- 原hash-vectors下H2-01..04、H3-02、H3-05六个旧路径均已确认退役。
- H2 receipt schema与H1/H3 hash schema均可成功JSON解析；未运行正式JSON Schema Draft 2020-12 validator，因此不宣称完整schema验证通过。