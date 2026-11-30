# APP Groups V2｜P2 摘要与凭证传输协议候选规范 v0.1

- 日期：2026-11-30
- APP 基线：6.00.50 DEV
- APP P1 候选：`feature/starjump-app-dev-a2-rebuild`，已验证源码 Artifact 内层 SHA-256：`229ab65f28777d64ac9a84f020f5e58d84d4fbdb35d9c564b5a48cf6230d57d6`；对应候选提交：`9c52444f684d58e3e4c685cffd0e4e5f67b423eb`
- Worker 候选：`feature/starjump-worker-dynamic-groups-ab`；接手卡记录 HEAD：`69e6d87861c065d03075be92b98b7bd32f7e8679`
- 状态：**协议候选 v0.1；未完成双端冻结；禁止据此直接修改业务代码、DDL 或部署。**

## 1. 本文结论与证据边界

本批读取了 P1 源码 ZIP 本体，确认：
- `StarJumpCatalogV2.kt` 是严格、无副作用的 schema_version=2 响应解析器；它不是 canonicalizer。
- `StarJumpDynamicCatalogEntity.kt` 已有管理员同步状态、墓碑结果字段和 ACK outbox 字段，但尚无执行同步、生成 H1/H2/H3、持久化 H3 结果及重启重放的业务调用链。
- `StarJumpApi.kt` 当前有 redeem/resolve/links/version；links 仍将 entitlement token 放入 GET query。当前 ZIP 中没有 Groups V2 GET/ACK Retrofit/API 调用实现。
- Worker49 当前 GET groups V2 与 POST groups/ack 都从 URL query 读取 device_id 和重复 token；ACK body 包含 schema_version、applied_generations、acks。Worker 当前只验证摘要是 64 位小写 hex，不重算内容。
- Worker GET 返回字段、数组来源顺序和完整性门禁以本规范第 2 节为准；Worker 现有数组顺序不能直接作为跨端 hash 顺序。

因此，本文件将“协议设计候选”与“已由源码证明的实现”分开。P1 CI 12/12 通过不代表 P2 已实现或 APP↔Worker 已互通。

## 2. H1：管理员目录内容摘要（候选规范）

### 2.1 语义

H1 是**单个管理员、单个 generation 的完整目录内容摘要**。每个管理员单独计算，不对整个 HTTP response 求 hash。

生成前置门禁：
1. HTTP 成功且响应 envelope `ok=true`；
2. `schema_version=2`；
3. `snapshot_complete=true`；
4. `card_groups_error` 不得为 true；
5. 所有 group 的 `nodes_complete=true`；
6. 解析器拒绝重复管理员目录、重复 group/node/event 身份、越权管理员归属、非法类型和非法 ID。

任一门禁失败：不生成可提交 H1、不写入新快照、不推进 H2；保留 last-known-good。

### 2.2 Canonical payload 字段白名单

每个管理员生成一个 payload：

- domain：`starjump.app.groups.h1`
- version：候选版本 1（**待双端评审冻结后才可写入 fixture 的 canonicalization_version**）
- admin_user_id：该 catalog 的管理员 ID
- generation：该 catalog 的 generation
- groups：仅该管理员的 group 集合

每个 group 仅纳入：
- `id`
- `admin_user_id`
- `name`
- `mode`
- `locked`
- `free`
- `card_ids`
- `entitlement_ids`
- `nodes`

每个 node 仅纳入：
- `id`
- `source_name`
- `name`
- `protocol`
- `server`
- `port`
- `uri`
- `tier`

规范化规则：
- group 按 `id` 的 ASCII 字节升序；node 按 `id` 的 ASCII 字节升序。
- `card_ids`、`entitlement_ids` 按 ASCII 字节升序；重复 ID 拒绝，不静默去重。
- ID 必须符合现有 `[A-Za-z0-9_-]{1,80}` 约束。
- group 内的 `admin_user_id` 必须与 catalog admin 一致。
- 可选字符串字段缺失与 JSON null 归一为 null；空字符串保留为独立值。不得 trim、大小写折叠或 URL decode。
- 必需字段缺失、类型错误、非法数字、重复身份均拒绝。
- generation、port 等数字必须为 JSON 整数且处于 JavaScript safe integer 范围；禁止浮点数、科学计数法输入、数字字符串。
- 字符串不做 NFC/NFD 归一化；保留原 Unicode 内容，拒绝未配对 UTF-16 surrogate；以 UTF-8 编码。
- 对象使用 RFC 8785 JCS 序列化；集合数组先按上述业务身份键排序，再执行 JCS。
- SHA-256 作用于 canonical UTF-8 bytes；输出 64 位小写 hex。

明确排除：
- 外层 `ok`、HTTP 状态、错误文案；
- `server_time`、request/trace ID；
- 其他管理员 catalog；
- `tombstones[]`（由 H3 独立处理）；
- `snapshot_complete`、`nodes_complete`、`card_groups_error` 等门禁字段；
- entitlement/readiness metadata（entitlements、expired_entitlements、active/expired/free admin ID 列表、card_groups_ready）；
- 未列入白名单的未知字段。

未来任何影响 APP 可见目录语义的新字段，必须更新 hash 白名单并提升 hash profile version；不能只增加响应字段而继续沿用旧 H1 版本。

### 2.3 H1 与展示排序分离

H1 排序是身份稳定排序，不是 UI 展示排序。不得让用户拖动顺序、DAO 默认顺序或 Worker 当前 SQL 查询顺序改变 H1。UI 需要的 sort/created_at 顺序应单独存储/展示；若未来排序本身成为用户可见且需同步的业务语义，再通过新的字段与 hash version 纳入。

## 3. H2：管理员代次已应用回执（候选规范）

H2 是 APP 对某设备、某管理员、某 generation 的**本地事务提交回执记录**，不是另一份目录内容，也不独立产生新的 SHA。

逻辑回执字段（不是独立摘要payload）：
- device_id
- admin_user_id
- generation
- snapshot_hash（必须是该管理员 H1 的 64 位小写 SHA-256）

H2 不生成独立 canonical bytes 或第二个 SHA。ACK JSON 的 `snapshot_hash` 字段继续承载 H1 值；H2只记录设备、管理员、generation与该H1摘要的应用回执状态。不得把H2另造的digest写入`snapshot_hash`。

状态规则：
- 仅在完整快照的 Room transaction 成功 commit 后创建 H2 receipt 并发送 applied_generations。
- Room transaction 回滚/异常时，不写 H2、不发送 ACK。
- 同 device/admin/generation + 同 H1：幂等重放。
- 同 device/admin/generation + 不同 H1：候选协议定义为冲突，不允许静默覆盖；但服务端拒绝行为必须通过新能力协商启用，不能对旧客户端全局启用。
- generation 只允许单调推进；低代不能回退。
- HTTP 超时、响应丢失或进程重启时，从 Room 已持久化状态重放同一个 generation/H1，不重新计算后覆盖。
- 多设备、多管理员严格隔离。

注意：Worker 当前同代不同 snapshot_hash 会覆盖；本规范不代表 Worker 已实现冲突保护。启用新语义前必须先有 APP hash 稳定证据、Worker batch 内原子冲突保护和旧客户端兼容门禁。

## 4. H3：单个墓碑事件清理结果摘要（候选规范）

H3 只证明一个精确 tombstone event 在一个设备上的本地处理结果；不得用 H1 代替。

Canonical payload 候选字段：
- domain：`starjump.app.groups.h3`
- version：候选版本 1
- device_id
- admin_user_id
- event_id
- generation
- resource_type（group 或 node）
- group_id
- node_id（group event 固定为 null；node event 必须为有效 ID）
- outcome（见下方枚举）

候选 outcome：
- `deleted`：精确 device/admin/resource scope 的远端映射清理已完成；只处理远端映射归属资源，不删除手动节点、其他管理员映射或仍被其他来源引用的共享资源。
- `superseded_by_newer_generation`：同一资源已有更高 generation 的 upsert/恢复事件；不得删除新资源，旧墓碑按 superseded 结果处理。

