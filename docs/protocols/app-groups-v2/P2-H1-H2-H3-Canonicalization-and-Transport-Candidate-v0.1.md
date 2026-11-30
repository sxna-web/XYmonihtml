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

Canonical receipt payload：
- domain：`starjump.app.groups.h2`
- version：候选版本 1
- device_id
- admin_user_id
- generation
- snapshot_hash（必须是该管理员 H1 的 64 位小写 SHA-256）

H2 canonical bytes 使用与 H1 相同的 JCS/UTF-8/整数/字符串规则；H2 不再对 receipt 计算第二个 hash。现有 ACK JSON 的 `snapshot_hash` 字段继续承载 H1 值，避免把 H2 receipt digest 错装进旧字段。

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
- `already_absent`：精确目标映射在本次处理前已不存在，按幂等 no-op 完成。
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

固定输入放在 `docs/protocols/app-groups-v2/hash-vectors/pending/`：
- H1：单管理员完整目录、集合输入顺序反转、Unicode/null/URI边界、generation变化；
- H2：同一设备/管理员/代次回执重放、同代异hash、跨设备隔离；
- H3：group/node精确清理、already_absent、superseded、进程重启后同hash重放。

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
| node tombstone | 精确 node map不存在 | 不删除任何 ProxyEntity；仅在确认没有映射不一致后可候选 already_absent | 可候选 already_absent |
| group/node tombstone | 同一资源已有更高 generation upsert | 不执行旧删除；保留新资源 | 可候选 superseded_by_newer_generation |

### 10.3 必须保持的限制

1. `starJumpBuiltIn=true` 的历史内置组不得被远端墓碑清理；不能把旧组自动认领为 remote group。
2. 只有精确 remote map 能证明某个本地 ProxyEntity 由该远端资源拥有；无映射节点一律保留。
3. 不得调用 `GroupManager.deleteGroup()` 或 `clearGroup()` 处理远端墓碑后再假设它会区分手动节点；前者会删组内全部节点，且两者会对 reserved group 直接 return。
4. 删除 ProxyEntity 前必须检查 `ChainBean.proxies` 的引用；chain 配置是用户本地数据，不得为完成远端墓碑而静默改写。
5. 如果组内混有本地节点，是否将 `starJumpRemote` 清零并保留为普通本地组，属于需要明确写入产品规则的行为，不能由清理代码自行猜测。
6. H3 outcome 至少需要覆盖“远端清理完成”“已不存在”“被新代替”；若保留本地对象，必须定义可重放的明确 outcome，且不能把“远端映射删除”谎称成“本地节点完全删除”。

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
5. 精确 map 不存在时，不按名称/URI寻找替代节点；只有排除映射不一致后才可候选 already_absent。

### 12.3 group tombstone 处理

- group tombstone 采用**整组 fail-closed preflight**，不做部分删除：先检查该 remote group map、组内全部 ProxyEntity、全部精确 remote node map、ChainBean 引用和当前 selectedProxy。
- 只要任一远端节点被 Chain 引用/当前选中，或组内存在无 remote node map 的本地/手动/历史节点，或发现 map/实体关系不一致，整组暂缓；不删除任何组内节点、group、group map 或 node map。
- 待处理原因分别为 blocked_by_chain_reference、blocked_by_selected_proxy、blocked_by_unmapped_local_nodes、mapping_inconsistent。可同时记录多个原因；不能只保留一个而丢失其他阻塞证据。
- 用户移除 Chain 引用、切换当前节点，或通过未来明确的用户操作将本地节点移出远端组后，重新 preflight。**不自动 demote group、不自动移动本地节点、不自动改写 reserved 标记。**
- 只有整组全部节点均有精确远端映射、无 Chain 引用、无 selectedProxy 引用、映射完整一致时，才可在一个专用 Room transaction 中精确清理远端 ProxyEntity、group 与映射，并同时持久化 H3 result_hash/outbox。
- 不得调用会无差别删除组内节点的通用 GroupManager.deleteGroup() / clearGroup()。

### 12.4 ACK、重试与持久化约束

- blocked_* / mapping_inconsistent 是待处理状态，不属于 deleted、already_absent 或 superseded_by_newer_generation。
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
