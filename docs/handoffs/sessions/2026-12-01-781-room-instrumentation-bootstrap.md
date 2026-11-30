# 第781批会话记录｜Room instrumentation基础与备份级联风险实测

- 日期：2026-12-01
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-781
- APP候选HEAD：67ec5790b37d14db3698a23c210357514c4074fc
- Run #174：46534288281；截至归档时IN_PROGRESS。

## 实际执行
1. 下载并解包Run #171候选Artifact 15432650152；检查DEV-A2 Gradle配置、Manifest、Room schema、BackupFragment、backup rules和workflow。
2. 发现无androidTest目录、无AndroidJUnitRunner、无Room Testing依赖；旧CI只有JVM JUnit和Release Kotlin compile。
3. 发现profile import重置proxy_entities/proxy_groups会通过FK cascade删除remote maps，但独立sync_state/pending/outbox可能残留；现有import不在单一Room事务内。
4. 新增Room instrumentation测试：事务回滚、ownership group marker投影、profile式group删除后的FK级联/孤儿协议状态。
5. 更新DEV-A2 CI：复制androidTest、注入AndroidJUnitRunner与AndroidX/Room测试依赖、启动API35 x86_64 emulator、运行connectedOssDebugAndroidTest、上传报告，并确保androidTest进入source/PATCH。
6. Run #173失败是触发时测试文件尚未提交导致copy目录不存在；Run #174已包含测试文件。Run #174的Kotlin unit tests与Release Kotlin compile已成功，emulator instrumentation仍进行中。

## 未执行
无真实多进程AtomicFile锁验证；无backup import代码改动；无Room schema/migration变化；无真实D1、SQL、Secrets、部署、merge、Room业务写入、ACK、cleanup或APK。

## 下一步
1. 核验Run #174最终状态与完整报告；若失败修复首个真实失败点。
2. 成功后核对source ZIP/PATCH包含androidTest和依赖配置。
3. 补AtomicFile持久化/损坏恢复/跨进程identity测试。
4. 旧profile backup策略A/B待用户确认；H1职责推荐待确认，H1不冻结。


## 补记：Run #174最终诊断与下一次重试

- Run #174最终FAIL，唯一失败步骤为Room Android instrumentation模拟器启动。
- 原因：`reactivecircus/android-emulator-runner`在该GitHub runner上以`-accel off`启动模拟器，emulator提示软件CPU仿真未授权；日志明确建议设置`ANDROID_I_WANT_MY_TCG=yes`。随后ADB找不到emulator-5554并超时。
- 因模拟器未启动，三个Room instrumentation用例没有执行；不得登记为测试通过或测试断言失败。
- JVM tests、Room schema/KSP生成、Release Kotlin compile均成功。候选源码/PATCH打包步骤被跳过。
- 已提交workflow修正：`9e8f01888a09d7576f2f55966b84dc0e6dda6409`，在instrumentation action步骤设置`ANDROID_I_WANT_MY_TCG: yes`。
- Run #175 / 46536867437已触发，状态QUEUED。下一步先等待并核对Run #175模拟器启动与真实测试结果，再继续源码Artifact核验。
- Run #174诊断报告Artifact：15435160569；不是源码包、APK或发布产物。
