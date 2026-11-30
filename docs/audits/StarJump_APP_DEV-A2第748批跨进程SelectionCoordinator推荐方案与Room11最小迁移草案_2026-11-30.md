# 第748批｜跨进程SelectionCoordinator推荐方案与Room v11最小迁移草案

日期：2026-11-30
批次：SJ-APP-650-DYNAMIC-GROUPS-AB-748
状态：DESIGN_RECOMMENDATION_ONLY / NO_CODE_CHANGE / H3_BLOCKED

## 1. 输入证据

承接第747批，采用已核验事实：
- Manifest存在main与: bg多个进程；QuickToggleShortcut在: bg直接写selectedProxy。
- selectedProxy与manual flag保存在PublicDatabase KeyValuePair；H3实体位于独立SagerDatabase。
- 两数据库均启用Room MultiInstanceInvalidation，但它不是互斥锁。
- selectedProxy/manual flag当前分别写入，不是一个原子双键操作。
- Chain raw列为proxy_entities.chainBean BLOB，TYPE_CHAIN=8；ChainBean版本1和AbstractBean footer格式已核验。
- Room v10 pending/outbox字段和DAO无CAS/原始canonical bytes。

## 2. 跨进程选择保护方案比较

| 方案 | 优点 | 主要代价/风险 | 结论 |
|---|---|---|---|
| A. FileLock + 每进程Mutex | 不新增数据库schema；同UID多个Android进程共享同一内部锁文件；锁随进程崩溃释放；可跨PublicDatabase与SagerDatabase操作持锁 | FileLock为协作式锁；所有写入口必须纳入；同步调用需改为IO异步；需测试取消/进程崩溃/锁竞争 | **推荐最小方案** |
| B. selection state迁入SagerDatabase | selection与H3删除可放在同一Room事务；SQLite跨进程写锁自然串行 | 需迁移旧PublicDatabase值；修改DataStore getter/setter；调整BackupFragment导入导出；处理旧版本回退与升级中断；范围更大 | 长期备选，不作为当前最小方案 |
| C. 进程内Mutex/synchronized | 改动小 | 无法保护: bg进程；已被Manifest和QuickToggleShortcut写入证据否定 | 禁止作为H3安全门禁 |

## 3. 推荐方案A具体契约

### 3.1 锁与存储

- 锁文件使用应用内部稳定路径，例如`noBackupFilesDir/starjump-selection.lock`；所有进程必须解析到同一规范文件。
- 文件在运行期间不得删除、替换或使用不同路径别名；进程退出后无需保留锁状态。
- 每个进程使用一个本地Mutex避免同进程线程对同一文件重复申请重叠FileLock；跨进程互斥由FileChannel.lock提供。
- 所有等待/阻塞锁操作放在Dispatchers.IO，不阻塞主线程；取消、超时、IOException和OverlappingFileLockException必须安全释放并返回失败。
- FileLock是协作式锁，不是对任意直接数据库写入的强制拦截；必须配合收紧DataStore.selectedProxy和selectedProxyManuallyChosen setter可见性、静态旁路检查。

### 3.2 选择写入原子性

当前两个KeyValuePair分别put，进程中断可能造成selectedProxy与manual flag不一致。Coordinator持有FileLock后，必须在一个PublicDatabase.runInTransaction中写入两项：
- selectedProxy；
- starjumpSelectedProxyManuallyChosen。

所有选择修改均通过SelectionCoordinator，禁止外部直接setter。读取快照时也在FileLock保护下同时读取两项；值类型错误、缺失且默认规则不一致或数据库读失败时fail closed。

### 3.3 API与既有语义保持

Coordinator不能把所有入口粗暴统一为“手动选择”；必须保持现有差异：
- SwitchActivity、ConfigurationFragment、QuickToggleShortcut：manual=true。
- AutoNodeStartup自动选择/fallback：manual=false；fallback还必须原子比较selectedAtStart，避免覆盖用户刚做的选择。
- MainActivity.cbSelectorUpdate：当前只写selectedProxy、不显式改manual flag，Coordinator需提供preserve-manual语义。
- GroupManager.clearGroup：现有路径将选择重置为0并置manual=false，迁移时保留既有调用语义，不借机改变产品行为。
- ProfileManager删除当前选中profile：在锁内检查目标、执行精确Room删除并同步清理selection，避免并发重新选中已删除ID。
- 选择某个profile前必须在锁内确认该profile仍存在且可选；UI旧列表点击已删除ID必须拒绝。

### 3.4 H3临界区

H3 Repository顺序固定：
1. 获取本地Mutex + 跨进程FileLock；
2. 读取selectedProxy和manual flag一致快照；
3. 开启单个SagerDatabase Room write transaction；
4. 在同一事务内raw scan所有Chain BLOB、执行严格解码、完成node/group preflight；
5. 完成精确删除、pending终态/outbox/canonicalBytes/hash写入；
6. Room事务commit；
7. 释放FileLock；
8. 事务commit后才允许发ACK网络请求。

Chain scan不能在独立read transaction完成后再另开delete transaction，否则中间可能插入/修改Chain引用。scan、preflight、delete、outbox必须位于同一Room事务快照/写事务。

FileLock不是PublicDatabase与SagerDatabase的跨库原子事务；它确保所有选择写入者共同遵守同一串行化门禁。若无法证明所有写入者均通过Coordinator，H3仍blocked。

### 3.5 必需多进程测试

