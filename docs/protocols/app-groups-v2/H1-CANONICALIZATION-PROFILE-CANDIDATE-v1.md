# H1 Canonicalization Profile Candidate v1

日期：2026-11-30  
状态：CANDIDATE / NOT FROZEN  
适用：APP Groups V2 单管理员完整目录摘要 H1

> 本文把P2 v0.1中已提出的候选规则收敛成可实施、可测试的精确输入契约。它仍是候选；只有APP与Worker独立实现、全部golden canonical bytes逐字节相同、SHA-256一致并完成业务调用链审计后，才可由项目负责人批准冻结。

## 1. Digest定义

候选常量：

- domain：starjump.app.groups.h1
- version：整数 1
- canonicalization_version（fixture/持久化元数据）：h1-jcs-v1

对每个管理员单独构造canonical root object，字段为：
- admin_user_id
- domain
- generation
- groups
- version

示例语义：admin_user_id=admin_26、domain=starjump.app.groups.h1、generation=7、groups=[]、version=1。

最终摘要：

- canonicalBytes = UTF8(JCS(canonicalRootObject))
- snapshotHash = lowercaseHex(SHA-256(canonicalBytes))

规则：
- JCS为RFC 8785 JSON Canonicalization Scheme。
- UTF-8无BOM，无前缀、无后缀换行。
- Domain与version直接进入canonical JSON root；不再额外拼接domain prefix。
- H1是单admin、单generation的完整目录摘要；多个admin必须分别计算。
- canonicalization_version是本地fixture/持久化元数据，不是root object字段；root使用数值version:1。

## 2. Root白名单与门禁

Canonical root输出严格只有五个白名单字段；缺少必需字段必须拒绝，输入中的未知响应字段由白名单projection排除，不得进入canonical bytes：

| 字段 | 类型 | 规则 |
|---|---|---|
| admin_user_id | string | ID pattern [A-Za-z0-9_-]{1,80} |
| domain | string | 固定starjump.app.groups.h1 |
| generation | integer | 0..9007199254740991，必须是JSON整数 |
| groups | array | 仅当前admin完整目录的groups |
| version | integer | 固定1 |

生成H1前必须满足：
1. HTTP/envelope成功，schema_version=2。
2. snapshot_complete=true。
3. card_groups_error不为true。
4. 所有group.nodes_complete=true。
5. 当前admin catalog恰好一个；group.admin_user_id全部等于root admin_user_id。
6. group/node/card/entitlement IDs有效且无重复。
7. 所有非null数字为JSON整数，且处于JS safe integer范围。
8. URI、protocol、server、port通过APP parser与Planner一致性校验。
9. 任一门禁失败，不生成可提交H1、不写入新快照、不推进H2；保留last-known-good。

## 3. Group白名单

每个group仅包含以下九个字段：

| 字段 | 类型 | 规则 |
|---|---|---|
| admin_user_id | string | 必须等于root admin_user_id |
| card_ids | string[] | 每个ID有效、无重复；canonicalize前按ASCII字节升序 |
| entitlement_ids | string[] | 每个ID有效、无重复；canonicalize前按ASCII字节升序 |
| free | boolean | 必须等于mode == free |
| id | string | 有效group ID；同一admin内唯一 |
| locked | boolean | 当前APP parser要求固定true |
| mode | string | public、assigned、card、free之一 |
| name | string | 非空白 |
| nodes | array | 允许空数组；每个node按id排序 |

Group canonical sort：按group.id ASCII字节升序。不能使用Worker当前SQL/Map顺序或UI展示顺序。

## 4. Node白名单

每个node仅包含以下八个字段：

| 字段 | 类型 | 规则 |
|---|---|---|
| id | string | 有效node ID；同一group内唯一 |
| name | string/null | null允许；非null必须非空白 |
| port | integer/null | null允许；非null必须1..65535 |
| protocol | string/null | null允许；非null必须非空白，且与URI scheme一致 |
| server | string/null | null允许；非null必须非空白，且与URI解析host一致 |
| source_name | string/null | null允许；空字符串与null不同 |
| tier | string/null | null允许；空字符串与null不同 |
| uri | string | 必需、非空白、无空白字符；按原始字符串保留 |

Node canonical sort：按node.id ASCII字节升序。不能按name、created_at、来源顺序或UI排序。

