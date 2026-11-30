# 第746批｜ACK哈希冲突、Chain严格扫描、SelectionCoordinator与Room v11方案

日期：2026-11-30
批次：SJ-APP-650-DYNAMIC-GROUPS-AB-746
仓库：sxna-web/XYmonihtml
工作分支：main
本批范围：只读源码核验 + 实施前设计；不改APP/Worker业务代码、DDL、Room schema或migration。

## 1. 本批读取与基线

重新读取根目录AGENTS.md、README.md、V2.5功能基线、工具可靠性总方案、总进度、最新AI接手卡、第745批报告/会话和P2候选协议。

DEV-A2 P1候选证据继续沿用：
- APP候选提交：9c52444f684d58e3e4c685cffd0e4e5f67b423eb。
- Run 46374968606 / Artifact 15356875728。
- 内层源码ZIP SHA-256：229ab65f28777d64ac9a84f020f5e58d84d4fbdb35d9c564b5a48cf6230d57d6。
- 第745批已验证ZIP完整性；本批不重复解压或修改Artifact。

Worker候选分支：feature/starjump-worker-dynamic-groups-ab。
- main HEAD：714155071a72101848ae153a9c2f1112a06283ae。
- compare main...candidate：diverged，candidate ahead 894 / behind 816，merge base 665c978e4e8d847d6700217175187e3c5a5c7c52。
- 候选Worker文件：backend/worker/V2.5-DEV-B1-CORE-AUTH-49/Worker.js，blob 5d766c2d9c4901aa894839a6645096f1bd6de9b8，373,806字符。
- 候选DDL：tools/database_migrations/candidate_migrations/APP-GROUP-SYNC-002.sql，blob 6fd62f714d28aa867a55d98aa3f44a57b13db23e，7,620字符。
- 本批直接按候选分支ref重新fetch，Worker/DDL blob与上述候选内容匹配。候选分支大幅分叉，不允许整体merge/cherry-pick。

## 2. Worker ACK真实行为核验

直接读取候选Worker.js的appGroupsAckForDevice函数和候选APP-GROUP-SYNC-002.sql。

### 2.1 当前处理步骤

- 从query读取device_id及重复token；
- 从body读取schema_version、applied_generations、acks；
- 验证设备历史entitlement token及FREE grant管理员scope；
- 逐event验证event存在、admin scope、tombstone类型、generation精确匹配、delete_after已到；
- 通过assertStmt检查事件与设备applied_generation；
- 在同一db.batch(statements)中执行ACK插入；
- batch成功后返回ok:true，ack_count直接等于请求数组长度。

### 2.2 已确认的冲突缺口

当前Worker使用：
`INSERT OR IGNORE INTO app_device_catalog_event_acks`
没有读取已存在ACK的result_hash，也没有在插入前/同一batch中比较既有admin_user_id、generation、result_hash。候选Worker.js没有`ACK_RESULT_HASH_CONFLICT`处理分支；候选DDL也没有`trg_app_device_event_ack_hash_conflict`或等价hash冲突guard。

因此，同device/event再次提交不同result_hash时，主键冲突会被OR IGNORE吞掉；首次ACK行仍保留，但当前handler仍可能按成功路径返回HTTP 200。此行为不是协议期望的“同hash重放成功、异hash冲突”。

### 2.3 推荐最小修复设计（未实施）

保持既有主键`(device_id,event_id)`、ACK append-only和现有设备授权/事件期限校验，不改旧字段ack_count语义。增加候选增量migration，例如`APP-GROUP-SYNC-003-ACK-HASH-GUARD.sql`，不回改已归档的002文件：

- BEFORE INSERT trigger针对同device/event已存在行检查admin_user_id、generation、result_hash。
- 三字段完全相同：允许INSERT OR IGNORE按原唯一键成为幂等no-op。
- 任一字段不同：RAISE(ABORT,'ACK_RESULT_HASH_CONFLICT')，使包含该ACK的整个D1 batch失败回滚。
- Worker catch精确识别该错误并返回409、code=`ACK_RESULT_HASH_CONFLICT`；不得将其误映射成ACK_STATE_CHANGED或普通成功。
- 不只做batch前SELECT；前置SELECT与INSERT之间存在竞态，必须由同一数据库事务内的trigger/原子assert保证。
- 继续保留旧`ack_count`=请求条目数的兼容语义；不要在本次修复中将其改成“实际新增行数”。若未来需要receipt/count新语义，另立版本化协议。

