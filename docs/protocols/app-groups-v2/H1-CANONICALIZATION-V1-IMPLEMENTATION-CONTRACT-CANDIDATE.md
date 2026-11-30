# APP Groups V2｜H1 Canonicalization v1 实施契约候选

- 日期：2026-11-30
- 状态：**IMPLEMENTATION CONTRACT CANDIDATE / NOT FROZEN**
- Profile主文档：`H1-CANONICALIZATION-PROFILE-CANDIDATE-v1.md`（canonical profile语义以该文件为准；本文补充实现入口、测试覆盖与审计发现）。
- 对应协议候选：`P2-H1-H2-H3-Canonicalization-and-Transport-Candidate-v0.1.md`
- 对应向量：`hash-vectors/pending/H1-01.json` 至 `H1-07.json`
- 目的：把现有H1语义候选转换为APP与Worker可独立实现、可逐字节比较的实施契约。
- 本文不批准H1冻结，不批准H2 receipt/ACK，不批准Room快照写入或H3 cleanup。

## 1. 本轮源码证据与当前状态

### 1.1 APP DEV-A2

候选分支：`feature/starjump-app-dev-a2-rebuild`  
当前候选HEAD：`498498878e11778a14ddf796de15aa53167e40f0`

已存在：
- `StarJumpCatalogV2.kt`：严格解析schema_version=2；generation使用Long并拒绝小数/指数/超JS safe integer；校验admin/group/node ID、group唯一、node唯一、FREE/locked语义、port范围、tombstone scope。
- `StarJumpSnapshotApplyPlanner.kt`：纯内存plan；要求完整snapshot；校验管理员隔离、节点URI解析、protocol/server/port元数据一致；无Room写入/hash/ACK/cleanup。
- `StarJumpApi.groups()` 与 `acknowledge()`：body transport API方法已存在；ACK调用方必须提供snapshotHash/resultHash，本方法不计算hash。
- `StarJumpDynamicCatalogEntity.kt`：Room实体/DAO有H2/H3/outbox相关原语与canonicalAckBytes字段，但尚无完整业务同步Worker将解析、canonicalization、Room单事务、outbox和ACK连起来。

尚未发现：
- APP H1 canonicalizer、canonical bytes输出、SHA-256业务链。
- 完整的Groups snapshot -> Planner -> Room原子应用 -> H2 receipt -> ACK调用链。

重要字段差异：
- `RemoteGroup.cardIds/entitlementIds`由`stringList()`解析，当前helper拒绝空白和重复，但不执行ID regex；H1 canonicalizer必须按协议ID规则再次验证，或后续统一收紧parser。
- `optionalString()`将缺失/null映射为nullable值；canonicalizer应对两者使用同一null表示。
- Planner会拒绝空白group name，以及非null但空白的node name/protocol/server；canonicalizer必须在Planner前后使用一致门禁，不能对已拒绝输入计算可提交H1。

### 1.2 Worker49

候选分支：`feature/starjump-worker-dynamic-groups-ab`  
第770批最新候选HEAD：`516f979e79bf7f9043dd2dba2f40d9959b5cd4af`

源码确认：
- `appCatalogV2Response()`按admin catalog返回generation/groups/tombstones。
- group输出字段与H1候选字段相符；节点输出字段为id/source_name/name/protocol/server/port/uri/tier。
- Worker当前groups/nodes/card_ids/entitlement_ids输出顺序由SQL/Map业务顺序决定，不能作为H1数组顺序。
- Worker `stableJson()`只用于订阅同步stage payload；它不是H1 canonicalizer/JCS，也未用于Groups V2 H1/SHA。
- Worker目前没有H1 canonicalizer或H1/SHA业务调用链；ACK只接收调用方提供的hash并按既有逻辑校验格式/保存，不代表已重算H1。

## 2. H1输入模型与根封套

### 2.1 一个管理员一份H1

每个`AdminCatalog`单独生成一个H1。不得对整个HTTP response、多管理员catalog集合、metadata或tombstones求hash。

