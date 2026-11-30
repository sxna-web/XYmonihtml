# 第774批设计报告｜APP同步协调器与Room原子事务接线实施设计

- 日期：2026-12-01
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-774
- 状态：DESIGN_ONLY / NO_BUSINESS_CODE_CHANGE / ROOM_WRITE_NOT_AUTHORIZED_BY_THIS_DESIGN
- 基线：APP 6.00.50 DEV-A2候选HEAD 49d72c94729a41dd8698e9e530c8a28923693d9c
- Worker候选HEAD：ed6be2e785c16fe8be21b375d8fbe851dd4227cc

## 1. 目标与设计结论

目标是将现有APP Groups V2 API、严格DTO parser、纯内存Planner、H1 canonicalizer、Room DAO primitives、H2/H3持久化模型组织成唯一同步流程。

本报告只定义安全接线边界，不修改业务代码，不执行Room写入，不发送ACK，不执行H3 cleanup。

核心建议：
1. 使用单一APP协调器作为唯一入口，所有步骤使用同一份不可变snapshot/plan，避免H1与实际写入的数据脱节。
2. 网络、DTO解析、完整性门禁、节点URI解析、Planner和H1必须在Room写事务外完成；任一失败时保持last-known-good。
3. 只有通过全部预检的PreparedSnapshot才可进入Room事务。
4. 每个admin的group/node本地实体、明确remote ownership map、applied generation与H1 receipt必须在同一个Room事务提交。
5. 事务提交后才允许发送H2 applied-generation ACK；网络失败时从Room sync state恢复重试。
6. H3 cleanup仍独立阻塞；不得把全局server tombstone与设备级entitlement消失混为同一种事件。

## 2. 已核实源码入口

### 2.1 API与凭证

文件：
- app/src/main/java/io/nekohasekai/sagernet/starjump/StarJumpApi.kt
- app/src/main/java/io/nekohasekai/sagernet/starjump/StarJumpEntitlementStore.kt
- app/src/main/java/io/nekohasekai/sagernet/starjump/ActivationActivity.kt

现有能力：
- StarJumpApi.groups(base, deviceId, tokens) POST /api/app/groups/snapshot，JSON body包含transport_version=1、device_id、tokens、schema_version=2。
- Worker允许tokens=[]，但只有服务端确认设备有FREE grant时才返回FREE目录；CARD可见性仍由服务端授权验证决定。
- StarJumpEntitlementStore.readAll(context)返回本地status=active的token，并解密后传入API。
- ActivationActivity当前只调用redeem/resolve/links/version，没有调用groups/acknowledge。

必须先修正的凭证风险：
- readAll()会在整体DAO异常时返回空列表；单条token解密失败时也会静默丢弃该token。
- 如果设备本来有CARD entitlement，读取失败被压成tokens=[]可能被误当成FREE-only请求。同步协调器必须使用严格读取结果：DAO失败、任一活动凭证解密失败或凭证身份字段缺失时，直接停止同步，不得把错误降级成空token列表。
- 只有确认本地没有可用CARD token且没有读取错误时，才允许发起tokens=[]的FREE-only查询。

### 2.2 DTO与完整性门禁

文件：
- StarJumpCatalogV2.kt
- StarJumpSnapshotApplyPlanner.kt
- StarJumpRemoteNodeParser.kt
- StarJumpH1Canonicalizer.kt

字段映射：

| Worker V2响应 | APP DTO | 规则/用途 |
|---|---|---|
| data.schema_version | parser gate | 必须等于2 |
| data.snapshot_complete | snapshotComplete | false时保留LKG |
| data.server_time | serverTime | 仅用于服务器时间基准，不进入H1 |
| data.catalogs[].admin_user_id | AdminCatalog.adminUserId | 每admin独立目录 |
| data.catalogs[].generation | AdminCatalog.generation | 非负safe integer |
| groups[].id/admin_user_id/name/mode/locked/free | RemoteGroup | ID、admin、FREE/locked语义校验 |
| groups[].card_ids/entitlement_ids | RemoteGroup lists | H1再次执行ID pattern/重复检查 |
| groups[].nodes_complete | nodesComplete | 任一false则不得应用/H1 |
| nodes[].id/source_name/name/protocol/server/port/uri/tier | RemoteNode | H1白名单字段；URI及metadata一致性由Parser/Planner门禁 |
| data.tombstones[] | Tombstone | 与H1分离，按admin/event/generation处理 |
| metadata.card_groups_error | metadata.cardGroupsError | true时保留LKG |
| metadata.admin_user_ids/active/expired/free | Metadata lists | Planner检查这些ID均落在当前scope内 |

