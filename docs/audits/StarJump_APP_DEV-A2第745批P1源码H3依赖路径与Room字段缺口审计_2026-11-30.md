# 第745批｜DEV-A2 P1源码H3依赖路径与Room字段缺口审计

日期：2026-11-30
批次：SJ-APP-650-DYNAMIC-GROUPS-AB-745
仓库：sxna-web/XYmonihtml
基线分支：feature/starjump-app-dev-a2-rebuild
基线提交：9c52444f684d58e3e4c685cffd0e4e5f67b423eb
Run：46374968606；Artifact：15356875728
外层Artifact ZIP SHA-256：4fd83d145a93cd8d924828f98549178e22806ae08c21b3b0c9c4ca47008a5374
内层源码 ZIP SHA-256：229ab65f28777d64ac9a84f020f5e58d84d4fbdb35d9c564b5a48cf6230d57d6
DEV-A1→DEV-A2 PATCH SHA-256：928500955634bdb31a4afb315a14b642b252abfd918345f4fdf0615e074c4c80

## 1. 本批目标与范围

按第744批交接要求，实际下载并核验P1 Artifact本体，逐项检查ChainBean数据实际存放位置、DAO可扫描路径、反序列化失败语义；DataStore.selectedProxy及selectedProxyManuallyChosen全部写入入口；Room v10 pending tombstone/ACK outbox实体、主键、索引、DAO能力；WorkManager任务类型及H3 cleanup/ACK实际调用链。

本批只做源码静态核验和文档归档，不修改APP/Worker业务代码、数据库schema或生产环境。

## 2. Artifact身份与完整性核验

实际下载GitHub Actions Artifact 15356875728。外层ZIP包含DEV-A2源码ZIP、DEV-A1→DEV-A2 PATCH和SHA256SUMS.txt。实际核对外层ZIP、内层源码ZIP、PATCH的SHA-256，全部与归档记录及SHA256SUMS匹配；内层源码ZIP完整性通过，共784个条目。

## 3. ChainBean实际存储与扫描路径

源码事实：
- app/src/main/java/io/nekohasekai/sagernet/fmt/internal/ChainBean.java:16-19：ChainBean以List<Long> proxies保存被引用的ProxyEntity ID。
- 同文件:40-59：序列化写入版本、列表长度和每个Long ID；反序列化按长度逐项读回。
- app/src/main/java/io/nekohasekai/sagernet/database/ProxyEntity.kt:46-74：ChainBean是ProxyEntity字段之一，type为TYPE_CHAIN；链式配置仍是一条proxy_entities记录。
- ProxyEntity.kt:161-180：Room TypeConverter根据type调用KryoConverters.chainDeserialize。
- KryoConverters.java:49-60,153-157：通用反序列化捕获KryoException后只写日志，随后调用initializeDefaultValues并返回对象；ChainBean默认初始化会把null proxies改为空列表。
- ProxyEntity.Dao.getAll()（ProxyEntity.kt:495-500）能读取全部ProxyEntity，但会经过上述TypeConverter。
- ChainSettingsActivity.kt:191-203展示了既有嵌套chain引用检查形态。

关键风险：
当前Kryo反序列化失败可能被吞掉并返回默认/部分初始化ChainBean。若H3直接使用proxyDao.getAll()后检查chainBean.proxies，损坏BLOB可能表现为空列表，误判为“无Chain引用”。这与第743批扫描不完整必须fail closed规则冲突。

实施前必须：
1. 新增raw BLOB projection，直接读取所有ProxyEntity的id/type及Chain BLOB原始字节；不依赖会吞掉KryoException的TypeConverter判断scan_complete。
2. 提供严格Chain decoder；任何KryoException、非法版本、负长度/超大长度、截断、尾随垃圾或列表项不完整都明确失败，不得initializeDefaultValues后当空列表。
3. 只有所有type=TYPE_CHAIN行均成功严格解码，才返回scan_complete=true和引用ID集合；否则整次H3 preflight blocked。
4. 用Room instrumentation覆盖正常、空列表、嵌套chain、截断BLOB、错误版本、非法长度等情况。

当前没有Chain专用DAO、raw BLOB projection或严格扫描结果类型的实现证据。

## 4. selectedProxy写入路径审计

P1全量源码搜索DataStore.selectedProxy赋值，定位到：
- ui/SwitchActivity.kt:28-29：手动切换并设置manual=true。
- ui/ConfigurationFragment.kt:1581-1585：在局部profileAccess锁内切换并设置manual=true。
- ui/MainActivity.kt:446-449：选择器回调直接写selectedProxy/currentProfile。
- QuickToggleShortcut.kt:70-78：快捷开关启停路径直接改选择并设置manual=true。
- bg/AutoNodeStartup.kt:124-125、144-146：自动选择/fallback并设置manual=false。
- database/GroupManager.kt:57-62：clearGroup直接清空选择。
- database/ProfileManager.kt:100-115：删除profile后若当前选中则清空选择。

