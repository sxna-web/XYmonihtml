# 第777批｜Room原子应用事务边界与备份恢复兼容设计

- 日期：2026-12-01
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-777
- 状态：DESIGN_ONLY / ROOM_WRITE_NOT_STARTED / H1_NOT_FROZEN
- APP候选HEAD：8708871cb6cd62d7da1f7b5a761d8e13a46c1fd1
- APP验证：Run #157 / 46525538238 / SUCCESS
- Worker候选HEAD：7c98184bfc0f830ab8dbb87a0dbec2639cd8c73f
- Worker验证：Run #328 / 46520776000 / SUCCESS

## 1. 本批范围与证据来源

本批根据第774批接线设计、第776批Room ownership只读加载器、DEV-A2 Run #157实际候选工件，对下一阶段Room原子应用进行文件级影响分析、事务边界、备份恢复风险、故障注入与回滚设计。

本批只读分析和归档；没有修改APP/Worker业务代码、Room Entity/DAO/schema/migration、API、DDL或workflow；没有Room业务写入、H2 ACK、H3 cleanup、真实D1、Secrets、部署或merge/cherry-pick。

源码证据来自Run #157候选Artifact 15429302450，内层源码ZIP SHA-256：
74582567d38135d80031eb1fa6546f1167fd29334e9137443389b9da9889c170。

Run #157：93项JUnit全部0 failures/errors/skipped；Room/KSP schema、compileOssReleaseKotlin、source/patch round-trip、ZIP integrity和Artifact上传成功。此结果不等于Room instrumentation或真机验证。

## 2. 当前源码结构实证

### 2.1 Room v11现有结构

- ProxyGroup位于proxy_groups；具有starJumpBuiltIn与starJumpRemote两个独立标记。isStarJumpReservedGroup()保护二者；isStarJumpManagedGroup()只认starJumpRemote。
- ProxyEntity位于proxy_entities；每个节点以groupId关联ProxyGroup，协议配置由putBean()写入对应bean字段。
- starjump_remote_group_map主键(deviceId, adminUserId, remoteGroupId)，localGroupId有唯一索引和ProxyGroup外键。
- starjump_remote_node_map主键(deviceId, adminUserId, remoteGroupId, remoteNodeId)，localProxyId有唯一索引和ProxyEntity外键；同时具有指向group map的复合外键。
- starjump_admin_sync_state保存device/admin/appliedGeneration/snapshotHash/canonicalizationVersion。
- starjump_pending_tombstones与starjump_ack_outbox以(deviceId,eventId)为主键，服务于真实server event与ACK。
- SagerDatabase为Room version 11，已提供starJumpDynamicCatalogDao()。
- GroupType只有BASIC=0、SUBSCRIPTION=1；普通RawUpdater按displayName匹配节点并会删除缺失项，不能用于StarJump远端动态分组。

### 2.2 现有DAO/管理器边界

- ProxyGroup.Dao具备createGroup/updateGroup/getById等方法。
- ProxyEntity.Dao具备addProxy/updateProxy/getById/getByGroup等方法。
- GroupManager/ProfileManager会触发UI listener、自动订阅任务或选择状态变更；不应在Room原子应用事务内部调用这些高层方法。
- RawUpdater已展示RoomDatabase.withTransaction用法，但其name-based dedup/update/delete语义不符合StarJump远端ID映射规则。
- 应用写入必须直接使用底层DAO；事务成功commit后，再异步通知UI/listeners。不得在事务内提前广播尚未commit的数据。

### 2.3 备份导入风险

源码文件：app/src/main/java/io/nekohasekai/sagernet/ui/BackupFragment.kt。

