# 第747批｜多进程选择竞态、Chain严格解码与Room v10字段实证审计

日期：2026-11-30
批次：SJ-APP-650-DYNAMIC-GROUPS-AB-747
仓库：sxna-web/XYmonihtml
基线：DEV-A2 P1 Artifact 15356875728
状态：SOURCE_STATIC_AUDIT_PASS / MULTI_PROCESS_SELECTION_RACE_CONFIRMED / CHAIN_STRICT_DECODER_REQUIRED / ROOM_V10_SCHEMA_GAP_CONFIRMED / H3_BLOCKED

## 1. 本批目标与Artifact完整性

承接第746批，直接从GitHub Actions重新下载P1 Artifact，复核ZIP SHA后实际解压源码，核验：
- AndroidManifest是否存在多进程；
- selectedProxy在多进程间的存储位置与写入入口；
- ChainBean完整序列化格式、raw BLOB列名及当前解码器错误行为；
- Room v10实体、DAO、schema JSON与migration字段；
- 第746批提出的进程内Mutex是否足以保护H3 preflight至Room commit。

实际Artifact：
- 外层ZIP：2,274,680 bytes；SHA-256 `4fd83d145a93cd8d924828f98549178e22806ae08c21b3b0c9c4ca47008a5374`；unzip -t通过。
- 内层源码ZIP：2,397,690 bytes；SHA-256 `229ab65f28777d64ac9a84f020f5e58d84d4fbdb35d9c564b5a48cf6230d57d6`；unzip -t通过。
- PATCH：SHA-256 `928500955634bdb31a4afb315a14b642b252abfd918345f4fdf0615e074c4c80`。
- 解压后645个常规文件。SHA与第745批归档记录一致。
- Artifact仅下载到临时工作目录；没有改动GitHub仓库内二进制文件或用户文件。

## 2. 关键新发现：APP明确运行于多个进程

AndroidManifest.xml明确将以下组件配置到`:bg`进程：
- QuickToggleShortcut（约212-223行）；
- QuickEnableShortcut、QuickDisableShortcut（约224-241行）；
- ProxyService、VpnService、TileService（约275-312行）；
- BootReceiver（约329-339行）；
- Room MultiInstanceInvalidationService（约341-343行）。

这些组件不是默认主进程。QuickToggleShortcut在`:bg`中直接写selectedProxy和selectedProxyManuallyChosen；AutoNodeStartup在后台服务启动流程中也会写入选择值。

因此，第746批“单进程Mutex可作为协调器”的条件在本项目不成立。仅使用Kotlin object单例、Mutex、synchronized或ConfigurationFragment.profileAccess锁，不能阻止另一个`:bg`进程同时修改选择状态。Room enableMultiInstanceInvalidation只提供跨实例缓存失效通知，不是跨进程互斥锁。

## 3. selectedProxy存储位置与跨库竞态

源码确认：
- DataStore.kt:32-40：configurationStore由RoomPreferenceDataStore(PublicDatabase.kvPairDao)构造；selectedProxy存储在Key.PROFILE_ID；manual flag存储在starjumpSelectedProxyManuallyChosen。
- RoomPreferenceDataStore.kt：getter通过kvPairDao读取；setter分别调用kvPairDao.put并通知listener。
- PublicDatabase.kt:12-24：PublicDatabase是独立Room数据库，启用enableMultiInstanceInvalidation，并使用fallbackToDestructiveMigration。
- SagerDatabase.kt:19-48：APP业务Room数据库为version=10，也启用enableMultiInstanceInvalidation。
- 因此当前选择状态保存在PublicDatabase，而H3删除、remote maps、pending/outbox位于另一个SagerDatabase；二者不是同一个Room事务。
- KeyValuePair.Dao没有“同时写入selectedProxy与manual flag”的专用事务方法；当前多个调用点分别写两项，存在进程中断导致两项状态不一致的可能。

直接赋值路径复核：
1. QuickToggleShortcut.kt:70-78（组件声明为: bg，明确跨进程写入）。
2. AutoNodeStartup.kt:124-125、144-146（后台自动选择/fallback）。
3. MainActivity.kt:446-449。
4. SwitchActivity.kt:26-30。
5. ConfigurationFragment.kt:1581-1585（profileAccess仅局部锁）。
6. GroupManager.kt:57-61。
7. ProfileManager.kt:100-115（两个删除入口）。

### 3.1 推荐的跨进程SelectionCoordinator方向

H3实施前必须采用跨进程协调，而不是单纯进程内Mutex。建议最小影响候选：