必须按以下顺序执行：
1. HTTP 200与JSON ok=true；
2. strict parse及schema_version=2；
3. snapshotComplete=true、cardGroupsError=false、所有nodesComplete=true；
4. derive admin scope并做metadata scope闭包检查；
5. 读取现有ownership，只从starjump_remote_group_map/starjump_remote_node_map构造ExistingRemoteOwnership；
6. Planner.build()解析全部远端URI、检查protocol/server/port与Bean一致性、检查group/node身份和scope；
7. Planner成功后，从同一Plan中的remote groups与generations构造每admin H1输入并计算canonical bytes/SHA；
8. 以上全部成功后才构造PreparedSnapshot，允许进入Room事务。

不要从group名称、URI、displayName、subscription URL或本地旧节点推断远端所有权。不得把历史本地组自动认领为remote group。

### 2.3 H1与Planner绑定

当前StarJumpH1Canonicalizer输入类型是AdminCatalog，而Planner输出Plan。建议增加一个唯一的内部桥接入口：
- 输入同一次Planner成功返回的Plan；
- 以plan.adminUserIds和plan.generations为根；
- 从plan.groups中筛选对应admin的PlannedGroup.remote，构造AdminCatalog；
- 仅对plan.adminUserIds中的admin生成H1；
- 断言每个admin的catalog generation与plan.generations一致；
- 禁止调用方另外传入任意AdminCatalog或外部snapshotHash。

这样H1的内容来自Planner已经接受的同一组remote DTO；Planner的Bean只用于本地实体转换，不进入H1白名单。H1不包含server_time、metadata、tombstones、nodes_complete或UI顺序。

### 2.4 本地数据模型与ownership

文件：
- database/ProxyGroup.kt
- database/ProxyEntity.kt
- database/StarJumpDynamicCatalogEntity.kt
- database/SagerDatabase.kt
- database/ProfileManager.kt

现有模型：
- ProxyGroup.starJumpRemote是明确的远端分组标记；starJumpBuiltIn是历史内置组标记。两者不能互相替代。
- ProxyEntity存放协议Bean；StarJumpRemoteNodeParser返回AbstractBean，可通过ProxyEntity.putBean(bean)转换。
- starjump_remote_group_map主键(deviceId,adminUserId,remoteGroupId)，localGroupId唯一。
- starjump_remote_node_map主键(deviceId,adminUserId,remoteGroupId,remoteNodeId)，localProxyId唯一。
- 外键把remote node map绑定到对应remote group map与本地ProxyEntity。
- 只有显式mapping行能证明资源归属；未映射的历史本地节点/手动节点不得更新或删除。

### 2.5 设备身份与WorkManager进程边界

完整源码还确认：
- ActivationActivity内的deviceId()目前是私有方法，从starjump SharedPreferences读取device_id；缺失时生成"d"+UUID并通过apply()异步保存。
- SagerNet配置WorkManager默认进程为应用: bg；现有SubscriptionUpdater通过RemoteWorkManager调度CoroutineWorker。
- 因此未来同步Worker不能自己生成另一个deviceId，也不能假定Activity私有方法可复用。主进程与:bg进程必须读取同一个持久身份；两个进程首次并发初始化不能生成两个不同设备ID。
- 建议把设备ID提升为共享DeviceIdentity provider，并使用跨进程原子持久化（优先评估Room singleton row + INSERT OR IGNORE + read-back；如需Room migration，单独设计与测试）。迁移现有SharedPreferences device_id时必须保留旧ID，不能因升级换绑设备/丢失既有FREE grant与entitlement绑定。
- 同步Worker使用既有WorkManager依赖和RemoteWorkManager模式；同设备同步任务必须唯一串行。H3节点清理还涉及主进程/后台进程共享选择状态，因此不能因有WorkManager就放开cleanup。

### 2.6 Room事务建议

当前DAO有insert/update primitives、persistAppliedGenerationReceipt和persistCanonicalAckEvidence，但没有完整快照应用事务入口。

