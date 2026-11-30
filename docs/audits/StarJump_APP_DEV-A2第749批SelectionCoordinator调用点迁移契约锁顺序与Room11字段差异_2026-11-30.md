# 第749批｜SelectionCoordinator调用点迁移契约、锁顺序与Room v11字段差异

日期：2026-11-30
批次：SJ-APP-650-DYNAMIC-GROUPS-AB-749
状态：IMPLEMENTATION_CONTRACT_DRAFT / NO_CODE_CHANGE / H3_BLOCKED

## 1. 目标

承接第748批推荐方案，形成可供后续实施者直接使用的：
- SelectionCoordinator接口契约；
- 7类直接写入路径的逐点迁移规则；
- 多进程锁顺序、超时、取消、崩溃与死锁边界；
- Room v10→v11逐字段差异及CAS DAO草案；
- 可执行测试矩阵与实施顺序。

本批只形成设计契约，不创建Kotlin代码、migration、测试文件或workflow。

## 2. SelectionCoordinator接口契约（伪代码）

以下是接口语义草案，不是可编译实现：

```kotlin
data class SelectionSnapshot(
    val selectedProxyId: Long,
    val manuallyChosen: Boolean
)

sealed interface SelectionWriteResult {
    data class Applied(val snapshot: SelectionSnapshot) : SelectionWriteResult
    data object TargetMissing : SelectionWriteResult
    data object StateConflict : SelectionWriteResult
    data object LockUnavailable : SelectionWriteResult
    data object StorageFailure : SelectionWriteResult
}

interface SelectionCoordinator {
    suspend fun selectManual(profileId: Long): SelectionWriteResult
    suspend fun selectAutomatic(profileId: Long): SelectionWriteResult
    suspend fun selectPreservingManual(profileId: Long, updateCurrentProfile: Boolean): SelectionWriteResult
    suspend fun selectAutomaticIfCurrent(expectedSelectedId: Long, fallbackId: Long): SelectionWriteResult
    suspend fun clearSelection(): SelectionWriteResult
    suspend fun clearIfSelected(profileId: Long): SelectionWriteResult

    suspend fun <T> withStableSelection(
        block: suspend (SelectionSnapshot) -> T
    ): T
}
```

### 2.1 强制实现语义

- 每个公开方法先获取进程内Mutex，再获取跨进程FileLock。
- FileLock等待不得阻塞主线程；使用IO dispatcher及可取消的tryLock轮询/超时策略。
- 所有写操作都在同一个PublicDatabase事务中写selectedProxy与manual flag；不得两个独立put。
- selectManual：manual=true。
- selectAutomatic：manual=false；必须确认目标profile仍存在、属于允许的组且满足调用方既有可用性条件。
- selectPreservingManual：只改变selectedProxy，保留manual flag；可按MainActivity既有行为同时更新currentProfile。
- selectAutomaticIfCurrent：在锁内读取最新selection；只有当前值仍等于expectedSelectedId且manual flag允许自动切换时才更新，不能覆盖并发手动选择。
- clearIfSelected：只有当前选择精确等于profileId时才清空并置manual=false。
- withStableSelection：FileLock覆盖selection snapshot读取、整个H3 preflight、同一SagerDatabase事务commit；调用方不得在block内部再次获取同一Coordinator锁。

## 3. 逐调用点迁移契约

| 文件/入口 | 当前行为 | 迁移方法 | 必须保留的语义 |
|---|---|---|---|
| SwitchActivity.returnProfile | 设置selectedProxy、manual=true | selectManual | 成功后才更新UI/service/reload |
| ConfigurationFragment点击节点 | profileAccess局部锁内设置选择/manual=true | selectManual | profileAccess不能替代跨进程锁；保留列表UI更新顺序 |
| QuickToggleShortcut(:bg) | 设置选择/manual=true后启动或reload | selectManual | 后台进程必须使用同一FileLock文件；失败时不得继续假装选择成功 |
| AutoNodeStartup首次自动选择 | 设置节点/manual=false | selectAutomatic | 保留“仅选择已确认可用节点”条件 |
| AutoNodeStartup fallback | 若selected仍等于启动时值则fallback/manual=false | selectAutomaticIfCurrent | CAS在锁内完成，不能覆盖新手动选择 |
| MainActivity.cbSelectorUpdate | 更新selectedProxy与currentProfile，不显式改manual flag | selectPreservingManual(id,true) | 保留manual flag，不可误置true/false |
| GroupManager.clearGroup | 清空选择/manual=false并删除组内节点 | Coordinator锁内完成原有操作 | 保留现有清空语义；不得用于H3远端墓碑 |
| ProfileManager.deleteProfile/deleteProfile2 | 删除节点后若仍选中则清空 | clearIfSelected + 删除临界区 | 避免删除和选择检查之间被另一个进程重新选中 |