- 所有进程共同使用同一个应用内部稳定锁文件，采用FileChannel跨进程文件锁；每个进程再配合本地Mutex，避免同进程线程重复申请重叠FileLock。
- 锁文件不能运行期间删除/替换；所有主进程与: bg写入口必须使用同一规范路径。
- selection写入操作在持锁期间读取当前值，并在一个PublicDatabase事务中同时写selectedProxy和manual flag；不要再使用两个无事务保护的独立setter。
- H3 worker持有同一跨进程锁，从读取选择快照之前开始，覆盖完整Chain扫描、Node/Group preflight及SagerDatabase Room事务commit之后才释放。
- 任何旧调用点或第三方调用仍能绕过锁时，H3继续blocked。DataStore setter应收紧可见性，静态检查要求全仓直接写入只剩Coordinator内部实现。
- FileLock异常、超时、锁文件不可用、PublicDatabase读取失败、selection/manual状态无法一致读取时，一律fail closed。
- 该方案仍不是PublicDatabase与SagerDatabase的跨库原子事务；它是所有写入者共同遵守的跨进程串行化门禁。必须以两个Android进程的并发instrumentation验证。
- 备选长期方案：将selection state迁入SagerDatabase，使选择快照与H3删除位于同一Room事务；但这需要兼容旧PublicDatabase值、BackupFragment导入/导出和升级/降级路径，范围更大，不能顺手实施。

## 4. ChainBean序列化格式与严格扫描要求

### 4.1 确认的原始列与行筛选

ProxyEntity实体字段为`chainBean: ChainBean?`；schema10 JSON确认：
- 表：`proxy_entities`
- 原始列：`chainBean`
- 类型：BLOB，可空
- Chain类型常量：`ProxyEntity.TYPE_CHAIN = 8`

因此raw projection可准确设计为只取`id,type,chainBean`，筛选`type=8`，不得把Room实体的ChainBean TypeConverter放入投影返回路径。

### 4.2 实际序列化格式

ChainBean.java：
- serialize()写入Chain版本int=1、proxies列表长度int、每个ProxyEntity ID的Long（约40-46行）。
- deserialize()读取版本；当version<1时还读取legacy string和int；然后读取length并循环readLong（约48-60行）。
- deserialize()没有拒绝负length；负数会使循环执行0次并得到空列表。
- deserialize()没有显式拒绝未知的version>1，也没有校验列表长度上限或引用ID有效性。
- AbstractBean.serializeToBuffer()在ChainBean自定义字段之后写extraVersion=1、name、customOutboundJson、customConfigJson；deserializeFromBuffer()读取这些字段，但当前实现没有验证extraVersion。
- KryoConverters.deserialize()捕获KryoException后仅日志记录，仍调用initializeDefaultValues()并返回对象；ChainBean.initializeDefaultValues()会把null proxies变成空列表。

这证明当前通用Converter无法区分“真正空Chain”和“损坏/截断后默认空Chain”。

### 4.3 严格解码器要求

- 使用raw BLOB投影，不调用KryoConverters链式TypeConverter。
- 保持当前Kryo ByteBuffer格式和历史兼容；建立已验证的Chain版本/AbstractBean extraVersion兼容矩阵。当前版本1是已知写入格式；version0 legacy分支必须由历史fixture确认后才允许接受；负数与未知未来版本必须拒绝。
- length必须非负，且在整数溢出/剩余字节/应用容量限制内；任何超限或截断立即失败。
- 必须完整解析AbstractBean footer字段，并验证输入恰好消费到BLOB末尾；尾随垃圾同样视为损坏。
- 不得调用initializeDefaultValues()将解码失败修补成空列表；错误必须以显式失败结果返回。
- 所有TYPE_CHAIN行必须在一个Room read transaction中完整读取并解码；只有全量成功才生成scan_complete=true。
- 每个引用ID必须能在同一一致性快照的proxy_entities中找到；不存在的ID视为数据完整性异常并阻断H3。
- 嵌套Chain不需凭名称递归猜测；扫描所有Chain行并合并每行直接引用ID，覆盖Chain对象被其他Chain引用的情况。循环/重复引用按原始引用集合记录，不擅自更改业务语义。

### 4.4 必需测试夹具

- 当前版本1空列表/单ID/多ID；
- version0历史格式（仅在有历史真实fixture时）；
- 负数版本、未知未来版本、负length、length过大；
- BLOB截断在版本/length/ID/footer任意位置；
- footer extraVersion异常、footer字符串缺失；
- 完整payload后附加尾随字节；
- chainBean为NULL或空BLOB但type=8；
- 引用不存在的ProxyEntity ID；
- Chain A引用Chain B、Chain B引用目标节点；
- 并发插入/更新Chain时扫描read transaction的一致性；
- 任一行解码失败，整体scan_complete必须为false，不得返回部分引用集合供删除使用。

