# 2026-12-01｜第782批会话记录：Room instrumentation模拟器服务故障与重试

- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-782
- 主仓库归档分支：main
- 候选代码分支：feature/starjump-app-dev-a2-rebuild
- 本会话记录对应报告：`docs/audits/StarJump_APP_DEV-A2第782批RoomInstrumentation模拟器服务未就绪诊断与重试_2026-12-01.md`
- 报告创建Commit：`feeb17cf62a5a29c5d7fe8366b3e0c488677ea72`

## 1. 目标

继续核查第781批Run #175的最终状态，读取真实job日志与测试Artifact，分类失败原因，并在不修改APP业务逻辑的前提下修正候选CI模拟器启动策略。

## 2. 实际执行

1. 读取仓库根目录AGENTS.md、最新接手卡、工具可靠性总方案、DEV-A2 README、第781批报告与候选workflow。
2. 查询GitHub Actions Run #175 / 46536867437、Job 142265002504及步骤状态。
3. 下载并检查诊断Artifact 15434794565；Artifact ZIP SHA-256为`75494f8c258d586440eeb87ee7720c1c4f482376e655e34ad1fd51a4a54b8bd3`。
4. 解析JUnit XML：106项JVM单元测试全部通过；Room connected instrumentation结果为0 tests。
5. 从完整日志确认模拟器ADB可见但Android Framework package/activity服务未就绪，导致被测APK split install失败。
6. 修改候选分支workflow：commit `d6ad2899716f22d7fb53a99200d83cbfaad8d783`；API 30、TCG、轻量启动参数、120秒等待及package/activity服务就绪探测。
7. 重新读取候选workflow并核对新Blob SHA `8a7d30a9d675618c25054d9462070ee6afb493b0`。
8. 查询确认Run #176 / 46541003828已由新commit触发，状态IN_PROGRESS。

## 3. 测试命令与真实结果

- JVM：`./gradlew --no-daemon app:testOssDebugUnitTest app:compileOssReleaseKotlin`
  - Run #175中单元测试106/106通过，0失败/错误/跳过。
  - Release Kotlin compile成功。
- Android instrumentation：`./gradlew --no-daemon app:connectedOssDebugAndroidTest`
  - Run #175失败在AndroidTestApkInstallerPlugin安装被测APK阶段。
  - 系统错误：`cmd: Can't find service: package`；此前activity服务也不可用。
  - connected JUnit XML的tests=0；Room测试未执行。
- Run #176：已启动，尚未执行完毕；本记录归档时不作通过判断。

## 4. 决策

- 不把Run #175归类为Room业务测试断言失败，也不把0 tests写成通过。
- 使用API 30降低TCG模拟器系统启动开销；增加显式Framework服务就绪门禁，避免Gradle过早安装测试APP。
- 如Run #176仍无法启动，停止重复调参，评估Robolectric隔离测试，但设备级跨进程验证仍须独立保留。

## 5. 未完成与风险

- Run #176结果待定；候选源码ZIP/PATCH尚未生成。
- device identity跨重启、文件损坏fail-closed、跨进程并发初始化仍未取得instrumentation证据。
- Backup restore策略A/B待用户确认，旧profile导入行为未修改。
- H1保持CANDIDATE / NOT FROZEN；Room业务apply/H2 ACK未实现；H3 cleanup BLOCKED。
- 真实D1、Worker生产、APP↔Worker生产E2E、真机与部署均未验证。

## 6. 数据库/API/Worker/APP/部署状态

- 数据库：未连接真实D1；无SQL/PRAGMA/DDL/DML；Room schema未变。
- Worker/API：未修改、未部署。
- APP：只更新候选workflow，不改APP业务源码。
- 部署/合并：均未执行。
- APK：未生成本批可交付APK。

## 7. 回滚与下一步

- workflow回滚点：父提交`9e8f01888a09d7576f2f55966b84dc0e6dda6409`。
- 下一会话第一优先：读取Run #176与Job日志，判断服务就绪门禁是否通过、Room instrumentation是否实际执行；若通过，检查三项用例报告并继续核验候选源码/PATCH Artifact。
