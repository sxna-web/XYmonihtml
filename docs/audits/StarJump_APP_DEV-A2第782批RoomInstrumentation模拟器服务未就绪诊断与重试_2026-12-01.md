# 第782批｜Room instrumentation模拟器服务未就绪诊断与重试

- 日期：2026-12-01
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-782
- APP候选分支：`feature/starjump-app-dev-a2-rebuild`
- Run #175：46536867437
- Run #175候选HEAD：`9e8f01888a09d7576f2f55966b84dc0e6dda6409`
- Run #175最终结论：FAIL；失败发生在Android instrumentation安装被测APP之前，Room用例实际执行数为0。

## 1. Run #175证据

- DEV-A1源码恢复与overlay应用：SUCCESS。
- DEV-A1既有测试和迁移测试：SUCCESS。
- Room schema/KSP生成：SUCCESS。
- Kotlin JVM单元测试：106/106通过，0 failures、0 errors、0 skipped。
  - StarJumpCatalogPreflightTest：26/26
  - StarJumpCatalogSyncCoordinatorTest：5/5
  - StarJumpCatalogV2Test：24/24
  - StarJumpDeviceIdentityTest：6/6
  - StarJumpH1CanonicalizerTest：11/11
  - StarJumpRemoteNodeParserTest：10/10
  - StarJumpRemoteOwnershipStoreTest：11/11
  - StarJumpSnapshotApplyPlannerTest：13/13
- `compileOssReleaseKotlin`：SUCCESS。
- Room Android instrumentation：FAIL，0 tests executed。
- 候选源码/PATCH打包与上传：SKIPPED；本Run没有新候选源码Artifact，也没有APK交付Artifact。

### 失败原始证据

Run #175日志显示模拟器在TCG软件仿真下进入了ADB可见阶段，但Android Framework服务未正常就绪：

- 多屏服务广播报错：`cmd: Can't find service: activity`。
- Android Test APK安装失败：`Failed to install split APK(s)`。
- 关键错误：`package install-create ... returns error 'Unknown failure: cmd: Can't find service: package'`。
- Connected test结果XML明确为 `tests="0" failures="0" errors="0"`，并记录 `AndroidTestApkInstallerPlugin` 在安装被测APK前失败。

因此Run #175是模拟器系统服务/启动环境故障，不是Room测试断言失败；0 tests不能记为通过。

## 2. 报告工件

- Run #175诊断Artifact：15434794565
- Artifact名称：`DEV-A2-Kotlin-Test-Reports`
- 大小：28,721 bytes
- Artifact ZIP SHA-256：`75494f8c258d586440eeb87ee7720c1c4f482376e655e34ad1fd51a4a54b8bd3`
- 已下载并解析全部JUnit XML；总计106项，全部通过。
- 该Artifact只包含测试报告和connected测试诊断，不是源码ZIP、PATCH或APK。

## 3. 候选workflow修正

Run #175后，候选分支workflow提交：

- Commit：`d6ad2899716f22d7fb53a99200d83cbfaad8d783`
- 文件：`.github/workflows/dev-a2-rebuild-validation.yml`
- 新Blob SHA：`8a7d30a9d675618c25054d9462070ee6afb493b0`

修正内容：
1. Android Emulator API level由35调整为30；本批Room数据库测试不依赖API 35专属行为，降低TCG下系统启动负担。
2. 显式设置无窗口、无音频、无启动动画、软件图形渲染、禁用快照，并限制模拟器资源为4GB内存/2核。
3. 将模拟器等待上限设为120秒。
4. 在Gradle instrumentation前增加最多36轮、每轮5秒的系统服务就绪探测，要求 `cmd package list packages` 与 `am get-current-user` 均可执行；未就绪时停止，不再把系统未启动误报成业务测试失败。

提交后已重新读取workflow文件，确认API 30与服务就绪门禁已保存。

## 4. Run #176重试状态

- Run #176：46541003828
- Commit/HEAD：`d6ad2899716f22d7fb53a99200d83cbfaad8d783`
- 触发方式：候选分支push自动触发。
- 归档时状态：IN_PROGRESS；尚无最终结论。

## 5. 安全边界与下一步

- 本批只修改候选分支CI workflow；未改APP业务逻辑、Room Entity/DAO/schema/migration或Worker。
- 未连接真实D1、未执行SQL/PRAGMA/DDL/DML、未读取Secrets、未部署、未合并候选分支。
- 未生成新的DEV-A2源码ZIP/PATCH；未生成APK。
- 下一步第一优先：轮询Run #176，检查Android服务就绪探测、instrumentation安装和三项Room测试的真实结果；成功后核验源码/PATCH Artifact和SHA。
- 若API 30仍不能启动，停止盲目调参，评估不依赖Android Emulator的Room测试替代方式（例如隔离Robolectric测试）；在验证等价性前不得将其替代为已通过的设备级测试。
- 后续仍需补充device identity跨重启持久化、损坏fail-closed和真实跨进程并发初始化证据。
- Backup restore策略A/B仍待用户确认；不得擅自修改旧profile导入行为。
- H1仍CANDIDATE / NOT FROZEN；Room业务原子apply/H2 ACK未实现，H3 cleanup继续BLOCKED。