注：上表有8类实际入口分组（7个源码文件）；所有直接赋值应最终只保留在DataStore/Coordinator内部封装。MainActivity当前还更新currentProfile，必须显式保留。

## 4. 锁顺序与故障处理

### 4.1 唯一锁顺序

所有涉及selection与profile/group删除的操作统一按以下顺序：
1. 本进程SelectionCoordinator Mutex；
2. 跨进程FileLock（应用内部稳定路径）；
3. PublicDatabase事务（读取/原子写入selection双键）；
4. SagerDatabase Room事务（profile/chain/map/tombstone/outbox）。

禁止反向顺序：不得先持有SagerDatabase写事务，再申请FileLock或PublicDatabase事务。否则可能形成跨进程死锁。

### 4.2 锁生命周期

- lock file使用noBackupFilesDir下固定路径；主进程与: bg进程必须相同。
- 文件运行期间不删除、不替换；文件内容不承载业务状态。
- 每个进程本地Mutex防止同一JVM对同一文件重复申请重叠锁。
- 跨进程锁获取采用tryLock轮询，设置有界等待；不能获取时返回LockUnavailable并保持H3 pending。
- 所有资源在finally释放；进程被杀/崩溃时OS关闭文件描述符并释放锁。
- 锁持有期间不做网络请求、不等待用户交互、不执行长时间下载或订阅刷新。
- FileLock仅保护遵守协议的代码；DataStore直接setter必须收紧可见性，CI静态检查确保没有旁路。

### 4.3 H3锁内事务顺序

FileLock获取 → 一致读取selection双键 → SagerDatabase单一write transaction → raw Chain scan → Node/Group preflight → 精确删除 → outcome/canonicalBytes/hash outbox insert → pending CAS终态 → Room commit → 释放FileLock → 网络ACK。

如果Chain scan失败、selection读取失败、锁不可用、mapping异常或任何preflight不完整，Room transaction不执行删除、不写成功outbox、不ACK。

## 5. Room v10→v11逐字段差异草案

| 表 | v10现有字段 | v11候选新增字段 | 目的/规则 |
|---|---|---|---|
| pending tombstones | 身份、scope、generation、deleteAfter、status、outcome/hash/version、updatedAt | pendingReasonsJson TEXT NOT NULL DEFAULT '["legacy_unclassified"]' | 持久化多个blocked原因 |
| pending tombstones | 同上 | attemptCount INTEGER NOT NULL DEFAULT 0 | preflight/cleanup尝试次数 |
| pending tombstones | 同上 | lastAttemptAt INTEGER NULL | 最近尝试 |
| pending tombstones | 同上 | nextAttemptAt INTEGER NULL | 下次重试 |
| pending tombstones | 同上 | lastErrorClass TEXT NULL | 稳定错误分类 |
| pending tombstones | 同上 | rowVersion INTEGER NOT NULL DEFAULT 0 | CAS版本 |
| ACK outbox | 已有attempts、lastAttemptAt、status、resultHash、canonicalizationVersion、cleanupOutcomeJson | canonicalBytes BLOB NULL | 保存hash输入原始字节 |
| ACK outbox | 同上 | nextAttemptAt INTEGER NULL | 网络重试调度 |
| ACK outbox | 同上 | ackConfirmedAt INTEGER NULL | 服务端确认时间 |
| ACK outbox | 同上 | lastErrorClass TEXT NULL | 稳定错误分类 |
| ACK outbox | 同上 | rowVersion INTEGER NOT NULL DEFAULT 0 | CAS版本 |

### 5.1 旧数据兼容

