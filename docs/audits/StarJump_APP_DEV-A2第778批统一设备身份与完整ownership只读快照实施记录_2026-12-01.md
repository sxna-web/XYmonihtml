# 第778批｜统一设备身份与完整ownership只读快照实施记录

- 日期：2026-12-01
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-778
- 状态：CODE_COMMITTED / CI_PENDING / ROOM_WRITE_NOT_STARTED
- APP候选分支：feature/starjump-app-dev-a2-rebuild
- APP当前HEAD：b9841d5e0c62cd2f2752d6e096db50671481fb03
- Run #171：46529808716，归档时IN_PROGRESS
- Worker候选HEAD：7c98184bfc0f830ab8dbb87a0dbec2639cd8c73f

## 1. 本批范围

按第777批设计，实施两个只读/基础设施准备项：
1. 统一跨进程device identity provider，避免主进程和:bg进程首次启动时各自生成不同device ID；
2. 将完整显式Room ownership rows（含本地group/proxy映射）从只读DAO一路绑定到PreparedSnapshot，供未来事务内重验。

本批没有Room业务写入、H2 receipt/ACK、H3 cleanup、Entity/schema/migration变化；不连接真实D1，不读Secrets，不部署，不merge/cherry-pick。

## 2. Device identity provider

新增：app/versions/6.00.50/DEV-A2/rebuild-overlay/app/src/main/java/io/nekohasekai/sagernet/starjump/StarJumpDeviceIdentity.kt

实现：
- 使用context.noBackupFilesDir下的AtomicFile作为唯一权威device ID存储；
- 使用独立lock文件和FileChannel.lock跨进程串行化首次创建；
- 使用AtomicFile startWrite/finishWrite和fd.sync保证崩溃安全写入；
- @Synchronized处理同一进程多线程重入，文件锁处理不同进程；
- 原starjump SharedPreferences device_id只作为首次迁移候选与兼容镜像；
- 现存文件损坏、ID格式无效、文件/锁不可用时fail closed，不生成第二个ID继续访问；
- noBackupFilesDir不会进入Android Auto Backup；现有backup_rules.xml和backup_descriptor.xml仅包含数据库文件，SharedPreferences也不在当前备份include范围内。

新增/修改：
- overlay新增ActivationActivity.kt，deviceId()改为调用StarJumpDeviceIdentity.getOrCreate(this)；redeem/links不再独立生成ID。
- 新增StarJumpDeviceIdentityTest.kt，6项纯逻辑测试覆盖legacy迁移候选、生成新候选、数据库/存储权威值优先、非法存储值拒绝、非法候选拒绝和存储错误不降级。
- 测试源码计数不代表跨进程文件锁已在真机/Instrumentation实测；本批尚未建立该测试。

提交：
- provider初始版本（PublicDatabase方案，后经备份审查撤回）：c5365efc730ecc3477607fba2975ffbcd7ef0bba。
- ActivationActivity接线：660a6c1e19fc9e1f0cb2bb7bf47f68e6383d231a。
- identity tests：c4b7d2870405ef9938dafd29c5af2ebb2ec99c81。
- 修订为noBackupFilesDir AtomicFile/file lock：67f78a9b998b458c246131d2598e327eda407aa0。
- 修复跨进程同时创建noBackupFilesDir目录的mkdir race：b9841d5e0c62cd2f2752d6e096db50671481fb03。

### 2.1 PublicDatabase方案撤回原因

曾短暂评估PublicDatabase.KeyValuePair作为identity authority，但进一步检查发现：
- 自定义settings backup导出所有KeyValuePair；
- settings import会reset整个KeyValuePair表；
- 把deviceId放入该表可能将ID复制到其他设备，或在settings import时删除。
因此该方案已撤回；最终候选改用noBackupFilesDir文件锁，不修改PublicDatabase/KeyValuePair schema。

## 3. 完整ownership snapshot

### 3.1 DAO只读投影

文件：app/versions/6.00.50/DEV-A2/rebuild-overlay/app/src/main/java/io/nekohasekai/sagernet/database/StarJumpDynamicCatalogEntity.kt

新增轻量projection：
- StarJumpRemoteGroupFlagsRow(id, starJumpRemote, starJumpBuiltIn)；
- StarJumpRemoteProxyMembershipRow(id, groupId)；
- StarJumpRemoteOwnershipRows扩展为group maps、node maps、group flags、proxy membership四组数据。

ownershipRowsForDevice(deviceId)在同一@Transaction中：
1. 读取该device所有显式group maps；
2. 读取该device所有显式node maps；
3. 按localGroupId查询group marker；
4. 按localProxyId查询proxy groupId。
本地proxy查询只投影id/groupId，不加载ProxyEntity协议字段或ChainBean BLOB。

