# 第739批会话｜DEV-A2 Room Schema KSP失败诊断与两阶段生成修复

日期：2026-11-30  
报告：`docs/audits/StarJump_APP_DEV-A2第739批RoomSchema_KSP读取失败诊断与两阶段生成验证修复_2026-11-30.md`  
候选分支：`feature/starjump-app-dev-a2-rebuild`

## 本会话目标
继续核验DEV-A2 P1隔离重建Run 30，并按首个失败点修复workflow，不触碰业务数据库或生产环境。

## 实际执行

1. 读取main上的AGENTS、README、最新AI接手卡、功能基线、工具可靠性总方案、总进度、第738批报告与会话。
2. 核验Run `46373258128`最终FAIL；Job `141694774499`的失败发生于`:app:kspOssReleaseKotlin`，Room Schema JSON反序列化触发EOFException。
3. 下载DEV-A1恢复Artifact `15351530659`，检查外层/内层ZIP并逐个JSON解析历史SagerDatabase schema 1至6，均有效。
4. 仅修改候选workflow，增加Room-only KSP先行生成schema、Python JSON/version校验、恢复Roomigrant注解、再执行原有JUnit与release compile的两阶段流程。
5. workflow经历两次字符串换行匹配修订；最终提交 `9c52444f684d58e3e4c685cffd0e4e5f67b423eb` 的blob `1a71b36496e7977864365ed16aab7b7a0af34284` 已read-back确认。
6. 最终workflow提交触发Run `46374968606` / Job `141700261195`。最后核验仍in_progress，尚未执行到Room schema步骤，Artifacts为空。

## 关键判断
- 历史输入schema文件本身有效；Run 30日志未给出实际被读取的JSON文件路径。
- “Room与Roomigrant在同一KSP处理轮次对导出schema的读取/写入时序问题”只是合理假设，尚未证明。
- 两阶段workflow是用于验证该假设的隔离候选修复，不是已确认解决方案。
- 必须保留DEV-A1既有`@GenerateRoomMigrations`行为；临时移除仅限第一轮Room-only schema生成，必须在后续编译与源码归档前恢复。

## 测试证据
- DEV-A1恢复Artifact ZIP完整；历史schema 1至6 JSON解析有效。
- Run 30：Kotlin/Room KSP FAIL，EOFException。
- 最终修复workflow：已提交、read-back PASS；新Run 33仍进行中。
- JUnit、Roomigrant、Room v10 schema、release compile、PATCH/ZIP、Artifact：尚未取得本轮新证据。
- Room instrumentation、真机、真实APP↔Worker端到端：未执行。

## 未完成事项与下一步
第一优先核验Run `46374968606`。如失败，按实际日志进一步诊断；如通过，完成PATCH/ZIP/SHA/Artifact本体验证，再归档P1候选。P2 canonicalization与token双端迁移及P3-P5生命周期链路仍未实现。

## 安全边界
不连接真实D1，不执行SQL/PRAGMA/DDL/DML，不读取Secrets/bindings，不修改Worker/生产，不部署，不merge/cherry-pick；不覆盖原始6.00.50 ZIP和DEV-A1历史归档；不将P1称作完整DEV-A2或APK。
