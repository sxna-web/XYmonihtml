# 2026-11-30｜第766批 APP DEV-A2 URI元数据一致性CI

## 当前状态

- 候选分支：`feature/starjump-app-dev-a2-rebuild`
- 候选HEAD：`ef292f768ec25df946cb34077832152d91640674`
- GitHub Actions Run #77：`46432089471` / Job `141894245304`，最终SUCCESS。
- [Run #77](https://github.com/sxna-web/XYmonihtml/actions/runs/46432089471)

## 本批变更

planner现在对每个远端节点检查：
1. Worker `server` 与解析Bean `serverAddress` 一致；
2. Worker `port` 与解析Bean `serverPort` 一致；
3. Worker `protocol` 与URI scheme匹配；
4. host比较进行大小写及IPv6方括号规范化。

新增3个反例测试：server mismatch、port mismatch、protocol/scheme mismatch。仍然只生成纯内存plan，不写Room、不hash、不H2、不ACK、不cleanup。

## 测试结果

JUnit共36项，全部通过：CatalogV2 22项、RemoteNodeParser 5项、SnapshotApplyPlanner 9项；0 failure、0 error、0 skipped。Room schema、Release compile-only、DEV-A2源码/patch build与上传均成功。

- 测试报告Artifact `15386555425`，3,660 bytes，SHA-256 `409497aa61e039dbe9f41f5e4ed1ebd56a55704a811e2979200adb91a5a0a125`。
- 候选源码Artifact `15386455534`，2,290,007 bytes，SHA-256 `a6269e26604668a599d39bef9ec4d32067baffee308d27ad78eace8f87b99298`；非APK。

## 门禁

H1 profile/golden vectors未冻结：不得Room写入、不得hash、不得H2 receipt、不得ACK。H3 cleanup BLOCKED。无真实D1、生产SQL/PRAGMA、Secrets、部署、merge main或cherry-pick；不代表真机或端到端验证。

## 下一步

对照Worker实际协议标识与APP parser映射表，覆盖所有协议的正向与反向测试；再冻结H1 canonical JSON/JCS字段白名单、规范化规则及APP/Worker双端golden vectors。H1未冻结前不接Room写入链路。