任何权限/身份不匹配、数据库事务失败、未到 delete_after、清理结果不确定都不是成功 outcome：不创建 H3、不 ACK，保留 pending 并重试/报警。

H3 不纳入：当前时间、执行耗时、WorkManager run ID、随机 request ID、重试次数、设备本地路径、异常堆栈、HTTP 状态/文案。结果枚举与远端映射清理边界必须在 APP 实施前由实体/DAO和历史数据关系再次复核；如实际清理模型无法准确映射上述三种 outcome，必须先修订规范，不得伪造 deleted。

持久化规则：
- cleanup outcome、canonicalization version、canonical bytes 对应的 result_hash、pending/confirmed 状态必须在同一 Room transaction 固定。
- outbox 首次生成后，canonical bytes/hash 不可因重试、重启、WorkManager 重排或 canonicalizer 升级而重新计算覆盖。
- 旧 pending 事件按已存 version/hash 原样重放；新事件才使用新 version。
- 服务端 ACK 已写入但响应丢失时，同 event 必须重放原 result_hash。
- APP 只有在服务端确认后才能将 pending 改为 confirmed。

## 5. 统一 canonical JSON / SHA-256 profile（候选）

| 项目 | 候选规则 |
|---|---|
| JSON 规范 | RFC 8785 JCS |
| 字符编码 | UTF-8，无 BOM |
| Unicode | 不做 NFC/NFD 归一；拒绝未配对 surrogate |
| 对象键 | JCS UTF-16 code unit 排序 |
| 集合数组 | 先按协议定义的 ASCII 稳定身份键排序 |
| 整数 | JSON integer，限制在 ±(2^53−1)；generation/时间/计数按各字段非负约束 |
| 浮点/数字字符串 | 拒绝 |
| 可选字符串 | 缺失与 null 归一 null；空字符串保留 |
| URI | 按原字符串逐字符保留；不 parse/rewrite/decode/大小写折叠 |
| hash | SHA-256，64 位小写 hex |
| 版本 | H1/H2/H3 分域，profile version 独立升级 |

JCS库的实际实现必须由 Kotlin 与 Worker 两端各自独立完成；不能让一端直接复用另一端输出。若 Android/Kotlin 使用的 JCS 实现与 Worker 输出不逐字节一致，不能通过“hash碰巧相同”绕过 canonical bytes 比对。

## 6. Token Query Transport 双端迁移候选 v1

### 6.1 目标

新客户端不再把 entitlement bearer token 放在 URL query。新协议凭证统一放 JSON body；旧 query 只保留为受控兼容入口，绝不在新 body 路由内 fallback 到 query。

### 6.2 新路由与请求体

1. Groups V2 snapshot：
   - 新路由：`POST /api/app/groups/snapshot`
   - body：`{ "transport_version": 1, "schema_version": 2, "device_id": "...", "tokens": ["..."] }`
   - 成功响应沿用现有 schema_version=2 response data 形状，避免把传输迁移和目录响应升级绑在一起。

2. Groups ACK：
   - 保留 `POST /api/app/groups/ack`。
   - 新 body 在现有 `schema_version`、`applied_generations`、`acks` 外增加 `transport_version: 1`、`device_id`、`tokens`。
   - 新模式下 device_id/tokens 只从 body 读取；query 中出现 device_id 或 token 时返回稳定 400 `CREDENTIAL_TRANSPORT_CONFLICT`。
   - 旧客户端没有 transport_version 时暂按原 query 读取，不改变其响应字段和行为。

3. Links：
   - 新路由：`POST /api/app/links`
   - body：`{ "transport_version": 1, "device_id": "...", "tokens": ["..."] }`
   - 保持 Links 既有“至少一个 token 匹配即可返回对应管理员 links”的 partial-token 语义；不得套用 Groups V2 完整 token-set 规则，也不新增 FREE grant 访问 Links 的权限。
   - 旧 `GET /api/app/links` query 入口在兼容期保留。

### 6.3 Body 校验与拒绝规则

- Content-Type 必须为 application/json。
- `device_id` 使用现有 8–80 字符 ASCII ID 规则。
- `tokens` 必须为 1–100 个非空字符串，每个最多 200 字符；APP 发送前去重。新模式不接受 token 空白修剪，前后空白直接拒绝。
- 新 body 路由不得从 query 读取 token/device_id；不得在 query 与 body 同时出现时择一继续。
- Groups V2 仍要求设备全部有效 entitlement token 集合完整；FREE grants 继续由服务端按 device_id 推导。
- ACK 仍允许历史/过期 entitlement token 仅用于 tombstone ACK 授权；FREE grant 继续独立加入 ACK scope。ACK 不得误用 Groups 的完整 token-set 规则。
- Links 仍是 partial-token 语义；三类 API 的授权范围不得统一化。
- ACK body 最大建议 64 KiB（因为 body 同时包含最多 100 个 token、100 个 applied progress 和 100 个 event ACK）；snapshot/links body 最大 32 KiB。超限返回 413，解析失败不访问业务数据。
- 任何日志、错误、诊断、审计输出不得包含 token、完整请求 body 或带凭证 URL；只记录 transport mode、数量、脱敏错误码。
- 旧 query 入口不得在新客户端中继续使用；退役必须有最低 APP 版本/调用量证据及单独批准，不能在本候选规范中臆造日期。

### 6.4 双端部署顺序与回滚

1. 先在隔离候选 Worker 增加 body 路由/模式与测试，保持旧 query 路由可用。
2. Worker 候选测试通过后，先完成独立部署审批；未获授权不得部署。
3. 再由 APP 新版本切换 body transport；旧版本继续使用 query 兼容入口。
4. 监控仅记录脱敏 transport 统计；不得读取或输出真实 token。
5. 回滚 APP 时可恢复旧版本继续走 query；回滚 Worker 时必须确认没有已发布 APP 依赖 body-only 能力。不得先删除旧入口。
6. 旧 query 退役是单独变更，须先证明旧 APP 调用已降至零/达到明确策略并经批准。

### 6.5 新旧请求判定

- 新模式以明确的 `transport_version=1` 为标记；body 路由缺失/非法标记时拒绝，不猜测。
- 新模式发现 query token/device_id：拒绝，不 fallback。
- 旧模式仅对现有兼容路由按既有 query 行为解析；body 内不得悄悄提供另一套 token。
- 不允许同一请求同时提供两种凭证来源。

## 7. H1/H2/H3 与 Transport 固定向量计划

H1/H3哈希输入放在 `docs/protocols/app-groups-v2/hash-vectors/pending/`；H2回执行为输入放在 `docs/protocols/app-groups-v2/receipt-vectors/pending/`：
- H1：单管理员完整目录、集合输入顺序反转、Unicode/null/URI边界、generation变化；
- H2 receipt behavior：首次接受、同值幂等、同代异H1冲突、跨设备隔离；
- H3：group/node精确清理、missing-map阻塞（负向拒绝测试）、superseded、进程重启后同hash重放。

当前所有 fixture 均为 `pending_cross_implementation`、`canonicalization_version=null`，没有伪造 expected bytes/SHA。双端代码与测试完成后，逐字节核对 canonical bytes，再填写 golden SHA 和 APP/Worker 独立证据。

## 8. P2 冻结门槛（全部满足才可标记 FROZEN）

1. APP 的真实 V2 DTO/API 调用链、Room 快照事务、H1/H2/H3 canonicalizer、H3 cleanup outcome/outbox 重启恢复源码可读。
2. Worker49 的 V2 response builder、ACK handler、token transport 路由及兼容测试逐项核对。
3. APP 与 Worker 对每个 H1/H2/H3 fixture 独立输出 canonical bytes；逐字节完全一致。
4. 每个 hash fixture 同时具备 APP 与 Worker commit/source/test 证据；未达成的 fixture 不得标 verified。
5. Groups/ACK/Links 三类 token 授权 scope 通过正向/负向测试，确认无 query fallback、无日志泄密。
6. H2 同代冲突与 H3 异hash冲突只在新能力 opt-in 后启用；旧客户端行为保持兼容。
7. Worker mock/隔离 SQLite 通过后仍需另行进行 D1 兼容验证；不能把 SQLite/mock 等同真实 D1。