生成前置门禁：
1. HTTP响应成功且`ok=true`；
2. `schema_version=2`；
3. `snapshot_complete=true`；
4. `card_groups_error != true`；
5. 该admin下每个group的`nodes_complete=true`；
6. APP parser与Planner的admin scope、ID唯一、FREE/locked、URI/metadata一致性校验全部通过；
7. generation为0..9007199254740991的安全整数。

任一门禁失败：不生成可提交H1、不写入快照、不推进H2；保留last-known-good。

### 2.2 根封套候选

语义输入fixture只保存业务数据：`admin_user_id`、`generation`、`groups`。Canonicalizer必须自行构造domain/version根封套，不能要求调用方在HTTP响应或fixture中重复传入：

```json
{
  "admin_user_id": "admin_26",
  "domain": "starjump.app.groups.h1",
  "generation": 7,
  "groups": [],
  "version": 1
}
```

候选映射：
- canonical payload的`domain`固定为`starjump.app.groups.h1`。
- canonical payload的`version`为JSON整数`1`。
- vector/持久化metadata的`canonicalization_version`采用profile主文档定义的字符串`h1-jcs-v1`，用于标识上述payload version=1；它不是额外的canonical payload字段。
- 每个admin的`admin_user_id`与`generation`必须来自该admin catalog本身。
- 根对象JCS键排序后为：`admin_user_id`、`domain`、`generation`、`groups`、`version`。不得依赖对象插入顺序。

以上是实施建议，仍需双端review与golden bytes验证后才能冻结。

## 3. 字段白名单与规范化

### 3.1 Root

| 字段 | 类型 | 规则 |
|---|---|---|
| domain | string | 固定`starjump.app.groups.h1` |
| version | integer | 固定1 |
| admin_user_id | string | `^[A-Za-z0-9_-]{1,80}$` |
| generation | integer | 0..9007199254740991 |
| groups | array | 只包含该admin的group，按group id排序 |

### 3.2 Group

只纳入以下字段，且每个字段都显式写入canonical object：

| 字段 | 类型 | 规则 |
|---|---|---|
| id | string | ID regex；同一admin内唯一 |
| admin_user_id | string | ID regex；必须等于root admin |
| name | string | 必需且非空白 |
| mode | string | public / assigned / card / free |
| locked | boolean | 必须为true |
| free | boolean | 必须且仅当mode=free时为true |
| card_ids | array[string] | 每项为ID；不得重复；按ASCII升序 |
| entitlement_ids | array[string] | 每项为ID；不得重复；按ASCII升序 |
| nodes | array | 按node id排序 |

明确排除：`nodes_complete`、sort、created_at、UI顺序、展示计数和未来未列入白名单的字段。

### 3.3 Node

只纳入以下字段，且每个字段都显式写入canonical object：

| 字段 | 类型 | 规则 |
|---|---|---|
| id | string | ID regex；同一group内唯一 |
| source_name | string/null | 缺失与null归一为null；空字符串按原值保留 |
| name | string/null | 缺失与null归一为null；若非null必须非空白 |
| protocol | string/null | 缺失与null归一为null；若非null必须非空白 |
| server | string/null | 缺失与null归一为null；若非null必须非空白 |
| port | integer/null | 缺失与null归一为null；否则1..65535 |
| uri | string | 必需、非空、不得包含空白；原字符串保留 |
| tier | string/null | 缺失与null归一为null；空字符串按原值保留 |

Planner对非null node name/protocol/server的非空白要求属于可应用快照门禁。source_name/tier等不做trim或空串归一。

### 3.4 集合与身份规则

- groups按`id`的ASCII字节升序。
- 每个group的nodes按`id`的ASCII字节升序。
- `card_ids`、`entitlement_ids`分别按ASCII字节升序。
- ID字符集是ASCII，因此ASCII字节顺序与UTF-16 code unit顺序在ID范围内一致。
- 不使用localeCompare、区域语言排序、大小写折叠或自然数字排序。
- 不静默去重；任何重复ID均拒绝整个H1。
- 不因Worker SQL顺序、Map插入顺序、APP DAO顺序、UI排序或输入数组顺序改变canonical bytes。

