# 2026-12-01｜第786批会话记录：DeviceIdentity测试探针构建链路审查

- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-786
- 候选分支基线：`feature/starjump-app-dev-a2-rebuild`
- 候选HEAD：`eb51976f63d4076a97d39419f9dda1aa7f38572a`
- 主仓库归档分支：`main`

## 本批目标

继续第785批提出的debug-only跨进程测试探针可行性核查，先确认真实CI会构建并打包测试源，且Release Manifest不会混入探针。

## 实际执行与结果

1. 重新读取main上的AGENTS、功能基线、工具可靠性总方案、总进度、最新AI接手卡、DEV-A2 README、第785批报告和会话记录。
2. 读取Run179候选源码包并检查 `app/build.gradle.kts`、`StarJumpDeviceIdentity.kt`、主Manifest、Room instrumentation测试。
3. 读取候选分支 `.github/workflows/dev-a2-rebuild-validation.yml`。
4. 确认Gradle未配置自定义sourceSets，默认src/debug可作为debug变体专属目录。
5. 发现workflow overlay复制仅覆盖src/main、src/test、src/androidTest；后续git add白名单同样未包含src/debug。因此debug-only探针即使新增到overlay，也不会进入CI实际项目或候选source/PATCH。
6. 发现当前workflow没有显式验证Release merged Manifest中不存在测试探针。

## 本批结论

- 这是实际构建链路阻塞，不是Android API或Room测试失败。
- 在workflow复制/暂存/归档链路修正前，不应新增探针后直接触发CI，否则可能产生测试文件未进入构建的假通过。
- 后续DeviceIdentity测试必须使用独立临时目录及独立Preferences，不能清理应用现有身份文件。
- 跨进程验证必须记录目标应用UID、主进程PID和:bg PID；进程重启必须证明PID/进程确实重启。
- 本批仅只读审查；未修改候选分支、未运行新测试、未构建APK。

## 数据与生产边界

- Room既有第784批instrumentation 3/3通过证据保持有效。
- 本批未连接真实D1，未执行SQL/PRAGMA/DDL/DML；Worker/API未修改或部署；未读取Secrets；未部署、未合并。
- H1未冻结；Room业务apply/H2 ACK/H3 cleanup未实现；备份恢复策略A/B待用户决定。

## 下一批第一优先任务

修正候选workflow以复制/暂存/打包 `app/src/debug`，加入Release merged Manifest无探针断言；随后实施隔离存储参数、debug-only :bg Messenger Service和Instrumentation测试。


## 后续操作补记：workflow门禁修正

- 在本批只读审查后，已修正候选workflow：`.github/workflows/dev-a2-rebuild-validation.yml`。
- commit：`32d0e5cac13c27eff8dd6175b9fa2b3916eb47d3`；read-back blob：`575699c4841d7f6c8948d2a08b28e709e4a079e0`。
- 修正内容：可选复制src/debug；如存在则纳入Git暂存和source ZIP路径断言；增加Release merged manifest不得包含DeviceIdentityProbeService的断言。
- Run #180 / 46562259916，Job 142352421345，head SHA匹配；最近状态IN_PROGRESS，停在Android SDK setup，尚未取得最终结果。
- 因Run仍运行，尚未提交下一轮debug探针代码，避免同一concurrency group取消当前验证。
