# 星跃 APP DEV-A2 第790批：DeviceIdentity隔离存储Instrumentation与Run186验证

日期：2026-12-01

## 结论

Run #186（46573648779）最终 SUCCESS，Job 142393741859。原始执行因下载/解压Android NDK被取消后，单Job重跑成功；这不是测试断言失败。API 30 google_atd x86_64模拟器上，`app:connectedOssDebugAndroidTest` 实际执行并以 BUILD SUCCESSFUL 结束；首次Room instrumentation成功，第二次备用模拟器重试跳过。

## 候选变更

- 候选分支：`feature/starjump-app-dev-a2-rebuild`
- Run head SHA：`b9c98fa051e1d66ff32360444d22710917ddfd2d`
- DeviceIdentity隔离Instrumentation文件：`app/src/androidTest/java/io/nekohasekai/sagernet/starjump/StarJumpDeviceIdentityStorageTest.kt`
- 新增用例：
  - `isolatedDirectoryPersistsOneIdentityAcrossCalls`
  - `isolatedLegacyPreferenceIsMigratedIntoTheFileStore`
  - `invalidIsolatedPersistedIdentityFailsClosed`
- 测试使用每次唯一UUID临时目录和独立Preferences，并仅清理自己的隔离目录/Preferences；不触碰生产DeviceIdentity文件。
- 生产接口默认值仍保持 `applicationContext.noBackupFilesDir` 和 `starjump` Preferences；隔离参数仅供测试注入。

## CI证据

- Kotlin单元测试与Release Kotlin编译：通过（日志包含两处 BUILD SUCCESSFUL）。
- Room Android instrumentation：`app:connectedOssDebugAndroidTest` 通过；attempt 1 success，attempt 2 skipped。
- 候选源码ZIP/PATCH构建、ZIP完整性、PATCH apply/check、SHA256SUMS校验：通过。
- Source ZIP明确包含新增 `StarJumpDeviceIdentityStorageTest.kt`。
- 报告Artifact：15452438524，36,520 bytes，外层Artifact ZIP SHA-256：`8647e97f8b1dac2b6f7c2908981577846f9f3380b7653126a0119c23672eaaa9`。
- 候选Artifact：15452373790，2,349,074 bytes，外层Artifact ZIP SHA-256：`3ba4d2ec2a60cddd868303c08c207e3d22ed0f0518cd11f56308aa1f26126833`。
- Artifact链接：
  - https://github.com/sxna-web/XYmonihtml/actions/runs/46573648779/artifacts/15452438524
  - https://github.com/sxna-web/XYmonihtml/actions/runs/46573648779/artifacts/15452373790
- 上述摘要是GitHub上传的外层Artifact ZIP摘要，不是内部Source ZIP/PATCH各自摘要。产物是源码ZIP/PATCH及测试报告，不是APK；本批没有生成APK。

## 尚未证明

- 新增的三个隔离存储测试证明同进程持久化、legacy迁移、无效持久化值fail-closed；它们不等于真实主进程与`:bg`进程并发测试。
- 尚未证明两个Android进程相同UID/不同PID、同步并发调用时仅产生一个身份、杀死后台进程后出现新PID并读回相同身份。
- Run186 Release Manifest检查通过，但当前尚无完整双进程探针；不得将其描述为“含双探针时Release隔离已验证”。

## 第791批计划：双进程探针与CI并行化

1. 增加debug-only主进程与`:bg` Messenger探针，IPC返回identity、PID、UID及进程名。
2. Instrumentation创建唯一隔离目录/Preferences，通过同步屏障并发调用；断言相同UID、不同PID、相同identity及单份持久化文件。
3. 真实终止后台PID，确认旧PID退出，再启动/绑定并确认新PID不同且读回同一identity；仅unbind/rebind不算重启。
4. Release merged Manifest明确断言两个探针Service类名均不存在；含debug探针的Release排除必须实际构建验证。
5. 评估把静态/迁移检查、JVM测试、Android instrumentation拆分为Jobs；先由准备Job生成并传递共享源Artifact，JVM与模拟器测试并行，候选打包等待所有必需Job，最终汇总门禁失败时整体失败。模拟器仍保持单Runner/单实例，避免资源争用；不重复执行完整原生构建。
6. 在Run186结束且记录归档后再修改同一concurrency group workflow，避免取消正在执行的验证。

## 安全与范围边界

未连接真实D1；未执行SQL/PRAGMA/DDL/DML；未读取Secrets；未修改或部署Worker/API；未合并候选分支；未执行真机或生产E2E。H1仍为CANDIDATE / NOT FROZEN；Room业务apply、H2 ACK、H3 cleanup仍未实现；Backup restore策略A/B仍待用户决定。
