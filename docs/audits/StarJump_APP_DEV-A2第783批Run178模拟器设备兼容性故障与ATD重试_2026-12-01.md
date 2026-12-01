# 星跃 APP DEV-A2 第783批｜Run178模拟器设备兼容性故障与ATD重试

- 日期：2026-12-01
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-783
- 主仓库归档分支：main
- 候选分支：feature/starjump-app-dev-a2-rebuild
- Run #178：46549262781；Job：142308048911
- Run #178 HEAD：31f443d30d034163e869ebb965f86a28ef245ec7
- Run #178 最终状态：FAIL（仅Room instrumentation步骤失败）

## 1. 目标与范围

继续处理第782批遗留的Room Android instrumentation模拟器启动问题。仅修改候选CI workflow，不修改APP业务代码、Room实体/schema/migration、Worker/API或数据库。

## 2. Run #178真实证据

- 步骤1–15成功；包括源码恢复、DEV-A1基线与overlay、迁移测试、Room schema/KSP、Kotlin测试/Release编译、Room instrumentation launcher准备。
- 步骤16 `Run Room Android instrumentation tests` 失败；步骤17成功上传诊断Artifact；源码/PATCH构建与上传步骤因前置失败而跳过。
- 日志中模拟器emulator-5554的属性读取持续ShellCommandUnresponsiveException，settings服务Broken pipe，随后Gradle报告：
  - `Skipping device 'emulator-5554' for ':app:oss': Unknown API Level`
  - `Found 1 connected device(s), 0 of which were compatible.`
  - `: No compatible devices connected.`
- 下载并检查Artifact 15440119877（19,408 bytes），Artifact ZIP SHA-256：`f502c48dd448d14503886c73f5848f9b7c1a1ba8bf1017083e3822afa34ed2fa`。
- Connected XML的tests=1/failures=1，但唯一失败是Gradle设备选择器生成的“No compatible devices connected”，不是Room测试用例。3项Room用例均未执行。
- 8组JVM测试合计106/106通过，0 failures、0 errors、0 skipped。
- Release Kotlin compile通过；Room schema生成步骤通过。

## 3. 候选workflow修正

Run #178仍使用API30 google_apis系统镜像；TCG启动后Framework/ADB属性查询不稳定。查阅reactivecircus/android-emulator-runner@v2 action.yml后，确认支持ATD镜像、emulator-boot-timeout、ram-size和heap-size参数。

已更新候选workflow：
- `target: google_atd`（Android Test Device镜像，减少非测试UI系统组件；Room测试不依赖Play Store）。
- `emulator-boot-timeout: 600`。
- `ram-size: 2048M`，`heap-size: 512M`。
- 移除显式`-memory 4096`，由AVD配置参数管理内存。
- 保留API30、x86_64、TCG、单shell launcher及服务就绪探测。
- 更新Commit：`eb51976f63d4076a97d39419f9dda1aa7f38572a`。
- workflow Blob SHA复读：`39ffc4db5cd9c39b053c9ad390b9b53ec0d8afb7`。

## 4. Run #179当前状态

- Run #179：46557431684。
- HEAD：`eb51976f63d4076a97d39419f9dda1aa7f38572a`。
- Job：142335941013。
- 归档时状态：IN_PROGRESS；仅Job开始、checkout步骤进行中，后续步骤尚未完成。
- 不预判ATD镜像可用或Room测试通过；需检查真实启动、安装和3项用例执行结果。

## 5. 结论与状态

- JVM单元测试：TESTED_PASS（106/106）。
- Room instrumentation：BLOCKED / NOT EXECUTED（设备API识别失败；0项Room用例执行）。
- Release Kotlin compile：TESTED_PASS。
- 源码ZIP/PATCH：本批未生成（相关步骤跳过）。
- APK：本批未生成。
- Room业务apply/H2 ACK/H3 cleanup：未实现。
- device identity跨进程/重启/损坏恢复设备级验证：未完成。
- Backup restore策略A/B：待用户决定，未实施。
- 真实D1、Worker/API生产、APP↔Worker E2E、真机、部署：均未执行/未验证。

## 6. 安全边界、回滚与下一步

- 本批未连接真实D1，未执行SQL/PRAGMA/DDL/DML；未读取Secrets；未修改Worker/API；未部署；未合并候选分支。
- 回滚点：候选workflow前一提交`31f443d30d034163e869ebb965f86a28ef245ec7`。
- 下一步：轮询Run #179，优先检查google_atd系统镜像是否成功安装/启动、ADB是否能稳定识别API、3项Room用例是否真实执行；若ATD仍失败，停止盲目更换镜像，按独立评估方案转向Robolectric验证Room事务，同时保留设备级多进程测试门槛。
