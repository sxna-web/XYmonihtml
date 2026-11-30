# 第751批｜H1/H2/H3字段白名单评审与协议内部一致性审计

日期：2026-11-30
批次：SJ-APP-650-DYNAMIC-GROUPS-AB-751
状态：FIELD_REVIEW_DRAFT / INTERNAL_CONTRADICTIONS_FOUND / USER_DECISION_REQUIRED / NOT_FROZEN

## 1. 本批目标与证据

承接第750批，逐项检查P2候选协议H1/H2/H3字段白名单、hash-vector schema、13个pending输入及现有APP/Worker字段边界。目标是找出真正需要产品决策的字段语义，不生成golden bytes/SHA。

本批依据：
- P1源码ZIP SHA-256：229ab65f28777d64ac9a84f020f5e58d84d4fbdb35d9c564b5a48cf6230d57d6；
- APP StarJumpCatalogV2.kt / StarJumpApi.kt / Room v10实体与schema；
- Worker候选Worker.js及APP-GROUP-SYNC-002.sql；
- P2候选协议、hash-vectors README/schema和13个pending JSON；
- 第686、698、741、750批冻结证据记录。

## 2. H1字段白名单评审表

H1定义为单个管理员、单个generation的完整目录内容摘要。以下是推荐字段，不代表已冻结：

| 对象 | 字段 | 候选类型 | 推荐规则 | 说明 |
|---|---|---|---|---|
| 根 | domain | 固定字符串 | 固定H1 domain tag | 域分离 |
| 根 | version | 固定整数/字符串 | 独立canonicalization version | 未冻结前不得填入fixture |
| 根 | admin_user_id | string | 必需、有效ID | 每个管理员单独计算 |
| 根 | generation | integer | 必需、非负、JS safe integer | 同内容不同代次产生不同H1 |
| group | id | string | 必需、稳定ID | group排序主键 |
| group | admin_user_id | string | 必需且等于根admin | 防止跨管理员混入 |
| group | name | string/null | 原样保留；空串与null不同 | 展示语义 |
| group | mode | enum string | 仅允许public/assigned/free/card | 权限语义 |
| group | locked | boolean | 必需 | 可见/操作权限 |
| group | free | boolean | 必需 | 免费组属性 |
| group | card_ids | string[] | 作为集合，拒绝重复，ASCII排序 | 授权来源 |
| group | entitlement_ids | string[] | 作为集合，拒绝重复，ASCII排序 | 授权来源 |
| node | id | string | 必需、稳定ID | 节点排序主键 |
| node | source_name | string/null | 原样保留 | 来源展示 |
| node | name | string/null | 原样保留 | 节点展示 |
| node | protocol | string/null | 原样保留 | 协议属性 |
| node | server | string/null | 原样保留，不DNS归一 | 连接属性 |
| node | port | integer/null | 若非null必须为有效端口及safe integer | 需确认合法范围 |
| node | uri | string/null | 原始字符串，不decode/重写/大小写折叠 | 连接配置 |
| node | tier | string/null | 原样保留 | 资源层级 |

### 2.1 排序与规范化建议

- groups按group id ASCII字节序排序；
- 每个group内nodes按node id ASCII字节序排序；
- card_ids、entitlement_ids按ASCII字节序排序并拒绝重复；
- 以上是hash身份排序，不等于UI展示排序；用户拖动/展示顺序不纳入H1。
- 必需字段缺失/类型错误直接拒绝；可选字段缺失与JSON null候选归一为null；空字符串仍是独立值。
- 字符串不做trim、大小写折叠、URI decode或NFC/NFD归一；拒绝未配对UTF-16 surrogate；最终UTF-8。
- 数字必须是JSON整数；generation/time等限制在JS safe integer范围±(2^53−1)，并按字段要求非负；不允许浮点、科学计数法输入或数字字符串。
- JCS仅处理对象键/数字/字符串序列化；业务集合仍需先按稳定身份键排序。
- snapshot_complete、nodes_complete、card_groups_error等作为应用门禁，不进入H1内容字段；server_time、HTTP envelope、request/trace id、其他管理员目录、tombstones和授权metadata排除。
- 未知响应字段不得被静默纳入；若未来字段改变APP可见目录语义，必须升级schema/hash profile并扩充白名单。

### 2.2 P1 parser已知边界

StarJumpCatalogV2.integer()用BigDecimal.toBigIntegerExact后检查Long bitLength<=63；没有限制abs(value)<=9007199254740991。故APP parser与Worker JS safe integer边界不一致。必须增加2^53−1、2^53、2^53+1及负边界fixture；不能把Long可表示当作跨端安全。

## 3. H2协议内部矛盾与决策项

H2定义为Applied Generation Receipt，确认设备对某管理员某generation已完成本地Room事务。

当前P2候选文档第3节写明：
- H2是receipt，不是另一个目录hash；
- H2 receipt携带device_id/admin_user_id/generation/H1 snapshot_hash；
- H2不再计算第二个SHA，现有snapshot_hash字段继续承载H1。

但hash-vector schema将H2列入hash_kind枚举，且所有status=verified向量都必须有expected_canonical_bytes_hex和expected_sha256。这与“H2不生成独立SHA”的协议描述冲突。H2-01..04也被放在hash-vector目录中。

### 3.1 推荐默认方案

