# StarJump APP DEV-A2 第739批｜Room Schema KSP读取失败诊断与两阶段生成验证修复

日期：2026-11-30  
候选分支：`feature/starjump-app-dev-a2-rebuild`  
APP基线：6.00.50 DEV；输入为已校验DEV-A1恢复Artifact  
本批性质：CI失败诊断与候选workflow修复；新验证仍进行中

## Run 30失败事实

- Actions Run：`46373258128`，Job：`141694774499`，head：`ec8e40d20ef023f99dfd3b5bf08b19c9b2079b6b`，最终FAIL。
- DEV-A1恢复、补丁应用、Python迁移测试、SDK准备、LibCore AAR构建及此前步骤SUCCESS。
- 失败步骤：`Run Kotlin unit tests and compile-only release sources`。
- 失败任务：`:app:kspOssReleaseKotlin`。
- 关键异常：`com.google.gson.JsonSyntaxException`，底层`EOFException`，JSON路径为`$.database.entities[1].fields[7].affinity`，表示Room Schema JSON在解析该字段时意外结束。
- PATCH/ZIP构建步骤被跳过；Run 30没有DEV-A2候选Artifact。

## 输入基线核查

- 重新下载并检查已校验DEV-A1恢复Artifact `15351530659`。
- 外层Artifact ZIP完整，内层源码ZIP解压成功。
- 内层源码包包含的SagerDatabase历史Room schema为版本1至6；逐个JSON解析均有效。
- 因而本次日志中的EOF不能归因于已核验输入包内这些历史schema文件损坏。错误发生在KSP执行期间，但日志未给出实际被读取文件路径；“同一KSP处理轮次中Room与Roomigrant竞争/读取未完成导出文件”是待验证解释，不作为已证实根因。

## 候选修复

- 只修改候选workflow：`.github/workflows/dev-a2-rebuild-validation.yml`；未修改Room实体、DAO、migration业务代码。
- 新增步骤“Generate a complete Room schema before Roomigrant processing”：
  1. 临时备份候选构建目录中的`SagerDatabase.kt`；
  2. 仅在第一次Room-only KSP pass期间临时移除该文件中的Roomigrant import与`@GenerateRoomMigrations`；
  3. 执行`./gradlew --no-daemon app:kspOssReleaseKotlin`，先生成完整Room v10 schema；
  4. 使用Python JSON解析器读取生成的`app/schemas/io.nekohasekai.sagernet.database.SagerDatabase/10.json`，断言schema version为10；
  5. 无论步骤成功或失败均通过shell trap恢复原始源码；随后完整恢复Roomigrant注解，再执行原有JUnit与release Kotlin compile命令。
- 设计目标：让Room先独立写完schema，再让Roomigrant在后续KSP pass读取完整文件；原始交付源码仍保留`@GenerateRoomMigrations`。
- 修复不是已验证结论，必须以新Run实际日志为准。

## 候选提交与CI

- 初次两阶段提交：`6904175c1b5f56d30fdb2375e74dc9febabee165`；该版本字符串转义检查发现Python换行匹配写法不正确，未作为有效修复。
- 中间修订提交：`e251a6d3de5b1daa69ed20bdcebd19f3feeb5d61`；随后再次检查并修正换行匹配字面量。
- 最终修正提交：`9c52444f684d58e3e4c685cffd0e4e5f67b423eb`。
- workflow blob read-back：`1a71b36496e7977864365ed16aab7b7a0af34284`，已从候选分支重新读取确认。
- 中间Run 31：`46374907401`，已取消；Run 32：`46374943065`，由更新提交触发并受并发取消策略影响，不作为验证证据。
- 当前最新Run 33：`46374968606`，Job：`141700261195`，head：`9c52444f684d58e3e4c685cffd0e4e5f67b423eb`。最后核验为`in_progress`，仅完成checkout/Java，Go setup正在运行；Room schema步骤尚未开始，Artifacts为空。
- Run链接：https://github.com/sxna-web/XYmonihtml/actions/runs/46374968606

## 测试与验证状态

- DEV-A1历史6项恢复测试：之前已通过；本批重新核对恢复包ZIP和历史schema JSON完整性。
- Run 30 Kotlin/Room KSP：FAIL，异常如上。
- 两阶段KSP修复：已提交并read-back；尚未被CI执行验证。
- 最新Run 33：进行中；JUnit、Roomigrant、Room v10 schema、release compile、PATCH round-trip、ZIP integrity、SHA与Artifact均未完成。
- Room instrumentation、真机、真实APP↔Worker端到端：未执行。

## 安全与范围

未连接真实D1；未执行SQL/PRAGMA/DDL/DML；未读取Secrets/bindings；未修改Worker/生产配置；未部署、未merge、未cherry-pick；未修改main APP业务源码、原始6.00.50 ZIP或DEV-A1历史归档；未生成APK。

## 下一批唯一首要任务

1. 核验Run `46374968606`及Job `141700261195`步骤。
2. 重点检查两阶段KSP步骤是否成功生成并JSON解析Room v10 schema；源码恢复步骤是否确实执行；随后Roomigrant/JUnit/release compile是否通过。
3. 若失败，读取完整Job logs，定位首个失败与实际schema路径；不要把假设当事实。
4. 若通过，继续检查PATCH apply/round-trip、源码ZIP完整性、SHA256SUMS和Artifact本体。
5. 仅当全部候选门槛通过后归档P1候选；它仍不是完整DEV-A2或APK。后续P2协议冻结与P3-P5实现继续按接手卡顺序执行。