**当前状态：BLOCKED / NOT FROZEN。** 本批只形成协议候选与固定语义输入；未实现 APP/Worker 业务代码，未生成任何 golden hash，未执行双端互操作测试。

## 9. 本批禁止事项

不修改 APP/Worker 业务源码、API handler、DDL、migration、Secrets/bindings；不连接真实 D1；不执行 SQL/PRAGMA/DDL/DML；不部署、不 merge/cherry-pick；不启用 H2/H3 异hash 409；不移除旧 query 兼容入口；不生成可安装 APK。


## 10. P1 Room 本地对象清理边界补充（第742批静态复核）

以下结论来自P1源码ZIP内的 `ProxyGroup.kt`、`ProxyEntity.kt`、`GroupManager.kt`、`StarJumpDynamicCatalogEntity.kt` 与 Room schema v10；它们是静态源码事实，不代表墓碑清理已经实现。

### 10.1 可证明的所有权线索

- `ProxyGroup.starJumpRemote` 标识远端动态分组；`starJumpBuiltIn` 是旧内置/历史保留标记，二者不能混用。
- `StarJumpRemoteGroupMapEntity` 通过 `deviceId + adminUserId + remoteGroupId` 映射到唯一 `localGroupId`；其外键指向 `proxy_groups`，删除父 group 会级联删除 group map。
- `StarJumpRemoteNodeMapEntity` 通过 `deviceId + adminUserId + remoteGroupId + remoteNodeId` 映射到唯一 `localProxyId`；其外键指向 remote group map 和 `proxy_entities`，删除映射父项会级联删除 node map。
- `proxy_entities` 没有 `starJumpRemote` 或来源所有者列；当前唯一可验证的远端节点所有权证据是对应的 `starjump_remote_node_map` 行。**没有映射行的 ProxyEntity 必须视为本地/非本批远端所有数据，不得按名称、URI或相似内容推断并删除。**
- `ProxyGroup` 的 `GroupManager.clearGroup()` 和 `deleteGroup()` 会拒绝操作 `isStarJumpReservedGroup()`；`deleteGroup()` 的普通路径会删除该 group 下全部 ProxyEntity，不适合直接用于可能混有本地节点的远端墓碑。
- `ChainBean.proxies` 保存 ProxyEntity ID 列表，序列化在 `chainBean` BLOB 内，没有数据库外键。删除被 chain 引用的 ProxyEntity 会破坏用户自定义链式配置；必须先检查引用，不能只看 remote node map。
- 当前源码搜索只发现 `starJumpRemote` 在实体与 GroupManager 防护中的使用，没有墓碑清理调用链或自动“转本地”逻辑。

### 10.2 H3 group/node 清理安全矩阵（候选，不冻结）

| 事件 | 本地状态 | 安全动作候选 | ACK |
|---|---|---|---|
| group tombstone | 精确 group map 存在；该组全部 ProxyEntity 都有精确 remote node map，且无 chain 引用 | 事务内删除精确远端 ProxyEntity、group 与映射；不得调用会无差别删除节点的通用路径 | 完成后可候选 deleted |
| group tombstone | 组内存在没有 remote node map 的 ProxyEntity | 视为本地/手动/历史数据；禁止整组删除。是否将 group demote 为普通本地组尚待产品规则与实现方案确认 | 未决定保留策略前不 ACK |
| group tombstone | 任一远端 ProxyEntity 被 ChainBean 引用 | 不得直接删除该 ProxyEntity或改写用户 chain；需要明确“保留为本地节点/迁移到本地组/阻塞待处理”的产品规则 | 规则确认并安全完成前不 ACK |
| group tombstone | group map 不存在，但同名或同标记 ProxyGroup 仍存在 | 不得按名称/标记猜测归属；若出现映射/标记不一致，进入完整性异常处理 | 不 ACK，待修复 |
| node tombstone | 精确 node map 与对应 ProxyEntity 存在，且该 ProxyEntity未被 ChainBean 引用 | 仅删除精确映射拥有的 ProxyEntity；不得删除同名节点或其他组节点 | 完成后可候选 deleted |
| node tombstone | 精确 node map存在，但 ProxyEntity 被 ChainBean 引用 | 不删 ProxyEntity、不改写 chain；需明确本地保留与分组展示策略 | 规则确认前不 ACK |
| node tombstone | 精确 node map不存在 | 不删除任何 ProxyEntity；标记 blocked_by_mapping_conflict，保留对象 | 不生成H3、不ACK |
| group/node tombstone | 同一资源已有更高 generation upsert | 不执行旧删除；保留新资源 | 可候选 superseded_by_newer_generation |

### 10.3 必须保持的限制

1. `starJumpBuiltIn=true` 的历史内置组不得被远端墓碑清理；不能把旧组自动认领为 remote group。
2. 只有精确 remote map 能证明某个本地 ProxyEntity 由该远端资源拥有；无映射节点一律保留。
3. 不得调用 `GroupManager.deleteGroup()` 或 `clearGroup()` 处理远端墓碑后再假设它会区分手动节点；前者会删组内全部节点，且两者会对 reserved group 直接 return。
4. 删除 ProxyEntity 前必须检查 `ChainBean.proxies` 的引用；chain 配置是用户本地数据，不得为完成远端墓碑而静默改写。
5. 如果组内混有本地节点，是否将 `starJumpRemote` 清零并保留为普通本地组，属于需要明确写入产品规则的行为，不能由清理代码自行猜测。
6. H3成功outcome至少覆盖“精确远端清理完成”“被更高代替”；精确map缺失属于blocked_by_mapping_conflict而非成功outcome。若保留本地对象，必须定义可重放的明确结果，且不能把“远端映射删除”谎称成“本地节点完全删除”。

**结论：H3 仍 BLOCKED / NOT FROZEN。** 当前P1实体足以确认远端映射的精确身份，但不足以决定混合本地节点、chain引用节点的最终保留/迁移体验。该产品行为明确前，不生成相应H3 golden vector、不写清理业务代码、不 ACK 不确定结果。

## 11. P1 UI 与选择状态补充（第742批）

- reserved/remote group在GroupFragment与GroupSettingsActivity中不可编辑、不可普通删除/拖动；ConfigurationFragment和ProfileManager也对reserved group节点删除/编辑操作做保护。
- `proxy_entities.groupId`没有指向`proxy_groups.id`的外键；删除group不会自动清理proxy rows，普通GroupManager.deleteGroup额外执行整组deleteByGroup。
- `DataStore.selectedProxy`与`selectedProxyManuallyChosen`在独立配置存储中，没有数据库FK；删除当前选中远端节点时必须显式清除或安全重选。
- ChainBean BLOB引用、当前选中节点与remote map都必须纳入H3删除前检查；通用GroupManager/ProfileManager删除方法不能作为墓碑内部执行器。
- 这进一步证明H3必须由专用精确作用域Room事务实现，并对本地引用/选择状态有明确策略；当前无该实现，H3仍NOT FROZEN。

## 12. H3 tombstone 引用阻塞与暂缓清理规则（第743批产品规则确认，候选协议补充）

### 12.1 已确认的安全默认行为

- 远端墓碑命中仍被任一 ChainBean.proxies 引用的 ProxyEntity 时，**暂缓该清理**：不删除 ProxyEntity、不删除对应 remote node map、不改写/删除 ChainBean、不将节点静默转成本地节点。
- APP 本地必须持久化待处理状态，原因码使用 blocked_by_chain_reference。该状态是本地 cleanup pending reason，不是 H3 成功 outcome；不得生成成功 H3 result_hash，不得发送该 event ACK。
- 用户移除 Chain 引用后，APP 重新扫描引用并重试；重试触发至少覆盖 Chain 配置变更后、下次目录同步/应用启动恢复、WorkManager durable retry，以及用户主动重试入口。重复触发必须幂等。
- 在引用解除前，远端节点与对应映射保持原状；Chain 配置始终保持用户当前内容，不因远端墓碑而被静默改写。

