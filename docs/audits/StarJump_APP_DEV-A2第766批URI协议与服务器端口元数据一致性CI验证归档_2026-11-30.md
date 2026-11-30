# StarJump APP DEV-A2 第766批｜URI协议与节点元数据一致性CI验证归档

日期：2026-11-30
批次：766（第765批后续补强）
候选分支：`feature/starjump-app-dev-a2-rebuild`
候选提交：`ef292f768ec25df946cb34077832152d91640674`

## 1. 本批补强

在纯内存 `StarJumpSnapshotApplyPlanner` 中增加远端节点元数据与URI解析结果一致性校验：
- Worker节点 `server` 与协议解析Bean的 `serverAddress` 不一致时，整批拒绝。
- Worker节点 `port` 与解析Bean的 `serverPort` 不一致时，整批拒绝。
- Worker节点 `protocol` 与URI scheme不匹配时，整批拒绝。
- 增加host规范化比较（大小写及IPv6方括号处理）。
- 继续保持纯内存plan；不写Room、不hash、不生成H2、不ACK、不cleanup。

新增3项反例测试：server不一致、port不一致、protocol/scheme不一致。

## 2. CI验证

- GitHub Actions [Run #77](https://github.com/sxna-web/XYmonihtml/actions/runs/46432089471)
- Run ID：`46432089471`
- Job ID：`141894245304`
- 最终状态：`completed / success`
- HEAD：`ef292f768ec25df946cb34077832152d91640674`
- 成功步骤：DEV-A1基线恢复、overlay应用、迁移测试、Android SDK准备、Room schema生成、Kotlin unit tests、Release Kotlin compile-only、DEV-A2源码/patch构建与上传。
- 测试报告Artifact：`15386555425`，3,660 bytes，SHA-256 `409497aa61e039dbe9f41f5e4ed1ebd56a55704a811e2979200adb91a5a0a125`。
- 候选源码Artifact：`15386455534`，2,290,007 bytes，SHA-256 `a6269e26604668a599d39bef9ec4d32067baffee308d27ad78eace8f87b99298`。这是源码包，不是APK。

### JUnit报告明细

| 测试套件 | 测试数 | 失败 | 错误 | 跳过 |
|---|---:|---:|---:|---:|
| StarJumpCatalogV2Test | 22 | 0 | 0 | 0 |
| StarJumpRemoteNodeParserTest | 5 | 0 | 0 | 0 |
| StarJumpSnapshotApplyPlannerTest | 9 | 0 | 0 | 0 |
| **合计** | **36** | **0** | **0** | **0** |

新增的三项一致性反例均在报告中通过。

## 3. 验证边界

该结果证明候选源码构建、JUnit测试和Release compile-only流程通过；不代表真机运行、Room instrumentation、真实D1、生产Worker、生产APP或APP↔Worker端到端验证。未生成APK。

H1 canonicalization profile及APP/Worker双端golden vectors仍未冻结：不得写Room、不得生成/提交snapshot hash、不得产生H2 receipt或ACK。H3 cleanup继续BLOCKED，严格ChainBean raw BLOB扫描与跨进程SelectionCoordinator ownership proof仍未完成。

未连接真实D1，未执行生产SQL/PRAGMA/DDL/DML，未读取Secrets，未部署Worker/APP，未合并main，未cherry-pick候选分支。

## 4. 下一步

继续检查planner的协议映射表是否覆盖Worker实际可能返回的全部协议标识，逐项对照Worker响应构造和APP URI parser；为每一种协议建立正向/反向一致性测试。随后推进H1 canonical JSON/JCS字段白名单、规范化规则和APP/Worker双端golden vectors。H1未冻结前保持只读/纯内存，不连接Room写入链路。