- main进程选择写入与: bg进程H3清理互斥；
- : bg QuickToggleShortcut选择写入与main进程H3互斥；
- AutoNodeStartup自动fallback与手动选择交错；
- H3持锁时另一个进程选择等待；H3 commit后选择重新校验目标存在性；
- 任一进程在持锁期间被杀，锁自动释放；
- H3在Room commit前被杀，Room事务回滚；commit后被杀，outbox仍持久化；
- 锁超时、取消、文件打开失败、进程同时申请；
- selectedProxy/manual双键更新在PublicDatabase事务中保持原子；
- 静态规则确保全仓直接写入点只存在于Coordinator内部；CI grep/lint禁止新增旁路。

## 4. Chain严格解码与H3事务的合并要求

raw projection精确使用`id,type,chainBean`，筛选type=8；不要通过ProxyEntity实体TypeConverter返回ChainBean对象。
- 严格解析Chain版本和AbstractBean footer；当前版本1为已知格式。
- version0旧格式需真实历史fixture确认后再接受；负数版本、未知未来版本、负length、长度溢出、截断、footer异常、尾随字节一律失败。
- 对所有Chain行完整解码并验证引用ID存在；任何一行异常整次扫描失败。
- 全量Chain扫描、selected snapshot、preflight、删除和outbox必须在H3同一个安全临界区内；不能使用独立扫描结果跨事务删除。
- 不自动清空/替换手动选择；Chain引用/选中节点/本地未映射节点/mapping异常仍按第743批规则阻塞；Group tombstone整组fail closed。

## 5. Room v11最小迁移候选字段（仅草案）

不回改历史migration 9→10，不覆盖schema10。建议新增MIGRATION_10_11，候选字段如下：

| 表 | 新字段 | 类型/默认值 | 目的 |
|---|---|---|---|
| starjump_pending_tombstones | pendingReasonsJson | TEXT NOT NULL DEFAULT '["legacy_unclassified"]' | 多阻塞原因稳定保存 |
| 同上 | attemptCount | INTEGER NOT NULL DEFAULT 0 | preflight/cleanup尝试次数 |
| 同上 | lastAttemptAt | INTEGER NULL | 最近尝试 |
| 同上 | nextAttemptAt | INTEGER NULL | 下次重试时间 |
| 同上 | lastErrorClass | TEXT NULL | 稳定错误枚举 |
| 同上 | rowVersion | INTEGER NOT NULL DEFAULT 0 | 状态CAS |
| starjump_ack_outbox | canonicalBytes | BLOB NULL | 原始hash输入字节 |
| 同上 | nextAttemptAt | INTEGER NULL | ACK网络重试时间 |
| 同上 | ackConfirmedAt | INTEGER NULL | 服务端确认时间 |
| 同上 | lastErrorClass | TEXT NULL | 稳定错误枚举 |
| 同上 | rowVersion | INTEGER NOT NULL DEFAULT 0 | 状态CAS |

已存在字段不重复新增：outbox已有attempts、lastAttemptAt、status、resultHash、canonicalizationVersion、cleanupOutcomeJson。

### 5.1 历史outbox处理

- canonicalBytes必须保存真正参与SHA-256的字节，不得从cleanupOutcomeJson重新序列化猜测。
- 迁移新增canonicalBytes允许NULL，以保留历史行；新写入Repository必须强制非NULL并校验SHA-256(bytes)==resultHash。
- 对迁移时status仍为pending但canonicalBytes为空的旧行，候选迁移应将其转为blocked_legacy_payload并记录lastErrorClass=legacy_canonical_bytes_unavailable；不生成新hash、不ACK、不覆盖原resultHash。
- 只有有原始证据的版本化恢复流程才能解除legacy block。

### 5.2 CAS DAO

现有updateTombstoneOutcome/updateAckAttempt没有expectedStatus或rowVersion条件。schema11后状态更新应使用：
`WHERE deviceId=? AND eventId=? AND status=? AND rowVersion=?`
成功更新rowVersion=rowVersion+1，并检查影响行数恰为1；否则返回state_conflict并重新读取，禁止盲目覆盖。
ACK claim/lease还需单独评估，rowVersion CAS不能替代WorkManager unique work与数据库claim。

### 5.3 migration验收计划

- 从schema10真实导出JSON生成schema11 JSON；
- MigrationTestHelper覆盖空库、已有pending、已有outbox、已确认outbox、legacy pending、legacy outbox；
- 验证原有PK/索引/数据保留；
- 验证canonicalBytes NULL旧行不会被ACK worker选中；
- 验证新outbox必须带bytes且hash匹配；
- 验证CAS并发状态转移；
- 不执行任何真实D1 SQL；本迁移只属于APP Room。

## 6. 推荐决策与实施门禁

推荐选择A：跨进程FileLock + 每进程Mutex + PublicDatabase双键事务写入。理由：不迁移用户设置存储、不改变备份格式、不新增数据库schema，改动范围比迁入SagerDatabase小；同时能覆盖main与: bg进程。其安全性依赖所有写入路径强制使用Coordinator，必须通过静态旁路扫描和多进程instrumentation。

本批不实现FileLock、不修改DataStore、不创建Room v11 migration、不写H3删除代码。APP canonicalization仍未冻结；Worker ACK hash guard仍未实施。H3继续BLOCKED / NOT FROZEN。

## 7. 回滚与下一批

本批只更新设计文档。回滚revert本批文档提交即可。
第749批建议：先编写Coordinator与FileLock的接口/伪代码、调用点迁移顺序、锁超时和死锁测试；形成Room10→11 SQL/Entity/JSON逐字段diff草案；继续不实施业务代码，直到用户批准实施范围且H1/H2/H3 canonical bytes证据到位。