推荐H2作为“回执语义”而非独立内容hash：
- H2记录身份(device_id, admin_user_id, generation)与已提交H1 snapshot_hash；
- 服务端保存/校验这组回执，不再增加第二个digest；
- H2向量改为receipt behavioral fixtures，验证同代同H1幂等、同代异H1冲突、高代推进、低代回退、事务失败/重启重放；
- H2不填写expected_sha256；应调整vector schema，将H1/H3定义为hash vectors，H2单独使用receipt-vector schema或明确的fixture_kind。
理由：当前APP DTO/API与Worker DB只有snapshot_hash承载H1；另增H2 digest需要新增字段、API、Worker DDL和兼容迁移，现阶段没有产品需求或双端实现依据。

如果产品明确要求H2独立digest，则必须新增独立domain、canonical bytes、receipt_hash请求/存储字段、Worker验证/幂等规则和双端向量，不能继续把它混在现有snapshot_hash里。

## 4. H3结果字段与安全边界评审

H3是单个精确墓碑事件的本地处理结果摘要。候选根字段：
- domain/version；
- device_id；
- admin_user_id；
- event_id；
- generation；
- resource_type；
- group_id；
- node_id（node事件必需，group事件固定null）；
- outcome。

### 4.1 outcome建议

| outcome | 建议含义 | 是否允许成功ACK |
|---|---|---|
| deleted | 精确远端映射存在，完整preflight通过，并在同一Room事务中完成允许的删除 | 是，事务commit后 |
| superseded_by_newer_generation | 同一管理员/资源已有更高generation恢复或替代，旧墓碑不得删除新资源 | 是，结果稳定持久化后 |
| blocked_by_chain_reference | Chain仍引用目标 | 否，不产生H3成功hash |
| blocked_by_selected_proxy | 当前selectedProxy指向目标 | 否 |
| blocked_by_incomplete_scan | Chain扫描不完整/坏BLOB/引用缺失 | 否 |
| blocked_by_mapping_conflict | mapping缺失/不一致/多重归属/本地对象归属不明 | 否 |
| blocked_by_group_preflight | Group整组任一对象不安全 | 否 |

### 4.2 already_absent风险

当前候选协议把already_absent作为可能成功outcome，但用户已确认：没有精确remote node map时，不能通过名称/URI/服务器地址/相似内容推断远端所有权；无映射对象按本地/历史/其他来源对象处理。

因此推荐：
- 首次处理事件时，如果精确remote mapping缺失，不能仅凭“查不到映射”认定already_absent；应blocked_by_mapping_conflict，保留对象、不ACK。
- 如果同event已有持久化terminal outcome/outbox，则按原canonicalBytes/resultHash重放，不重新生成already_absent。
- 只有未来能证明“该event曾在同一Room事务中完成删除并留下不可变terminal receipt”的情况下，才可将already_absent作为恢复/重放结果；当前原子outbox模型下应优先复用原receipt，而不是新算一份already_absent。

### 4.3 其他H3约束

- 24小时delete_after前不执行清理、不ACK。
- Node被Chain引用或selectedProxy选中时pending，不生成H3。
- Group tombstone整组preflight；任一对象不安全，整组零删除、零成功outbox、零ACK。
- 手动节点/其他管理员映射/本地历史节点不得被删除。
- canonicalBytes、resultHash、terminal outcome与outbox必须在同一Room事务提交；重试不重新计算覆盖。
- blocked状态不属于terminal outcome，不产生resultHash。

## 5. H1/H2/H3版本、字段与向量目录结构建议

- H1：真正的目录内容SHA-256向量，保留H1-01..04并扩展边界向量。
- H2：按推荐方案改为receipt behavior vectors，不应继续要求expected SHA；需要独立schema或fixture_kind。
- H3：墓碑事件结果SHA-256向量；blocked cases属于rejection/behavior tests，不得生成成功expected hash。
- 每个verified H1/H3向量必须有APP与Worker独立commit/source/test证据，先比较canonical bytes再比较SHA。
- H2行为向量需APP/Worker两端都证明同代幂等/冲突、generation单调、事务失败不推进和重启重放。

本批不修改现有13个pending JSON或vector.schema，等待H2语义决策后统一调整。

## 6. 待产品确认项（不超过两个核心决策）

1. H2是否采用推荐默认：只作为(device, admin, generation, H1 snapshot_hash)回执，不生成独立H2 SHA；H2-01..04改为receipt行为向量？
2. H3首次处理时精确remote mapping缺失是否按安全默认blocked_by_mapping_conflict，不将already_absent作为可新生成的成功ACK outcome？

## 7. 本批测试与安全边界

实际完成：读取P2候选协议与686/698批历史决策；逐字段审查H1/H2/H3候选；核对hash-vector schema对H2 expected SHA的要求；结合P1 parser和Worker当前字段验证内部一致性。

未执行：canonicalizer实现、golden bytes/SHA生成、APP/Worker互操作、Gradle/JUnit、Room、Worker/SQLite/D1、真机测试。

本批只更新审计/协议说明；未修改APP/Worker业务代码、vector JSON/schema、Room migration、API、DDL或workflow；未连接真实D1；未执行SQL/DDL/DML；未读取Secrets；未部署、merge或cherry-pick。

## 8. 结论与下一批

H1/H2/H3仍BLOCKED / NOT FROZEN。新增协议一致性问题：H2在候选正文中不生成独立SHA，但hash-vector schema要求H2 verified时必须有expected SHA；必须先解决。

第752批：根据用户对H2/H3两项语义的确认，修订P2候选和vector schema/目录结构；若用户未确认，保持候选与pending状态，不填golden bytes/SHA，不改业务代码。
