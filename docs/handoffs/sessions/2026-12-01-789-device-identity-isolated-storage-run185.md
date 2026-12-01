# 2026-12-01 第789批会话记录：DeviceIdentity隔离存储接口与Run185验证

## 本轮目标
继续DEV-A2 DeviceIdentity设备级验证准备，并减少模拟器偶发故障导致整轮验证中断。

## 执行记录
1. 检查Run184：Kotlin单元测试、Release编译、Release Manifest检查通过；Room测试遇到ADB shell属性读取超时，Gradle报告Unknown API Level，未执行Room断言。
2. 从Run184 Job日志确认失败根因属于模拟器/ADB/ddmlib，不是Room测试断言。
3. 候选workflow新增首次模拟器失败后的全新模拟器重试步骤，并增加最终结果强制门禁；提交 `b098e29e0ebcccdc7c28c50f96ffe1945b069ebb`。
4. Run185（46571675918）最终SUCCESS。首次Room instrumentation成功，重试步骤按预期跳过；Kotlin、Release编译、Manifest检查、候选ZIP/PATCH构建与校验均成功。
5. 核对Artifacts：候选Artifact 15451910102（2,347,402 bytes；外层SHA-256 c817dbdd4cda0e5ca10758e49b5f2be53f9e672c700ae90bbe8103f0466fe7aa）；报告Artifact 15451008427（33,578 bytes；外层SHA-256 61b26b0b13ada9956abbab695dc1b8d8fb2f7cb432233f5addf12fb5b14596c1）。
6. 检查候选Git树：隔离存储参数已在StarJumpDeviceIdentity.kt；目前debug探针Service与对应Instrumentation文件仍未进入候选树，不能声称已完成多进程测试。

## 结果
- Run185成功，Room instrumentation首次尝试成功，备用重试未触发。
- Run184失败按基础设施故障归档，不覆盖Run185的成功证据。
- Artifact不是APK。
- 当前完成的是隔离存储接口与CI模拟器重试机制，不是设备级跨进程/重启证明。

## 下一步
1. 先实现并审查debug-only双进程Service与Instrumentation；生产Release Manifest必须排除探针。
2. 测试使用唯一临时目录和Preferences，验证相同应用UID、主进程与:bg不同PID、同步屏障下并发getOrCreate结果一致。
3. 通过真实kill确认旧:bg PID退出，再启动新PID并读回相同身份；不允许用unbind/rebind替代。
4. 对损坏/截断身份文件和legacy迁移做隔离测试。
5. 另行设计CI Job拆分：静态/迁移检查与JVM测试并行，模拟器测试独立运行，候选打包和最终汇总依赖必需验证结果；保留失败诊断和Artifact核验。

## 禁止事项
不触碰真实DeviceIdentity文件；不连接真实D1、不执行SQL/PRAGMA/DDL/DML、不读Secrets、不改/部署Worker/API、不合并候选分支、不声称真机或生产E2E。