- 当前doBackup()只导出rules/settings，不导出profiles/groups。
- startImport()/finishImport()仍兼容旧profile-containing backup。
- 当profile导入被选中时，finishImport()会reset proxy_entities、insert旧profiles、reset proxy_groups、insert旧groups；这些操作当前没有统一SagerDatabase事务。
- ProxyGroup.serializeToBuffer()写入starJumpBuiltIn，但没有写入starJumpRemote。
- reset proxy_groups会因外键级联删除starjump_remote_group_map与其node maps。
- starjump_admin_sync_state、pending tombstones、ACK outbox不以本地group/proxy为外键，可能在maps级联删除后残留。
- 因此旧备份恢复可能丢失remote ownership映射，却保留旧H2/tombstone/outbox状态；旧备份中曾经属于远端的group也可能以普通本地group身份恢复。
- 严禁根据name/URI尝试重新认领这些本地组；这会误认用户手动数据。

## 3. Room原子应用推荐事务设计（仅方案）

### 3.1 事务外预处理

1. 从统一device identity provider获取稳定deviceId。
2. EntitlementStore.readAllStrict()读取完整凭证；失败立即停止。
3. 读取指定device的完整显式remote ownership快照。
4. POST Groups V2并完成strict parse/completeness。
5. Planner仅按(adminUserId, remoteGroupId, remoteNodeId)与显式ownership映射构建Plan。
6. 对同一Plan生成每管理员H1 PreparedReceipt。
7. 任何网络/解析/凭证/ownership/Planner/H1错误均不进入Room写事务，保留last-known-good。

当前PreparedSnapshot只持有ownership key集合，尚未持有足够的localGroupId/localProxyId行信息；未来必须扩展为不可变ownership row snapshot，不能只靠Set<GroupKey/NodeKey>完成更新。

### 3.2 事务前ownership重验

Room事务开始后重新读取本device、目标admin scope的group/node map和关联本地行，并与PreparedSnapshot携带的预期ownership rows比较：
- map行新增/删除/改绑；
- localGroupId/localProxyId变化；
- map parent与本地group/proxy关系变化；
- group marker不再是starJumpRemote；
- local proxy的groupId不等于其remote group映射的localGroupId。

任何差异均返回稳定的OWNERSHIP_CHANGED/OWNERSHIP_CORRUPT类错误并回滚，要求重新获取快照；不得尝试按名称/URI修复映射。

查询本地代理归属时应使用只返回id/groupId的轻量projection，不要为ownership核验反序列化ProxyEntity.chainBean BLOB。group marker核验使用id/starJumpRemote/starJumpBuiltIn projection。

### 3.3 事务内写入顺序

在同一个SagerDatabase.instance.withTransaction块内：

1. 对目标admin逐个处理RemoteGroup：
   - 有精确group map：核验对应ProxyGroup存在且显式starJumpRemote=true、starJumpBuiltIn=false，再更新该组远端可控元数据；
   - 无精确map：创建新的受管ProxyGroup，并建立group map；
   - 推荐GroupType.BASIC，不设置普通SubscriptionBean，不进入RawUpdater自动订阅更新路径；此为技术建议，实施前需确认UI/分组类型展示兼容性。
2. 对每个RemoteNode：
   - 有精确node map：仅更新映射到的localProxyId行，要求该ProxyEntity仍属于本remote group对应localGroupId；
   - 无精确node map：在目标localGroupId下创建新ProxyEntity并插入node map；
   - 更新节点时保留localProxyId，不因URI/name相同而跨ID复用；
   - 对既有bean的customOutboundJson/customConfigJson等本地覆写是否保留，需要逐协议核对后定规则，不能直接照搬RawUpdater的name-based行为。
3. 更新group map/node map元数据与generation。
4. 将本次响应中的真实server tombstones以幂等、冲突可检测方式写入pending表；同event_id若immutable字段不一致必须拒绝，不能REPLACE覆盖。此处只持久化事件，不执行清理、不ACK。
5. 最后在同一事务内持久化每个admin的appliedGeneration/H1 receipt。
6. 任意DAO写入、唯一约束、外键、H2同代异hash、generation rollback或故障注入异常都使整个事务回滚。

