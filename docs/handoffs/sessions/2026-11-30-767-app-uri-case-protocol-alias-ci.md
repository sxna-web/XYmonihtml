# 2026-11-30｜第767批 APP URI大小写与协议别名映射CI

## 当前状态

- APP候选分支：`feature/starjump-app-dev-a2-rebuild`
- 候选HEAD：`fda8b93f2a8000bdd8483856c43b319af10bde09`
- Run #83：`46437684832` / Job `141914039256`，最终SUCCESS。
- [Run #83](https://github.com/sxna-web/XYmonihtml/actions/runs/46437684832)

## 完成内容

- URI scheme分派使用小写scheme进行识别，但保留原始URI交给协议解析器，避免因大写scheme拒绝Worker可能接受的合法URI。
- `socks` 通用标识可匹配SOCKS家族；`socks4/socks4a/socks5` 具体标识必须精确匹配URI scheme；HTTP/HTTPS也精确匹配。
- 新增大写SOCKS正向测试、具体SOCKS别名错配拒绝测试及HTTP/HTTPS交叉错配拒绝测试。
- 已核对Worker `parseNodeUri`、`parseVmess`、`parseSs`、`groupNodeList` 与V2响应组装。Worker当前订阅导入核心协议是VMess、SS、VLESS、Trojan；APP解析器额外支持的其他协议不视为本批已完成Worker端到端验证。

## 测试

JUnit共39项全部通过：CatalogV2 22、RemoteNodeParser 6、SnapshotApplyPlanner 11；0 failure、0 error、0 skipped。Room Schema、Release compile-only、候选源码/patch build与上传均成功。

- 测试报告Artifact `15387706953`，3,849 bytes，SHA-256 `c2b60663252c7d4d02da30420babd9a2d1af6635e80778e18992a172fb2a54a6`。
- 候选源码Artifact `15388486535`，2,289,940 bytes，SHA-256 `383a4f0a88dadd489c15c553f189d0a317efcefa4ee0e2f53463ccd6983308af`；非APK。

## 门禁与下一步

H1 profile/golden vectors未冻结：不得Room写入、不得生成hash、不得H2 receipt、不得ACK。H3 cleanup BLOCKED。未连接真实D1、未执行生产SQL/PRAGMA、未读取Secrets、未部署、未merge main、未cherry-pick；不代表真机或端到端验证。

下一步：为Worker当前VMess、SS、VLESS、Trojan四种导入协议建立APP正向解析及server/port/protocol一致性测试向量，核对默认端口、IPv6和编码边界；之后冻结H1 canonical JSON/JCS与双端golden vectors。
