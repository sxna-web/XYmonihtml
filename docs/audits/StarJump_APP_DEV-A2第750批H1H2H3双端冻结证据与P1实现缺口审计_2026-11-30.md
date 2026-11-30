# 第750批｜H1/H2/H3双端冻结证据与P1实现缺口审计

日期：2026-11-30
批次：SJ-APP-650-DYNAMIC-GROUPS-AB-750
状态：P1_HASH_IMPLEMENTATION_ABSENT / 13_PENDING_VECTORS_VERIFIED / P2_NOT_FROZEN / NO_CODE_CHANGE

## 1. 本批目标

承接第749批，核验H1/H2/H3 canonical bytes/hash是否已在DEV-A2 APP和Worker候选中实现，确认13个pending向量状态，核对APP API、Room字段/DAO调用点、Worker response/ACK行为和safe-integer边界。只有双端实现与独立固定向量证据齐全才能冻结；不得猜测golden bytes或SHA。

## 2. P1 APP源码实证

本批使用第747批已复核Artifact内层源码ZIP：
- SHA-256：229ab65f28777d64ac9a84f020f5e58d84d4fbdb35d9c564b5a48cf6230d57d6。
- 本批未再次下载或修改源码包。

### 2.1 StarJumpApi.kt

当前StarJumpApi仅提供redeem、resolve、links、version。
没有Groups V2 GET调用，也没有Groups ACK POST调用；没有ACK DTO、applied_generations提交、逐event ACK请求或HTTP 409冲突解析。links仍把token作为GET query参数。

### 2.2 StarJumpCatalogV2.kt

- 是schema_version=2响应的严格、无副作用parser。
- applicable依赖snapshot_complete、card_groups_error和所有nodes_complete。
- parser用BigDecimal.toBigIntegerExact拒绝小数/字符串数字，再以Long bitLength<=63检查范围。
- 该检查是Java/Kotlin Long范围，不是JavaScript safe integer范围；例如2^53+1仍可被Long接收。Worker使用Number/Number.isSafeInteger的协议边界必须在APP parser中一致落实。
- parser没有H1 canonicalizer、JCS序列化、canonical bytes输出或SHA-256目录摘要生成。
- StarJumpCatalogV2Test现有12个parser测试覆盖完整/不完整快照、类型、越权、重复身份和Long overflow，但没有专门的2^53±1 safe-integer边界用例、JCS字节向量或SHA互操作。

### 2.3 Room实体/DAO调用链

- Room v10实体预留snapshotHash、resultHash、canonicalizationVersion、cleanupOutcomeJson等字段。
- 全源码搜索未发现实际H1/H2/H3 canonicalizer或hash生成调用点。
- insertPendingTombstones、insertAckOutbox、updateTombstoneOutcome、pendingAckOutbox等目前是DAO声明；未发现同步/清理/ACK业务调用链调用它们。
- 未发现canonicalBytes持久化字段；未发现WorkManager H3 cleanup/ACK replay worker。

因此，Room预留字段不能被描述成H1/H2/H3已经实现。

## 3. Worker候选源码实证

Worker候选文件：backend/worker/V2.5-DEV-B1-CORE-AUTH-49/Worker.js，blob 5d766c2d9c4901aa894839a6645096f1bd6de9b8。

### 3.1 GET V2

- appCatalogV2Response核对generation稳定性、查询tombstone并构造V2响应。
- GET V2 response builder没有生成snapshot_hash，也没有canonical bytes/JCS/SHA计算路径。
- stableJson helper存在于Worker其他路径，但没有证据显示被GET V2 response builder或ACK handler调用；不能将其当作H1/H2/H3 canonicalizer。

### 3.2 ACK

- applied_generations读取snapshot_hash并仅检查64位小写hex，然后写app_device_admin_sync_state。
- 每个tombstone ACK读取result_hash并仅检查64位小写hex，然后插入ACK表。
- Worker不重新计算APP内容摘要，不验证canonical bytes。
- H2 UPSERT条件为excluded.applied_generation >= existing.applied_generation；同generation不同snapshot_hash可能覆盖。
- H3仍INSERT OR IGNORE；同device/event异result_hash冲突可能被忽略并返回成功；没有ACK_RESULT_HASH_CONFLICT guard或专门错误映射。
- 当前ACK响应ack_count仍为请求条目数，没有逐event receipt。

