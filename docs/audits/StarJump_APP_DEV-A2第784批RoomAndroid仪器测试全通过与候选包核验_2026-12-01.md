# 星跃 APP DEV-A2 第784批｜Room Android 仪器测试首次全通过与候选包核验

- 日期：2026-12-01
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-784
- 主仓库归档分支：main
- 候选分支：feature/starjump-app-dev-a2-rebuild
- Run #179：46557431684；Job：142335941013
- 候选 HEAD：`eb51976f63d4076a97d39419f9dda1aa7f38572a`
- Run 结果：SUCCESS

## 1. 本批范围

验证第783批采用Android Test Device（ATD）镜像的候选CI方案，确认Room仪器测试真实执行，并下载、检查候选源码/PATCH与测试报告。没有修改APP业务代码、Room schema/migration、Worker/API或生产环境。

## 2. Run #179工作流结果

全部关键步骤成功：
- 源码恢复、DEV-A1基线保留及DEV-A2 overlay应用成功。
- DEV-A1既有测试及迁移测试成功。
- Room Schema/KSP生成成功。
- Kotlin JVM单元测试及Release Kotlin compile成功。
- Room instrumentation launcher准备成功。
- Room Android instrumentation成功。
- 测试报告上传成功。
- DEV-A2 source ZIP/PATCH构建、校验和上传成功。

ATD设备日志：
- Android Test Device镜像：`google_atd`，API 30，x86_64。
- `Starting 3 tests on emulator-5554`
- `emulator-5554 Tests 3/3 completed. (0 skipped) (0 failed)`
- `Finished 3 tests on emulator-5554`
- `BUILD SUCCESSFUL in 4m 8s`

## 3. 测试报告实际解析

诊断Artifact：
- 名称：`DEV-A2-Kotlin-Test-Reports`
- Artifact ID：15445170625
- 大小：33,711 bytes
- Artifact ZIP SHA-256：`2af4aa71ed0faed627a1642e134c990575afb1496761910af850ff8a668fa9e7`

已下载并逐个解析XML：
- 8组JVM JUnit共106 tests，failures=0、errors=0、skipped=0。
- Connected Android instrumentation XML：
  - suite：`io.nekohasekai.sagernet.starjump.StarJumpRoomAtomicTransactionTest`
  - tests=3、failures=0、errors=0、skipped=0。
- 3项用例均在HTML测试报告中找到：
  1. `failedApplyRollsBackOwnershipMapAndH2ReceiptTogether`
  2. `ownershipSnapshotReadsExplicitRemoteMarkerWithLocalGroupRow`
  3. `deletingProfileGroupCascadesMapsButLeavesIndependentSyncAndOutboxRows`

因此本批Room instrumentation可以标记为TESTED_PASS（限定于该API30 ATD环境和这3项测试），不是仅凭Gradle BUILD SUCCESSFUL推断。

## 4. 候选源码与PATCH核验

候选Artifact：
- 名称：`StarJump-6.00.50-DEV-A2-Rebuilt-Candidate`
- Artifact ID：15443974538
- 大小：2,347,479 bytes
- Artifact ZIP SHA-256：`9cfe7e903d41fc72e284ab676216b4ab60975369e1803d123607f3a2b3c55508`
- 保留期：至2026-12-31（以GitHub显示为准）。

内部文件：
- `StarJump-6.00.50-DynamicGroups-AB-DEV-A2-source.zip`
  - 2,444,513 bytes
  - SHA-256：`b997d111d1be020b111bcb1caeb7c707eb7fd9768540015c3aa2eb301b5b846a`
  - ZIP共814项；根目录包含Gradle settings文件。
  - 已核实包含Room instrumentation测试、DeviceIdentity生产源文件、DeviceIdentity JVM测试。
- `StarJump-6.00.50-DynamicGroups-AB-DEV-A1-to-DEV-A2.patch`
  - 233,231 bytes
  - SHA-256：`09a82dd7c707762e2584081933486fe06233b0f90fa5845a3b2fcfb1283f86c9`
- `SHA256SUMS.txt`：已提取并确认其中source ZIP与PATCH哈希与实际文件一致。
- Artifact不包含APK；本批没有构建或上传APK。

## 5. 状态结论

- DEV-A1基线/迁移测试：TESTED_PASS（本工作流范围）。
- Room Schema/KSP：TESTED_PASS。
- Kotlin JVM：TESTED_PASS（106/106）。
- Release Kotlin compile：TESTED_PASS。
- Room Android instrumentation：TESTED_PASS（3/3，API30 google_atd）。
- DEV-A2 source ZIP/PATCH：BUILT_AND_HASH_VERIFIED。
- APK：NOT_BUILT。
- APP真机/跨Android版本：NOT_TESTED。
- device identity持久化跨进程/进程重启/损坏fail-closed：仍需独立设备级测试；现有6项为JVM测试。
- Room业务apply/H2 ACK/H3 cleanup：未实现。
- Backup restore策略A/B：待用户决定，未实施。
- H1：仍为候选状态，未冻结。
- 真实D1、Worker/API生产、APP↔Worker E2E、部署：未验证。

## 6. 安全边界与下一步

- 未连接真实D1；未执行SQL/PRAGMA/DDL/DML；未读取或修改Secrets。
- 未修改Worker/API；未部署；未合并候选分支。
- 下一批建议：检查候选source ZIP中的DeviceIdentity实现和现有进程模型，设计并实施设备级持久化/损坏fail-closed/跨进程并发测试；先确认现有`:bg`进程入口及测试可行性，避免为测试新增不必要的生产Manifest组件。
- Room事务测试通过不代表Room业务apply/H2 ACK已实现；不得扩大结论。
