# 第724批｜Schema Manifest v0.2证据等级与数据库可信度审计

- 日期：2026-11-30
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-724
- main起始HEAD：b5f2c389ea6cabf164687624fe9626afcbfa6139
- candidate分支：feature/starjump-worker-dynamic-groups-ab
- candidate HEAD：69e6d87861c065d03075be92b98b7bd32f7e8679
- compare：diverged；candidate ahead 894 / behind 662；merge base 665c978e4e8d847d6700217175187e3c5a5c7c52
- v0.2 manifest：tools/database_migrations/candidate_migrations/APP-GROUP-SYNC-schema-manifest-v0.2.json；blob 8f486a7785341925ca2721dfaf5a155ab1edd2d8

## 1. 结论

1. 新增机器可读manifest v0.2.0-draft。保留v0.1原有表/索引/trigger/A-B-C capability与业务依赖；新增evidence_model、evidence_sources、table_evidence、candidate_source_inventory、capability_evidence、readiness_evidence_contract、known_schema_conflicts。
2. 证据分为用户提供的历史schema快照、旧Worker静态字段提示、candidate migration DDL、candidate Worker SQL引用、当前目标数据库只读introspection、未知/缺证据。不同来源不得合并成未经限定的当前schema。
3. 历史快照只证明快照日期和环境；旧Worker字段表仅作线索；candidate DDL只证明候选预期结构；candidate SQL只证明候选代码使用字段；只有对明确目标环境的新鲜只读introspection可证明当前schema。
4. node_sync_logs仍为明确差异：2026-11-28历史Staging快照只有9列；候选Worker使用trigger_kind、duration_ms、missing_nodes；旧静态清单只列出这三个字段作为旧ALTER目标，不能证明执行成功。当前真实D1状态未知，readiness BLOCKED_FAIL_CLOSED。
5. schema-status只检查表存在，不能证明列、类型、默认值、PK/unique/FK、索引或trigger语义完整。
6. 本批不创建node_sync_logs迁移，不修改候选业务代码或测试；不连接任何D1。

## 2. 证据来源注册表

| ID | 分类 | 来源 | 可信边界 |
|---|---|---|---|
| SRC-HIST-STAGING-2026-11-28 | 用户提供历史schema快照 | docs/backend/StarJump_V2.5_starjump-staging_D1结构基准快照_2026-11-28.md；blob 49f6aebccdf65c6222b3de14c4e69eb22e169b4f | 仅证明2026-11-28 starjump-staging快照 |
| SRC-LEGACY-WORKER-INVENTORY-2026-11-28 | 旧Worker静态字段提示 | docs/release/V2.5.0_RC1_Worker数据库表字段静态清单_2026-11-28.json；blob 68454271c38c66e1360e4cd97ce222c85824b89f | 非完整schema；旧ALTER目标不代表成功应用 |
| Candidate Worker/adapter/SQL plans | candidate源码引用 | 6个文件，精确blob SHA见v0.2 evidence_sources | 仅候选代码证据，不证明已部署 |
| Candidate migrations | 候选DDL | SYNC-001/002、CARD mapping 001、CARD owner transfer 001 | 仅候选预期结构，不证明已应用 |

## 3. v0.2证据模型

- 每个证据源记录source_id、分类、路径、blob SHA、ref/branch、适用环境、观察时间、范围、权威级别和局限。
- 每张表分别记录历史快照列、候选migration列、旧Worker提示列、候选SQL所需列及其来源。
- current_runtime_schema_status默认UNKNOWN_NOT_INTROSPECTED；没有新鲜目标库证据时不得自动提升。
- 历史快照列与candidate-required列不同，标记HISTORICAL_DIFF；不得把差异自动转成DDL修复。
- SELECT *要求完整当前行结构；SQL显式列引用清单不能替代完整schema。
- 证据冲突保留所有来源和时间，不做无声覆盖；无法解析时fail closed。
- 只有显式标识环境/数据库目标、观察时间、schema快照hash及sqlite_master/PRAGMA对象证据的新鲜只读introspection，才可能满足运行时schema gate。

## 4. node_sync_logs表级阻断

历史快照列：id、source_id、source_name、status、total_nodes、added_nodes、updated_nodes、error_message、created_at。

候选Worker必需额外列：trigger_kind、duration_ms、missing_nodes。

旧Worker清单的证据为B_WORKER_SQL_AND_LEGACY_ALTER_ONLY；仅列三个ALTER目标字段，没有CREATE TABLE定义。

