# 2026-11-30｜第766批 APP DEV-A2 节点协议元数据一致性与CI

## 当前状态

- 候选分支：`feature/starjump-app-dev-a2-rebuild`
- HEAD：`ef292f768ec25df946cb34077832152d91640674`
- Run #77：`46432089471`；Job：`141894245304`；结果SUCCESS。
- [Actions详情](https://github.com/sxna-web/XYmonihtml/actions/runs/46432089471)

## 完成内容

- planner新增协议与URI scheme映射校验。
- Worker server（如提供）必须匹配解析Bean的serverAddress；port（如提供）必须匹配serverPort。
- 不一致时整批拒绝，不产出部分plan。
- 新增protocol/server/port三项不一致拒绝测试。
- 实际核对JUnit XML：Catalog 22、RemoteNodeParser 5、SnapshotApplyPlanner 9；合计36项，0失败、0错误、0跳过。
- Room Schema生成、Release Kotlin compile-only、候选源码/patch构建及上传均成功。
- 测试报告Artifact `15386555425`，3,660 bytes，SHA-256 `409497aa61e039dbe9f41f5e4ed1ebd56a55704a811e2979200adb91a5a0a125`。
- 候选源码Artifact `15386455534`，2,290,007 bytes，SHA-256 `a6269e26604668a599d39bef9ec4d32067baffee308d27ad78eace8f87b99298`，非APK。

## 安全边界

只验证候选源码、Kotlin单元测试、Room Schema生成及compile-only；没有真机、Room instrumentation、真实D1、生产Worker或APP↔Worker端到端验证。
H1未冻结：不写Room、不hash、不生成H2、不ACK。H3 cleanup继续BLOCKED。
未连接D1、未执行生产SQL/PRAGMA、未读Secrets、未部署、未merge main、未cherry-pick。

## 下一步

1. 审查planner所有字段完整性和协议别名映射。
2. 冻结H1 canonical JSON/JCS字段白名单、排序与编码规则。
3. 建立APP/Worker双端golden vectors并逐字节核对。
4. 达到协议门禁后再设计Room单事务/H2；H3继续独立BLOCKED。