## 5. Room v10精确字段与DAO核对

实体文件：`app/src/main/java/io/nekohasekai/sagernet/database/StarJumpDynamicCatalogEntity.kt`
数据库：`SagerDatabase.kt`，version=10，migration 9→10创建动态目录相关表。
schema快照：`app/schemas/io.nekohasekai.sagernet.database.SagerDatabase/10.json`。

### 5.1 Pending tombstone

现有字段：
deviceId、eventId、adminUserId、generation、resourceType、remoteGroupId、remoteNodeId、createdAt、deleteAfter、status、cleanupOutcomeJson、resultHash、canonicalizationVersion、updatedAt。

确认缺少：
pendingReasonsJson、attemptCount、lastAttemptAt、nextAttemptAt、lastErrorClass、rowVersion等字段。

### 5.2 ACK outbox

现有字段：
deviceId、eventId、adminUserId、generation、resultHash、canonicalizationVersion、cleanupOutcomeJson、attempts、lastAttemptAt、status、createdAt、updatedAt。

确认缺少：
canonicalBytes BLOB、ackConfirmedAt、lastErrorClass、rowVersion等字段。

### 5.3 DAO状态更新不是CAS

- insertPendingTombstones / insertAckOutbox使用ABORT插入。
- updateTombstoneOutcome按device/admin/event更新状态与outcome/hash/version，没有expectedStatus或rowVersion条件。
- updateAckAttempt按device/admin/event更新status/attempts/lastAttemptAt，没有expectedStatus或rowVersion条件。
- pendingTombstones按device/admin/status读取；pendingAckOutbox按device/admin/status读取。
- 目前没有H3专用Repository、原子claim/lease或ACK replay worker实现证据。

因此第746批提出的rowVersion/CAS字段具有明确的DAO缺口依据；canonicalBytes不能从cleanupOutcomeJson重新序列化替代。

## 6. 对第746批方案的修正

第746批报告曾把“先核验是否多进程”列为待办，并将单进程Mutex作为条件方案。本批已通过Manifest确认真实多进程，且QuickToggleShortcut明确在: bg写入。因此：
- 单进程Mutex方案被排除；
- H3若继续使用DataStore当前存储位置，必须使用跨进程锁并确保所有写入口共同遵守；
- 或评估将selection state迁入SagerDatabase以实现同一Room事务；
- 在协调方式和跨进程测试证明完成前，不得实施H3删除代码。

## 7. 本批实际测试与未执行项

实际完成：
- 重新下载Artifact并复核外层/内层/patch SHA；
- 外层和内层ZIP完整性检查；
- 源码解压，645个常规文件；
- AndroidManifest进程声明静态核验；
- DataStore/PublicDatabase/SagerDatabase存储路径核验；
- ChainBean、AbstractBean、KryoConverters逐行静态审查；
- Room v10 Entity/DAO/schema JSON/migration字段映射；
- selectedProxy全仓赋值搜索。

未执行：
- Android/Gradle构建；
- Room instrumentation或SQLite migration测试；
- 两进程并发/文件锁测试；
- Chain损坏BLOB解码测试；
- WorkManager恢复/ACK重放测试；
- APP↔Worker H1/H2/H3 canonical bytes互操作；
- 真机、真实D1、Worker runtime、Staging或生产验证。

## 8. 结论与安全边界

H3继续 BLOCKED / NOT FROZEN。新增确定性阻塞：APP实际多进程，选择值保存在独立PublicDatabase；进程内Mutex不足以保护H3删除临界区。必须先完成跨进程SelectionCoordinator设计与测试。

本批仅静态源码审计和文档更新；未修改APP/Worker业务代码、Room schema/migration、API、workflow、Secrets；未连接真实D1；未执行SQL/PRAGMA/DDL/DML；未部署、merge或cherry-pick；未生成APK。

## 9. 第748批建议第一优先

1. 设计并比较两种跨进程选择保护：稳定FileLock + local Mutex + PublicDatabase原子双键写入；或迁移selection state到SagerDatabase并完善备份/升级兼容。给出单一推荐方案和故障恢复边界。
2. 建立StrictChainDecoder fixture：从当前序列化器生成当前版本golden bytes，并从真实历史源码/样本确认version0格式；测试长度/截断/footer/尾随数据。
3. 根据Room v10精确字段与DAO，形成schema 11 migration diff草案和历史outbox NULL canonicalBytes处理策略；不执行migration。
4. 仍不写H3删除代码，直到跨进程选择协调和严格Chain扫描的instrumentation证据通过。