建议采用RoomDatabase.withTransaction作为唯一外层事务，统一操作：
1. 对每个incoming remote group按显式ownership map复用localGroupId；不存在时创建starJumpRemote=true的新ProxyGroup。
2. 对每个incoming remote node按显式node map复用localProxyId；不存在时创建ProxyEntity并调用putBean。
3. 更新本地节点Bean与对应remote node map；group/node map使用ABORT + UPDATE，不使用REPLACE。
4. 更新group map的mode/name/cardIds/entitlementIds/generation。
5. 写入本次snapshot真实返回的server tombstone记录（只记录，不在本事务执行删除）。
6. 对每个admin持久化appliedGeneration + H1 snapshotHash + canonicalizationVersion=1。
7. 任一步骤失败，整个Room事务回滚；不得留下部分group/node、ownership map或H2 receipt。
8. 事务提交后再触发UI/selector刷新与ACK发送；回调不能在事务中造成外部副作用。

Room receipt规则：
- 同device/admin/generation同hash同version：幂等成功。
- 同generation不同hash或version：冲突并回滚。
- 低于本地已应用generation：拒绝倒退。
- 高generation只有在本次完整快照及Planner/H1全部成功后才可提交。
- H1 version string h1-jcs-v1在Room Int列中映射为数值1；映射必须集中定义，不允许各调用点自行转换。

### 2.7 H2 ACK与响应验证

Worker当前ACK route：
- snapshot_hash/result_hash只做64位小写SHA-256格式检查，不重算canonical内容。
- 同device/admin/generation不同snapshot_hash由候选DDL guard拒绝，返回409 H2_RECEIPT_HASH_CONFLICT。
- 同device/event不同result_hash由候选DDL guard拒绝，返回409 H3_ACK_RESULT_HASH_CONFLICT。
- ACK_STATE_CHANGED等状态冲突也返回409。
- 成功响应data包含device_id、applied_admin_count、ack_count；两个count表示请求条目数，不是新增数据库行数。

APP当前StarJumpApi.acknowledge只检查HTTP 200和JSON ok=true，没有校验data.device_id与请求deviceId一致，也没有校验applied_admin_count/ack_count是否等于本批请求数量。建议改为严格AckResult，至少验证：
- response.ok=true；
- response.data.device_id == request.deviceId；
- applied_admin_count == 本批applied条目数；
- ack_count == 本批acks条目数；
- 任一缺失/不匹配均不得标记本批ACK完成。

每批最多100个applied与100个acks。H2 receipt已在Room sync state持久化，可在进程重启后重新读取并重发；同代异hash收到409时必须停止原样重试，重新拉取完整快照并诊断冲突。

### 2.8 H3与设备级权限消失

两类情况必须分开：

A. Worker返回的真实server tombstone：
- 有event_id/admin/generation/resource_type/group_id/node_id/created_at/delete_after。
- 写入本地pending记录；delete_after未到之前不删除。
- 清理后才生成H3 result hash和ACK outbox。
- 当前H3仍BLOCKED：必须先完成严格raw ChainBean BLOB scanner和跨进程SelectionCoordinator ownership proof。

B. 完整snapshot中某设备不再拥有某group/node（如CARD mapping/entitlement/member范围变化），但Worker没有发出全局tombstone：
- 不得伪造server event_id，也不得写成可ACK的真实tombstone。
- 当前starjump_pending_tombstones表以eventId为主键并服务于event ACK，没有独立local-only cleanup origin字段。
- 实施前必须决定：新增独立device-local cleanup表，或对pending表增加明确origin/source与ackEligible字段及Room migration；未决定前只保留现有映射，不删除本地数据。
- 该本地差异清理同样遵循server_time+86400的业务规则，但不得向Worker发送不存在的event ACK。

### 2.9 备份导入与远端ownership恢复

