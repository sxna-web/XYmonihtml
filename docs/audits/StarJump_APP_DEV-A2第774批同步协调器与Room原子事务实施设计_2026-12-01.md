# 第774批｜APP Groups V2 同步协调器与 Room 原子事务实施设计

- 日期：2026-12-01
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-774
- 状态：DESIGN_DRAFT / IMPLEMENTATION_NOT_STARTED / H1_NOT_FROZEN
- 仓库：sxna-web/XYmonihtml
- APP 基线：6.00.50 DEV
- APP 候选分支：feature/starjump-app-dev-a2-rebuild；第773批已验证 HEAD：49d72c94729a41dd8698e9e530c8a28923693d9c
- Worker 候选分支：feature/starjump-worker-dynamic-groups-ab；第773批已验证 HEAD：ed6be2e785c16fe8be21b375d8fbe851dd4227cc
- 说明：本批重新读取候选分支源码文件并复核既有 Actions job；GitHub 当前分支列表确认两个候选分支存在。分支搜索接口未提供 branch HEAD SHA，本报告不把第773批记录的 HEAD 冒充为本次独立取得的最新 HEAD。

## 1. 本批结论

本批按第773批接手卡完成同步协调器与事务边界的静态设计，不写 APP/Worker 业务代码、不新增 Room migration、不执行 D1/SQL、不部署、不合并候选分支。

本批确认：
1. APP 候选已有 Groups V2 POST snapshot、ACK POST 和 Links POST API，凭证放 JSON body；Worker49 候选已有对应 body transport 路由/处理器，使用 transport_version=1，并拒绝 body 与 URL query 混合凭证。旧 GET/query 兼容入口仍保留。
2. APP parser 与纯内存 Planner、H1 canonicalizer 已存在，但没有真实业务调用者；当前仍没有 API → Planner → H1 → Room 原子应用 → H2/outbox → ACK 的完整业务链。
3. H1-01..07 golden vectors 均有双端逐字节证据；H1 profile 仍 CANDIDATE / NOT FROZEN，不能把向量通过当作协议冻结或业务链通过。
4. 发现关键凭证闭包风险：APP StarJumpEntitlementStore.readAll() 只返回本地 status == active 的授权并静默丢弃解密失败项；Worker Groups V2 会核验设备名下全部 entitlement rows（包含过期/保留作撤销证明的行），要求请求 token 集合覆盖全部记录。若本地仅发送 active 子集或解密失败后继续发送部分 token，Worker 会返回 INCOMPLETE_ENTITLEMENT_SET。协调器必须新增“完整凭证快照”门禁，不能直接把 readAll() 当作完整凭证来源。
5. 当前 H2 applied-generation 回执缺少独立 durable ACK outbox。现有 starjump_ack_outbox 是按 tombstone event 设计，不能直接承担 H2 applied_generations 队列；必须先设计 additive 本地持久化结构或证明现有结构可无歧义承载，不能把网络 ACK 放在 Room commit 前。
6. H3 删除仍禁止推进：ProxyEntity 没有明确远端所有权列；ChainBean 原始 BLOB 引用扫描与跨进程 SelectionCoordinator ownership proof 尚未完成。不得因同步快照缺少某个节点就删除本地 ProxyEntity。

## 2. 本批核验的源码与 CI 证据

### APP 候选源码
- StarJumpApi.kt：Groups snapshot 使用 POST /api/app/groups/snapshot，body 含 transport_version、device_id、tokens、schema_version；ACK 使用 POST /api/app/groups/ack；Links 使用 POST /api/app/links。
- StarJumpCatalogV2.kt：严格解析 schema_version=2；applicable 要求 snapshot_complete、非 card_groups_error、所有 nodes_complete。
- StarJumpSnapshotApplyPlanner.kt：纯内存 plan；验证 device/admin scope、catalog 集合、节点 URI/metadata；现有远端映射缺失时保留，不生成删除。
- StarJumpH1Canonicalizer.kt：单管理员 H1 纯函数；明确要求调用前通过 completeness 与 Planner 门禁。
- StarJumpDynamicCatalogEntity.kt：Room v11 的 group/node ownership maps、admin sync state、pending tombstone、event ACK outbox 及 DAO primitives；当前没有完整应用协调器。
- SagerDatabase.kt：Room version 11；9→10 增加动态映射/同步表，10→11 增加 canonicalAckBytes BLOB。