DAO提交：1c99bf76b7d3e4099744c0ab506ab85dd10adede。

### 3.2 Store完整性校验

StarJumpRemoteOwnershipStore现在返回OwnershipSnapshot，包含原始map rows与本地轻量关联行，并校验：
- 所有map均属于请求device；
- admin/group/node IDs格式合法；
- localGroupId/localProxyId为正值且不重复；
- generation非负；
- 每个group map必须有对应本地ProxyGroup；
- ProxyGroup必须starJumpRemote=true且starJumpBuiltIn=false；
- 每个node map必须有对应ProxyEntity；
- ProxyEntity.groupId必须等于对应remote group map的localGroupId；
- 缺行、外部device、重复ID、marker错误、orphan/mismatched node均整体fail closed；
- 合法空ownership允许通过。

Store提交：18e46d66b12144ef689a135e55c59568bf6dacf2。

### 3.3 PreparedSnapshot绑定

- StarJumpPreparedSnapshot新增ownershipSnapshot字段。
- Preflight验证ownership snapshot deviceId与请求device一致，snapshot中的group/node keys必须与Planner输入的ExistingRemoteOwnership完全一致。
- Coordinator.prepare要求ownership、ownershipSnapshot均完整成功；在Groups V2网络请求前完成ownership读取，之后把同一ownership snapshot传入prepareFrom/Preflight。
- PreparedSnapshot现在同时携带同一次预检的snapshot、Plan、H1 receipts和完整只读ownership rows。
- 仍没有Room apply调用者，也没有Room写入。

提交：
- Preflight binding：4575e4613e1584155b06560e61ee7339e72cbae1。
- Coordinator strict snapshot：63d3761d7359919c0a238ef891369c74f1978fb5。
- device/scope mismatch tests：38e64a3fdcea73b5dfabd6a1acf63e708d4f3e90。
- Store local marker/proxy relationship tests：f88948f5eff6d0949edef0fba8657bd094c10ad8；snapshot ID assertions：14d9a7d852de909206e69ce9105f1d16695d1ff5。

## 4. 测试源码计数与CI状态

当前新增测试源码：
- StarJumpDeviceIdentityTest：6个@Test；
- StarJumpRemoteOwnershipStoreTest：11个@Test；
- StarJumpCatalogPreflightTest：26个@Test。

连同原有其余测试，当前预期总数106项；这是源码注解计数，不是运行结果。

CI：
- Run #170 / 46529253200针对较早的PublicDatabase provider版本，因后续push concurrency cancel-in-progress最终CANCELLED，不作为通过/失败证据。
- 最新Run #171 / 46529808716，HEAD b9841d5e0c62cd2f2752d6e096db50671481fb03，归档时IN_PROGRESS；Job 142240600980正在执行Prepare native build and Android SDK。
- 必须以Run #171最终job、JUnit XML、Room/KSP schema、Release compile和source/patch round-trip结果为准。

## 5. 风险与未完成

- noBackupFilesDir文件锁当前只有纯逻辑JUnit覆盖；真实多进程首次启动竞争、AtomicFile损坏恢复与进程崩溃恢复尚未instrumentation验证。
- Coordinator目前仍由调用方传入deviceId；未来Worker/后台调用方必须使用同一StarJumpDeviceIdentity.getOrCreate(applicationContext)。
- ownership snapshot现在包含local IDs/marker/parent关系，但未来apply事务仍须在事务内重新读取并与PreparedSnapshot快照比较，防止网络请求期间ownership变化。
- H1 profile仍CANDIDATE / NOT FROZEN；不得写Room业务数据/H2 ACK。
- 旧profile backup import策略A/B仍待用户确认；不得按name/URI重认领旧组。
- Room原子apply、H2 ACK响应device/count核验、local-only absence语义、Chain raw BLOB scanner、SelectionCoordinator和H3 cleanup均未实现。

## 6. 下一步

1. 先核验Run #171最终状态；若失败按首个真实错误修复，不跳过schema/KSP/compile/test。
2. 若通过，下载candidate/test artifacts并核验JUnit XML与SHA。
3. 之后补真实多进程device identity instrumentation测试和Room ownership snapshot一致性测试。
4. 在H1冻结、备份恢复策略确认、Room instrumentation准备完成前，不进入Room业务写入/H2 ACK/H3 cleanup。

## 7. 永久边界

不连接真实D1、不执行SQL/PRAGMA/DDL/DML、不读取Secrets、不部署、不merge/cherry-pick；不把CI/纯JUnit/SQLite验证说成真机或Room instrumentation；不删除手动节点、其他来源或其他管理员数据；ownership只来自显式remote map。