候选Worker当前源码引用位置：
- Worker.js:1465: `INSERT INTO sync_tasks(id, source_id, generation, lease_owner, lease_token_hash, actor_user_id, trigger_kind, status)
- Worker.js:1586: `INSERT INTO node_sync_logs(source_id, source_name, status, total_nodes, added_nodes, updated_nodes, error_message, trigger_kind, duration_ms, missing_nodes)
- Worker.js:1776: missing_nodes: missing, disabled_missing: disableMissing ? missing : 0,
- Worker.js:5168: "admin_audit_events", "node_sync_logs",
- Worker.js:7188: trigger_kind, duration_ms, missing_nodes, error_message, created_at
- Worker.js:7189: FROM node_sync_logs WHERE source_id IN (
- Worker.js:7492: trigger_kind, duration_ms, missing_nodes, error_message, created_at
- Worker.js:7493: FROM node_sync_logs WHERE source_id = ? ORDER BY id DESC LIMIT ?`,
- Worker.js:7497: trigger_kind, duration_ms, missing_nodes, error_message, created_at
- Worker.js:7498: FROM node_sync_logs ORDER BY id DESC LIMIT ?`,
- Worker.js:7508: `SELECT id, source_id, generation, trigger_kind, status, node_count, staged_count, missing_count,

历史快照没有三列；旧字段清单只是旧ALTER目标提示；CORE-AUTH-48旧版try/catch ALTER尝试不能证明迁移成功；CORE-AUTH-49候选Worker没有对应ALTER；当前schema-status只核表名；真实当前D1是否有三列仍UNKNOWN。

因此状态必须是HISTORICAL_SCHEMA_DIFF / CURRENT_SCHEMA_UNKNOWN / BLOCKED_FAIL_CLOSED。不得自动创建ALTER迁移、不得连接真实D1验证或执行DDL。

## 5. Candidate迁移闭包与能力状态

- 当前Worker直接引用的8张candidate-only表均可在SYNC-002、CARD-GROUP-MAPPING-001、CARD-OWNER-TRANSFER-001找到候选DDL。
- SYNC-001的app_group_sync_state、app_group_sync_items在本轮直接Worker SQL扫描中未发现引用；保留历史候选，不推断删除。
- A：候选四表/索引/12 triggers结构已定义，但目标运行时schema未核验；readiness gate仍缺。
- B：APP-GROUP-SYNC-003不存在；H2同代hash冲突与H3 result_hash冲突guard缺失，保持BLOCKED。
- C：owner-transfer仍缺完整old/new group snapshot CAS、固定16 JSON snapshot binds及双边同batch generation events，保持BLOCKED。

## 6. 静态扫描方法与局限

- 6个候选实现文件，直接.prepare() SQL字符串字面量434条。
- 通过静态字符串提取、表引用/别名、INSERT/UPDATE列和SELECT *位置做核对；不是完整SQL AST。
- 动态拼接SQL、模板拼接及部分无别名表达式可能未完全覆盖。
- app_groups SELECT *识别12处；历史快照7列完整定义仅是历史证据，不是当前部署证明。

## 7. 测试与操作边界

- v0.2 JSON在生成过程中执行JSON.parse语法解析；这是纯文本JSON语法检查，不是SQLite/D1测试。
- 本批未执行SQL、SQLite、Node测试、Miniflare、workerd；未连接D1；未读取Secrets/bindings；未改Worker/API/APP/DDL/tests/workflow；未merge/cherry-pick/deploy。
- 真实D1/当前Staging schema状态仍未验证。

## 8. 下一批

第725批建议独立负面复核manifest evidence metadata：
1. 检查每个source_id是否可追溯到精确blob SHA/ref/环境/时间；
2. 检查candidate migration对象与table_evidence闭包是否完整，避免把候选DDL写成已部署；
3. 检查历史快照缺表、旧Worker提示、SELECT *、动态SQL和字段别名的unknown传播；
4. 为runtime evidence定义只读采集输出格式和脱敏目标身份字段，但不连接D1；
5. node_sync_logs继续BLOCKED_FAIL_CLOSED。
任何readiness代码、候选测试、DDL或业务源码变更仍需用户明确授权。Batch77真实D1 default-deny持续。

## 9. 回滚

本批仅新增v0.2 JSON和审计/会话/接手/进度文档。可revert本批文档提交；无数据库或业务代码回滚事项。