### Worker 候选源码
- backend/worker/V2.5-DEV-B1-CORE-AUTH-49/Worker.js：存在 POST /api/app/groups/snapshot、POST /api/app/groups/ack、POST /api/app/links 路由；body transport 校验 transport_version=1，若 URL query 同时出现 device_id/token 则返回 CREDENTIAL_TRANSPORT_CONFLICT。
- Groups V2 从设备所有 entitlement rows 核验 token 覆盖；过期/已 purge entitlement 仍可能作为 24h cleanup 窗口内的撤销证明。
- Worker ACK body transport 与旧 query 模式并存；FREE grant 由服务端独立推导，不能把 Groups、ACK、Links 三种授权语义混成一个规则。
- Worker H1 canonicalizer 当前仍是独立模块/测试入口；Worker.js 未 import/call H1 canonicalizer。不得声称 Worker 业务 route 已重算 H1。

### 已复核 Actions job
- APP Run 46469036930 / Job 142025764769：SUCCESS；恢复基线、DEV-A2 overlay、Room schema、Kotlin unit tests、Release compile-only、source/patch 验证及 Artifact 上传步骤成功。
- Worker Run 46469026607 / Job 142025525108：SUCCESS；Worker syntax、H1 tests、adapter tests、handler integration、SQLite local compatibility steps 成功。
- 上述只证明候选 CI / 本地隔离测试；不证明 Room instrumentation、真机、真实 D1、workerd/生产 Worker、部署或 APP↔Worker 端到端。
- APP Artifact 15402767843 是 DEV-A2 候选源码 ZIP + patch + checksums，不是 APK。

## 3. 建议的唯一协调器职责与状态机

建议在 APP 中建立唯一入口（名称暂定 StarJumpCatalogSyncCoordinator），由单一 Repository/Coordinator 持有同步流程；Activity、启动恢复和后台调度只触发协调器，不各自直接调用 snapshot/ACK API。

状态机：
1. IDLE
2. ACQUIRE_SCOPE：读取稳定 deviceId 与 entitlement token vault 快照；检查凭证集合完整、解密无丢项、无重复/非法 token。
3. FETCH_SNAPSHOT：调用 Groups V2 body API；网络/HTTP 非 200 只记录脱敏错误，不修改 Room。
4. STRICT_PARSE：解析 schema_version=2；任何必需字段、ID、类型、整数词法或 scope 错误均拒绝。
5. COMPLETENESS_GATE：必须同时满足 snapshot_complete=true、card_groups_error!=true、所有 nodes_complete=true；并核对 metadata、catalog admin 集合与本地请求授权范围。
6. PLAN：对每个 admin catalog 单独建立 Planner 输入；使用本次 response 中同一 admin、同一 generation 的 catalog 生成 H1；不得接受外部传入的任意 hash。
7. COMPARE_GENERATION：按 device/admin 分别与已提交 H2 state 比较；generation 回退、同代异 hash 均 fail closed。
8. ROOM_ATOMIC_APPLY：完整目录的所有本地变更、remote ownership map、pending tombstone、applied generation receipt 与 H2 ACK pending 记录，在同一 SQLite/Room transaction 中提交。
9. POST_COMMIT_DISPATCH：仅当 Room transaction 正常返回且读取到已提交回执后，才允许发送 ACK。
10. ACK_PENDING/ACK_CONFIRMED：网络失败、超时或响应丢失时，从 durable outbox 重放；成功响应后按 device/admin/event 精确更新确认状态。
11. 任一前置门禁或 Room transaction 失败：回到可重试/失败状态，保留 last-known-good，不推进 generation、不发送 ACK。

Room 内的 H2 receipt 与快照数据必须在同一事务中写入；它们只有随该事务成功 commit 才成为已应用状态。这里的“commit 后 ACK”是指网络发送只能发生在事务成功返回之后，不应把 H2 row 放到事务外单独写入，否则会出现快照已提交但回执缺失或相反的崩溃窗口。

## 4. Scope 与凭证快照设计

