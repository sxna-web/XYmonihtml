# 星跃 APP DEV-A2 第789批：隔离存储接口与Run185验证结果

日期：2026-12-01  
候选分支：`feature/starjump-app-dev-a2-rebuild`  
候选HEAD：`b098e29e0ebcccdc7c28c50f96ffe1945b069ebb`

## 本批变更

- `StarJumpDeviceIdentity.getOrCreate` 增加可选 `storageDirectory` 与 `preferencesName` 参数。
- 默认参数仍使用原有 `applicationContext.noBackupFilesDir` 与 `starjump` Preferences，生产默认存储行为未改变。
- 该接口为后续Instrumentation提供唯一临时目录和独立Preferences入口；本批尚未实现主进程/:bg Messenger探针，也未执行真实跨进程竞争或进程重启验证。
- workflow提交 `b098e29e0ebcccdc7c28c50f96ffe1945b069ebb`：首次Room模拟器Instrumentation失败时，启动全新模拟器重试；两次均失败才使Job失败。

## Run #183 / #184 / #185

- Run #183（`46569086353`）因Kotlin源文件注释中误写字面量 `\\n` 导致编译失败；已在 `13d92d8a5384344d7c3af81c2316552c77960cd0` 修复为真实换行。
- Run #184（`46569847814`）Kotlin单元测试、Release编译和Release Manifest检查通过；Room instrumentation因ADB属性读取超时、Gradle报告Unknown API Level / No compatible devices connected而未执行，候选打包步骤跳过。此为模拟器基础设施失败，不是Room断言失败。
- Run #185（`46571675918`）最终SUCCESS；Job `142384083327`。首次Room instrumentation尝试成功，备用模拟器重试未触发。
- Run #185成功步骤包括：DEV-A1恢复与overlay、迁移测试、Room schema生成、Kotlin单元测试、Release Kotlin编译、Release merged Manifest探针排除检查、Room Android instrumentation、候选source ZIP/PATCH构建、patch round-trip、ZIP内容及SHA256校验。
- Room schema 11 JSON生成并验证（31,048 bytes）。
- Release merged Manifest确认不包含 `StarJumpDeviceIdentityProbeService`。注意：本次候选源码尚无该debug探针文件，因此该门禁仅证明当前Release Manifest未包含该名称；尚不能证明“含有debug探针的源码构建时，Release变体仍能排除探针”。
- 候选Artifact：ID `15451910102`，2,347,402 bytes，Artifact ZIP SHA-256 `c817dbdd4cda0e5ca10758e49b5f2be53f9e672c700ae90bbe8103f0466fe7aa`，保留至2026-12-31。
- 测试报告Artifact：ID `15451008427`，33,578 bytes，Artifact ZIP SHA-256 `61b26b0b13ada9956abbab695dc1b8d8fb2f7cb432233f5addf12fb5b14596c1`，保留至2026-12-08。
- Artifact是源码ZIP/PATCH和测试报告，不是APK；本批没有构建APK。Artifact ZIP摘要不是内部Source ZIP或PATCH的独立SHA，不能混用。

## 结论与未完成事项

- 隔离存储参数改动已通过Run185的Kotlin编译与现有测试。
- 当前没有真实跨进程测试证据；尚未证明相同UID、不同PID、并发创建唯一身份、:bg进程真实终止后重启并读回同一身份。
- 当前没有设备文件损坏、截断、legacy迁移的隔离目录Instrumentation覆盖。
- H1仍为CANDIDATE / NOT FROZEN；Room业务apply、H2 ACK、H3 cleanup仍未实现；Backup restore策略A/B待用户决定。
- 后续CI提速：评估把源码/迁移静态检查、JVM单元测试、Android模拟器测试拆成有明确依赖的并行Jobs；避免多个模拟器争用同一Runner，并通过最终汇总门禁确保任一必需Job失败则整体失败。
- 后续DeviceIdentity：只在debug变体增加主进程与:bg独立Service，Instrumentation使用唯一随机临时目录和Preferences；用同步屏障做真实跨进程并发；记录UID/PID/process name；通过shell kill并确认旧PID退出、新PID出现后再验证身份一致。若不能证明真实进程重启则保持BLOCKED。

## 安全边界

未连接真实D1；未执行SQL/PRAGMA/DDL/DML；未读取Secrets；未修改或部署Worker/API；未合并候选分支；未执行真机或生产E2E；未构建APK。