### 3.4 缺失资源处理

- 当前snapshot缺少某个旧remote group/node，不代表可以删除；只保留现有映射和本地行。
- 不删除手动节点、其他订阅来源、其他管理员或其他device的数据。
- server tombstone与device-local absence必须分开；没有server event_id不得创建可ACK tombstone。
- H3删除仍需raw ChainBean BLOB严格扫描、跨进程SelectionCoordinator proof、local-only absence模型与独立Room instrumentation验收。

### 3.5 Commit后动作

- Room事务commit成功后，才触发UI刷新/listener通知。
- H2 ACK必须在commit之后；响应需严格核验device_id、applied_admin_count、ack_count。
- 网络超时不回滚已commit本地快照；从持久化H2 receipt恢复重发。
- H2 replay继续比较现有admin_sync_state作为durable source与新增H2 outbox的方案；没有证据前不新增Room v12表，也不复用H3 event outbox。
- 本阶段不执行ACK；H1 profile仍CANDIDATE / NOT FROZEN，双端冻结前不得正式写入H2 receipt或发送ACK。

## 4. Device identity跨进程风险与推荐方案

源码核对：
- ActivationActivity.deviceId()是private helper，从starjump SharedPreferences读取device_id；缺失时生成UUID并用apply()写入。
- QuickToggleShortcut、BootReceiver、ProxyService、VpnService、TileService等组件声明在:bg进程；ActivationActivity未声明:bg，默认属于主进程。
- Coordinator目前由调用方传入deviceId，没有统一device identity provider。
- SagerDatabase与PublicDatabase均使用Room multi-instance invalidation；它不是SharedPreferences跨进程原子get-or-create，也不是两个数据库之间的跨库事务。

初始评估曾建议使用PublicDatabase现有KeyValuePair表，但进一步核对BackupFragment后撤回该方案：当前自定义设置备份会导出全部KeyValuePair，设置导入会reset整个KeyValuePair表；若把deviceId放入该表，会被备份复制到其他设备或在设置导入时删除，可能造成设备身份共享/轮换。

修订后的建议：
- 将deviceId权威值存放在context.noBackupFilesDir下的AtomicFile中；使用独立lock文件的FileChannel.lock跨进程串行化首次创建，并使用AtomicFile保证崩溃安全写入。
- ActivationActivity原SharedPreferences device_id仅作为一次性迁移候选和兼容镜像；文件存在后以noBackupFilesDir值为唯一权威。
- noBackupFilesDir不进入Android Auto Backup；仓库backup_rules.xml/full-backup-content仅显式包含数据库文件，不包含SharedPreferences，因此该设备ID不会随自定义JSON设置备份或Android数据库备份复制到其他设备。
- DB/file lock不可用、现存identity文件损坏或ID格式错误时整体fail closed，不得生成第二个ID继续请求。
- 不允许每个Worker/Activity各自生成deviceId，不允许将临时空值当作FREE-only device；真实多进程并发仍需Room/设备级instrumentation或多进程测试验证。

## 5. 旧备份恢复策略选择（待确认，不能擅自实施）

方案A（安全优先、短期推荐）：
- 当用户导入旧profile-containing backup且本机存在StarJump remote ownership maps时，先阻止profile/groups reset并显示明确说明；允许单独导入rules/settings。
- 待专门恢复流程完成后再开放旧profile backup导入。
- 优点：不破坏当前remote groups/maps/H2状态，不需要按name/URI猜测。
- 缺点：部分旧备份暂时不能恢复profiles/groups，存在用户体验影响。

方案B（完整保留远端数据）：
- 备份导入前完整快照受管groups/nodes/maps及必要sync state；
- 解析旧备份，重新分配本地group/proxy ID并建立old→new ID映射；
- 导入后恢复remote groups/nodes/maps，校验所有FK和starJumpRemote标记；
- 对PublicDatabase中的selectedProxy/selectedGroup引用执行安全重映射；
- SagerDatabase事务与PublicDatabase事务无法天然跨库原子，必须设计staging/恢复标记/失败补偿；
- 复杂度高，需完整故障注入与回滚验证。

