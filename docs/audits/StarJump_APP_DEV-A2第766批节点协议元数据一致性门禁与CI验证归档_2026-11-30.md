# StarJump APP DEV-A2 第766批｜节点协议与URI元数据一致性门禁及CI归档

日期：2026-11-30
候选分支：`feature/starjump-app-dev-a2-rebuild`
候选提交：`ef292f768ec25df946cb34077832152d91640674`

## 1. 本批变更

在纯内存 `StarJumpSnapshotApplyPlanner` 中增加节点元数据与解析后Bean的一致性检查：
- Worker节点protocol必须与URI scheme属于明确支持的协议映射；
- Worker server（存在时）必须与解析Bean的serverAddress规范化后相同；
- Worker port（存在时）必须与解析Bean的serverPort相同；
- 任一不一致均拒绝整个snapshot apply plan，不生成部分计划。
- 增加三项反例测试：protocol与scheme不一致、server不一致、port不一致。

该逻辑仍只生成内存plan；没有Room写入、snapshot hash、H2 receipt、ACK或cleanup。

## 2. Run #77 验证证据

- [GitHub Actions Run #77](https://github.com/sxna-web/XYmonihtml/actions/runs/46432089471)
- Run ID：`46432089471`
- Job ID：`141894245304`
- HEAD：`ef292f768ec25df946cb34077832152d91640674`
- 结果：`completed / success`
- 成功步骤：DEV-A1基线恢复、overlay应用、既有迁移测试、Android SDK准备、Room Schema生成、Kotlin unit tests、Release Kotlin compile-only、候选源码与patch构建校验、工件上传。
- Kotlin测试报告：Artifact ID `15386555425`，3,660 bytes，SHA-256 `409497aa61e039dbe9f41f5e4ed1ebd56a55704a811e2979200adb91a5a0a125`。
- 候选源码工件：Artifact ID `15386455534`，2,290,007 bytes，SHA-256 `a6269e26604668a599d39bef9ec4d32067baffee308d27ad78eace8f87b99298`。这是源码包，不是APK。

## 3. 测试报告核对

实际下载并检查JUnit XML：
- `StarJumpCatalogV2Test`：22 tests，0 failures，0 errors，0 skipped。
- `StarJumpRemoteNodeParserTest`：5 tests，0 failures，0 errors，0 skipped。
- `StarJumpSnapshotApplyPlannerTest`：9 tests，0 failures，0 errors，0 skipped。
- 合计：36 tests，0 failures，0 errors，0 skipped。

Planner新增拒绝用例：
- `rejectsProtocolMetadataThatDisagreesWithUriScheme`
- `rejectsServerMetadataThatDisagreesWithParsedUri`
- `rejectsPortMetadataThatDisagreesWithParsedUri`

## 4. 结论边界与安全门禁

本批证明候选源码构建、上述Kotlin单元测试、Room Schema生成与Release compile-only成功；不代表真机运行、Room instrumentation、真实D1、生产Worker或APP↔Worker端到端验证。候选源码工件不是APK。

H1 canonicalization profile与APP/Worker双端golden vectors仍未冻结：禁止Room写入、snapshot hash、H2 receipt与ACK。H3 cleanup继续BLOCKED。

未连接真实D1，未执行生产SQL/PRAGMA/DDL/DML，未读取Secrets，未部署Worker/APP，未合并main，未cherry-pick候选代码。

## 5. 下一步

继续审查planner输入完整性、协议别名映射与Bean字段约束；随后冻结H1 canonical JSON/JCS字段白名单、数值与字符串编码、排序规则和APP/Worker双端golden vectors。只有双端逐字节一致后才进入Room单事务/H2设计。H3 cleanup仍需独立安全门禁。
