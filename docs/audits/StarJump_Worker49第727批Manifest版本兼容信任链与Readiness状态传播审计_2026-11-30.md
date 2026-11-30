# 第727批｜Manifest版本兼容、信任链与Readiness状态传播审计

- 日期：2026-11-30
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-727
- candidate：feature/starjump-worker-dynamic-groups-ab @ 69e6d87861c065d03075be92b98b7bd32f7e8679
- 本批范围：核对manifest/runtime record版本链、设计版本兼容、collector trust root/key rotation及A/B/C状态传播；修正node_sync_logs与A/B/C的错误耦合；不创建密钥、不连接D1。

## 1. 版本链核验

所有历史版本均已从main重新读取，blob SHA与manifest lineage核对一致：

| 版本 | 路径 | Blob SHA |
|---|---|---|
| Manifest 0.1.0-draft | APP-GROUP-SYNC-schema-manifest-v0.1.json | ddcc850a93360148718866d3ed99dbc50790bfac |
| Manifest 0.2.0-draft | APP-GROUP-SYNC-schema-manifest-v0.2.json | 8f486a7785341925ca2721dfaf5a155ab1edd2d8 |
| Manifest 0.2.1-draft | APP-GROUP-SYNC-schema-manifest-v0.2.1.json | 976865520f58d514e7bc468d2a9a9e2a2511c6de |
| Manifest 0.2.2-draft | APP-GROUP-SYNC-schema-manifest-v0.2.2.json | cb5485ca9f7083c9c918beea940a8d60d6774177 |
| Runtime record 0.1.0-draft | APP-GROUP-SYNC-runtime-schema-evidence-record-v0.1.json | b79f38e428767548ea127d66bc23c0867f5e3cd2 |
| Runtime record 0.1.1-draft | APP-GROUP-SYNC-runtime-schema-evidence-record-v0.1.1.json | 25b35db80cb48ddabe5625a726a0abf143aef413 |

新增Manifest 0.2.3-draft并精确固定Runtime record 0.1.1路径与blob SHA。版本选择规则要求消费者固定path/version/blob SHA；禁止隐式latest、静默fallback或降级。

## 2. 重要范围修正：node_sync_logs与A/B/C

复核Candidate Worker49当前源码，node_sync_logs只出现在同步提交写入、同步日志读取和表存在清单位置；它不属于GET V2 catalog业务依赖闭包。

因此0.2.2中把node_sync_logs差异列入A_catalog_v2 known_blockers过宽，可能误导为A/B/C catalog readiness全部依赖该表。0.2.3已修正：
- A：只评估GET V2/catalog声明的业务表、四张catalog表、索引、FK和trigger及app_groups完整行结构；node_sync_logs不自动阻断A。
- B：继承A，并额外要求003 H2/H3 guard。
- C：继承A，并额外要求owner-transfer完整schema、CAS和双边generation events。
- Worker sync-route compatibility：单独要求node_sync_logs的trigger_kind、duration_ms、missing_nodes；当前真实schema未知，状态BLOCKED。
- 如果一个Worker部署包同时包含sync commit/log routes，整体Worker部署就必须满足该独立gate；这不等于A/B/C catalog功能自身依赖node_sync_logs。

## 3. Trust root与key rotation离线设计

0.2.3与Runtime record 0.1.2新增：
- Out-of-band pinned root key ID/public-key fingerprint；root pin变化必须独立确认并审计。
- Collector key registry需固定path/blob SHA；每个key记录key_id、Ed25519 public key、environment scope、validity、rotation epoch、active/retiring/revoked状态、parent root与root signature。
- 私钥只存在外部安全保管，不写仓库、不贴入聊天、不读取Secrets。
- collector key rotation采用显式批准的overlap窗口；不硬编码时长。撤销key fail closed；历史证据若无可信时间戳/透明日志，撤销后不能仅凭自报时间继续信任。
- root rotation要求旧root cross-sign新root并进行out-of-band pin；旧root已泄露时，cross-sign本身不足，必须独立重置信任并重新采集证据。
- 签名绑定schema/evidence hashes、capture ID、challenge/nonce、target ref/fingerprint、environment、binding alias、captured_at、Worker commit与manifest blob SHA。
- 本批没有创建密钥、registry或签名，也没有读取任何Secrets。

## 4. 状态传播

证据验证状态：TRUSTED_CURRENT、UNATTESTED、EXPIRED、REPLAYED、TARGET_MISMATCH、PARTIAL、FAILED、REDACTED_UNVERIFIABLE、UNKNOWN。

除TRUSTED_CURRENT外均不得使依赖能力READY。目标不匹配、重放、过期、签名无效、key revoked、trust root未固定、部分采集、未知对象、collector错误均fail closed。trigger SQL被脱敏且无可信原始摘要证明时，仅阻断依赖该trigger语义验证的能力，不得把脱敏文本当作已验证。

能力依赖按各自闭包传播；Worker overall deployment readiness另按实际部署bundle所包含的全部routes计算。

## 5. 新增文件

- Manifest v0.2.3：tools/database_migrations/candidate_migrations/APP-GROUP-SYNC-schema-manifest-v0.2.3.json
- Runtime record v0.1.2：tools/database_migrations/candidate_migrations/APP-GROUP-SYNC-runtime-schema-evidence-record-v0.1.2.json
- 旧版本全部保留；不覆盖历史草案。

## 6. 验证与边界

- 所有六个历史版本已重新fetch并核对blob SHA；新manifest的runtime record ref固定了0.1.1 blob SHA。
- v0.2.3与runtime record v0.1.2生成前执行JSON.parse语法检查；本批未运行独立JSON Schema validator/CI。
- 未连接D1、未执行SQL/SQLite/Node/Miniflare/workerd、未读取Secrets/bindings、未生成密钥、未部署、未merge。
- 未修改Worker/API/APP/DDL/tests/workflow。
- node_sync_logs仍为Worker sync-route兼容性阻断；当前真实数据库列状态UNKNOWN。

## 7. 下一批

第728批建议：
1. 对v0.2.3/runtime record v0.1.2执行独立结构与状态矩阵复核；
2. 检查manifest source refs与runtime record exact blob SHA、trust registry pin和签名payload字段闭包；
3. 对A/B/C及Worker overall deployment gate建立完整状态真值表；
4. 继续保持离线，不连接D1、不创建密钥、不实现collector/readiness代码；
5. node_sync_logs持续BLOCKED_FAIL_CLOSED。

## 8. 回滚

本批仅新增manifest/runtime record设计和审计/会话/进度/接手文档；旧版本保留，可revert本批提交，无数据库回滚事项。