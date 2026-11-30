# 第728批会话记录｜Manifest版本链与Readiness真值表

- 日期：2026-11-30
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-728
- main起始HEAD：5d10550a152112a67e6d181143ddfebb44cf276c
- candidate：feature/starjump-worker-dynamic-groups-ab @ 69e6d87861c065d03075be92b98b7bd32f7e8679

## 1. 目标

复核v0.2.3/runtime record v0.1.2 source refs、签名payload闭包、版本pin与A/B/C/Worker overall状态传播。

## 2. 发现

- 0.2.3 runtime_evidence_contract_ref仍指向runtime record 0.1.1，未跟进0.1.2 trust-chain版本。
- A/B/C readiness与Worker overall deployment gate需要显式分离真值表。
- node_sync_logs属于Worker sync commit/log routes，不属于GET V2 catalog A依赖；不应自动阻断A/B/C，但可阻断包含这些routes的Worker整体部署。

## 3. 修订

- 新增Manifest v0.2.4，精确pin Runtime record 0.1.2 blob SHA ddadc88fee6601427eb6753f4f0baaf0a920abe5。
- 新增runtime record lineage和A/B/C/Worker sync-route/Worker bundle deploy readiness truth table。
- 明确TRUSTED_CURRENT前置条件：target/binding匹配、challenge一次性有效、签名和trust root/key registry有效、capture完整、查询全部成功、hash验证通过。
- B与C各自附加条件按功能依赖闭包执行；Worker整体部署按bundle中所有route gates求合取。

## 4. 验证与边界

- v0.2.4 JSON创建前JSON.parse通过；创建后将read-back核验。
- 未运行JSON Schema validator/CI、SQL/SQLite/Node/Miniflare/workerd；未连接D1；未读取Secrets；未生成密钥；未改业务源码/DDL/tests/workflow；未部署/merge。
- node_sync_logs三列当前状态UNKNOWN，Worker sync-route gate仍BLOCKED。

## 5. 下一批

第729批：最终跨文档一致性审计；复核状态真值表所有边界；定义人工只读证据采集交接模板，不连接D1。