# 第726批｜Runtime Evidence目标绑定、哈希确定性与Fail-Closed审计

- 日期：2026-11-30
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-726
- candidate：feature/starjump-worker-dynamic-groups-ab @ 69e6d87861c065d03075be92b98b7bd32f7e8679
- 本批范围：对v0.2.1与Runtime Evidence v0.1做第二轮结构负面复核；新增manifest v0.2.2和runtime evidence record v0.1.1设计修订；不连接D1。

## 1. 负面复核结论

发现五项缺口，并在新版本中补齐设计契约：

1. **目标身份与防重放：**原record只有opaque target ref，缺少目标binding对照、一次性challenge和消费账本。v0.1.1新增expected/observed binding alias、database ID SHA-256 fingerprint（只作关联，不作认证）、challenge ID/nonce/expiry/单次消费ledger及trusted collector detached signature。没有签名或ledger证据时为UNATTESTED/UNKNOWN。
2. **规范化hash确定性：**原canonicalization未定义数组排序和SQL字节处理。v0.1.1指定RFC8785 JCS，分别定义sqlite_master/table columns/indexes/FK/triggers数组排序；精确SQL UTF-8字节不做trim/casefold/whitespace normalization；分离schema_payload_sha256与evidence_record_sha256。
3. **Trigger SQL脱敏：**新增raw SQL exact-byte SHA-256、redacted SQL文本、redaction rule IDs和semantic verification status。被脱敏的SQL不能单独证明trigger语义；除非有可信采集器对原始SQL摘要的签名证明，否则必需trigger语义保持UNKNOWN/BLOCKED。
4. **部分采集与未知对象：**新增COMPLETE/PARTIAL/FAILED状态、逐query结果/row count/error、必需查询清单、views/unknown objects及collector_errors。任何必需查询缺失、unsupported、错误、部分结果、未知对象或collector错误均使相关readiness UNKNOWN_FAIL_CLOSED。
5. **Replay/freshness：**不在manifest硬编码TTL；由调用方签发expires_at，消费端维护一次性challenge ledger并拒绝nonce/challenge重复、过期或target/environment/binding不匹配。

## 2. 新增文件

- Manifest v0.2.2：tools/database_migrations/candidate_migrations/APP-GROUP-SYNC-schema-manifest-v0.2.2.json
- Runtime Evidence record v0.1.1：tools/database_migrations/candidate_migrations/APP-GROUP-SYNC-runtime-schema-evidence-record-v0.1.1.json
- v0.2.1与runtime record v0.1均保留，未覆盖。

## 3. 安全解释

- target fingerprint仅用于稳定关联，不能作为认证凭据；raw database ID/account ID/Secrets不得进入证据文件。
- 只有可信collector签名、target binding匹配、challenge未过期且首次消费、采集完整、snapshot hash正确时，才可能将证据用于当前schema readiness。
- schema payload hash与full evidence record hash分开，避免时间/采集者等provenance字段改变schema内容摘要。
- Trigger SQL如发生redaction，显示文本不可用于独立语义证明；不得把脱敏后的SQL hash冒充原始SQL canonical digest。
- views和unknown object也必须入清单；不能把未识别对象静默丢弃。

## 4. 验证与边界

- v0.2.2与runtime evidence record v0.1.1生成前均通过JSON.parse语法解析；创建后将执行read-back解析与关键字段核验。
- 没有独立JSON Schema validator/CI；没有运行SQL/SQLite/Node/Miniflare/workerd；没有连接D1；未读取Secrets/bindings。
- 未修改Worker/API/APP/DDL/tests/workflow；未部署/merge/cherry-pick。
- node_sync_logs三列仍BLOCKED_FAIL_CLOSED。

## 5. 下一批

第727批建议进行最终跨版本一致性审计：
1. 核对v0.2.2引用的runtime record版本与实际路径/blob SHA；
2. 设计manifest版本迁移/兼容规则，避免0.2/0.2.1/0.2.2并列时接手者误用旧版；
3. 明确签名key rotation与collector identity trust root的离线设计，但不创建密钥、不读取Secrets；
4. 检查A/B/C readiness对UNATTESTED/EXPIRED/REPLAYED/PARTIAL/REDACTED/UNKNOWN的状态传播；
5. node_sync_logs继续BLOCKED_FAIL_CLOSED。
任何collector/readiness代码、自动化测试、DDL或业务源码实施需用户明确授权。

## 6. 回滚

本批只新增v0.2.2与runtime evidence record v0.1.1及报告/会话/进度/接手文档；旧版本保留，可revert本批提交，无数据库回滚事项。