完整源码检查BackupFragment与ProxyGroup序列化后，确认：
- 当前doBackup()导出只包含rules/settings，不导出profiles/groups。
- 但startImport()/finishImport()仍兼容旧的profile-containing backup；勾选配置导入时会reset proxy_entities和proxy_groups，再插入旧备份中的profiles/groups。
- ProxyGroup当前序列化版本写入starJumpBuiltIn，但没有写入starJumpRemote；starjump_remote_group_map / starjump_remote_node_map不在旧备份payload中。reset proxy_groups会通过外键级联删除remote group/node maps；而sync-state、pending tombstones与ACK outbox没有同样的本地group外键关系，可能保留旧状态。
- 因此导入旧配置备份后，remote groups可能变成未标记的本地组，ownership maps丢失而H2 receipt/pending events残留；未来同步若按无映射处理会创建新remote group，旧组则安全地留作本地数据，但可能出现重复展示。
- 接线前必须设计恢复策略：导入前备份/保护StarJump同步状态；导入后将旧remote mapping/state标记为needs-resync或执行受控清理；绝不能按名称/URI重新认领旧组。任何自动删除都必须经过H3门禁。

## 3. 需要先修复/补测的缺口矩阵

| 编号 | 缺口 | 风险 | 处理建议 |
|---|---|---|---|
| G1 | EntitlementStore失败/单token解密失败被静默转换为空或少量tokens | CARD目录可能被误读为FREE-only | 增加严格读取结果；任何凭证读取错误中止同步 |
| G2 | groups()/acknowledge()无业务调用者 | 纯函数和API不构成实际功能 | 唯一Coordinator接线 |
| G3 | Planner/H1仅测试调用 | H1 hash未绑定真实应用目录 | Plan→H1唯一桥接入口 |
| G4 | DAO没有完整跨表Room事务 | partial snapshot可能造成本地状态不一致 | RoomDatabase.withTransaction |
| G5 | AckResult未核验响应device/count | 可能错误标记ACK成功 | 严格解析并核验响应字段 |
| G6 | H2 receipt与本地目录变更未同事务 | receipt可能领先或落后于实际数据 | 同一Room事务提交 |
| G7 | device-local absence与server tombstone共用pending表模型不清 | 伪造event/误发ACK/误删 | 先定义local-only cleanup记录语义 |
| G8 | H3 raw ChainBean scanner与SelectionCoordinator跨进程证明缺失 | 误删手动/共享/当前选中节点 | cleanup保持BLOCKED |
| G9 | Worker H3 handler mock仍有“不同result_hash重放被忽略”的旧行为测试，而候选DDL trigger定义应拒绝不同hash | mock与DDL行为不一致 | 后续将handler mock升级为触发器一致模型，并保留SQLite DDL测试 |
| G10 | 旧配置备份导入会重置groups/profiles，但payload不含remote maps且ProxyGroup不序列化starJumpRemote | ownership maps级联丢失，sync-state/pending/outbox可能残留并造成重复本地组 | 定义restore/resync策略；不按名称/URI认领ownership |
| G11 | Activity私有deviceId()使用SharedPreferences apply，WorkManager运行于:bg进程 | 多进程首次初始化/缓存可能产生不同设备ID，导致entitlement与FREE grant分裂 | 共享跨进程原子DeviceIdentity，迁移保留既有ID |

## 4. 实施分阶段与测试

### 阶段A：只读/纯内存预检（第一阶段）

- strict entitlement read result；
- API groups fetch；
- strict DTO parse/completeness；
- current ownership load；
- Planner；
- Plan-bound per-admin H1；
- 生成PreparedSnapshot，不写Room、不ACK。

测试：
- token DAO error、单token decrypt error均停止；
- FREE-only空tokens仅在无读取错误时进入服务端grant校验；
- snapshot_complete=false、card_groups_error=true、nodes_complete=false均保留LKG；
- admin scope mismatch、metadata越权、duplicate IDs、URI metadata mismatch均拒绝；
- H1与同一个Plan的admin/generation/groups绑定；
- 同一语义数组重排产生同bytes；同generation业务字段变化产生不同bytes。

### 阶段B：Room原子应用（第二阶段）

- 只接受PreparedSnapshot；
- 一个Room事务内写local groups/nodes/maps/H2 receipt；
- no REPLACE；
- 不删除缺失资源；
- rollback任何一步失败。

测试：
- group/node新增、更新、重放；
- map唯一约束/外键失败；
- 同generation同hash重放；
- 同generation异hash冲突；
- generation倒退拒绝；
- transaction中途故障后所有表回滚；
- 手动节点、其他订阅来源、其他admin映射不受影响；
- app重启后读取的appliedGeneration/hash与真实本地mapping一致。

### 阶段C：post-commit H2 ACK（第三阶段）

