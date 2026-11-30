# 第776批｜Room远端ownership只读加载器与阶段A CI验收

- 日期：2026-12-01
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-776
- 状态：STAGE_A_CI_PASS / OWNERSHIP_LOADER_CI_PASS
- APP候选分支：feature/starjump-app-dev-a2-rebuild
- APP当前观察HEAD：8708871cb6cd62d7da1f7b5a761d8e13a46c1fd1
- Worker候选分支：feature/starjump-worker-dynamic-groups-ab
- Worker当前观察HEAD：7c98184bfc0f830ab8dbb87a0dbec2639cd8c73f
- 主归档分支：main

## 1. 本批目标与边界

继续第775批阶段A，先核验实际APP/Worker CI；随后检查Room显式remote ownership DAO，并实现只读、fail-closed ownership loader，使唯一Coordinator不再要求调用方自行传入ownership集合。

本批不写Room业务数据、不修改Room schema或migration、不创建H2 receipt、不发送ACK、不执行H3 cleanup；不修改Worker/DDL/API，不连接真实D1，不读取Secrets，不部署，不merge/cherry-pick。

## 2. 第775批阶段A CI实际验收

### APP DEV-A2 Run #153

- Run：46524356095
- Job：142221281718（rebuild-and-test）
- HEAD：13bdf6b2122263b60575dc401a786a81a1d0795b
- 结论：SUCCESS
- Actions：https://github.com/sxna-web/XYmonihtml/actions/runs/46524356095
- 关键步骤：DEV-A1恢复工件、overlay应用、Python测试、Room schema生成、Kotlin单元测试、compileOssReleaseKotlin、source/patch apply round-trip、ZIP校验与Artifact上传全部SUCCESS。
- Kotlin测试报告Artifact：15429950175；candidate Artifact：15428913157。
- 下载后核对JUnit XML：
  - StarJumpCatalogPreflightTest：23 tests / 0 failures / 0 errors / 0 skipped；
  - StarJumpCatalogSyncCoordinatorTest：5 / 0 / 0 / 0；
  - StarJumpCatalogV2Test：24 / 0 / 0 / 0；
  - StarJumpH1CanonicalizerTest：11 / 0 / 0 / 0；
  - StarJumpRemoteNodeParserTest：10 / 0 / 0 / 0；
  - StarJumpSnapshotApplyPlannerTest：13 / 0 / 0 / 0。
- 合计86项JUnit，0 failures、0 errors、0 skipped。
- Release Kotlin compile：SUCCESS；这是compile-only，不是APK构建。
- candidate Artifact外层ZIP：2,331,548 bytes；SHA-256 3d9bd7be0117141d92f5660751321570da91abbad7e0a37bc6549e9511ac2e09。
- 内层DEV-A2源码ZIP：2,433,863 bytes；SHA-256 70d8bc915e136431db9da9c5afeb20a4fbe5dac5e69025b8306c72009631485c。
- PATCH SHA-256 3be893c57ad98a0b5f215b85d8896c40a0d4023a0e9580297bcfa63a1d92d173。
- 外层/内层ZIP完整性、SHA256SUMS和关键Coordinator/测试路径均已本地核对通过。
- Artifact只包含DEV-A2源码ZIP、DEV-A1→DEV-A2 PATCH与SHA256SUMS，不是APK。

### Worker49 Run #328

- Run：46520776000；Job：142208629426。
- HEAD：7c98184bfc0f830ab8dbb87a0dbec2639cd8c73f。
- 结论：SUCCESS。
- Actions：https://github.com/sxna-web/XYmonihtml/actions/runs/46520776000
- SQLite-only schema invariants、immutable H2/H3 receipt conflict guards、Worker bulk event SQL、Protocol66 CARD、Batch49 Worker syntax/handler integration及dynamic group ordering步骤均SUCCESS。
- 这是候选分支隔离测试，不是Cloudflare D1/生产Worker runtime验证。

## 3. Room ownership DAO审计

文件：app/versions/6.00.50/DEV-A2/rebuild-overlay/app/src/main/java/io/nekohasekai/sagernet/database/StarJumpDynamicCatalogEntity.kt

已确认：
- starjump_remote_group_map主键为(deviceId, adminUserId, remoteGroupId)，localGroupId另有唯一索引；
- starjump_remote_node_map主键为(deviceId, adminUserId, remoteGroupId, remoteNodeId)，localProxyId另有唯一索引；
- node map有指向group map的复合外键；
- 原DAO仅有按admin/group读取方法，没有一次性读取指定device的完整group/node ownership projection；
- SagerDatabase已有starJumpDynamicCatalogDao()，Room版本为11。

## 4. 本批APP候选代码变更

### 4.1 DAO只读投影

同一文件新增：
- remoteGroupMapsForDevice(deviceId)；
- remoteNodeMapsForDevice(deviceId)；
- ownershipRowsForDevice(deviceId)，使用@Transaction保证两个投影来自同一只读事务；
- 新增StarJumpRemoteOwnershipRows投影类型。

没有增加Entity、字段、索引或migration；Room schema版本保持11。

DAO提交：4465fb11ae1111f3e0cabfc69327292c0e3c7ada。