实施前必须在隔离SQLite fixture验证：SQLite在INSERT OR IGNORE遇到主键冲突前仍执行BEFORE INSERT trigger；相同hash重放不报错，异hash由trigger中止；随后再在符合Batch77准入的隔离环境验证D1 batch全回滚和错误映射。当前没有运行这些测试，也没有执行DDL。

APP侧前置条件：只有当APP能在进程重启后持久化并重放同一event_id、同一canonical bytes、同一result_hash时，才可把异hash定义为客户端协议冲突。若canonicalization仍未冻结，Worker修复可先作为候选设计，不得直接启用生产行为。

## 3. Chain raw BLOB严格扫描设计

### 3.1 已知源码事实

ChainBean.proxies保存ProxyEntity ID列表，数据位于ProxyEntity Kryo BLOB。通用KryoConverters在KryoException时记录日志、初始化默认值并返回对象；ChainBean默认值可能把null proxies转为空列表。使用普通ProxyEntity DAO + TypeConverter不能证明扫描完整。

### 3.2 最小设计

新增独立raw projection/DAO，仅读取所有TYPE_CHAIN记录的id、type和原始BLOB；projection必须使用schema10导出JSON和实体@ColumnInfo核实后的真实列名，不能在未核实前硬编码猜测。raw query不得经过Room TypeConverter。

新增StrictChainReferenceScanner：
1. 在单个Room read transaction/snapshot中枚举所有Chain记录。
2. 每条记录必须有非空原始BLOB；调用与当前Kryo注册/版本完全一致的严格解码路径。
3. 严格路径不调用initializeDefaultValues吞错；KryoException、非法版本、长度越界、负长度、截断、无法完整消费输入或解码异常均返回scan_failed。
4. 只在全部Chain行完整解码后才返回scan_complete=true及引用ProxyEntity ID集合。
5. 引用目标不存在、Chain记录类型/数据形状异常、DAO读取中断时均作为完整性异常fail closed。
6. 对目标node/group的preflight只能使用scan_complete=true的结果；扫描不完整绝不等价于“没有引用”。

全局扫描所有Chain行可以覆盖嵌套Chain对象自身的直接引用；仍须通过fixture验证Chain-to-Chain嵌套、循环/重复ID和版本兼容行为。不得自行假定最大链深度、长度上限或重复ID语义，先依据实际序列化格式与数据库容量制定边界。

### 3.3 必需Room instrumentation

- 正常空Chain、单节点Chain、多节点Chain；
- Chain引用目标节点；
- Chain A引用Chain B，Chain B再引用目标节点；
- 重复引用ID；
- BLOB为空/截断/随机字节；
- 未知版本、负长度、超长长度、长度与实际字节数不符；
- 引用ID不存在；
- 扫描期间插入/更新Chain，验证read transaction快照一致性；
- 任一行失败时整体scan_complete=false，不返回可供删除的“部分安全结果”。

## 4. SelectionCoordinator全覆盖设计

### 4.1 已确认写入入口

第745批P1源码静态搜索确认selectedProxy写入/清空散落在：
- SwitchActivity；
- ConfigurationFragment；
- MainActivity；
- QuickToggleShortcut；
- AutoNodeStartup（自动选择/fallback分支）；
- GroupManager；
- ProfileManager。

ConfigurationFragment现有局部profileAccess锁不覆盖其他路径；全仓没有统一SelectionCoordinator。

### 4.2 推荐统一入口

引入单一SelectionCoordinator，拥有selectedProxy与selectedProxyManuallyChosen的全部写入权。外部调用者不再直接写DataStore属性，只调用明确方法：
- selectManual(proxyId)：手动选择并置manual=true；
- selectAutomatic(proxyId)：自动选择并置manual=false；
- clearForExplicitUserAction(reason)：仅用户明确动作允许清空；
- clearAfterProfileRemoval(profileId)：先验证当前选择确属被删除profile，再按既有产品语义处理；
- withStableSelectionSnapshot(block)：获取统一锁、读取最新选择快照，在整个H3 Room preflight与Room commit期间保持锁。

所有上述7类路径逐一改为Coordinator调用。Coordinator内部才可访问DataStore写入API；代码审计/测试应禁止其他模块直接写selectedProxy或manual flag。