- Room commit成功后才发送applied generations；
- 按最多100 admin entries分批；
- ACK响应校验device_id和count；
- 网络超时不清除本地receipt，重启后重发；
- H2_RECEIPT_HASH_CONFLICT / ACK_STATE_CHANGED触发重新snapshot，而不是盲目重试旧payload。

### 阶段D：H3 cleanup（暂不实施）

只有raw ChainBean BLOB scanner、跨进程SelectionCoordinator ownership proof、local-only absence记录语义和Room instrumentation通过后，才允许实现24h cleanup与固定ACK outbox replay。

## 5. 兼容、回滚与安全边界

- 本报告无代码/数据库变更，不需回滚。
- 未来Room新增字段/表需增量Room migration和完整schema校验；禁止清空数据库或覆盖用户数据作为回滚。
- 远端ownership只来自显式map；绝不按name/URI认领。
- 手动节点、其他订阅来源、其他admin数据必须保持不变。
- 真实D1 default-deny；不连接真实D1、不执行SQL/PRAGMA/DDL/DML、不读取Secrets、不部署、不merge/cherry-pick。
- GitHub Actions/SQLite/Node不等于真实Room instrumentation、真实D1、Cloudflare Worker runtime或真机验证。

## 6. 下一步

建议第775批先实施阶段A纯内存预检与strict entitlement read result，并为PreparedSnapshot增加Plan-bound H1证据；暂不写Room、不ACK、不做H3 cleanup。阶段B必须在独立影响分析、Room事务设计和故障注入测试计划审查后再实施。


## 7. 第774批第二轮源码复核补充（2026-12-01）

本节补充本批后续重新读取的候选源码与Actions job证据，优先级高于本报告前文可能遗漏的细节。

### 7.1 APP / Worker body transport 当前状态

重新读取 APP 候选 StarJumpApi.kt 与 Worker 候选 Worker.js 后确认：
- APP groups() 已使用 POST /api/app/groups/snapshot，body携带 transport_version=1、schema_version=2、device_id、tokens。
- APP acknowledge() 已使用 POST /api/app/groups/ack，凭证与applied_generations/acks均在JSON body。
- APP links() 已使用 POST /api/app/links body。
- Worker已注册上述三个POST body入口；parseAppBodyCredentials要求transport_version=1、校验device_id与tokens，并拒绝URL query同时出现device_id/token，返回CREDENTIAL_TRANSPORT_CONFLICT。
- Worker仍保留旧GET/query兼容入口；本批没有删除旧入口，也没有部署。
因此 body transport 已在候选源码层接线，不再把“APP/Worker完全没有body transport实现”作为当前阻塞；但真实端到端与生产兼容仍未验证。

### 7.2 完整 entitlement token 集合风险

APP候选 StarJumpEntitlementStore.readAll() 当前：
- 只筛选本地status == active；
- 单条token解密失败会被mapNotNull静默丢弃；
- DAO整体异常会返回空列表。

Worker Groups V2候选实现会读取设备名下所有app_entitlements rows，并逐条验证至少一个提交token；过期/已purge的设备绑定授权仍可能作为24h清理窗口内的撤销证明。token覆盖不完整会返回403 INCOMPLETE_ENTITLEMENT_SET。

因此未来协调器必须使用strict credential snapshot：
- DAO错误、任一需要提交的token解密失败、授权身份字段不完整时整体失败；
- 不得将读取错误降级成tokens=[]或部分tokens；
- FREE-only空tokens仅在确认本地凭证读取完整且服务端按deviceId确认FREE grant后才可继续；
- 具体哪些过期token仍需保留，必须按Worker purge窗口与本地授权保留策略核实，不能提前删除。
这是一项实施前阻塞，不能只在API调用前调用现有readAll()。

### 7.3 H2 applied-generation ACK durable replay设计澄清

现有starjump_admin_sync_state保存device/admin/appliedGeneration/snapshotHash/canonicalizationVersion；现有starjump_ack_outbox按device/event保存H3 cleanup ACK证据，不应把H2行伪装成H3 event。

但“必须新增独立H2 outbox表”尚不能直接定为唯一方案：若协调器能在每次启动/恢复时从admin_sync_state读取当前已提交generation+H1，并安全地幂等重发，现有H2 state本身可能作为durable replay source。当前缺少的是明确、经过测试的ACK调度/恢复语义及ACK确认状态，不是已证明必须新增某张表。