### 12.2 node tombstone 处理

1. 按 device/admin/group/node 的完整复合身份读取精确 remote node map。
2. 检查 ProxyEntity 是否被任何 ChainBean 引用；同时检查它是否为 DataStore 当前 selectedProxy。
3. 若被 Chain 引用，持久化 blocked_by_chain_reference；若仍是当前选中节点，持久化 blocked_by_selected_proxy。任一阻塞均不删除 ProxyEntity/map、不生成成功 H3、不 ACK。
4. 阻塞解除后重新执行完整 preflight；仅当精确 map 仍指向同一 ProxyEntity、没有 Chain 引用、也不再是当前 selectedProxy 时，才可在专用 Room transaction 中删除该远端 ProxyEntity/map，并在同一事务中固定 H3 canonicalization version、result_hash 与 ACK outbox。
5. 精确 map 不存在时，不按名称/URI寻找替代节点；首次处理必须标记 blocked_by_mapping_conflict，保留对象、不生成H3、不ACK。已有terminal outbox只允许原样重放，不得新生成 already_absent。

### 12.3 group tombstone 处理

- group tombstone 采用**整组 fail-closed preflight**，不做部分删除：先检查该 remote group map、组内全部 ProxyEntity、全部精确 remote node map、ChainBean 引用和当前 selectedProxy。
- 只要任一远端节点被 Chain 引用/当前选中，或组内存在无 remote node map 的本地/手动/历史节点，或发现 map/实体关系不一致，整组暂缓；不删除任何组内节点、group、group map 或 node map。
- 待处理原因分别为 blocked_by_chain_reference、blocked_by_selected_proxy、blocked_by_unmapped_local_nodes、mapping_inconsistent。可同时记录多个原因；不能只保留一个而丢失其他阻塞证据。
- 用户移除 Chain 引用、切换当前节点，或通过未来明确的用户操作将本地节点移出远端组后，重新 preflight。**不自动 demote group、不自动移动本地节点、不自动改写 reserved 标记。**
- 只有整组全部节点均有精确远端映射、无 Chain 引用、无 selectedProxy 引用、映射完整一致时，才可在一个专用 Room transaction 中精确清理远端 ProxyEntity、group 与映射，并同时持久化 H3 result_hash/outbox。
- 不得调用会无差别删除组内节点的通用 GroupManager.deleteGroup() / clearGroup()。

### 12.4 ACK、重试与持久化约束

- blocked_* / mapping_inconsistent 是待处理状态，不属于任何H3成功终态；尤其blocked_by_mapping_conflict不得转换成already_absent。
- 只要清理未完整完成、结果不确定或存在阻塞，就不创建成功 H3、不发送 event ACK；不允许把“远端 map 暂时隐藏/删除”伪装成资源清理完成。
- pending reason、目标复合身份、generation/event_id、阻塞对象 ID（仅本地持久化，不写日志）与重试状态必须可跨进程重启恢复。重试不能重新计算或覆盖已经固定的 H3 bytes/hash。
- 清理成功、H3 outbox 固定必须在同一 Room transaction；服务端 ACK 确认后才将 outbox 标记 confirmed。ACK 响应丢失时重放同一个 event_id/result_hash。
- 任何 map 不一致、缺失父映射、无法反序列化 ChainBean、引用扫描异常、DataStore 状态读取失败或事务失败均 fail closed：保留本地对象、pending、不 ACK。

### 12.5 第743批验收用例（待实现、待测试）

1. node tombstone + Chain 引用：节点/map/Chain 全部不变；pending reason 正确；无 H3/ACK。
2. 删除 Chain 引用后重试：精确节点删除、H3/outbox 同事务持久化；ACK 只在服务端确认后完成。
3. node tombstone + selectedProxy：不静默清除选择、不删除节点、不 ACK；用户切换后重试。
4. group tombstone + 任一 Chain 引用：整组无部分删除，所有 map/proxy 保留。
5. group tombstone + 未映射本地节点：整组保留；不得按名称/URI猜归属或自动 demote。
6. group tombstone + selectedProxy：整组保留，直到用户切换选择。
7. group tombstone + 全部远端拥有且无引用：专用事务精确删除；本地事务失败时全部回滚且无 ACK。
8. ChainBean 无法解析、mapping不一致、进程重启、WorkManager重复执行、ACK响应丢失：均可恢复且不产生错误成功 outcome。
9. 同一资源出现更高 generation upsert：旧墓碑不删除新资源，结果仅可为 superseded_by_newer_generation。

**规则状态：用户已选择采用“引用存在则暂缓清理”的安全方案；本节是产品行为候选规则已确认，不代表 APP/Worker 已实现或测试通过。P2 整体仍 BLOCKED / NOT FROZEN。**


## 13. 第744批补充｜H3持久化状态机、Room事务与ACK Outbox候选设计

本节严格继承第743批已确认规则：node tombstone引用阻塞时暂缓；group tombstone执行整组fail-closed preflight，任一Chain引用、selectedProxy、未映射本地节点或mapping不一致均整组不删除、不部分清理、不ACK；不自动demote、不移动本地节点、不修改reserved标记。

### 13.1 每事件状态机

| 状态 | 进入条件 | 持久化内容 | 允许的下一步 |
|---|---|---|---|
| received | V2响应通过严格parser，事件身份完整 | device/admin/event/generation/resource scope/delete_after | waiting_delete_after 或 preflight |
| waiting_delete_after | 当前可信server_time早于delete_after | 原始delete_after、最近可信server_time观察值 | 时间到期后preflight |
| preflight | 到期且准备核验本地状态 | 不先做破坏性修改 | ready_to_commit 或 blocked |
| blocked | 存在一个或多个阻塞原因 | reason集合、受阻本地对象ID（仅本地DB）、attempt/error class | 任一相关本地状态变化后重新preflight |
| ready_to_commit | 所有身份、代次、映射、Chain、选择与本地对象检查均通过 | 精确目标身份与本次检查结果 | 单个Room事务提交 |
| terminal_outbox_pending | 删除结果与H3 outbox同一Room事务成功提交 | outcome、canonicalization version、canonical payload/bytes、result_hash、ACK状态 | 发送ACK |
| ack_in_flight | 已发送outbox中固定的event_id/result_hash | 原始outbox不变、发送尝试元数据 | ack_confirmed或保持pending重放 |
| ack_confirmed | 服务端明确确认该event ACK | confirmed时间/响应分类；保留可审计回执 | 终态 |
| superseded | preflight发现同一精确资源更高generation已upsert/恢复 | superseded outcome及固定outbox | 发送ACK并等待确认 |

状态机必须单调且幂等。blocked原因采用集合而不是单个枚举，至少支持 blocked_by_chain_reference、blocked_by_selected_proxy、blocked_by_unmapped_local_nodes、mapping_inconsistent、chain_scan_failed、selected_state_unavailable、not_yet_delete_after、transaction_failed。一个事件可同时存在多个原因；解除其中一个原因不能清除其他仍成立的原因。

### 13.2 Node 与 Group preflight 差异

**Node tombstone：**
1. 按 device_id + admin_user_id + remote_group_id + remote_node_id 精确读取 node map。
2. 确认 map 指向的 localProxyId 对应的 ProxyEntity仍存在且身份关系一致。
3. 扫描所有 ChainBean BLOB，任何解码失败/扫描不完整均阻断。
4. 读取当前 selectedProxy；只要仍指向目标 ProxyEntity就阻断，不自动清空或替换。
5. 在选择状态协调保护下重新验证上述条件；只有全部通过才可删除精确 ProxyEntity/map并固定H3 outbox。
6. 精确map不存在时首次处理必须blocked_by_mapping_conflict；不按名称、URI或节点内容寻找替代对象，也不新生成already_absent成功结果。