## 4. 字符串、Unicode与URI

- 不做NFC/NFD归一；输入Unicode scalar序列原样保留。
- APP/Kotlin必须拒绝未配对UTF-16 surrogate；使用严格UTF-8 encoder（malformed/unmappable设为REPORT），不得依赖默认替换字符行为。
- Worker/JavaScript必须在TextEncoder前检查字符串UTF-16 code units，拒绝孤立high/low surrogate；TextEncoder自身会替换非法序列，不能单独作为验证。
- JSON字符串转义遵循RFC 8785/JCS的ECMAScript兼容规则：转义双引号、反斜杠和控制字符；不转义普通斜杠；非ASCII字符按规范输出并最终UTF-8编码。
- URI按原始字符串逐字符保留；不parse后重建、不decode percent escapes、不改scheme大小写、不改query顺序、不改fragment、不trim。
- 例如`%2f`与`%2F`、NFC与NFD、空格的percent-encoding不同都必须产生不同H1。
- URI合法性与protocol/server/port一致性在H1之前由RemoteNodeParser/Planner门禁；canonicalizer不负责修复URI。

## 5. 数字与JSON类型

H1当前仅有两个数字字段：
- root generation：JSON整数，范围0..9007199254740991。
- node port：null或JSON整数1..65535。

规则：
- 拒绝浮点数、指数词法、数字字符串、NaN、Infinity和超安全整数。
- canonical bytes中的整数使用无前导零的十进制表示；不输出加号、小数点或指数。
- 不允许把Long/BigInteger转为Double再序列化。
- APP parser现已对generation拒绝`7.0`、`7e0`和unsafe integer；Worker读取generation已在第770批增加Number.isSafeInteger门禁。
- H1不包含server_time、created_at、delete_after等时间数字。

## 6. JCS canonical JSON输出

- 采用RFC 8785 JCS语义，不得使用Worker现有`stableJson()`冒充JCS。
- 所有object key按UTF-16 code unit升序。
- 数组不由JCS排序；必须先按第3.4节业务身份键排序。
- object不允许重复键、undefined、函数、Date、BigInt、非有限数字或非plain object。
- canonical output为紧凑JSON，不含BOM、不含尾随换行。
- 先产生canonical UTF-8 bytes，再计算SHA-256；hex输出64位小写。
- H1函数应分离为`project/validate`、`canonicalBytes`、`sha256Hex`三个阶段，方便测试在hash之前逐字节比较。
- APP与Worker各自独立实现；不能一端调用另一端输出，也不能仅因SHA碰巧相同就跳过bytes比较。

## 7. 双端实现与测试入口建议

### 7.1 Worker

建议新增纯函数模块：
- `backend/worker/V2.5-DEV-B1-CORE-AUTH-49/app-groups-h1-canonicalizer.mjs`
- 导出`projectH1Catalog(catalog)`、`canonicalizeH1Bytes(catalog)`和独立`sha256Hex(bytes)`。
- 模块不访问D1、env、request、全局Worker状态；Node测试可直接import。
- 测试：`app-groups-h1-canonicalizer.test.mjs`，使用`node:test`读取pending fixture，输出每个vector的canonical_bytes_hex与SHA。
- 初期只做纯函数/fixture验证；是否在Worker response/ACK路径正式使用H1，属于独立API/事务决策，不在本契约中擅自增加response字段或改变ACK行为。

### 7.2 APP

建议新增纯Kotlin对象：
- `StarJumpH1Canonicalizer.kt`，仅依赖现有DTO与JDK/Kotlin基础API；不依赖Android Context、Room或网络。
- 输入为一个已通过parser与planner门禁的`AdminCatalog`；返回canonical UTF-8 ByteArray。
- `StarJumpH1CanonicalizerTest.kt`读取与Worker相同的fixture语义数据；测试输出canonical bytes hex与SHA。
- 使用严格UTF-8编码；不得使用默认字符替换。
- 当前DEV-A2 workflow采用显式overlay文件清单，新增source/test/resource必须同时进入copy、Gradle test和source/patch staging清单。