## 5. 缺失、null、空串与未知字段

- 可选字段缺失与显式JSON null归一为null，并且canonical object中必须输出该字段。
- 空字符串与null不同；除上表明确要求非空白的字段外，空字符串保留，不trim。
- 必需字段缺失、类型错误或null均拒绝。
- 未知响应字段不进入H1白名单；不能因为Worker响应新增字段就自动改变旧H1。若新字段改变APP可见目录语义，必须提升profile version并增加新向量。
- ID数组重复元素拒绝，不静默去重；排序只改变顺序，不改变集合内容。

## 6. Unicode、URI与字符串

- 不做NFC/NFD归一化；两个Unicode序列即使视觉相同，也保持原始码点序列差异。
- 不trim、不大小写折叠、不URL decode、不重写URI、不解析后再序列化URI。
- 非空白字段与URI的空白门禁统一采用ECMAScript WhiteSpace + LineTerminator集合（U+0009..U+000D、U+0020、U+00A0、U+1680、U+2000..U+200A、U+2028、U+2029、U+202F、U+205F、U+3000、U+FEFF）；APP与Worker必须对这些码点作一致判断。
- URI中的percent-encoding大小写、fragment原文、query顺序均按原字符串保留。
- 拒绝未配对UTF-16 high/low surrogate；不得依赖TextEncoder把非法surrogate替换为U+FFFD。
- 对合法Unicode字符串按RFC 8785 JCS转义；canonical bytes使用严格UTF-8。
- JCS对象键按UTF-16 code unit排序。当前schema所有对象键均为ASCII固定字段名，因此APP/Worker都必须遵守相同固定白名单。

## 7. 数字

- Root generation与version必须是JSON整数；generation为非负safe integer。
- Node port为null或1..65535整数。
- 禁止浮点数、指数形式、数字字符串、NaN、Infinity、超safe integer。
- Kotlin侧必须保留/检查原始JSON数字词法；不能只调用BigDecimal.toBigIntegerExact后接受1.0或1e2。
- Worker侧必须使用Number.isSafeInteger并拒绝非整数；JCS数值序列化只接收上述整数。

## 8. Canonicalization顺序

1. 校验完整snapshot gates与admin scope。
2. 对单个admin提取Root/Group/Node白名单字段；可选缺失字段显式补null。
3. 拒绝非法ID、重复ID、非法类型、非法数字、非法Unicode、URI/metadata不一致。
4. 对card_ids、entitlement_ids按ASCII字节升序。
5. 对每个group.nodes按node.id ASCII字节升序。
6. 对root.groups按group.id ASCII字节升序。
7. 对对象执行RFC 8785 JCS。
8. 对canonical JSON执行严格UTF-8编码。
9. 计算SHA-256并输出64位小写hex。

UI排序、用户拖动顺序、Worker SQL返回顺序不得进入canonical内容。

## 9. 双端实现与验收要求

APP与Worker必须独立实现相同规则，不得让一端调用另一端结果，也不得仅比较最终SHA而跳过canonical bytes比对。

每个H1向量至少要有：
- 输入JSON；
- canonicalization_version；
- expected_canonical_json或expected_canonical_bytes_hex；
- expected_sha256；
- APP独立测试commit/test证据；
- Worker独立测试commit/test证据；
- APP/Worker canonical bytes逐字节比较证据。

必须覆盖：
- groups/nodes/card_ids/entitlement_ids输入顺序反转；
- FREE group；
- null vs missing vs empty string；
- NFD/NFC差异与emoji；
- percent-encoded URI原文保留；
- port null与边界1/65535；
- generation 0/MAX_SAFE_INTEGER/越界/decimal/exponent；
- duplicate IDs、admin scope mismatch、unsupported scheme、metadata mismatch；
- unpaired surrogate拒绝。

H1-01..07均已有APP/Worker双端独立canonicalizer逐字节验证证据，状态均为`verified`；其中H1-01..05于第773批补齐，H1-06/07于第772批完成。H1整体仍为`CANDIDATE / NOT FROZEN`；不得将fixture互操作验证扩大解释为业务调用链或生产环境已验证。；H1-06/H1-07已完成APP/Worker双端canonical bytes逐字节一致验证，状态为`verified`，两向量expected bytes与SHA均相同。H1整体仍为`CANDIDATE / NOT FROZEN`；不得将H1-06/07的局部验证扩大解释为全部H1向量、业务调用链或生产环境已验证。