**Group tombstone：**
1. 按 device_id + admin_user_id + remote_group_id 精确读取 group map与ProxyGroup。
2. 枚举该localGroupId下全部ProxyEntity及其node map，检查每个节点的映射是否精确且完整。
3. 扫描全部ChainBean BLOB，并检查selectedProxy。
4. 只要任一节点被Chain引用/当前选中、存在未映射本地节点、存在孤儿/错配map、组或父映射不一致，整组进入blocked；不删除任何ProxyEntity、node map、group map或ProxyGroup。
5. 只有整组全部节点均由本事件精确映射、没有Chain引用、没有selectedProxy引用、映射闭合且没有本地/历史对象时，才允许一次性删除整组远端资源并写H3 outbox。
6. 不允许先删安全节点再留下被阻塞节点；不调用GroupManager.deleteGroup()/clearGroup()。

### 13.3 Room DAO / Repository候选边界

下列为接口职责草案，不是现有源码事实，也不是已批准migration：

- Pending event DAO：按device/admin/event复合键读取事件；按状态/next_attempt查询待处理事件；以CAS条件更新状态和reason集合。
- Group map DAO：按device/admin/remoteGroup精确读取；读取时校验localGroupId唯一性。
- Node map DAO：按device/admin/remoteGroup/remoteNode精确读取；按remoteGroup列出完整node map集合；校验localProxyId唯一性。
- Proxy DAO：按localGroupId枚举全部ProxyEntity；按精确localProxyId读取/删除；禁止按name/server/URI删除。
- Chain repository：枚举所有持久化ChainBean记录并解码BLOB，返回完整引用ID集合及scan_complete标记；任何单条解码失败都返回不完整，不得返回“无引用”。
- Selection repository：读取selectedProxy及selectedProxyManuallyChosen；选择读取失败时返回不可判定，不能默认为未选中。
- H3 outbox DAO：按device/admin/event唯一键插入或读取固定canonical payload/bytes、canonicalization_version、result_hash、pending/confirmed状态；已存在outbox只允许逐字节相同幂等重放，不同bytes/hash视为冲突并停止。
- Cleanup repository：只暴露node/group专用事务方法；不向调用方暴露通用“删除某组全部节点”入口。

Room DAO方法应只表达精确查询/写入。跨DAO的preflight和删除由repository在同一个database.withTransaction中组织；不得把多个DAO调用拆成事务外的“先查再删”。

### 13.4 单事务执行顺序

1. 取得同一device/admin/event的持久化互斥权或CAS lease，避免多个Worker并发处理同一事件。
2. 在统一SelectionCoordinator保护下读取当前selectedProxy状态；所有会修改selectedProxy的入口必须经过同一协调器。无法证明所有写入点都遵循协调器时，保持blocked_by_selected_proxy/selected_state_unavailable，不删除。
3. 进入Room transaction，重新读取pending event并确认未ACK、generation未被更新、delete_after已到。
4. 精确读取group/node map、ProxyGroup、ProxyEntity集合；核验所有映射唯一性、外键父子关系和所有权闭包。
5. 在同一Room transaction内枚举并解码所有ChainBean；任何异常即写入blocked reason并结束事务，不执行删除。
6. 再确认选择状态仍与本次preflight一致；选择协调器必须在整个Room事务提交前保持锁定。
7. Node事件只删除精确映射的单个ProxyEntity及其node map；Group事件只有全部preflight通过才批量精确删除所有ProxyEntity、node maps、group map和ProxyGroup。
8. 生成终态H3 canonical payload/bytes/hash；插入或更新outbox必须与第7步在同一Room transaction。outbox唯一键冲突时，只有已存bytes/hash完全相同才允许幂等继续；不同则整个事务回滚。
9. Room transaction commit后释放协调器/lease；此时才允许发送ACK。任何步骤异常均回滚所有本事务删除和outbox写入。
10. 网络发送不放在Room transaction内部；成功响应后另开Room transaction将outbox标记confirmed。响应丢失/超时不改变outbox内容，后续重放同一event_id/result_hash。

### 13.5 DataStore与Room竞态边界

DataStore.selectedProxy不属于Room事务。不得在文档或实现中声称一次Room transaction原子覆盖DataStore。安全实现必须满足：
- 所有selectedProxy和selectedProxyManuallyChosen写入口统一通过SelectionCoordinator；
- Cleanup从读取选择状态到Room事务commit全程持有同一协调保护；
- 用户手动选择目标节点时，preflight返回blocked_by_selected_proxy；不自动清空/替换；
- 如果存在绕过协调器的旧写入点、跨进程写入或协调器无法覆盖所有路径，当前版本不具备安全删除条件，H3保持BLOCKED；
- 选择状态不可读/异常时按阻塞处理，不按null/false推断。

### 13.6 Pending与Outbox持久化字段需求

候选字段按职责分组，必须先对照Room schema v10已有实体逐字段映射，不能直接假设全部缺失或直接新增迁移：

- 事件身份：device_id、admin_user_id、event_id、generation、resource_type、group_id、node_id、delete_after。
- 工作状态：cleanup_state、pending_reasons、attempt_count、next_attempt_at、last_attempt_at、last_error_class。
- preflight摘要：目标localGroupId/localProxyId、mapping fingerprint或精确map引用、preflight版本/时间；不得存订阅token或敏感URI副本。
- outbox：canonicalization_version、canonical_payload或canonical_bytes、result_hash、outbox_state、ack_attempt_count、last_ack_attempt_at、ack_confirmed_at。
- 唯一性：pending事件以device/admin/event唯一；outbox以device/admin/event唯一。状态更新使用期望旧状态/版本号CAS，避免并发覆盖。

若Room v10当前只保存result_hash而未保存canonical bytes，实施前必须决定采用持久化canonical bytes，或证明可由不可变事件字段按固定旧canonicalizer逐字节重建；不得在重试时使用新版本canonicalizer覆盖旧结果。任何字段差异先列migration impact、用户数据保留和回滚方案，未获批准不执行migration。

### 13.7 Retry与WorkManager恢复规则

- Room pending表/实体是事实来源；WorkManager只负责唤醒和执行，不是唯一队列。
- 唤醒来源：delete_after到期、Chain配置保存成功、用户切换selectedProxy成功、完整目录同步完成、APP启动恢复、显式用户重试、周期性带退避扫描。
- 所有触发均按device/admin/event去重；同事件已在运行时不并发执行。
- 进程在Room事务commit前死亡：事务回滚，pending保持，可重新preflight。
- 进程在commit后、发送ACK前死亡：outbox仍pending，启动恢复后发送原outbox。
- 进程在ACK发送后、收到响应前死亡：重放同一event_id/result_hash。
- 收到ACK成功后、写confirmed前死亡：再次重放同一ACK，服务端必须按既有幂等契约返回稳定确认；APP不生成新hash。
- 退避参数、最大尝试和用户提示策略需在实现前确定；不能因超过尝试次数自动丢弃pending或ACK。

### 13.8 第744批对抗性验收矩阵（待实现、待运行）