- pending旧行默认pendingReasonsJson为legacy_unclassified，不伪造具体阻塞原因。
- canonicalBytes迁移列必须可空，避免伪造历史原始bytes。
- migration后仍为pending但canonicalBytes为空的outbox候选状态改为blocked_legacy_payload，lastErrorClass=legacy_canonical_bytes_unavailable；不允许进入pendingAckOutbox查询。
- 不从cleanupOutcomeJson重新序列化生成canonicalBytes，不改写resultHash。
- 新outbox必须非空canonicalBytes，并在同一Room事务校验SHA-256(bytes)==resultHash。
- 不改(deviceId,eventId)主键，不重建原表，不删除历史行，不回写migration9→10。

### 5.2 DAO CAS草案

pending状态更新：
`UPDATE starjump_pending_tombstones SET status=:nextStatus, rowVersion=rowVersion+1, updatedAt=:now, ... WHERE deviceId=:device AND eventId=:event AND status=:expectedStatus AND rowVersion=:expectedVersion`

outbox状态更新：
`UPDATE starjump_ack_outbox SET status=:nextStatus, rowVersion=rowVersion+1, updatedAt=:now, ... WHERE deviceId=:device AND eventId=:event AND status=:expectedStatus AND rowVersion=:expectedVersion`

DAO返回影响行数必须为1；0行表示并发状态变化，调用方重新读取，不得覆盖。所有更新都必须同时匹配adminUserId/generation身份scope，不能只依赖eventId。

## 6. 测试矩阵

### 6.1 多进程锁
- main→:bg、:bg→main双向竞争；
- 两进程同时申请，只有一个持锁；
- 同进程两个协程申请，Mutex正确排队；
- lock超时、取消、文件权限失败、磁盘异常；
- 持锁进程被杀后另一个进程可获取；
- lock file路径规范化一致，运行时不被替换；
- 所有选择写入口的直接赋值静态扫描归零。

### 6.2 选择语义
- manual select始终置true；
- automatic select置false；
- MainActivity保留manual flag；
- AutoNodeStartup fallback仅在expected ID仍匹配时成功；
- 手动选择并发发生时自动fallback不得覆盖；
- GroupManager/ProfileManager删除与H3 preflight互斥；
- 已删除profile的旧UI点击被拒绝；
- selectedProxy与manual flag双键写入故障注入保证同事务回滚。

### 6.3 H3事务
- Chain scan、preflight、delete、outbox在同一Room事务；
- 任一Chain损坏/selected/mapping错误导致整组零删除、零outbox、零ACK；
- Room commit前崩溃回滚；commit后崩溃保留outbox；
- canonicalBytes与resultHash一致性失败则事务回滚；
- CAS状态冲突不会覆盖新状态；
- ACK丢包重放使用原canonicalBytes/hash/event身份。

测试必须在Android双进程Instrumentation、Room MigrationTestHelper和WorkManager测试中运行；纯SQLite/Python模型不能替代Android多进程和Room事务验证。

## 7. 实施顺序与门禁

1. 先收紧DataStore选择setter可见性，新增Coordinator接口和静态旁路测试。
2. 实现FileLock + local Mutex + PublicDatabase双键事务写入；先做双进程锁测试。
3. 逐个迁移表中调用点，保持manual flag和fallback CAS语义。
4. 实现StrictChainDecoder/raw DAO与坏BLOB instrumentation。
5. 完成Room10→11 schema diff、MigrationTestHelper、旧outbox阻断策略。
6. 完成APP canonical bytes双端fixture后，才实施H3 Room transaction/outbox/WorkManager。
7. Worker ACK hash guard另走候选migration与隔离测试，不与APP H3实现混为一批。
8. 所有门禁通过前，H3保持BLOCKED；不允许先写删除代码后补安全测试。

## 8. 本批状态与安全边界

本批只写设计文档；未创建Kotlin/Java代码、测试代码、Room migration、Worker SQL或workflow；未执行SQL/DDL/DML；未连接真实D1；未读取Secrets/bindings；未部署、merge或cherry-pick；未生成APK。

## 9. 第750批建议

第750批先对照APP实际调用点和DataStore API形成实施前文件变更清单、兼容影响/回滚方案；然后检查H1/H2/H3 canonical bytes固定向量冻结证据。若canonicalization未冻结，先完成互操作fixture设计，不进入H3删除实现。