### 4.2 fail-closed ownership store

新增：app/versions/6.00.50/DEV-A2/rebuild-overlay/app/src/main/java/io/nekohasekai/sagernet/starjump/StarJumpRemoteOwnershipStore.kt

- 仅从显式remote map行构造ExistingRemoteOwnership；
- 不根据name、URI、starJumpRemote标记或本地row ID推断远端归属；
- DAO失败不会降级成空ownership；
- 验证device/admin/group/node身份、local ID正值、generation非负、map key唯一、local group/proxy ID唯一；
- node map必须存在对应显式group map父项；
- 外部设备行、orphan node map、身份或唯一性异常均整体拒绝；
- 合法空projection允许通过，供真正没有历史remote map的新设备使用。

Store提交：599b9fb82c1c34fa049b8baa0f826ddf862fd43a。

### 4.3 Coordinator唯一入口接线

文件：app/versions/6.00.50/DEV-A2/rebuild-overlay/app/src/main/java/io/nekohasekai/sagernet/starjump/StarJumpCatalogSyncCoordinator.kt

prepare(context, base, deviceId)现在先校验deviceId，再读取strict entitlement snapshot，再读取同device显式ownership，之后才请求Groups V2并进入prepareFrom。调用方不再能传入任意ownership集合。

prepareFrom仍是internal纯内存测试seam；本批仍没有Room写入、ACK或cleanup。

Coordinator提交：291e67e3d017815ba6db1d76bd64b44e2296e9c2。

### 4.4 测试源码

新增StarJumpRemoteOwnershipStoreTest.kt，7项测试覆盖：
- 只从显式map构造keys；
- 合法空ownership；
- DAO读取异常fail closed；
- 无效device ID在DAO前拒绝；
- 外部device行拒绝；
- orphan node map拒绝；
- local group/proxy ID冲突拒绝。

测试文件提交：8708871cb6cd62d7da1f7b5a761d8e13a46c1fd1。

## 5. 最新候选CI状态

- 新HEAD：8708871cb6cd62d7da1f7b5a761d8e13a46c1fd1。
- Run #157：46525538238；Job：142225476001；结论SUCCESS。
- Actions：https://github.com/sxna-web/XYmonihtml/actions/runs/46525538238
- Room schema/KSP、Kotlin unit tests、compileOssReleaseKotlin、source/patch round-trip、ZIP integrity与Artifact upload全部SUCCESS；Build LibCore AAR因缓存命中而SKIPPED。
- 下载JUnit XML并逐项解析：原有六套86项 + StarJumpRemoteOwnershipStoreTest 7项 = 93项；0 failures、0 errors、0 skipped。
- 测试报告Artifact：15429337311；candidate Artifact：15429302450。
- 外层Artifact ZIP：2,336,273 bytes；SHA-256 54b3d52a0bcb3ce53cdf322c83b30bb7ed572e83333bb6fd55255b260deb0af8。
- 内层DEV-A2源码ZIP：2,436,978 bytes；SHA-256 74582567d38135d80031eb1fa6546f1167fd29334e9137443389b9da9889c170。
- PATCH：205,075 bytes；SHA-256 fa3c9f35b8977de13c9c09cd96d008400b69b9c2686745e10fb470ed3bd64cb5。
- 外层/内层ZIP integrity、SHA256SUMS、DAO/Store/Coordinator及新增测试路径均已本地复核通过；源码ZIP有805个条目。
- 该Artifact仍是源码ZIP/PATCH，不是APK；compileOssReleaseKotlin不等于APK构建或真机验证。
- Run #154/#155/#156因同一branch concurrency cancel-in-progress在连续提交时被取消；不作为通过或失败证据。

## 6. 风险、限制与下一步

- Run #157已SUCCESS；93项JUnit均通过，Room/KSP schema、Release compile、patch round-trip、ZIP integrity与Artifact SHA均已核验。
- 目前只完成ownership只读读取；尚无Room原子应用器。
- 备份导入会丢失remote map而可能保留sync state/outbox的历史问题仍未解决；不得按name/URI重新认领。
- device ID跨进程稳定性仍需审计；当前Coordinator只接收调用方传入deviceId。
- ACK响应device_id/applied_admin_count/ack_count严格核验尚未实现。
- server tombstone与device-local absence仍必须分离；无event_id不得伪造ACK。
- H1 profile仍CANDIDATE / NOT FROZEN；Room snapshot/H2 ACK/H3 cleanup仍未启动。
- 下一步：形成Room原子应用独立影响分析、事务边界、旧备份/恢复兼容策略、故障注入与回滚计划；未经独立审查不写Room业务数据。

## 7. 永久安全边界

- 真实D1 default-deny；不连接真实D1，不执行SQL/PRAGMA/DDL/DML。
- 不读取Secrets/bindings，不部署APP/Worker，不merge/cherry-pick。
- 不把Actions/SQLite/Node验证说成真实Room instrumentation、真实D1、Cloudflare Worker runtime或真机验证。
- 不把compile-only说成APK；本批Artifacts是源码ZIP/PATCH，不是APK。
- 不删除/覆盖手动节点、其他订阅来源或其他管理员数据；ownership只接受显式remote map。
