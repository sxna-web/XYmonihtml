# StarJump D1只读 Schema Evidence 采集交接模板 v0.1

> 状态：设计模板 / 未采集 / 不构成D1访问授权。Batch77 default-deny持续有效。

## 1. 使用前提

- 仅在用户对明确目标环境另行明确授权后，才可进行只读schema采集。
- 本模板不授权连接D1，不授权执行SQL/PRAGMA，不授权读取Secrets/bindings，不授权部署或迁移。
- 只采集schema元数据；禁止导出任何业务行数据、卡密、订阅URL、token、账号信息或凭证。
- 手工导出的文件属于USER_SUPPLIED_RUNTIME_CANDIDATE / UNATTESTED；在可信collector签名、target challenge与trust registry完成前，不得标记TRUSTED_CURRENT，也不能解除readiness阻断。

## 2. 目标环境确认

| 字段 | 必填 | 说明 |
|---|---|---|
| environment | 是 | 明确填写Staging或Production；不得推断 |
| database_alias | 是 | 用户/操作者确认的非敏感名称 |
| opaque_target_ref | 是 | 稳定、不含原始数据库ID的外部引用 |
| expected_binding_alias | 是 | 预期Worker binding别名 |
| observed_binding_alias | 是 | 实际核对到的binding别名，必须与预期一致 |
| target_fingerprint | 可信采集时必填 | 按Runtime record 0.1.2规则生成；仅作关联，不作认证 |
| capture_at_utc | 是 | ISO-8601 UTC时间 |
| operator_identity | 是 | 非敏感操作者/工具标识 |
| authorization_reference | 是 | 用户明确授权记录或审批编号；不得伪造 |

禁止写入raw database ID、account ID、API token、Cloudflare Secret、私钥或凭证。

## 3. 必须采集的schema对象

只读采集范围：

1. sqlite_master中的table、index、trigger、view及无法识别的对象；保留对象type/name/tbl_name/SQL定义。
2. 每张表的PRAGMA table_info完整结果，保留cid、name、type、notnull、dflt_value、pk。
3. 每张表的PRAGMA index_list结果；每个索引的PRAGMA index_info完整结果，保留索引顺序与唯一性。
4. 每张表的PRAGMA foreign_key_list完整结果。
5. 所有trigger的所属表、时机、事件、UPDATE OF列及原始SQL摘要；不得仅凭trigger名称认定语义正确。
6. 视图和unknown object必须保留；不得静默丢弃不认识的对象。

任何必需查询unsupported、error、遗漏、返回不完整或collector error，整体capture_status必须为PARTIAL或FAILED；相关readiness保持UNKNOWN_FAIL_CLOSED。

## 4. 敏感SQL处理

- 原始trigger SQL如包含敏感literal，不得写入公开仓库或普通报告。
- 可信collector可在受控环境计算原始SQL精确UTF-8字节SHA-256，再输出redacted SQL、redaction rule IDs和原始摘要的签名证明。
- 只有redacted SQL、没有可信raw-digest attestation时，trigger语义状态必须为REDACTED_UNVERIFIABLE；不能通过trigger readiness。
- SQL文本摘要不得先trim、改大小写或规范化空白。

## 5. 完整性与防重放

- 必须绑定manifest path/version/blob SHA及Worker commit。
- 必须绑定challenge_id、nonce、issued_at、expires_at及一次性消费ledger结果。
- verifier拒绝重复challenge/nonce、过期challenge、目标环境或binding不匹配、签名无效、key revoked或trust root未pin。
- 没有可信collector签名和challenge ledger证据的人工文件，只能作为待复核材料，不得成为TRUSTED_CURRENT。

## 6. 交付文件

建议交付一个schema-only JSON文件，遵循：
- tools/database_migrations/candidate_migrations/APP-GROUP-SYNC-runtime-schema-evidence-record-v0.1.2.json
- 同时附上原始查询结果的受控存储引用、规范化schema_payload_sha256、evidence_record_sha256、byte_length和对象数量。
- 文件名、capture ID、时间、target ref与manifest blob SHA必须一一对应。
- 不要把原始D1 ID、Secrets、账号ID或业务行数据写入GitHub。

## 7. Readiness判定边界

| 状态 | 处理 |
|---|---|
| TRUSTED_CURRENT | 可进入对应依赖闭包的schema比对，仍需对象/列/约束/trigger全部匹配 |
| UNATTESTED | UNKNOWN，不得解除阻断 |
| EXPIRED / REPLAYED / TARGET_MISMATCH | BLOCKED，拒绝证据 |
| PARTIAL / FAILED / UNKNOWN | BLOCKED，保留缺失查询与错误 |
| REDACTED_UNVERIFIABLE | 依赖该trigger语义的能力BLOCKED |
| SCHEMA_MISMATCH | 只阻断声明依赖该对象的能力；依赖能力继承阻断 |

node_sync_logs的trigger_kind、duration_ms、missing_nodes仍属于Worker sync-route兼容性门禁；不能自动扩大为GET V2 catalog A/B/C的依赖。

## 8. 当前状态

- 未采集任何当前D1 schema。
- 未连接Staging或Production。
- 未执行SQL/PRAGMA。
- 未读取Secrets/bindings。
- 当前node_sync_logs三列状态仍UNKNOWN，Worker sync-route gate保持BLOCKED。
- 用户现在无需执行本模板中的任何操作；该模板仅为未来获得单独授权后的交接格式。