### 4.1 device/admin scope
- deviceId 必须来自现有稳定设备身份存储，并满足协议 ID 格式；不能从服务器响应或 UI 输入反向决定。
- 当前请求 token 必须来自 Keystore 加密的 entitlement vault；不得写日志、数据库明文、异常文本或 URL。
- FREE grant 不要求 CARD token，由 Worker 根据 deviceId 独立推导。
- Groups V2 要求设备全部 entitlement token 覆盖；ACK 可使用历史/过期 token 证明既有 tombstone 权限；Links 仍保持 partial-token 语义。
- 不能把当前有效 VIP 管理员集合直接当作完整 catalog scope；Worker 响应可能包含 expired entitlement admin 与 FREE grant admin。应分别校验 active/expired/free metadata，并要求 catalog admin 集合与 Worker 声明范围一致。

### 4.2 凭证完整性阻塞
当前 StarJumpEntitlementStore.readAll()：
- 只选择本地 status == active；
- mapNotNull 静默丢弃无法解密的 token；
- 不构造“设备所有 entitlement rows”的完整快照证明。

而 Worker Groups V2 对设备所有 entitlement rows 逐条验证 token，漏掉任何一条都会拒绝完整目录快照。下一步实施前必须增加一个明确的完整凭证快照 API：
- 返回每条本地 entitlement 的 key/id/admin/status/expiry 与解密 token；
- 解密失败必须整体失败，不得静默过滤；
- 对过期但仍作为服务端撤销证明的 token 保留可用能力；
- 只将 token 在内存中用于本次 HTTPS body；完成后清理临时引用，不持久化明文副本；
- 服务器返回 INCOMPLETE_ENTITLEMENT_SET 时保留 LKG 并报告“本地凭证集合不完整/需要重新验证”，不能无限重试或删掉旧授权。

尚需确认：本地 entitlement 表的 status 更新策略、服务器 entitlement purge 期限与客户端安全删除时机，必须在实现前对照当前 Worker expiry/purge 代码及用户已确认数据保留规则，不可自行把过期 token 立即删除。

## 5. Snapshot、Planner 与 H1 绑定规则

- 一个 HTTP response 是本次同步唯一 snapshot envelope；不能将不同请求的 metadata、catalog、generation 或 tombstone 混合。
- 对每个 admin，catalog 必须恰好一份；group.admin_user_id 必须等于该 catalog admin。
- metadata.admin_user_ids、active/expired/free admin IDs、entitlements、expired_entitlements 与 catalog keys 必须做集合一致性/子集关系检查；不能只验证“都包含在本地 scope 中”。
- Planner 必须以同一 response、同一 scope、同一批现有 ownership maps 构建 immutable plan。
- H1 必须从 Planner 已接受的同一 admin catalog 生成；不包括 tombstones、server_time 或其他 admin；H1-01..07 golden fixture 逐项通过不等于 profile 已冻结。
- H1 profile 未经项目负责人冻结前，不得用 H1 推进新的 Room apply、H2 receipt 或 ACK。

## 6. Room 原子事务边界

### 6.1 应在一个事务内完成
- 新建/更新明确归属远端的 ProxyGroup（标记 starJumpRemote=true）；
- 更新该远端 group 对应的 StarJumpRemoteGroupMapEntity；
- 新建/更新对应的 ProxyEntity（仅通过既有 remote node map 定位；禁止按 name、URI、server、port 猜测匹配）；
- 更新对应的 StarJumpRemoteNodeMapEntity；
- 写入完整快照中的 tombstone event 为 pending（不执行清理）；
- 写入每个 admin 的 applied generation + H1 snapshotHash + canonicalizationVersion；
- 写入 H2 applied-generation ACK durable pending 记录；
- 必要的 snapshot identity / local mutation metadata。

建议通过 SagerDatabase.withTransaction { ... } 作为跨多个 DAO 的唯一事务入口；DAO 中现有独立 @Transaction H2 helper 不应被当成完整快照事务。实施时应把校验、显式 insert/update 和 CAS 写入放在同一事务内，避免 SQLite REPLACE 触发父行删除及 FK cascade。

### 6.2 必须保留
- 用户手动创建的 ProxyGroup、ProxyEntity；
- 非 StarJump 来源、普通订阅来源与其他管理员映射；
- 不在当前 snapshot 中出现但没有可执行/已批准 H3 tombstone 的既有 remote mappings；
- 本地历史记录与原始配置，不通过名字/URL 自动认领为远端对象。