### 7.3 双端逐字节比较

建议新增独立验证脚本/workflow：
1. 锁定APP候选commit与Worker候选commit（记录完整SHA）。
2. 分别运行Worker Node tests与APP Kotlin/JUnit tests。
3. 两端为相同fixture输出`vector_id -> canonical_bytes_hex`和`sha256`。
4. 比较每个vector的bytes hex完全相等；只有bytes相等后才比较SHA。
5. 任一端缺失输出、fixture ID不一致、bytes不一致、rejection行为不一致，整体失败。
6. 保存两端source commit、test name、测试输出和fixture SHA证据。
7. 不连接D1、不调用真实Worker API、不部署。

## 8. 必须补齐的向量缺口

H1-01..07均已完成APP/Worker独立实现的canonical bytes逐字节比较与SHA-256一致验证，全部fixture均有expected bytes/SHA及双端source/test证据。第773批补齐H1-01..05，第772批完成H1-06/07。H1整体继续NOT FROZEN，业务调用链审计仍未完成。

发现：
- H1-02 notes称“同一业务集合换输入顺序”，但它与H1-01实际不是同一业务集合；不能用这两个fixture证明排序不变。
- 当前缺少真正的“同一数据、仅groups/nodes/card_ids/entitlement_ids顺序反转”的成对向量。
- 缺少缺失nullable字段与显式null归一测试。
- 缺少空字符串与null保持不同的正向测试。
- 缺少引号、反斜杠、控制字符、斜杠、U+2028/U+2029、非ASCII转义边界。
- 缺少未配对surrogate拒绝向量。
- 缺少MAX_SAFE_INTEGER合法边界与MAX_SAFE_INTEGER+1拒绝向量。
- 缺少未知响应字段不影响白名单投影的测试。
- APP `stringList()`尚未对card_ids/entitlement_ids执行ID regex；canonicalizer必须拒绝非法ID，或后续修正parser并补负向测试。

建议新增：
- H1-06/H1-07：同一业务数据的数组顺序反转成对fixture，已由APP/Worker双端逐字节验证相同。
- H1-08：nullable字段missing与null语义相同。
- H1-09：null与空字符串不同。
- H1-10：Unicode/JCS字符串转义与NFD保持。
- H1-11：generation MAX_SAFE_INTEGER边界。
- 负向rejection cases：MAX_SAFE_INTEGER+1、小数/指数/字符串generation、非法card/entitlement ID、重复ID、孤立surrogate、URI空白。
- unknown response fields作为parser/projection mutation test，不一定新增hash fixture。

## 9. 尚待双端review的决策

以下均为候选建议，不可视为已冻结：
1. payload `version`采用JSON整数1；vector metadata `canonicalization_version`采用profile主文档定义的`h1-jcs-v1`。
2. canonical root envelope由canonicalizer构造；不要求Worker response增加domain/version字段。
3. nullable字段缺失/null统一为null；空字符串不自动改成null，但受业务非空白门禁的字段拒绝空白值。
4. 未知response字段不进入H1 projection；任何影响可见目录语义的新字段必须提升H1 profile version。
5. Worker是否在生产response/ACK路径计算、回传或重算H1，须另行设计API兼容和事务行为；本批只定义独立实现/互操作测试，不擅自改API。
6. ID数组排序固定按ASCII字节升序；不使用当前SQL/UI顺序。

## 10. 冻结门槛与安全边界

H1只有在以下全部完成后才可标记FROZEN：
- APP/Worker两端canonicalizer分别实现并有独立source/test证据；
- 全部正向fixture两端canonical bytes逐字节一致；
- 全部负向输入两端一致拒绝；
- JCS字符串、Unicode、整数边界和数组排序测试通过；
- fixture记录两个真实commit、source path、test path、test name和验证时间；
- expected canonical bytes/SHA在两端相等后生成并提交；
- P2协议文档、schema、fixture与APP/Worker实现同步更新。