实施前需在以下两种设计中作正式选择并验证：
A. 使用admin_sync_state作为可重复提交的H2 ACK来源，每次恢复/同步都重发当前generation/H1；证明Worker同值幂等、更新generation覆盖旧回执无丢失窗口。
B. 新增独立H2 ACK pending/confirmed outbox，采用Room additive migration，并与快照/H2 receipt同事务写入。
不得未经影响分析直接新增Room v12表，也不得把H3 event outbox复用为H2队列。

### 7.4 ACK响应与冲突处理

APP acknowledge()当前只检查HTTP 200与JSON ok=true，尚未校验响应data.device_id、applied_admin_count、ack_count。未来实现需核验device_id一致及两个count等于请求条目数，才可确认本批ACK完成。

Worker候选ACK handler将H2_RECEIPT_HASH_CONFLICT、H3_ACK_RESULT_HASH_CONFLICT等冲突映射为409；候选DDL包含immutable identity guards。第774批已有设计报告已指出handler mock与SQLite DDL conflict guard存在不一致测试断言：不得以旧mock的“不同result_hash忽略并返回200”代表候选DDL真实约束。应先对齐mock与DDL模型并取得新CI证据，再决定客户端409处理；409冲突不得盲目原样重试。

### 7.5 本批新增复核结果与状态

- APP Run 46469036930 / Job 142025764769：重新读取job steps，关键步骤全部SUCCESS。
- Worker Run 46469026607 / Job 142025525108：重新读取job steps，关键步骤全部SUCCESS。
- APP API/parser/Planner/H1/Room源码与Worker49 Worker.js均已读取；body transport存在，但H1业务调用链、Room原子快照、ACK业务调用者仍缺失。
- 本批没有运行新测试，没有修改APP/Worker业务源码、Room migration、DDL、workflow，没有连接真实D1、读取Secrets、部署或merge。
- 本报告状态仍为DESIGN_ONLY；H1 profile仍CANDIDATE / NOT FROZEN；H3 cleanup仍BLOCKED。


## 7. 第775批实施前置核对补充（2026-12-01）

- Worker验证语义进一步核实：Worker校验的是设备当前仍保留的全部entitlement rows，不仅是active状态；因此APP strict token read必须把所有本地保留的token（包括expired/revoked proof rows）完整发送，不能只筛选active。
- strict读取必须全有或全无：DAO异常、任一解密失败、非法admin ID/token、重复token、token长度超过200、token总数超过100时返回失败和空列表；不得把失败降级为tokens=[]。
- Worker metadata scope闭包规则已明确：metadata.admin_user_ids等于active_admin_user_ids；active与expired管理员必须由本地保留credential admin IDs支持；active/expired/free管理员集合并集必须精确等于catalog admin集合。FREE-only设备可在无CARD token且读取无错误时用tokens=[]，但free admin仍必须由Worker响应的free grant metadata闭包。
- APP候选新增StarJumpCatalogSyncCoordinator/StarJumpCatalogPreflight，提供API fetch → strict credentials → metadata scope → Planner → Plan-bound per-admin H1 → PreparedSnapshot的纯预检入口；没有Room写入、ACK或cleanup。
- 第775批CI Run #152（46522995181）执行86项测试，其中9项失败，根因不是新增业务逻辑断言，而是workflow调整时遗漏原有JDK21 Socket反射延迟化、V2Ray fallback logging保护及VMess/VLESS纯Kotlin parser补丁；根因堆栈为UtilsKt.<clinit>中的NoSuchMethodException: java.net.Socket.getFileDescriptor$()。本轮测试结果不得标记为PASS。
- 已在候选workflow恢复三个既有兼容脚本执行，并增加Coordinator JUnit报告与source ZIP内容断言；修复提交13bdf6b2122263b60575dc401a786a81a1d0795b，Run #153正在验证。
- Worker H3 mock/DDL一致性修复已通过Worker Auth49 Run #76（46520776119 / Job 142208629180）与Lifecycle Schema Run #328（46520776000 / Job 142208629426）；SQLite DDL H2/H3 conflict guard测试5/5，handler replay/mixed batch测试已按H3_ACK_RESULT_HASH_CONFLICT 409及batch rollback预期更新。
