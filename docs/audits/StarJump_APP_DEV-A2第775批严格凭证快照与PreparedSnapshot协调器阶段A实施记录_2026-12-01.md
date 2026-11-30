# 第775批｜严格凭证快照与 PreparedSnapshot 协调器阶段A实施记录

- 日期：2026-12-01
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-775
- 状态：CODE_COMMITTED / CI_NOT_YET_VERIFIED / ROOM_WRITE_NOT_STARTED
- APP候选分支：feature/starjump-app-dev-a2-rebuild
- APP最新观察HEAD：7dbc02aa915191bb1818f1bcef52a746be8087ce
- Worker候选分支：feature/starjump-worker-dynamic-groups-ab
- Worker最新观察HEAD：7c98184bfc0f830ab8dbb87a0dbec2639cd8c73f
- 主归档分支：main

## 1. 本批范围

按第774批设计报告开始第775批阶段A：严格读取本地entitlement token、核验Worker metadata/catalog scope、构造Plan-bound per-admin H1 PreparedSnapshot，并提供唯一的只读同步协调器入口。

本批不做Room snapshot写入，不创建H2 receipt，不发送ACK，不执行H3 cleanup；不修改Worker生产代码或D1 schema，不读取Secrets，不部署，不merge/cherry-pick。

## 2. APP候选分支已提交内容

### 2.1 严格凭证快照

文件：app/versions/6.00.50/DEV-A2/rebuild-overlay/app/src/main/java/io/nekohasekai/sagernet/starjump/StarJumpEntitlementStore.kt

readAllStrict改为：
- 读取本地所有保留的entitlement rows，不再仅按本地status=active过滤；过期/撤销状态的本地token仍可能是Worker设备授权行在purge/cleanup窗口内的证明。
- DAO读取异常返回ENTITLEMENT_STORE_UNAVAILABLE，不得被表示为成功空列表。
- 任意token解密失败，整份凭证快照失败；不返回部分token集合。
- 校验adminUserId格式、token非空/无首尾空白/长度≤200。
- token重复、行数超过Worker body上限100均fail closed。
- 原readAll()保留为旧UI便利接口；同步必须调用readAllStrict()。

相关提交：812617f66e473513031db9f998f0c021af380346。

### 2.2 Worker metadata/catalog scope闭包

文件：app/versions/6.00.50/DEV-A2/rebuild-overlay/app/src/main/java/io/nekohasekai/sagernet/starjump/StarJumpCatalogPreflight.kt

新增校验：
- catalog admin IDs不重复且格式合法；
- metadata.admin_user_ids必须与active_admin_user_ids集合一致；
- active/expired/free admin集合并集必须恰好等于catalog admin集合；
- metadata.admin_user_id在active集合为空时必须为null，否则必须属于active集合；
- active entitlements admin集合必须与active admin集合一致；expired entitlements admin集合必须与expired admin集合一致；
- active/expired entitlement IDs不能重复；
- Worker返回的active/expired admin必须由本地完整凭证快照中的admin IDs支持；本地过期/已purge残留凭证可多于当前返回catalog，不要求反向相等。

这与Worker49当前metadata结构一致：admin_user_ids代表active admins；catalogs由active、expired、FREE grant admin并集构成。

相关提交：9eecf625ec4b2246a9fd725392108d35a7f4fde3、7be3fdadd5a0331e04c2aefc666976611351afac。

### 2.3 唯一只读协调器

新增文件：app/versions/6.00.50/DEV-A2/rebuild-overlay/app/src/main/java/io/nekohasekai/sagernet/starjump/StarJumpCatalogSyncCoordinator.kt

职责：
1. 调用readAllStrict获取完整凭证快照；
2. 将所有保留token放入Groups V2 body请求；
3. 调用StarJumpApi.groups；
4. 将同一凭证快照的admin IDs、同一response、同一显式ownership输入交给StarJumpCatalogPreflight；
5. 成功返回Ready(PreparedSnapshot)，失败返回稳定Rejected errorCode；
6. 不返回或记录token，不写Room、不ACK、不创建cleanup任务。