| ID | 输入/故障注入 | 必须观察到的结果 |
|---|---|---|
| H3-AT-01 | node tombstone且Chain引用存在 | ProxyEntity/map/Chain不变；blocked_by_chain_reference；无H3/ACK |
| H3-AT-02 | 移除Chain引用后重试 | 重新preflight后精确删除；H3/outbox同事务提交 |
| H3-AT-03 | node仍为selectedProxy | 节点/map不变；blocked_by_selected_proxy；不清空/替换选择 |
| H3-AT-04 | selectedProxy在preflight期间并发变化 | SelectionCoordinator阻止竞态；无法协调则fail closed |
| H3-AT-05 | group内一个节点被Chain引用 | 整组无任何部分删除；所有节点/map/group保持 |
| H3-AT-06 | group内存在无node map的本地节点 | 整组保留；不得按名称/URI认领或删除 |
| H3-AT-07 | group内map缺失父项/重复localProxyId/错配 | mapping_inconsistent；整组不变、不ACK |
| H3-AT-08 | 任一ChainBean BLOB损坏或解码异常 | chain_scan_failed；整组/节点目标均不删除 |
| H3-AT-09 | delete_after前执行worker | waiting_delete_after；无删除/H3/ACK |
| H3-AT-10 | Room删除中途或outbox insert故障 | 整个事务回滚；无部分删除、无outbox、无ACK |
| H3-AT-11 | 两个Worker同时处理同一event | 唯一lease/CAS使一个执行；无双删/冲突outbox |
| H3-AT-12 | 进程在事务commit前崩溃 | 回滚后重启可再次preflight |
| H3-AT-13 | 进程在commit后、ACK前崩溃 | outbox保留pending；重启发送原内容 |
| H3-AT-14 | ACK请求已到服务端但响应丢失 | APP重放相同event_id/result_hash，不重算 |
| H3-AT-15 | 服务端成功响应后APP写confirmed前崩溃 | 重启重放相同ACK；随后confirmed |
| H3-AT-16 | outbox相同唯一键但hash/bytes不同 | 冲突失败并停止，不覆盖旧outbox |
| H3-AT-17 | canonicalizer升级后重放旧outbox | 使用原canonicalization_version和原bytes/hash |
| H3-AT-18 | 同ID资源出现更高generation upsert | 旧墓碑不删除新资源，终态仅可superseded |
| H3-AT-19 | 两管理员/两设备使用相同remote IDs | scope隔离，不跨设备/管理员读取或删除 |
| H3-AT-20 | map不存在但出现同名ProxyEntity | 不按名称匹配；只按精确map判定，不删除同名对象 |
| H3-AT-21 | selectedProxy读取失败/协调器缺失 | selected_state_unavailable；不删除、不ACK |
| H3-AT-22 | 多个阻塞原因同时存在 | pending_reasons完整保存；解除一个后仍保留其他原因 |
| H3-AT-23 | 重复Chain变更/启动/WorkManager触发 | 同事件幂等，不重复创建不同outbox |
| H3-AT-24 | ACK批量中一项失败/部分响应 | 未确认项保持pending并按协议重放；不误标全部confirmed |

测试层次：纯Kotlin状态机单测；Room instrumentation验证真实DAO/事务回滚/唯一约束；WorkManager测试验证重启与重复调度；Mock API测试验证ACK丢包重放。任何Python/SQLite模型只能作为补充，不能替代Room instrumentation或真实APP↔Worker互操作。

### 13.9 第744批结论与阻塞

- 已形成与第743批整组fail-closed规则一致的状态机、DAO职责、Room事务顺序、DataStore竞态门禁、持久化字段需求、重试时序和24项对抗测试矩阵。
- 本节是设计候选，不是Room v10源码字段逐项验证，也不是实现/测试证据。
- 当前尚未证明所有selectedProxy写入均可纳入统一SelectionCoordinator；尚未证明ChainBean全量扫描DAO/解码路径和Room transaction覆盖范围；尚未证明canonical bytes是否已在Room v10持久化。
- 在上述源码核验完成前，H3业务实现继续BLOCKED；不创建migration、不修改APP/Worker业务代码。
- P2整体仍 BLOCKED / NOT FROZEN。


## 14. 第745批实际P1源码核验｜H3依赖路径与Room v10缺口

审计报告：docs/audits/StarJump_APP_DEV-A2第745批P1源码H3依赖路径与Room字段缺口审计_2026-11-30.md。本节为源码静态核验结论，不是实现或测试通过声明。

### 14.1 Chain引用扫描门禁

- ChainBean.proxies实际存于ProxyEntity.chainBean Kryo BLOB，不存在独立Chain表；可枚举入口为ProxyEntity.Dao.getAll()。
- 当前KryoConverters.deserialize()捕获KryoException后只记录日志，继续initializeDefaultValues()并返回对象；ChainBean默认初始化会将null proxies设为空列表。损坏BLOB因此可能被误当作空引用集合。
- H3不得直接使用当前TypeConverter结果证明scan_complete。实施前必须新增raw BLOB projection与严格decoder；任何异常、非法长度/版本、截断或尾随数据均标记scan incomplete并阻断删除。

### 14.2 选择状态门禁

P1全量源码中selectedProxy写入/清空散落于SwitchActivity、ConfigurationFragment、MainActivity、QuickToggleShortcut、AutoNodeStartup、GroupManager、ProfileManager等路径；SelectionCoordinator全仓搜索为0处。ConfigurationFragment的局部profileAccess锁不覆盖其余路径。故当前无法证明DataStore选择状态与Room cleanup之间存在统一竞态保护；H3保持blocked，不得删除可能被选中的节点。

### 14.3 Room v10字段缺口

- pending tombstone已有身份、generation、scope、deleteAfter、status、cleanupOutcomeJson、resultHash、canonicalizationVersion、updatedAt；没有明确pendingReasons集合、attempt/nextAttempt/lastError等持久化工作字段。
- ACK outbox已有resultHash、canonicalizationVersion、cleanupOutcomeJson、attempts、lastAttemptAt、status；没有canonical bytes专用字段。cleanupOutcomeJson是否能保证逐字节保存canonical bytes尚无实现证据。
- pending与outbox主键均为(deviceId,eventId)，adminUserId未进入PK；必须确认Worker event_id在同一device范围全局唯一，否则PK与device/admin/event协议scope不一致。
- schema当前为Room v10；任何字段/主键调整需先形成schema 11迁移影响和回滚方案，不在本批实施。

### 14.4 WorkManager/API调用链

当前发现的WorkManager业务任务是订阅自动更新；未发现H3 cleanup worker、ACK replay worker或启动恢复调用链。StarJumpApi.kt无Groups V2 GET/ACK API方法。Room实体/DAO存在不代表H3功能已接线。

### 14.5 本批结论

H3继续 BLOCKED / NOT FROZEN。三项硬阻塞：严格Chain BLOB扫描缺失、全局SelectionCoordinator缺失、pending/outbox持久化凭证字段不足/事件主键作用域待确认。先解决这三项再进入H3实现；不得用通用GroupManager/ProfileManager删除路径替代专用事务。


## 15. 第746批补充｜ACK异hash冲突、Chain严格扫描与选择协调

审计报告：docs/audits/StarJump_APP_DEV-A2第746批ACK哈希冲突Chain严格扫描SelectionCoordinator与Room11方案_2026-11-30.md。本节为候选设计，不代表实现或测试通过。

### 15.1 Worker ACK幂等冲突

第746批直接读取候选Worker.js与APP-GROUP-SYNC-002.sql确认：
- ACK仍使用`INSERT OR IGNORE`，未比较已存admin_user_id、generation、result_hash；
- Worker没有`ACK_RESULT_HASH_CONFLICT`专用错误映射；
- 候选DDL没有ACK hash冲突trigger；
- 同device/event异hash重放可能保留首次记录但仍返回成功。

候选修复保持(device_id,event_id)主键和append-only；新增独立APP-GROUP-SYNC-003候选增量migration的BEFORE INSERT guard。同device/event已存在行的admin/generation/hash全部相同则幂等忽略；任一不同则ABORT，Worker映射409 `ACK_RESULT_HASH_CONFLICT`。冲突guard必须在数据库事务内，不依赖batch前SELECT。旧ack_count请求条目数语义保持不变。必须先SQLite验证trigger与OR IGNORE执行顺序，再按Batch77准入进行隔离D1验证；本批未写DDL或Worker代码。

### 15.2 Chain严格扫描

H3必须使用raw BLOB projection绕开KryoConverters吞错路径。所有Chain行必须在同一Room read transaction中成功严格解码；坏版本、非法长度、截断、尾随数据、缺失引用目标或读取失败一律scan_failed，不得以空列表继续删除。完整设计与instrumentation清单见报告。

### 15.3 SelectionCoordinator

SelectionCoordinator统一接管所有selectedProxy/manual flag写入口；持锁范围必须覆盖读取选择快照、H3 preflight直至Room commit。DataStore与Room并非同一事务，进程内Mutex只有在证明全APP单进程且无旁路写入时才足够；多进程或无法证明时必须采用跨进程协调或把选择状态纳入Room事务，不能降级为短锁。

### 15.4 Room v11候选字段

