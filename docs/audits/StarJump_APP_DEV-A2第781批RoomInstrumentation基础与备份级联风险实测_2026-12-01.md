# 第781批｜Room instrumentation基础与备份级联风险实测

- 日期：2026-12-01
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-781
- APP候选分支：feature/starjump-app-dev-a2-rebuild
- 当前候选HEAD：67ec5790b37d14db3698a23c210357514c4074fc
- DEV-A2验证Run #174：46534288281；当前仍IN_PROGRESS
- Run #174已完成：source overlay应用、既有DEV-A1/migration tests、Room schema/KSP生成、Kotlin unit tests与compileOssReleaseKotlin（SUCCESS）
- Run #174当前步骤：Run Room Android instrumentation tests（IN_PROGRESS）；尚无instrumentation通过证据。

## 1. 源码Artifact复核

通过GitHub Actions Run #171 Artifact 15432650152下载并解包候选源码，确认：
- 内层源码树共666个文件。
- `app/build.gradle.kts`仅有JUnit 4.13.2普通单元测试依赖；没有androidTestImplementation、room-testing、testInstrumentationRunner。
- `app/src/androidTest`目录不存在。
- `SagerDatabase` Room version=11；schema exports存在1..6和11，7..10缺失。
- 当前DEV-A2 workflow原先只运行`testOssDebugUnitTest`与`compileOssReleaseKotlin`，没有connected Android instrumentation或emulator步骤。
- Manifest中存在多个`:bg`进程组件，说明进程内Mutex不能证明跨进程device identity一致性。

## 2. Backup/import实证

读取`BackupFragment.finishImport`、`backup_rules.xml`、`backup_descriptor.xml`、`SagerDatabase.kt`与schema11：
- 旧profile import先执行`proxyDao.reset()`并导入profiles，再执行`groupDao.reset()`并导入groups。
- `starjump_remote_node_map`外键指向`proxy_entities`并ON DELETE CASCADE；`starjump_remote_group_map`外键指向`proxy_groups`并ON DELETE CASCADE。
- `starjump_admin_sync_state`、`starjump_pending_tombstones`、`starjump_ack_outbox`没有指向proxy group/entity的FK；旧profile reset可能删除remote maps，却留下同步进度、pending tombstones和ACK outbox。
- `finishImport`现有步骤没有用一个Room transaction包裹全部reset/import操作，进程中断可能留下部分恢复状态。
- Android backup rules仅显式包含数据库文件；noBackupFilesDir不在备份include清单内。device identity采用noBackupFilesDir的方向与跨设备不复制要求一致。
- 不修改旧backup import行为；策略A/B仍待用户确认。建议先采用保护性策略A（检测到StarJump同步状态时阻止旧版profile-only恢复，提示取消/采用兼容恢复路径），但该建议未获确认、未实施。

## 3. 本批实施

候选分支新增：
- `app/versions/6.00.50/DEV-A2/rebuild-overlay/app/src/androidTest/java/io/nekohasekai/sagernet/starjump/StarJumpRoomAtomicTransactionTest.kt`
  - 事务注入异常：验证remote group map与H2 sync receipt一同回滚；
  - ownership snapshot：验证显式remote marker与本地group row投影；
  - 旧profile式group删除：验证FK级联删除remote maps，但独立sync state/pending tombstone/ACK outbox仍残留。
- 更新`.github/workflows/dev-a2-rebuild-validation.yml`：
  - overlay复制包含androidTest树；
  - 临时注入AndroidJUnitRunner、AndroidX Test和Room Testing依赖；
  - 增加API 35 Google APIs x86_64 emulator步骤，运行`app:connectedOssDebugAndroidTest`；
  - 上传unit与instrumentation报告；
  - source/PATCH打包时纳入androidTest，并验证测试文件进入候选源码ZIP。

候选提交：
- workflow instrumentation接线：3250b1a72efebfafbd02e1a58ce8ff2ab67a4ce9
- 修正Gradle依赖注入换行：8bbcbf66b72f62cd1beceee957acd662586f0e4a
- 新增Room instrumentation测试：67ec5790b37d14db3698a23c210357514c4074fc

## 4. CI真实结果与失败记录

- Run #172 / 46534147206：被紧接的workflow修订提交取消；不作为测试失败。
- Run #173 / 46534192447：失败在overlay copy阶段，原因是该run触发时androidTest测试文件尚未提交，目标目录不存在；不是Kotlin/Room测试失败。之后测试文件提交触发Run #174。
- Run #174 / 46534288281：当前最新HEAD 67ec5790b37d14db3698a23c210357514c4074fc。overlay、unit tests和Release Kotlin compile已通过；emulator instrumentation步骤仍运行中。未取得instrumentation测试结果，不能标记Room instrumentation通过。
- 本批未执行真实多进程文件锁/AtomicFile并发测试；没有Room migration/schema变更。

## 5. 安全边界与下一步

- 无Room schema/Entity/DAO业务定义/migration变化；只新增androidTest测试和CI test harness。
- 未修改BackupFragment，不执行数据导入/清理，不连接真实D1，不执行SQL/PRAGMA/DDL/DML，不读取Secrets，不部署/merge，不生成APK。
- 下一步：等待Run #174完成并读取完整logs/JUnit/connected reports；若失败，按首个真实失败点修复。通过后复核候选Artifact ZIP/PATCH包含androidTest与依赖修改。
- 后续再补noBackupFilesDir AtomicFile持久化/损坏fail-closed和真正跨进程device identity测试；旧profile backup策略A/B需用户确认。
- H1职责边界建议仍待确认；H1 profile继续CANDIDATE / NOT FROZEN；不写Room业务数据/H2 ACK，H3继续BLOCKED。


## 4. Run #174最终结果与环境修正（2026-12-01补记）

- Run #174 / 46534288281最终结论：FAIL；失败步骤仅为Room Android instrumentation模拟器启动。
- 日志根因已定位：runner启动emulator时使用`-accel off`，Android Emulator明确报错：`Software CPU emulation (-accel off) is not supported. A hardware CPU accelerator is required (or set ANDROID_I_WANT_MY_TCG=yes to force TCG software emulation).`
- ADB持续报`emulator-5554 not found`，最终`Timeout waiting for emulator to boot`。因此3项Room instrumentation测试没有真正运行，不是测试断言失败。
- Kotlin unit tests与`compileOssReleaseKotlin`在同一Run中均SUCCESS；候选ZIP/PATCH步骤因instrumentation失败而跳过。
- 已在候选分支workflow instrumentation步骤添加环境变量`ANDROID_I_WANT_MY_TCG: yes`，提交：`9e8f01888a09d7576f2f55966b84dc0e6dda6409`。
- 新验证Run #175 / 46536867437已由该提交触发，当前QUEUED；等待确认TCG能否在runner上启动。若TCG超时，将评估更适合的模拟器运行环境，不会将未运行测试标记通过。
- Run #174报告Artifact ID：15435160569（仅测试报告/诊断材料，不是源码包或APK）。