prepareFrom是纯内存测试入口；prepare(context,...)才执行严格凭证读取和Groups V2网络请求。existing ownership必须由调用方从显式remote map读取，不得按名称/URI推断。

相关提交：6d130e3eaf8ee93d146de9c776adc635711a8b3a。

### 2.4 测试覆盖

- StarJumpCatalogPreflightTest：当前文件读取到23个@Test。
- StarJumpCatalogSyncCoordinatorTest：当前文件读取到5个@Test。
- 新增覆盖：保留revoked/expired proof token、DAO读取失败、解密失败、空token、无效admin、token长度/数量上限、重复token、FREE-only/expired-only目录、metadata/catalog scope闭包、本地credential admin约束、stale local token admin、card_groups_error、nodes_complete、Plan-bound H1与协调器拒绝路径。
- 测试文件提交：7dbc02aa915191bb1818f1bcef52a746be8087ce。

上述数字是源码中@Test注解数量，不代表测试已经运行或通过。

## 3. Worker候选分支状态

Worker候选HEAD 7c98184bfc0f830ab8dbb87a0dbec2639cd8c73f包含ACK handler mock修正：
- 同device/event重复ACK且identity/hash一致仍幂等；
- 同device/event不同admin/generation/result_hash返回H3_ACK_RESULT_HASH_CONFLICT；
- 混合batch发生hash冲突时整批失败，不写入新event；
- 与候选DDL immutable hash trigger预期对齐。

本批未修改Worker代码；该commit的CI结果尚未取得。

## 4. 当前核验与限制

- APP候选workflow文件dev-a2-rebuild-validation.yml配置push到feature/starjump-app-dev-a2-rebuild且overlay路径变化时触发。
- 当前可用GitHub commit-workflow查询未返回上述最新commit关联的workflow run记录；这不证明workflow失败，也不证明成功。未取得run ID/job steps前，CI状态保持NOT VERIFIED。
- 本批没有执行本地Gradle/Android build，也没有执行新JUnit；没有Room instrumentation、真机、APP↔Worker真实端到端、真实D1、workerd/生产验证。
- APP H1 profile仍CANDIDATE / NOT FROZEN；PreparedSnapshot仅为阶段A内存产物，不得用于Room receipt/H2 ACK。
- 目前Coordinator没有UI/Activity/Worker调用者；existing ownership由调用方提供，尚未建立Room read-only ownership loader。
- APP acknowledge()响应device_id/applied_admin_count/ack_count严格校验仍未实现。
- Room原子应用、H2 ACK replay策略、server tombstone与device-local absence分离、H3 raw ChainBean BLOB scanner与跨进程SelectionCoordinator proof仍未完成。

## 5. 下一步

1. 先取得APP最新候选push workflow的实际run/job结果；失败时按日志定位，不盲目重跑。
2. 对Worker最新7c981 commit取得对应CI结果，确认handler mock与SQLite DDL conflict guard同向。
3. 复核当前Room DAO的显式ownership读取能力，设计只读ownership loader；不得按名称/URI匹配。
4. 评估Coordinator是否需先校验deviceId再解密凭证，并增加API请求失败/异常脱敏测试。
5. 在H1冻结前，PreparedSnapshot仍只可用于测试与候选预检；不写Room、不创建H2、不ACK、不cleanup。

## 6. 永久边界

- 真实D1 default-deny；不连接真实D1、不执行SQL/PRAGMA/DDL/DML。
- 不读取Secrets/bindings，不部署Worker/APP，不merge/cherry-pick。
- 不把源码测试数量或CI配置说成测试通过；不把SQLite/Node说成真实D1；不把compile-only说成APK或真机安装验证。
- 不覆盖用户手动节点、其他订阅来源、其他管理员数据；不按name/URI认领远端ownership。