### 4.3 竞态与多进程门禁

- 同一进程内可用单例Coordinator + Mutex串行化选择写入和H3删除临界区；锁必须从读取选择快照前持有到Room事务commit后释放。
- 不能只在DataStore updateData调用时短暂持锁，否则preflight结束与Room commit之间仍可能改变选择。
- 必须核对AndroidManifest及所有Service/Activity/Provider/Worker的android:process设置，证明没有其他进程绕过单例Mutex。
- 若存在多进程或无法证明单进程，进程内Mutex不足；必须改用可跨进程协调的持久化选择状态/锁方案（优先评估把选择状态迁入Room并纳入同一事务），不能声称Coordinator已经覆盖。
- DataStore与Room无法组成同一事务；锁是串行化边界，不是跨库原子事务。锁持有期间若DataStore读取失败、锁超时或状态不一致，整次H3 preflight失败关闭。
- 用户手动选择不得被后台自动fallback覆盖；manual=true时AutoNodeStartup必须遵守既有手动选择优先级。

### 4.4 必须覆盖的并发测试

每个原写入入口都要验证：选择写操作先拿锁则H3看到新选择并阻塞；H3先拿锁则选择写入等待Room commit后执行。再覆盖锁取消、协程异常、进程重启、DataStore读取失败、profile/group删除并发和手动选择不被自动fallback覆盖。

## 5. Room schema v11最小候选字段映射（不执行）

当前Room v10已有pending tombstone与ACK outbox实体；不应为“看起来完整”而无条件增加字段。建议先生成schema diff，再按以下候选缺口评审：

| 实体 | 候选字段 | 用途 | 迁移注意 |
|---|---|---|---|
| Pending tombstone | pendingReasonsJson TEXT | 持久化多个blocked原因，采用严格枚举、去重、稳定排序 | 旧pending行不能伪装成无原因；迁移时标记legacy_unclassified |
| Pending tombstone | attemptCount INTEGER | 持久化尝试次数 | 默认0，不回填虚构次数 |
| Pending tombstone | lastAttemptAt INTEGER NULL | 最近尝试时间 | 旧记录保持NULL |
| Pending tombstone | nextAttemptAt INTEGER NULL | 下次可重试时间 | 旧记录保持NULL，恢复逻辑需显式安排 |
| Pending tombstone | lastErrorClass TEXT NULL | 结构化错误分类，不存敏感异常原文 | 只存枚举/稳定分类 |
| Pending tombstone | rowVersion INTEGER | 状态CAS版本 | 新增时0，每次状态变更+1 |
| ACK outbox | canonicalBytes BLOB NULL | 保存实际参与SHA-256的原始字节 | 旧记录不可从JSON猜测重建；NULL必须阻止盲目重放 |
| ACK outbox | ackConfirmedAt INTEGER NULL | 记录服务端确认时间 | 仅确认成功后写入 |
| ACK outbox | lastErrorClass TEXT NULL | 结构化网络/协议错误分类 | 不保存token或完整响应敏感内容 |
| ACK outbox | rowVersion INTEGER | 状态CAS版本 | 每次状态变更+1 |

说明：
- 以上为候选字段，不代表已确定需要全部新增；先核对Room v10完整Entity、DAO、schema JSON、migration及已有等价字段。
- pendingReasonsJson应严格解析为受限枚举集合；若未来需要按reason SQL筛选，再考虑独立子表，不在本轮扩大。
- canonicalBytes是hash输入的唯一可信重放材料；不得用cleanupOutcomeJson重新序列化后冒充原字节。新outbox写入时必须在同一Room事务内校验SHA-256(canonicalBytes)==resultHash。
- 迁移后历史outbox若canonicalBytes为空，标记为legacy不可验证/blocked，不生成新hash、不ACK、不覆盖旧resultHash；只能通过有证据的版本化恢复流程处理。
- 不改变现有(deviceId,eventId)主键；候选Worker用crypto.randomUUID生成event_id，候选DDL以event_id全局主键，APP仍需在每次查询/状态转移中校验adminUserId与generation。
- schema 11是否必要取决于字段映射结果；如现有字段可复用，则不做无意义migration。

## 6. H3事务、WorkManager与ACK重放边界