### 6.3 映射约束和删除风险
- starjump_remote_group_map 主键为 device/admin/remoteGroup，且 localGroupId 有唯一索引；一个 local group 不能被多个 remote group mapping 复用。
- starjump_remote_node_map 主键为 device/admin/remoteGroup/remoteNode，且 localProxyId 有唯一索引；一个 local proxy 不能被多个 remote node mapping 复用。
- 两张 map 都有 FK cascade；删除父 group/map 可能级联删除映射行。
- ProxyGroup.starJumpRemote 是明确远端分组标志；starJumpBuiltIn 是历史内置标志，不能混用。
- ProxyEntity 没有对应的 StarJump remote ownership 字段。任何 ProxyEntity 删除都必须等待 H3 证明、ChainBean raw BLOB 引用扫描、跨进程 selection ownership 证明和共享引用检查。
- 现有 Planner 对缺失映射采取 retain，不产生删除；本批保持这一安全策略。

## 7. Generation / H2 / ACK durable replay

对每个 device/admin 独立比较：
- incoming generation < applied generation：拒绝并重新拉取；不得回滚本地。
- generation 相同且 H1 相同：幂等；只补发尚未确认的 durable H2 ACK，不重复覆盖本地用户状态。
- generation 相同但 H1 不同：本地 fail closed，记录冲突，不覆盖、不 ACK；Worker 当前服务端同代冲突保护尚未证明，不得擅自启用 409 语义。
- generation 更高：只有完整 Planner plan 且 H1 profile 冻结后才能原子应用。
- 一个 response 中多个 admin 的成功/失败必须整体原子：任一 admin plan 无效，整批不写，避免部分管理员已推进而同一 snapshot 其他管理员未推进。

### H2 durable ACK 缺口
当前 starjump_admin_sync_state 保存 appliedGeneration/snapshotHash/version，但没有明确的 ACK pending/confirmed 状态；现有 starjump_ack_outbox 按 eventId 存储 H3 cleanup outcome，不是 H2 applied-generation outbox。

因此建议在未来 Room v12 additive migration 中增加独立 H2 outbox（例如按 deviceId/adminUserId/generation 唯一），保存 snapshotHash、canonicalizationVersion、pending/confirmed、attempts、时间及必要的确定性请求字段；不要把 H2 行伪装成 H3 event。具体 schema、迁移与回滚需另批评审批准。请求凭证不落明文 outbox，重放时从加密 entitlement vault 取得完整证明 token 集合。

ACK 请求可批量提交多个 applied_generations 与 acks，但每项的幂等身份必须稳定；收到成功响应后才标记相应 pending row confirmed。超时视为结果未知，按原 device/admin/generation/hash 重放，不创建新 generation。

## 8. 并发与进程恢复

- APP 存在多进程组件；Room MultiInstanceInvalidation 不是业务互斥锁。
- 仅使用进程内 Mutex 不足以保护 :bg 与主进程同时同步。
- 建议 WorkManager unique work + SQLite 持久化 claim/lease/fencing row；claim 使用条件更新并检查 owner/lease epoch，完成后释放。每个 device/admin 的应用仍以 Room transaction 中的 generation CAS 为最终防线。
- 所有工作从 durable state 恢复；进程重启后先扫描 H2 pending outbox，再决定是否发起新 snapshot fetch；不得在内存缓存里保存唯一待 ACK 状态。
- 重复 WorkManager enqueue、重复网络响应、同一 generation 并发返回必须幂等。
- 具体 lease 表与 WorkManager unique name 作用域应在实现前按项目现有调度器、Android 多进程清单和 Room executor 复核。

## 9. H3 / 24h cleanup 明确排除

本批不设计可执行删除逻辑、不生成 H3 result_hash、不发送 tombstone ACK。
H3 仍受以下条件阻断：
1. ChainBean serialized raw BLOB 的完整引用扫描；
2. 跨进程 SelectionCoordinator / 当前选择节点 ownership proof；
3. 对共享代理、手动节点、其他订阅来源、其他管理员引用的精确隔离；
4. cleanup 与 outcome + canonical bytes + event ACK outbox 的单事务设计；
5. APP/Worker 双端 H3 golden vectors 和重启/并发测试。
在这些条件完成前，墓碑只可被严格解析并作为 pending 记录保存；不能执行 24h 删除。

