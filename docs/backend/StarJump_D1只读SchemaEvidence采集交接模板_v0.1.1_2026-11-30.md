# StarJump D1只读 Schema Evidence 采集交接模板 v0.1.1

> 状态：设计模板 / 未采集 / 不构成D1访问授权。Batch77 default-deny持续有效。

## 1. 使用前提

- 仅在用户对明确目标环境另行明确授权后，才可进行只读schema采集。
- 本模板不授权连接D1，不授权执行SQL/PRAGMA，不授权读取Secrets/bindings，不授权部署或迁移。
- 只采集schema元数据；禁止导出业务行数据、卡密、订阅URL、token、账号信息或凭证。
- 手工导出的文件属于USER_SUPPLIED_RUNTIME_CANDIDATE / UNATTESTED；在可信collector签名、target challenge与trust registry完成前，不得标记TRUSTED_CURRENT。

## 2. 目标环境确认

| 字段 | 必填 | 说明 |
|---|---|---|
| environment | 是 | 明确填写Staging或Production；不得推断 |
| database_alias | 是 | 用户/操作者确认的非敏感名称 |
| opaque_target_ref | 是 | 稳定、不含原始数据库ID的外部引用 |
| expected_binding_alias | 是 | 预期Worker binding别名 |
| observed_binding_alias | 是 | 实际核对到的binding别名，必须与预期一致 |
| target_fingerprint | 可信采集时必填 | SHA256(UTF8('starjump-d1-target-v1:' + exact_database_id))；仅作关联，不作认证 |
| capture_at_utc | 是 | ISO-8601 UTC时间 |
| operator_identity | 是 | 非敏感操作者/工具标识 |
| authorization_reference | 是 | 用户明确授权记录或审批编号；不得伪造 |

禁止写入raw database ID、account ID、API token、Cloudflare Secret、私钥或凭证。

## 3. Challenge与信任链

- 记录challenge_id、nonce、issued_at_utc、expires_at_utc及一次性消费ledger结果。
- 必须核对trust root out-of-band pin、collector key registry path/blob SHA、key_id、Ed25519公钥、环境scope、有效期、rotation epoch与revocation状态。
- collector detached signature必须覆盖schema_payload_sha256、evidence_record_sha256、capture_id、challenge/nonce、target ref/fingerprint、environment、observed binding、captured_at、Worker commit和manifest blob SHA。
- 私钥只能存放于外部安全保管，不得提交GitHub或粘贴到聊天。
- 人工采集但没有trusted collector signature/ledger proof的材料保持UNATTESTED。

## 4. 必须采集的schema对象

1. sqlite_master中的table、index、trigger、view及unknown object；保留type/name/tbl_name/SQL定义。
2. 每张表的PRAGMA table_info完整结果，保留cid、name、type、notnull、dflt_value、pk。
3. 每张表的PRAGMA index_list结果；每个索引的PRAGMA index_info完整结果，保留索引顺序与唯一性。
4. 每张表的PRAGMA foreign_key_list完整结果。
5. 所有trigger的所属表、时机、事件、UPDATE OF列及原始SQL摘要。
6. 视图和unknown object必须保留；不得静默丢弃不认识的对象。

任何必需查询unsupported、error、遗漏、返回不完整或collector error，整体capture_status必须为PARTIAL或FAILED；相关readiness保持UNKNOWN_FAIL_CLOSED。

## 5. 规范化与hash

- Schema payload使用RFC8785 JSON Canonicalization Scheme（JCS）。
- sqlite_master objects按type/name/tbl_name排序；table columns按cid；index_list按seq；index_info按seqno；foreign keys按id/seq；triggers按name/tbl_name。
- Unicode按原始code points保留；SQL原始UTF-8字节不得trim、case-fold或改写空白。
- 分别生成schema_payload_sha256和evidence_record_sha256；记录byte_length与对象数量。
- evidence_record_sha256按Runtime record 0.1.2定义，不包含该hash字段本身和detached signature。

## 6. 敏感SQL处理

- 原始trigger SQL如包含敏感literal，不得写入公开仓库或普通报告。
- 可信collector在受控环境计算原始SQL精确UTF-8字节SHA-256，再输出redacted SQL、redaction rule IDs和原始摘要签名证明。
- 只有redacted SQL、没有可信raw-digest attestation时，trigger语义状态必须为REDACTED_UNVERIFIABLE；不能通过trigger readiness。

## 7. 完整性与防重放

- 必须绑定manifest path/version/blob SHA及Worker commit。
- verifier拒绝重复challenge/nonce、过期challenge、目标环境或binding不匹配、签名无效、key revoked或trust root未pin。
- 必需query inventory全部成功且无partial result；unknown object或collector error使capture不完整。
- 手工文件无可信签名与challenge ledger时只能作为待复核材料，不得成为TRUSTED_CURRENT。

## 8. Readiness状态

| 状态 | 处理 |
|---|---|
| TRUSTED_CURRENT | 可进入对应依赖闭包schema比对，仍需对象/列/约束/trigger全部匹配 |
| UNATTESTED / TRUST_ROOT_UNPINNED / SIGNATURE_INVALID / KEY_REVOKED | UNKNOWN，不得解除阻断 |
| EXPIRED / REPLAYED / TARGET_MISMATCH | BLOCKED，拒绝证据 |
| PARTIAL / FAILED / UNKNOWN | BLOCKED，保留缺失查询与错误 |
| REDACTED_UNVERIFIABLE | 依赖该trigger语义的能力BLOCKED |
| SCHEMA_MISMATCH | 只阻断声明依赖该对象的能力；依赖能力继承阻断 |

node_sync_logs的trigger_kind、duration_ms、missing_nodes属于Worker sync-route兼容性门禁；不能自动扩大为GET V2 catalog A/B/C依赖。

## 9. 当前状态

- 未采集任何当前D1 schema；未连接Staging或Production；未执行SQL/PRAGMA。
- 未读取Secrets/bindings；未创建密钥或trust registry。
- 当前node_sync_logs三列状态UNKNOWN，Worker sync-route gate保持BLOCKED。
- 用户现在无需执行本模板中的任何操作；该模板仅为未来获得单独授权后的交接格式。