在用户确认前，不修改BackupFragment，不更改备份格式，不清理任何pending/outbox/sync state。无论选哪种方案，禁止按name/URI认领remote ownership。

## 6. 故障注入与验收矩阵

必须新增真实Room测试基础（当前build.gradle.kts仅有JUnit testImplementation；尚未发现Room instrumentation/room-testing测试依赖）。候选单元测试和SQLite脚本不能替代Room transaction rollback验证。

至少覆盖：
1. 新增group成功；group map插入失败后无group残留。
2. 新增node成功；node map插入失败后无proxy残留。
3. 更新既有mapped node失败后bean与map全部回滚。
4. 更新group metadata失败后整个admin snapshot回滚。
5. ownership在网络请求期间变化，事务内重验失败且不写入。
6. node map指向不存在proxy或proxy.groupId错误时fail closed。
7. group map指向非starJumpRemote或starJumpBuiltIn group时fail closed。
8. group/node唯一索引冲突与FK失败后全部回滚。
9. 同generation同H1重放幂等；同generation异H1冲突；generation rollback拒绝。
10. tombstone相同event重复幂等；相同event_id但immutable字段不同拒绝。
11. 其他admin/device maps、手动组/节点、普通订阅组/节点不变。
12. snapshot缺失资源时只保留，不执行删除。
13. 任一写步骤后注入异常，比较group/proxy/maps/sync_state/pending_tombstones/ack_outbox全表快照，确认事务回滚。
14. Room migration与导入旧profile backup组合回归。
15. 多进程deviceId get-or-create并发测试，验证所有进程得到相同值。

## 7. 影响、回滚与实施门禁

- 本设计无代码/数据库变更，不需要回滚。
- 只读ownership loader已在第776批通过CI，但它当前只返回ownership key集合；未来必须扩展为完整local mapping snapshot并核验本地group/proxy关系。
- 若仅使用现有v11表完成apply，可不新增schema migration；任何新增状态/恢复字段/outbox必须单独提出migration、schema diff、备份策略与回滚方案。
- 事务级回滚只能通过真实Room transaction测试证明；禁止清空数据库作为回滚。
- 在H1 profile冻结、ownership完整映射重验、device identity稳定、旧备份策略确定、Room instrumentation通过前，不进入Room业务写入。
- 真实D1 default-deny；不连接真实D1，不执行SQL/PRAGMA/DDL/DML；不读Secrets、不部署、不merge/cherry-pick。

## 8. 第778批建议唯一首要任务

1. 实现PublicDatabase事务化device identity provider（仅新增DAO方法，不改schema），迁移兼容ActivationActivity旧prefs，并做并发测试。
2. 扩展read-only ownership snapshot，保留localGroupId/localProxyId并用轻量projection核验starJumpRemote marker及proxy.groupId；不写Room业务数据。
3. 对旧profile backup恢复策略A/B取得明确决策；未确认前保持profile import guard设计，不改行为。
4. H1 profile仍未冻结；继续完成canonicalization双端证据核查，不能先写H2/ACK。
5. 完成上述准备与独立评审后，才进入Room原子apply实现。


## 第777批补充修订｜Device identity存储位置（2026-12-01）

进一步读取app/src/main/res/xml/backup_rules.xml、backup_descriptor.xml和BackupFragment后，撤回PublicDatabase KeyValuePair方案：该表会被自定义设置备份全量导出/重置，不能作为跨设备安全device identity authority。

第778批候选已改为noBackupFilesDir AtomicFile + cross-process FileChannel lock；旧SharedPreferences只作为一次性迁移候选/镜像。该方案不新增Room schema；仍须等待Run #170及后续真实多进程测试，未验收前不得宣称跨进程实测通过。
