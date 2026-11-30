# StarJump APP DEV-A2 第765批｜纯内存快照应用规划器与CI验证归档

日期：2026-11-30
批次：765
候选分支：`feature/starjump-app-dev-a2-rebuild`
候选提交：`8da306f4d222191fc463809fbc723dd37f158ccc`

## 1. 本批结果

新增纯内存 `StarJumpSnapshotApplyPlanner.kt` 及 `StarJumpSnapshotApplyPlannerTest.kt`。规划器只生成不可变应用计划，不执行Room写入、哈希、H2回执、ACK或清理。

规划输入核对设备与管理员scope、快照完整性、catalog管理员集合、metadata管理员范围、分组/节点身份唯一性、节点元数据及URI解析。节点解析使用无原始URI日志的 `StarJumpRemoteNodeParser`；整批任一节点失败则拒绝整个计划。现有远端映射只按显式admin/group/node ownership key保留；缺失映射不会产生删除操作，不按名称或URI推断所有权。

## 2. 自动化验证

- GitHub Actions Run：[#73](https://github.com/sxna-web/XYmonihtml/actions/runs/46429445019)
- Run ID：`46429445019`
- Job ID：`141885003485`
- HEAD：`8da306f4d222191fc463809fbc723dd37f158ccc`
- 最终状态：`completed / success`
- 关键成功步骤：恢复已验证DEV-A1基线、应用overlay、运行既有迁移与新增测试、生成完整Room schema、Kotlin unit tests与Release Kotlin compile-only、构建并校验DEV-A2源码和patch、上传候选工件。
- 候选源码工件：`StarJump-6.00.50-DEV-A2-Rebuilt-Candidate`，Artifact ID `15384532518`，2,288,837 bytes，SHA-256 `d9ab9479cd45ac43cd886c73092db96644b9f445fce0b9749c85926b30b373a8`。这是源码工件，不是APK。
- Kotlin测试报告：Artifact ID `15384712388`，3,570 bytes，SHA-256 `6ba4a1c6eec6d6e432b2c056e7490795649ebf064a1374baca5edfc9ff52da2e`。

## 3. 边界与未完成事项

本批通过的是候选源码构建、Kotlin单元测试和compile-only流程；不代表真机验证、Room instrumentation、真实D1、生产Worker或APP↔Worker端到端验证。未生成APK。

H1 canonicalization profile与跨端golden vectors仍未冻结，因此禁止写入Room、计算/提交snapshot hash、生成H2 receipt或发送ACK。H3 cleanup继续BLOCKED；严格ChainBean原始BLOB扫描和跨进程SelectionCoordinator所有权证明仍未完成。

未连接真实D1，未执行生产SQL/PRAGMA/DDL/DML，未读取Secrets，未部署Worker/APP，未合并main，未cherry-pick候选分支。

## 4. 下一步

在现有候选分支继续只做前置核验：审查planner对所有输入字段的完整约束和测试覆盖；随后明确H1 canonical JSON/JCS字段白名单、数字/字符串编码规则及APP/Worker双端golden vectors。只有协议冻结且双端逐字节一致后，才进入单一Room事务与H2回执设计。H3 cleanup仍须等待独立安全门禁全部满足。