## 10. 与H2/H3关系

- H2只记录device/admin/generation/H1 snapshot_hash应用回执，不生成独立H2 SHA。
- H3独立按event canonical profile处理；不得复用H1 hash代替H3 result hash。
- H1实现通过前不写Room snapshot、不创建H2 receipt、不发送ACK、不执行H3 cleanup。

## 11. 当前状态

CANDIDATE / NOT FROZEN。本文是实施候选契约，不表示APP/Worker canonicalizer、SHA业务链、Room事务、ACK或生产环境已实现/验证。


## 13. 当前证据状态覆盖历史pending记录（2026-12-01）

本节为当前状态权威补记；第12.4/12.5及更早章节中“H1-01..05 pending”、旧branch HEAD、旧Run状态均保留作历史记录，不再代表当前状态。

### 13.1 Golden vectors

H1-01..07全部为status=verified。每个向量JSON均记录APP与Worker实现/测试commit、test name、expected canonical bytes与SHA。H1-06/07为数组顺序反转对，canonical bytes与SHA一致。

### 13.2 最新双端实现验证

- APP DEV-A2：branch feature/starjump-app-dev-a2-rebuild，HEAD b9841d5e0c62cd2f2752d6e096db50671481fb03；Run #171 / 46529808716 SUCCESS；106项JUnit全部通过，StarJumpH1CanonicalizerTest 11/11。
- Worker49：branch feature/starjump-worker-dynamic-groups-ab，HEAD 7c98184bfc0f830ab8dbb87a0dbec2639cd8c73f；Run #76 / 46520776119 SUCCESS；H1 canonicalizer Node tests 14/14，日志确认H1-01..07 expected bytes/SHA匹配。
- Worker lifecycle Run #328 / 46520776000同HEAD SUCCESS。上述为候选CI/Node/SQLite证据，不是生产Cloudflare runtime或D1验收。

### 13.3 当前APP调用链状态

第775-778批后，APP已具备可调用的Coordinator/Preflight路径：
strict entitlement read → device-scoped ownership snapshot → Groups V2 fetch → strict catalog parse → Planner → H1 canonical bytes/SHA → PreparedSnapshot。

但源码检索确认StarJumpCatalogSyncCoordinator.prepare在app/src/main没有Activity/Worker/Repository生产调用者；没有Room atomic apply、H2 durable receipt/ACK调用者或H3 cleanup调用者。H1目前可由Preflight生成，但尚未进入实际APP同步业务运行。

### 13.4 当前冻结结论

- H1-01..07互操作向量：VERIFIED。
- APP/Worker canonicalizer实现与候选CI：VERIFIED。
- H1 profile：仍为CANDIDATE / NOT FROZEN。

冻结前仍需：
1. 审核并明确H1职责：当前候选协议由APP生成H1，Worker接收/持久化调用方hash；Worker独立canonicalizer用于互操作测试，Worker.js目前不重算H1。需由协议负责人明确是否维持此职责边界。
2. 完成Coordinator生产调用者、Room atomic apply、H2 durable receipt/commit后ACK的业务调用链审计。
3. 证明不完整snapshot/transaction failure不会覆盖last-known-good。
4. 冻结前完成独立协议复核与回滚准备。

本节不将profile状态改为FROZEN，不授权Room业务写入/H2 ACK/H3 cleanup。


## 14. 第780批H1生产者/消费者职责复核（2026-12-01）

- APP是当前H1生产者：Preflight在validated snapshot/Planner之后生成每admin canonical bytes与SHA；尚未持久化。
- Worker.js当前不运行H1 canonicalizer；ACK只接收和保存caller hash。Worker模块的独立canonicalizer用于golden-vector互操作测试。
- 推荐维持APP生成、Worker存储opaque receipt；明确该hash是APP报告，不是服务端对目录内容的独立证明，也不是授权凭证。
- 如需Worker重算，需另行设计一致generation快照、服务端目录投影、ACK CAS与并发/历史generation处理。
- 推荐职责待项目负责人确认；H1 profile保持CANDIDATE / NOT FROZEN。