## 10. 测试矩阵（实施前必须建立）

### Parser / scope / credential
- 完整 entitlement token 集合；含 active、expired、purge-window；缺一 token、解密失败、重复 token、无效 token；
- FREE-only、CARD-only、FREE+CARD、多管理员；
- metadata/catalog admin 集合不一致、额外/缺失 admin、跨 admin group/node；
- snapshot_complete=false、card_groups_error=true、nodes_complete=false、Worker unstable/503；
- body/query 混合凭证被拒绝；body transport 1 成功；旧 query 入口兼容不回归。

### H1 / generation
- 每 admin 单独 H1；同一 response 同 admin/generation；七个 golden vectors；
- generation 回退、同代同 hash、同代异 hash、跨 admin 同 generation、MAX_SAFE_INTEGER；
- 任意一个 admin plan 失败时整批 rollback。

### Room atomicity / ownership
- group/node map insert/update；唯一索引冲突；缺失本地映射；外键异常；
- 事务中途人为抛错：ProxyGroup、ProxyEntity、maps、sync state、H2 outbox 全部回滚；
- 手动节点与其他来源记录保持不变；
- 删除/改名同名手动 group 不会被远端认领；
- 现有映射缺失时不按 name/URI 猜测；
- 旧数据库 v11→v12 additive migration 保留所有历史行，Room schema export 与 migration test 一致。

### ACK / concurrency / restart
- Room commit 前不发送 ACK；commit 后产生 durable pending；
- 网络超时、响应丢失、进程杀死、重启后同 device/admin/generation/H1 重放；
- 同一 ACK 重复成功幂等；成功后确认状态持久化；
- 主进程与 :bg 并发、重复 WorkManager、lease 过期与 fencing；
- 多管理员一个 snapshot 原子提交/回滚；
- H3 未通过 ownership gate 时绝不执行 delete 或 event ACK。

### 测试层级分离
1. JVM unit tests：parser、scope、planner、H1、state machine。
2. Room instrumentation：真实 Room schema、migration、FK、事务回滚、并发。
3. Android emulator/device：多进程、WorkManager、进程杀死恢复、用户手动节点保护。
4. APP↔Worker integration：候选 Worker 隔离环境，核对 body transport、完整 token 集合、snapshot 与 ACK。
5. D1/workerd/Staging/生产：必须单独审批和验证；不由本批 CI 替代。

## 11. 风险、回滚与本批范围

- 影响面：APP 6.00.50 DEV 候选分支的 StarJump API/协调器/Room 本地表；不涉及正式 D1 schema。
- 当前建议回滚：关闭候选同步入口/WorkManager unique work，不删除任何现有本地组、节点、映射、entitlement 或 outbox；保留 LKG；修复后以新批次重新验证。
- Room v12 如未来批准，必须 additive migration、保留 v11 数据、Room instrumentation 验证；不得 destructive fallback，不得清空用户数据作为回滚。
- 不改 Worker route、DDL、Secrets、Cloudflare、真实 D1；不部署、不 merge/cherry-pick。
- 本批没有执行代码测试；仅复核既有 Actions job 和静态源码。没有新增测试结果。

## 12. 第774批结论与第775批建议

第774批完成设计草案。状态：
- APP API body transport：候选源码已实现；候选 CI job success；未做真实端到端。
- Worker body transport：候选源码已实现；候选 CI job success；未部署/未做真实 D1。
- Parser/Planner/H1：已编码且既有测试通过；业务调用链未接线。
- H1 profile：CANDIDATE / NOT FROZEN。
- Room 原子快照：未实现。
- H2 durable ACK outbox：设计发现 schema gap，未实现。
- H3 cleanup：BLOCKED。
- 真机、真实 D1、Staging、生产：未验证。

第775批建议先做独立设计复核，重点审查：
1. 完整 entitlement token vault 读取与服务端所有 entitlement rows 的覆盖关系；
2. 多管理员全批原子与每 admin H1/H2 的语义；
3. H2 outbox additive schema 与 ACK batch/replay；
4. Room v11→v12 迁移、唯一索引、FK cascade 和本地对象所有权；
5. 多进程 lease/fencing 与 WorkManager 恢复。
独立复核通过、H1 profile 正式冻结并确认 Room v12 schema 后，再拆分编码批次；本批没有开始 Room 写入。