说明：全量rg命中14行，其中含条件读取；直接赋值分布于上述7个文件、8类代码路径（含AutoNodeStartup两个分支、QuickToggle两个分支、ProfileManager两个删除入口）。selectedProxyManuallyChosen有9处直接赋值。全仓搜索SelectionCoordinator定义/引用为0处。

ConfigurationFragment的profileAccess.withLock只保护该片段局部选择路径，不覆盖SwitchActivity、MainActivity、QuickToggleShortcut、AutoNodeStartup、GroupManager和ProfileManager，不能作为全局竞态协调器。

结论：当前无法证明从读取选择状态到Room删除事务commit期间，所有选择写入都被同一协调器串行化。根据用户确认规则，selectedProxy可能指向目标时必须保留节点并pending；H3不能安全删除。

## 5. Room v10字段/主键/DAO缺口

源码位置：
- StarJumpDynamicCatalogEntity.kt:72-95 pending tombstone实体；
- 同文件:97-118 ACK outbox实体；
- 同文件:120-180 DAO；
- SagerDatabase.kt:19-34 database version=10；
- 同文件:72-153 MIGRATION_9_10创建相关表和索引；
- app/schemas/io.nekohasekai.sagernet.database.SagerDatabase/10.json为schema10导出快照。

Pending tombstone已有：deviceId、eventId、adminUserId、generation、resourceType、remoteGroupId、remoteNodeId、createdAt、deleteAfter、status、cleanupOutcomeJson、resultHash、canonicalizationVersion、updatedAt。

未见独立字段：多值pendingReasons、attemptCount/lastAttemptAt/nextAttemptAt、lastErrorClass、严格preflight扫描状态/版本、terminal outcome不可变锁定字段。现有status可承载状态名，但没有证据证明支持第744批多阻塞原因集合与CAS状态机。

ACK outbox已有：deviceId、eventId、adminUserId、generation、resultHash、canonicalizationVersion、cleanupOutcomeJson、attempts、lastAttemptAt、status、createdAt、updatedAt。

缺口：没有canonicalBytes/raw canonical payload bytes专用列；cleanupOutcomeJson虽可保存JSON文本，但当前没有canonicalizer或写入契约证明它必然与canonical bytes逐字节等价；没有明确ackConfirmedAt字段；outbox重放同一canonical bytes/hash尚无业务调用实现。

复合主键疑点：
Pending与Outbox主键均为(deviceId,eventId)，adminUserId只是普通字段；P2 H3身份字段含device_id+admin_user_id+event_id。若Worker event_id仅保证管理员范围内唯一，同设备不同管理员相同event_id会发生本地主键冲突。当前APP源码和本批证据没有证明event_id在同一device范围全局唯一。
实施前必须从Worker event创建与协议中确认：若event_id保证同设备全局唯一，补充双端测试并冻结；若只在admin范围唯一，Room PK需包含adminUserId并评估schema migration。本批不擅自假设，也不修改schema。

DAO已有pending/outbox插入更新、查询和状态更新方法，插入策略ABORT；有精确node/group map删除方法。但没有pending reason集合更新/CAS版本更新、按完整device/admin/event scope的唯一状态转移、canonical bytes冲突比较、读取所有Chain原始BLOB并严格解码、H3专用事务Repository/cleanup worker的实现证据。

## 6. WorkManager与H3业务调用链

当前发现的WorkManager业务任务是bg/SubscriptionUpdater.kt中的UpdateTask，用于订阅自动更新。未发现H3 tombstone cleanup worker、ACK replay worker、H3 pending扫描/启动恢复业务调用。StarJumpApi.kt仍只有redeem、resolve、links、version，没有Groups V2 GET或ACK方法。Room实体/DAO存在不等于H3功能已接线。

## 7. 影响分析与实施前置清单

| 项目 | 当前证据 | 实施前要求 |
|---|---|---|
| Chain引用扫描 | 全表DAO存在，但通用Kryo converter吞掉KryoException | raw BLOB projection + strict decoder + Room instrumentation |
| 选择状态竞态 | 多处写入路径，SelectionCoordinator全仓0处 | 统一选择入口/协调器覆盖全部路径并做并发测试 |
| pending阻塞状态 | status字段存在，无pendingReasons/attempt/nextAttempt等明确字段 | 对照协议补齐字段；评估schema 11 |
| outbox原始凭证 | hash/version/outcome JSON存在，无canonical bytes专用字段 | 固定字节持久化方案及重放测试 |
| 事件唯一键 | PK(deviceId,eventId)，缺admin维度 | 确认Worker event_id全局唯一，或升级复合主键 |
| H3事务 | Room transaction能力存在，无H3 repository | 设计专用transaction与故障注入测试 |
| WorkManager | 仅订阅更新worker | 完成状态/重试契约后再新增唯一H3恢复任务 |
| ACK网络 | APP API无Groups V2/ACK | P2冻结后实施双端transport/API，禁止单边接线 |