在此之前：
- H1 NOT FROZEN；不得将pending fixture标为verified。
- 不写Room snapshot、不持久化H2 receipt、不调用ACK。
- H3 cleanup继续BLOCKED；ChainBean raw BLOB scanner与SelectionCoordinator ownership proof等门禁不变。
- 不连接真实D1、不执行生产SQL/PRAGMA/DDL/DML、不读Secrets、不部署、不merge/cherry-pick。


## 12. 第772批实现状态补充（2026-12-01）

本节更新第771批审计后新增的候选实现，不改变本文CANDIDATE / NOT FROZEN状态。

### 12.1 双端纯函数已新增

- APP：`StarJumpH1Canonicalizer.kt`，当前实现commit `5bbc526b5af672ef59fb07b521a19d1ddbe40996`；测试文件`StarJumpH1CanonicalizerTest.kt`，最新测试提交`976e91ff1f074ae6011df16d95ed1189f0e38f6f`。
- Worker：`app-groups-h1-canonicalizer.mjs`，实现commit `96207ebc65a6ed2105e650990972e0aec5e1ea6f`；测试文件最新提交`6abd6241b7310377bd43d091b2a6b79b9b0a9a3e`。
- 两端独立构造root envelope、白名单投影、排序数组、拒绝重复/非法ID、safe-integer、非法Unicode和URI空白；不访问D1/env/request，不写Room、不触发ACK。

### 12.2 H1-06/H1-07双端证据

- H1-06/H1-07为同一业务数据，仅groups/nodes/card_ids/entitlement_ids输入顺序反转。
- 两个向量canonical bytes完全相同；SHA-256均为`832bc9d048c84b04dc95d424c188729bb52d2fbb778d9b9d72cf35b302946290`。
- APP Run #115 `46460487997` / Job `141995148989` SUCCESS；JUnit共54项（Catalog24、H1Canonicalizer7、RemoteParser10、SnapshotPlanner13），0 failures/errors/skipped；Release Kotlin compile-only、patch apply/round-trip、ZIP/SHA与源码Artifact上传成功。
- Worker Run #52 `46460436546` / Job `141994866238` SUCCESS；H1 canonicalizer Node tests 10/10；Worker adapter与handler集成、SQLite本地兼容测试全部成功。
- Worker最新白空格边界补测Run #54 `46462422797` / Job `142001956314` SUCCESS：H1 canonicalizer 11/11通过；APP相同补测Run #118 `46462413766` / Job `142002106761` SUCCESS：JUnit 55/55通过（Catalog24、H1Canonicalizer8、RemoteParser10、SnapshotPlanner13），0 failures/errors/skipped。Room schema生成、Release Kotlin compile-only、DEV-A2 patch apply/round-trip、ZIP完整性/SHA和Artifact上传均成功。
- H1-06/H1-07可以作为已验证排列不变性向量；H1-01..05仍pending，不能据此冻结整个H1。

### 12.3 白空格跨运行时一致性修复

- 审计发现Kotlin `Char.isWhitespace/isNotBlank`与ECMAScript `trim()/\\s`在U+FEFF等码点上的判定存在潜在差异。
- APP已改为显式ECMAScript WhiteSpace + LineTerminator码点集合；Worker使用ECMAScript自身的trim/`\\s`语义。
- APP/Worker测试均覆盖U+FEFF、U+00A0名称空白拒绝和URI空白拒绝。早期测试提交曾误写双反斜线，已修正为真实Unicode码点；只有最新正确测试提交才可作为证据。
- Profile主文档已修正root白名单措辞、H1-06/07 verified状态说明，并明确跨端空白码点集合。Profile修订commit `565b47fdef4c7c405630c0370406858f3ef09b28`。

### 12.4 当前阻塞

- APP Run #118最终结果尚未取得；不得提前将白空格补测记为APP PASS。
- H1-01..05仍未完成各自双端golden bytes证据；MAX_SAFE合法上界、port null/边界、FREE/NFD/percent-encoded URI等仍需形成完整向量与跨端比较。
- H1 canonicalizer尚未接入完整业务链：无Groups snapshot -> Planner -> Room单事务 -> H2 receipt/outbox -> ACK的调用链；不得因此推进Room/H2/ACK。
- H1 profile仍NOT FROZEN；H3 cleanup仍BLOCKED。