pending候选：pendingReasonsJson、attemptCount、lastAttemptAt、nextAttemptAt、lastErrorClass、rowVersion。
outbox候选：canonicalBytes、ackConfirmedAt、lastErrorClass、rowVersion。
旧outbox缺少原始canonicalBytes时禁止从cleanupOutcomeJson猜测重建并重发；必须阻断并进入版本化恢复流程。先做schema10字段映射与schema diff，未证明必要前不做migration。


## 16. 第747批实证补充｜APP多进程与Chain原始格式

第747批报告：docs/audits/StarJump_APP_DEV-A2第747批多进程选择竞态Chain严格解码与Room10字段实证审计_2026-11-30.md。

### 16.1 多进程选择保护

DEV-A2 Manifest已确认QuickToggleShortcut、QuickEnable/DisableShortcut、ProxyService、VpnService、TileService、BootReceiver和Room MultiInstanceInvalidationService使用`:bg`进程；QuickToggleShortcut在该进程直接写selectedProxy/manual flag。DataStore选择值位于PublicDatabase，H3实体位于独立SagerDatabase。Room多实例失效通知不是互斥锁；进程内Mutex不能保护跨进程写入。

因此H3必须采用跨进程共享锁覆盖选择快照、preflight和Room commit，或把选择状态迁入SagerDatabase并处理备份/升级兼容。所有选择写入者必须共同遵守协调器；否则fail closed。

### 16.2 Chain原始格式

schema10确认`proxy_entities.chainBean`为BLOB，Chain类型为8。ChainBean版本1格式包含version、length、Long ID列表；随后AbstractBean footer包含extraVersion、name、customOutboundJson、customConfigJson。旧版本分支存在，但负length、未知未来version、footer版本和尾随数据没有严格校验；KryoConverters吞掉KryoException并默认初始化。

H3扫描必须用raw projection绕过TypeConverter，严格验证完整ChainBean和footer，所有Chain行在同一Room read transaction完整解码；任何异常都不能产生scan_complete=true。

### 16.3 Room v10实证字段

pending/outbox实体与DAO的精确字段、缺失字段和非CAS更新方法见第747批报告。schema11仍是候选，不执行migration。


## 17. 第748批补充｜跨进程SelectionCoordinator与Room v11候选字段

第748批报告：docs/audits/StarJump_APP_DEV-A2第748批跨进程SelectionCoordinator推荐方案与Room11最小迁移草案_2026-11-30.md。

- 推荐跨进程FileLock + 每进程Mutex；所有selection写入口通过Coordinator，双键在PublicDatabase事务中原子写入；H3持锁覆盖选择快照、同一Room事务中的Chain scan/preflight/delete/outbox commit。
- 不采用进程内Mutex作为唯一门禁；Manifest已确认: bg多进程。
- H3 scan/preflight/delete/outbox不得跨Room事务拆分。
- Room v11候选pending字段：pendingReasonsJson、attemptCount、lastAttemptAt、nextAttemptAt、lastErrorClass、rowVersion；outbox字段：canonicalBytes(nullable for legacy rows)、nextAttemptAt、ackConfirmedAt、lastErrorClass、rowVersion。outbox已有attempts/lastAttemptAt，不重复添加。
- 历史outbox缺canonicalBytes时标记blocked_legacy_payload，不得从JSON猜测重建。
- 本节仅设计；未实现FileLock/Coordinator或Room migration，H3仍BLOCKED / NOT FROZEN。


## 18. 第749批补充｜Coordinator调用点与锁顺序契约

第749批报告：docs/audits/StarJump_APP_DEV-A2第749批SelectionCoordinator调用点迁移契约锁顺序与Room11字段差异_2026-11-30.md。

- SelectionCoordinator API须保留各调用点原有manual flag语义；MainActivity selector callback保持manual flag，AutoNodeStartup fallback使用expected ID CAS，: bg QuickToggleShortcut使用同一跨进程FileLock。
- 全局锁顺序：本地Mutex → 跨进程FileLock → PublicDatabase事务 → SagerDatabase事务；禁止反向获取。
- H3在FileLock内读取selection快照，并在单个Room事务中完成Chain raw scan、preflight、删除、outbox与pending CAS。
- Room v11候选字段、历史outbox缺canonicalBytes阻断策略和测试矩阵详见报告。
- 本批只设计，不创建Coordinator代码、Room migration或测试；H3继续BLOCKED / NOT FROZEN。


## 19. 第750批双端冻结证据复核

第750批报告：docs/audits/StarJump_APP_DEV-A2第750批H1H2H3双端冻结证据与P1实现缺口审计_2026-11-30.md。

- P1 StarJumpApi仅redeem/resolve/links/version，无Groups V2 GET/ACK调用；StarJumpCatalogV2仅为严格parser，没有JCS/canonical bytes/SHA生成。
- parser整数仅限制Long范围，未限制JavaScript safe integer；2^53+1边界需补拒绝测试。
- Room v10 hash字段是预留，没有H1/H2/H3生成/持久化/重放业务调用链。
- Worker GET V2不生成snapshot_hash；ACK只验证64位hex，不重新计算内容hash；H2同代异hash可覆盖，H3异hash仍可能被INSERT OR IGNORE静默接受。
- 13个pending向量逐文件read-back均保持pending_cross_implementation、canonicalization_version=null、无expected bytes/SHA。
- H1/H2/H3全部继续BLOCKED / NOT FROZEN；不得生成猜测golden hash或启用异hash冲突语义。


## 20. 第751批字段白名单与内部一致性问题

第751批报告：docs/audits/StarJump_APP_DEV-A2第751批H1H2H3字段白名单评审与协议内部一致性审计_2026-11-30.md。

- H1字段白名单逐项评审见报告；建议groups/nodes/card_ids/entitlement_ids按稳定身份键排序，展示顺序独立；safe integer必须与Worker JS一致。
- **H2内部矛盾：**协议正文称H2复用H1 snapshot_hash、不生成第二个SHA；但hash-vector schema把H2列为hash_kind且verified必须填写expected_sha256。第751批建议默认H2作为receipt behavior vectors，不单独生成H2 digest；需先确认后调整schema/目录。
- **H3 already_absent风险：**首次处理事件若精确remote mapping缺失，不能仅凭缺失认定成功；按既有精确映射所有权规则建议blocked_by_mapping_conflict，不ACK。已有terminal outbox则原样重放。
- H1/H2/H3仍BLOCKED / NOT FROZEN；本批不修改13个pending JSON，不生成golden bytes/SHA。


### 第752批协议决策落实

- 用户授权按推荐方案继续：H2仅为(device_id, admin_user_id, generation, H1 snapshot_hash)应用回执，不独立生成H2 SHA，也不定义独立H2 hash canonical bytes。
- H2向量从hash-vector目录拆出，改用receipt behavior schema；验证首次接受、同值幂等、设备隔离、同代异H1冲突。H2-01..04均保持pending，等待APP与Worker真实实现测试。
- H3首次处理缺少精确remote mapping时统一blocked_by_mapping_conflict；不把already_absent作为可新生成的成功outcome。已有terminal outbox只原样重放，不重新推断/计算。
- H3-02/H3-05原already_absent hash候选已退役，语义转入rejection-cases；H3哈希向量不再包含这两项。
- 以上是协议候选规则落实，不表示APP/Worker实现或双端测试已通过；P2继续BLOCKED / NOT FROZEN。


### 第752批决策落实补充

- H2是应用回执状态，不是hash类型。H2逻辑身份仅为device_id + admin_user_id + generation + H1 snapshot_hash；不生成H2独立canonical bytes或SHA。H2行为fixture迁入receipt-vectors。
- H3首次缺少精确remote map必须blocked_by_mapping_conflict；already_absent从新生成成功outcome中移除。已有terminal outbox仅可原样重放。


## 17. 第753批Schema与双端源码兼容负面核验（2026-11-30）

