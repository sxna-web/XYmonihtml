# 第726批会话记录｜Runtime Evidence目标绑定与完整性契约

- 日期：2026-11-30
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-726
- candidate：feature/starjump-worker-dynamic-groups-ab @ 69e6d87861c065d03075be92b98b7bd32f7e8679

## 1. 目标

对v0.2.1 manifest与Runtime Evidence record v0.1做第二轮结构负面复核，检查target identity防重放/错环境绑定、规范化hash确定性、trigger SQL脱敏、未知对象和部分采集fail-closed传播。

## 2. 发现

- 原record缺少expected/observed binding比对、一次性challenge与消费账本、trusted collector attestation。
- 原canonicalization描述没有完整定义数组排序、SQL原文处理和schema hash/evidence record hash分离。
- 原trigger SQL字段未定义redaction与语义验证边界。
- 原introspection没有query-by-query完整性结果，unsupported/error/partial可能被误当空结构。
- 原记录未明确consumer-side replay ledger与expiry检查。

## 3. 修订产出

- 新增manifest v0.2.2；保留v0.2和v0.2.1。
- 新增Runtime Evidence record v0.1.1；保留v0.1。
- 增加opaque target ref + target fingerprint + expected/observed binding alias；fingerprint只用于关联，不用于认证。
- 增加challenge_id/nonce/expiry/single-use verifier ledger与trusted collector detached signature；未签名或无ledger为UNATTESTED。
- 规范化采用RFC8785 JCS；明确各类数组排序；SQL原始UTF-8字节不trim/casefold/whitespace normalize；分离schema_payload_sha256与evidence_record_sha256。
- trigger SQL记录raw SQL摘要、redacted text、redaction rules；脱敏SQL不能独立证明trigger语义。
- 加入COMPLETE/PARTIAL/FAILED、逐query结果、views/unknown objects、collector errors；不完整即UNKNOWN_FAIL_CLOSED。

## 4. 验证

- 两份JSON在创建前通过JSON.parse；创建后将read-back复核。
- 未运行JSON Schema validator/CI、SQL/SQLite/Node/Miniflare/workerd；未连接D1；未读取Secrets/bindings。
- 未修改Worker/API/APP/DDL/tests/workflow；未merge/deploy。
- node_sync_logs仍BLOCKED_FAIL_CLOSED。

## 5. 下一批

第727批：跨版本引用一致性、manifest版本迁移/兼容策略、collector trust root/key rotation离线设计、A/B/C对UNATTESTED/EXPIRED/REPLAYED/PARTIAL/REDACTED/UNKNOWN状态传播审计。不得创建密钥或读取Secrets。