在第744批状态机基础上，专用H3 Repository必须：
1. 通过SelectionCoordinator持有稳定选择临界区；
2. 获取严格Chain扫描结果；
3. 对Node/Group执行精确scope与整组fail-closed preflight；
4. 同一Room事务内删除精确映射对象、写terminal outcome和canonical bytes/hash outbox、推进pending状态；
5. Room commit后才发网络ACK；
6. 网络失败/响应不确定时只重放持久化canonicalBytes/resultHash/event_id/admin/generation，不重新生成；
7. ACK成功后再CAS标记ack_confirmed及ackConfirmedAt；
8. blocked事件不产生terminal outcome，不创建成功ACK，不推进到ack_confirmed。

WorkManager需使用稳定unique work name和数据库CAS/lease防止多worker重复处理；只靠WorkManager unique name不足以代替DAO原子claim。ACK worker要求网络约束；启动恢复必须能从Room outbox恢复，不依赖内存队列。

## 7. 本批测试状态

实际完成：
- GitHub main/candidate分支compare；
- 候选Worker.js与APP-GROUP-SYNC-002.sql按分支ref重新读取；
- 直接定位ACK函数插入SQL、catch错误映射、返回字段；
- 直接检查Worker/DDL中ACK_RESULT_HASH_CONFLICT和hash guard是否存在。

静态核验结果：Worker候选ACK仍INSERT OR IGNORE；Worker.js无ACK_RESULT_HASH_CONFLICT；候选DDL无ACK hash trigger。event_id生成/DDL主键结论沿用第745批补充核验。

未执行：
- Node/SQLite/Miniflare/workerd测试；
- D1真实或隔离运行时测试；
- Android/Gradle/Room instrumentation；
- Chain损坏BLOB测试；
- SelectionCoordinator并发测试；
- WorkManager重启/重试测试；
- APP↔Worker canonical bytes/hash互操作；
- 真机、Staging或生产验证。

## 8. 安全边界、回滚与结论

本批只新增/更新设计文档，不修改Worker.js、APP源码、Room schema、migration、API、workflow或Secrets；未连接真实D1；未执行SQL/PRAGMA/DDL/DML；未部署、merge、cherry-pick或生成APK。

H3继续 BLOCKED / NOT FROZEN。阻塞项：
1. Chain raw BLOB严格扫描与Room instrumentation未实现/验证；
2. APP已确认多进程；SelectionCoordinator尚未统一覆盖全部写入入口，进程内Mutex不足，跨进程协调未实现/验证；
3. Room v10字段与canonical bytes稳定持久化尚未完成最终schema diff；
4. APP端canonicalization未冻结，不能安全启用Worker异hash409；
5. Worker候选ACK hash guard未实现/测试。

文档回滚：revert本批文档提交；无数据库/业务代码回滚动作。

## 9. 第747批建议第一优先

先完成纯只读核对与最小测试设计：
1. 从P1 ZIP实际源码核对AndroidManifest进程声明、ProxyEntity raw BLOB列名、Kryo注册/serializer输入消费边界、Room v10 schema JSON与所有DAO字段。
2. 输出逐文件SelectionCoordinator接管清单和禁止直接写入的静态检查规则。
3. 为ACK hash guard准备隔离SQLite测试夹具和增量candidate migration文本草案，但不执行migration、不修改Worker handler。
4. 只有上述证据和APP canonical bytes固定向量齐全后，才评审是否进入APP/Worker实现阶段。


## 第747批补充更正｜Manifest确认多进程

第746批将单进程Mutex作为“需先核验进程模型”的条件方案。第747批直接读取DEV-A2 Artifact的AndroidManifest后确认QuickToggleShortcut、QuickEnable/DisableShortcut、ProxyService、VpnService、TileService、BootReceiver和Room MultiInstanceInvalidationService均使用: bg进程；QuickToggleShortcut在: bg直接写selectedProxy/manual flag。选择值位于PublicDatabase，H3对象位于独立SagerDatabase。

因此进程内Mutex方案不适用于当前APP。必须改用跨进程共享锁覆盖selection snapshot至Room commit，或把选择状态迁入SagerDatabase并处理备份/升级兼容。详见第747批报告：docs/audits/StarJump_APP_DEV-A2第747批多进程选择竞态Chain严格解码与Room10字段实证审计_2026-11-30.md。第746批报告中原“单进程Mutex”条件方案由本补充覆盖，不得按旧建议实施。
