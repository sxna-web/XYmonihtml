# StarJump APP DEV-A2 第767批｜URI大小写与协议别名映射一致性CI验证归档

日期：2026-11-30
批次：767
候选分支：`feature/starjump-app-dev-a2-rebuild`
候选HEAD：`fda8b93f2a8000bdd8483856c43b319af10bde09`

## 1. 本批修复

对照Worker候选分支的节点解析逻辑，完成两项兼容性修正：

1. APP URI预解析改为按scheme小写值分派，但将原始URI传入协议解析器，兼容Worker现有解析链接受的大小写scheme；此前APP的startsWith大小写敏感，可能拒绝Worker可接受的合法大写scheme。
2. 协议元数据别名校验更精确：通用 `socks` 可接受SOCKS家族scheme；明确标记为 `socks4`、`socks4a`、`socks5` 时必须与URI scheme精确匹配，不能互相混用；HTTP/HTTPS也按各自scheme精确匹配。

新增测试包括大写SOCKS URI正向解析、SOCKS具体别名错配拒绝，以及HTTP/HTTPS协议元数据交叉错配拒绝。

## 2. Worker对照范围

本批检查了候选Worker的 `parseNodeUri`、`parseVmess`、`parseSs`、`groupNodeList` 与V2目录响应组装逻辑。Worker目录节点字段来自 `node_records` 的 `protocol/server/port/uri`；V2分组响应按管理员目录构造，并携带 `nodes_complete`。Worker当前订阅导入解析的核心协议为VMess、Shadowsocks、VLESS、Trojan；APP预解析器继续保留其额外已支持协议的独立分派，不把未被Worker当前导入器支持的协议误报为本批已做端到端验证。

## 3. CI结果

- GitHub Actions [Run #83](https://github.com/sxna-web/XYmonihtml/actions/runs/46437684832)
- Run ID：`46437684832`
- Job ID：`141914039256`
- 最终状态：`completed / success`
- HEAD：`fda8b93f2a8000bdd8483856c43b319af10bde09`
- Room Schema生成、Kotlin unit tests、Release Kotlin compile-only、DEV-A2源码/patch构建与上传均成功。
- 实际读取JUnit XML：CatalogV2 22项、RemoteNodeParser 6项、SnapshotApplyPlanner 11项，合计39项；0 failure、0 error、0 skipped。
- 测试报告Artifact：`15387706953`，3,849 bytes，SHA-256 `c2b60663252c7d4d02da30420babd9a2d1af6635e80778e18992a172fb2a54a6`。
- 候选源码Artifact：`15388486535`，2,289,940 bytes，SHA-256 `383a4f0a88dadd489c15c553f189d0a317efcefa4ee0e2f53463ccd6983308af`。这是源码包，不是APK。

## 4. 验证边界与安全门禁

本结果证明候选源码构建、JUnit测试、Room Schema生成和Release compile-only流程通过；不代表真机运行、Room instrumentation、真实D1、生产Worker、生产APP或APP↔Worker端到端验证。未生成APK。

H1 canonicalization profile与APP/Worker双端golden vectors仍未冻结：禁止Room写入、snapshot hash生成/提交、H2 receipt和ACK。H3 cleanup继续BLOCKED，直到严格ChainBean raw BLOB扫描和跨进程SelectionCoordinator ownership proof完成。

未连接真实D1，未执行生产SQL/PRAGMA/DDL/DML，未读取Secrets，未部署Worker/APP，未合并main，未cherry-pick候选分支。

## 5. 下一步

继续建立Worker当前四种导入协议（VMess、Shadowsocks、VLESS、Trojan）的APP URI正向解析与server/port/protocol一致性测试向量；同时核对默认端口、IPv6主机规范化、编码边界。之后再冻结H1 canonical JSON/JCS字段白名单、排序与编码规则，建立APP/Worker双端golden vectors并逐字节核验。