建议顺序：先建立Chain raw scanner/strict decoder测试；再统一SelectionCoordinator并迁移全部选择写入口；根据协议决定Room schema 11字段和主键并准备迁移影响/回滚方案；完成H1/H2/H3双端canonical bytes与固定向量；最后实现H3 transaction/outbox/WorkManager/ACK。

## 8. 测试与安全边界

实际完成：外层Artifact ZIP完整性与SHA-256、内层源码ZIP完整性与SHA-256、PATCH SHA-256、源码全量静态搜索与逐文件行号核对、schema10字段/索引/主键读取。

未执行：Android/Gradle构建、Room instrumentation、Chain坏BLOB故障注入、SelectionCoordinator并发测试、WorkManager重启/重复调度测试、H3 canonicalizer/ACK API/APP↔Worker互操作、真机、真实D1、生产Worker运行验证。

未连接真实D1；未执行SQL/PRAGMA/DDL/DML；未读取Secrets/bindings；未修改APP/Worker业务源码、Room schema/migration、API、workflow；未部署、merge或cherry-pick；未生成APK。

## 9. 本批结论

H3继续BLOCKED / NOT FROZEN，当前三个硬阻塞：
1. Chain扫描不能依赖会吞掉KryoException的TypeConverter；
2. selectedProxy有多条绕过局部锁的写入路径，尚无全局协调器；
3. Room v10没有明确pending reason/重试字段与原始凭证持久化证据，事件主键admin scope也待Worker唯一性契约确认。

因此本批没有写H3删除代码，也没有新增Room migration。先补严格扫描和选择协调器方案，再决定schema变更。

## 10. 回滚与下一批

本批只更新文档。回滚可revert第745批文档提交；Artifact仅下载到临时工作目录，没有改动仓库二进制文件或用户本地文件。

第746批唯一首要任务：
- 对照Worker候选源码确认event_id唯一性作用域和ACK幂等响应；
- 形成Chain raw scanner与严格Kryo解码器最小实现设计/测试夹具；
- 形成SelectionCoordinator改造清单，逐个接管上述所有路径并明确锁/协程/跨进程策略；
- 根据结果提出schema 11最小迁移草案，但不执行迁移、不改业务代码，直到影响分析/回滚和测试方案完整。


## 11. 补充核验｜Worker event_id唯一性（同日追加）

在本批首次归档后继续只读核对Worker候选分支，确认候选HEAD仍为69e6d87861c065d03075be92b98b7bd32f7e8679；读取Worker.js blob 5d766c2d9c4901aa894839a6645096f1bd6de9b8及候选migration blob 6fd62f714d28aa867a55d98aa3f44a57b13db23e。

实际源码证据：
- Worker newId()使用crypto.randomUUID().replace(/-/g, "")；appCatalogEventStatements和appCatalogBulkNodeEventStatements均使用newId()生成event_id。
- APP-GROUP-SYNC-002候选DDL中app_admin_catalog_events以event_id为全局PRIMARY KEY，并另有UNIQUE(event_id,admin_user_id,generation)；device ACK表PRIMARY KEY(device_id,event_id)，并通过(event_id,admin_user_id,generation)复合外键绑定原始事件。
- 因此Room pending/outbox以(deviceId,eventId)为主键与当前候选Worker的UUID event ID生成方式及候选DDL设计相符；此前“adminUserId未入PK”的风险应降级为需由双端fixture/集成测试持续验证的身份完整性约束，不再列为当前硬阻塞。adminUserId仍必须在查询、payload、scope校验和H3 canonical payload中逐项匹配。

同时确认Worker ACK handler仍使用INSERT OR IGNORE，未比较既有result_hash；同device/event异hash重放可能保留首次hash却返回成功。该问题与Room PK是否包含adminUserId不同，仍是ACK端必须解决的独立幂等冲突问题。

**修订后的当前硬阻塞：**
1. Chain BLOB扫描需要raw projection与严格decoder，不能依赖吞掉KryoException的TypeConverter。
2. selectedProxy所有写入入口尚未统一到SelectionCoordinator。
3. Room v10 pending/outbox缺少明确多值pending reason/重试调度和原始canonical bytes稳定持久化证据；是否升级schema需先完成字段映射与回滚设计。

本补充仅为候选Worker/DDL静态读取；没有运行Worker测试、SQLite/D1、没有执行SQL/DDL，也没有修改Worker/APP业务代码。