### 3.3 Token transport

Worker groups V2/ACK仍从URL query读取device_id和重复token；P1 APP也尚无Groups V2/ACK调用。token transport双端迁移仍未完成，不能单边改Worker或APP。

## 4. 13个pending向量逐文件read-back

直接读取以下13个JSON文件并逐项检查：
- H1-01..H1-04；
- H2-01..H2-04；
- H3-01..H3-05。

结果：13/13均为status=pending_cross_implementation、canonicalization_version=null；没有expected_canonical_bytes_hex和expected_sha256。没有任何一项被标记verified。

因此目前没有golden bytes/hash，不能冻结任何H1/H2/H3 hash算法或声称跨端互操作通过。

## 5. 当前冻结门槛与缺口映射

| 冻结证据 | APP现状 | Worker现状 | 结论 |
|---|---|---|---|
| H1字段白名单与JCS bytes | parser存在，无canonicalizer | GET builder无snapshot hash | BLOCKED |
| H1 safe integer/Unicode/URI/null | parser Long范围，未覆盖JS safe integer边界 | Worker JS Number边界不同 | BLOCKED |
| H1双端独立bytes+SHA向量 | 13向量全pending | 无canonicalizer证据 | BLOCKED |
| H2同代同hash幂等/异hash冲突 | Room状态字段有预留，无调用链 | UPSERT允许同代覆盖hash | BLOCKED |
| H2 commit后重放稳定性 | 无实际Room apply/ACK业务调用 | 只存传入snapshot_hash | BLOCKED |
| H3结果枚举与canonical bytes | 无H3 cleanup/hash调用链、无canonicalBytes | ACK只校验64hex | BLOCKED |
| H3重启/丢包重放 | 无outbox replay worker | ACK异hash静默忽略风险 | BLOCKED |
| ACK逐event冲突语义 | 无ACK API调用 | 无hash guard/409 | BLOCKED |
| token body transport | StarJumpApi无Groups V2/ACK | 仍query token | BLOCKED |

## 6. 可继续的安全工作与禁止事项

可以继续：
1. 把P1 parser safe-integer边界列入APP修复清单；
2. 对H1/H2/H3候选payload字段白名单逐项建立待确认表；
3. 为13个pending向量补齐测试场景覆盖说明，但不得填写猜测的bytes/hash；
4. 为APP与Worker分别准备独立canonicalizer接口和测试入口设计；
5. 在APP真实canonicalizer与Worker实现都存在后，才独立计算bytes并标记verified。

禁止：
- 不得从Worker stableJson、JSON.stringify或现有parser输出推导golden hash；
- 不得把Long可表示等同于JS safe integer；
- 不得启用Worker H2同代hash拒绝或H3异hash409，除非APP可跨重启重放同一canonical bytes/hash；
- 不得把Room预留列或DAO声明说成同步/清理业务已经实现；
- 不得修改单端算法并把mock测试当作双端互操作。

## 7. 测试与安全边界

实际完成：P1源码静态搜索、API/parser/DAO调用点审查、Worker候选函数静态审查、13个pending向量逐文件read-back。

未执行：Gradle/JUnit重跑、JCS实现、canonical bytes生成、SHA互操作、Worker Node/SQLite/D1测试、Room instrumentation、WorkManager、真机或APP↔Worker E2E。

本批未修改APP/Worker业务代码、Room schema/migration、API、DDL、workflow或Secrets；未连接真实D1；未执行SQL/PRAGMA/DDL/DML；未部署、merge或cherry-pick。

## 8. 结论与下一批

H1/H2/H3全部继续BLOCKED / NOT FROZEN。P1候选是严格parser + Room schema/DAO基础，不是hash实现或动态目录同步成品。

第751批建议第一优先：形成H1/H2/H3字段白名单的逐字段评审表，标明来源、必需/可选、null/缺失/空串、排序键、数字范围、版本升级行为；单独列出需要用户确认的产品语义。未确认前不生成golden bytes/hash，不改业务代码。