### 12.5 主分支协议验证与归档

- H1-06/H1-07 fixture evidence已刷新为APP最终验证HEAD `976e91ff1f074ae6011df16d95ed1189f0e38f6f`与Worker最终验证HEAD `6abd6241b7310377bd43d091b2a6b79b9b0a9a3e`。
- 主分支Schema/fixture Run #47 `46463465755`、Run #48 `46463642396`均SUCCESS。
- 第772批报告：`docs/audits/StarJump_APP_DEV-A2第772批H1双端Canonicalizer实现_排列向量验证与Unicode空白一致性CI验收_2026-12-01.md`；会话：`docs/handoffs/sessions/2026-12-01-772-h1-dual-canonicalizer-whitespace-ci.md`。
- H1整体仍NOT FROZEN；H1-01..05 pending；APP/Worker业务调用链仍未接入canonicalizer。


## 13. 当前实现与验证状态覆盖历史HEAD/待实现描述（2026-12-01）

本节覆盖早期章节中旧branch HEAD、旧Run状态和“APP canonicalizer尚不存在”等历史描述；历史记录保留，不删除。

- APP DEV-A2当前HEAD：b9841d5e0c62cd2f2752d6e096db50671481fb03；Run #171 / 46529808716 SUCCESS；StarJumpH1CanonicalizerTest 11/11，整个APP JUnit 106/106。
- Worker49当前HEAD：7c98184bfc0f830ab8dbb87a0dbec2639cd8c73f；Run #76 / 46520776119 SUCCESS；H1 canonicalizer Node tests 14/14，覆盖H1-01..07 golden bytes/permutation；Worker.js仍未import/调用该canonicalizer。
- H1-01..07向量JSON均status=verified，expected bytes/SHA已在APP与Worker候选CI中核对。
- APP已有StarJumpH1Canonicalizer、StarJumpCatalogPreflight与StarJumpCatalogSyncCoordinator.prepare路径；它串接strict entitlement read、device-scoped ownership snapshot、Groups V2 fetch、Planner和H1 receipts。
- Coordinator尚无Activity/WorkManager/Repository生产调用者；没有Room atomic apply/H2 durable receipt/ACK/H3 cleanup调用者。
- 因此当前是canonicalizer/vector VERIFIED、preflight coordinator IMPLEMENTED、business sync/apply path NOT WIRED；H1 profile仍CANDIDATE / NOT FROZEN。
- 当前候选协议职责仍是APP计算H1，Worker接受并持久化调用方hash；是否要求Worker.js重算必须由协议负责人明确，不擅自改变接口。
- 本节不冻结协议、不授权Room业务写入、ACK、cleanup、真实D1或部署。


## 14. 第780批H1职责边界复核（2026-12-01）

- APP `StarJumpCatalogPreflight`从validated Planner plan生成每admin H1；receipt仍只在内存中，Coordinator无生产caller。
- Worker独立`app-groups-h1-canonicalizer.mjs`由Node golden tests调用，但`Worker.js`没有import/调用；GET snapshot不返回H1。
- Worker ACK只校验caller snapshot_hash格式、scope与generation并持久化；不重算canonical bytes。当前generation允许小于等于服务端generation，因此Worker不能仅凭当前目录重建历史generation hash。
- **推荐职责边界（待项目负责人确认）：APP生成H1；Worker把H1作为opaque caller receipt持久化；Worker canonicalizer用于独立互操作测试，不在ACK运行时重算。** 该hash不构成服务端证明或授权凭证。
- 若要求Worker重算，必须单独设计同代目录投影、generation一致性/CAS、并发更新、历史generation和旧客户端兼容，不在当前ACK路径临时增加调用。
- H1仍CANDIDATE / NOT FROZEN；本节不授权Room写入、H2 ACK、H3 cleanup或部署。