- 11项active fixtures通过轻量schema关键规则检查；这不是官方JSON Schema Draft 2020-12完整验证。
- hash schema的input未定义H1/H3严格分支字段结构；receipt schema的input/expected_behavior/prior_receipt未关闭额外字段。schema通过不能替代字段白名单验证。
- H2缺少generation regression、Room rollback/no receipt/no ACK、restart replay fixtures；H2-04冲突行为依赖能力协商，但fixture未声明能力模式。
- APP P1 parser仅检查Long范围；BigDecimal.toBigIntegerExact会接受1.0与1e2，且未限制JS safe integer。必须在parser层按原始数字词法拒绝decimal/exponent并限制±(2^53−1)。
- APP P1无Groups V2/ACK API调用、canonicalizer、H1/H2/H3业务链；Room v10无canonical bytes专用持久化字段。
- ChainBean在Kryo BLOB中；现有converter吞掉KryoException，缺raw BLOB strict scanner。Manifest有: bg多进程，selectedProxy写入分散且无SelectionCoordinator。
- Worker49 applied_generations同代异snapshot_hash可覆盖；H3使用INSERT OR IGNORE且没有逐事件receipt。SQLite测试文件自行创建的hash guard trigger不在候选APP-GROUP-SYNC-002.sql中，不能作为候选DDL保护证据。
- H1/H2/H3继续BLOCKED / NOT FROZEN；H3清理实现继续禁止，直到schema/兼容、strict Chain scan、跨进程选择协调、Room原始canonical bytes和Worker冲突保护全部有证据。


## 18. 第754批严格向量Schema与H2行为覆盖补充（2026-11-30）

### 18.1 H1/H3 hash vector schema

- `input` 必须匹配H1或H3的封闭结构；H1输入仅允许admin_user_id、generation、groups；H3输入仅允许device_id、admin_user_id、event_id、generation、resource_type、group_id、node_id、outcome。
- H1 group/node对象及证据对象均关闭额外字段；必需字段、ID格式、集合唯一性、类型与JS safe integer上限由schema表达。
- H3 group tombstone的node_id必须为null；node tombstone的node_id必须为有效ID。
- schema仍只约束fixture结构；H1中group.admin_user_id与顶层admin_user_id相等、集合排序、UTF-8/JCS与原始JSON数字词法等语义，仍须由实现测试单独证明，不能仅凭JSON Schema宣称。

### 18.2 H2 receipt behavior schema与新增向量

- input/prior_receipt/expected_behavior/evidence均关闭额外字段。
- H2-05：已有generation较高时拒绝低代回执，保留旧generation与H1 hash。
- H2-06：Room事务失败/回滚时不持久化H2 receipt且不发送ACK。
- H2-07：事务已提交但响应丢失、进程重启后，从持久化回执重放相同generation/H1 hash，不重新生成或覆盖。
- 三项均为pending行为输入；没有APP与Worker真实实现和双端测试证据前不得改为verified。

### 18.3 第754批验证边界

- H1/H3 7项与H2 7项，共14项active fixtures通过本批自编关键schema规则校验；5项负面变异测试（H1未知字段、H3 group/node_id错配、H2 prior_receipt未知字段、H2 rollback错误ACK、H2错误ID前缀）均被拒绝。
- 这不是官方JSON Schema Draft 2020-12完整validator结果；schema尚未通过官方validator检查。
- 不代表APP/Worker实现、JCS/SHA互操作、Room事务、ACK网络行为或生产数据库验证通过。


## 19. 第769批H1字段Schema与Worker/APP响应一致性修订（2026-11-30）

- Worker49当前APP Groups V2响应确实输出四种group mode：public、assigned、card、free；free组由Worker显式设置 locked=true、free=true，card_ids/entitlement_ids可为空。APP parser也接受四种mode并强制 locked=true 且 free == (mode == "free")。
- H1 hash-vector schema此前mode enum遗漏free，且没有表达locked/free语义；第769批已补齐free并增加交叉约束。
- H1 node port schema现限制1..65535/null，与APP parser一致；node.name改为string/null；node.uri改为必需非空无空白字符串；admin/group/event/device ID格式收紧。
- H1-01..04更新为Worker49当前支持的VLESS URI/fragment形式，保持URI原文、Unicode与集合排序测试意图；新增H1-05 FREE组向量。所有向量仍pending，不填写expected canonical bytes或SHA。
- APP/Worker字段来源：Worker groupNodeList选择source_name/id/name/protocol/server/port/uri/tier；Worker group组装字段id/admin_user_id/name/mode/locked/free/card_ids/entitlement_ids/nodes；APP StarJumpCatalogV2 parser强制mode/free/locked、ID、port与URI类型。
- Worker当前groupNodeList节点数组按name/id输出，group集合按业务SQL/Map插入顺序输出；H1必须独立按group/node ID排序，不能直接hash HTTP数组顺序。
- Worker stableJson仅在订阅同步stage payload路径出现，未在appCatalogV2Response/H1计算路径调用；当前Worker/APP均无H1 canonicalizer或SHA业务调用链。它不是已实现的H1/JCS证据。
- 本批只修订协议schema/fixtures/validator，不修改Worker业务路由、APP业务代码、Room/DDL或H1/H2/H3实现；H1/H2/H3继续BLOCKED / NOT FROZEN。


### 19.1 第769批官方Schema与语义检查结果

- Actions Run #15（46449965754）SUCCESS：Draft 2020-12 meta-schema 2/2；8项H1/H3 + 7项H2 fixtures共15/15；schema负向变异11/11；H1跨字段/语义负向检查4/4。
- H1-01..05与H3/H2 fixtures仍全部pending_cross_implementation；不代表canonicalizer、JCS、SHA、H2 receipt、H3 cleanup或ACK实现通过。


## 第771批补充｜H1 Canonicalization v1实施契约候选（2026-11-30）

实施契约候选与双端测试入口设计见：

`docs/protocols/app-groups-v2/H1-CANONICALIZATION-V1-IMPLEMENTATION-CONTRACT-CANDIDATE.md`

该文件仅细化候选root envelope、字段白名单、数组排序、JCS/Unicode/数字规则、APP/Worker映射与双端fixture测试入口；**不代表H1冻结或已有canonicalizer实现**。H1-01..05继续pending，未填写canonical bytes/SHA。


### 第772批向量扩展

H1-06/H1-07已作为真正的排列不变性成对fixture加入`hash-vectors/pending/`：两份输入业务数据相同，仅groups、nodes、card_ids、entitlement_ids数组顺序反转。两者已由APP与Worker独立canonicalizer逐字节输出相同（1860 hex chars / 930 bytes），expected bytes与SHA已填写并标记verified。

### 第773批H1-01..05双端Golden验证

- H1-01..05均已由APP与Worker独立实现输出canonical bytes，逐字节完全一致后再核对SHA-256；五项均标记`verified`并记录两端commit/source/test证据。
- H1-01基础public目录：457 bytes，SHA `9b84b179f52e3f9f9935a64a3a798406787d5f8ba855cd82a3863c939736216f`。
- H1-02无序数组与Trojan节点：616 bytes，SHA `048ac3abaac20ac72dc4445ec3262c3b27fe633c3b0b5ed1b693af0ef85b49ba`。
- H1-03 NFD/emoji/percent-encoded URI：488 bytes，SHA `560bb5d3116e9e461d3b257a000fd3e9a6957b3e5cacdd959b50723d5fe39eef`。
- H1-04仅generation变化：457 bytes，SHA `e2128df7b42daf1b43daf00cd916de17f0d48cc8ceea46e623a3b3ba334c869a`。
- H1-05唯一FREE组：464 bytes，SHA `8d3d429a4ce1157a2f343a9a8d37a6d242bc20baa2869af9c4f45729d820130f`。
- APP Run #136 `46469036930` SUCCESS；Worker Auth49 Run #75 `46469026607` SUCCESS；主分支官方Draft 2020-12 schema/fixture Run #57 `46470051344` SUCCESS。
- APP纯函数JUnit与Release Kotlin compile-only通过；Worker H1 suite 14/14、auth adapter 15/15、handler integration 173/173、SQLite本地ACK兼容6/6通过。
- H1-01..07向量全部verified，但H1仍NOT FROZEN：APP/Worker业务调用链尚未接入canonicalizer，完整snapshot -> Planner -> Room原子事务 -> H2 receipt/outbox -> ACK尚未建立；不因此启动H2或H3 cleanup。
