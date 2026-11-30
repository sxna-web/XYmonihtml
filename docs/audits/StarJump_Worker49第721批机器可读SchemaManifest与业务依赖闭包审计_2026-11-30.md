# StarJump Worker49 第721批｜机器可读Schema Manifest与业务依赖闭包审计

- 日期：2026-11-30
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-721
- main起始HEAD：`27c8688f3e9b450b5eb591b8517af3be9aa59cf6`
- candidate HEAD：`69e6d87861c065d03075be92b98b7bd32f7e8679`
- compare：diverged；candidate ahead 894 / behind 649；merge base `665c978e4e8d847d6700217175187e3c5a5c7c52`
- 本批类型：候选源码/迁移SQL只读静态审计 + 新增机器可读JSON文档；无业务实现变更。

## 1. 本批成果

新增机器可读manifest草案：
`tools/database_migrations/candidate_migrations/APP-GROUP-SYNC-schema-manifest-v0.1.json`

- 状态标记：`0.1.0-draft`、`candidate_static_contract_not_runtime_verified`。
- 源DDL固定到候选分支commit和blob SHA。
- 纳入002四表、完整列/PK/unique/FK/CHECK摘要、4个显式索引、12个trigger名称/目标表/时机/语义断言。
- 纳入两个003预期trigger及缺失状态。
- 建立A（GET/catalog）、B（ACK/H2/H3）、C（owner transfer）capability依赖。
- 对GET、ACK、owner-transfer列出实际Worker SQL所引用的业务表和已确认列。
- 明确列出SELECT *导致的完整行结构未知项、外部token verifier依赖、readiness写副作用门禁。
- 标记所有未被live D1证实的内容；不生成伪造trigger digest。

manifest文件在本次提交后应通过重新读取和JSON解析校验；其内容是候选静态契约，不是生产schema inventory。

## 2. 本批源码与迁移证据

### 候选源文件
- Worker：`backend/worker/V2.5-DEV-B1-CORE-AUTH-49/Worker.js`，blob `5d766c2d9c4901aa894839a6645096f1bd6de9b8`
- 002 migration：`tools/database_migrations/candidate_migrations/APP-GROUP-SYNC-002.sql`，blob `6fd62f714d28aa867a55d98aa3f44a57b13db23e`
- CARD mapping migration：`tools/database_migrations/candidate_migrations/APP-CARD-GROUP-MAPPING-001.sql`，blob `1a1ce1a24e72021730cf5faf47f5dabe879aac3b`
- owner transfer migration：`tools/database_migrations/candidate_migrations/APP-CARD-OWNER-TRANSFER-001.sql`，blob `1f137060299de621948aa1995bd5fe9560933c61`
- owner transfer plan：`backend/worker/V2.5-DEV-B1-APP-PROTOCOL-66/card-owner-transfer-sql-plan.mjs`，blob `c44bba356e4f4f41aed4ab167f590b583c33a511`
- owner transfer adapter：`backend/worker/V2.5-DEV-B1-APP-PROTOCOL-66/card-owner-transfer-d1-adapter.mjs`，blob `66c28fbb07abf9f9c6867f09e1dfd1719860b870`
- Batch77只读schema inventory SQL：`docs/database/diagnostics/V2.5-DEV-B1-APP-SCHEMA-MANIFEST-77_READ_ONLY.sql`，blob `4be146603811ce89ce36f4ed02ca1cbcfeae5b28`。仅作为既有schema盘点参考，本批未执行。

### 分支实时身份
- main起始HEAD：`27c8688f3e9b450b5eb591b8517af3be9aa59cf6`
- candidate HEAD：`69e6d87861c065d03075be92b98b7bd32f7e8679`
- candidate ahead894/behind649，diverged；merge base `665c978e4e8d847d6700217175187e3c5a5c7c52`。
- 不整体merge，不覆盖main Worker。

## 3. GET /api/app/groups?schema_version=2业务依赖闭包

静态SQL读取证实下列表被V2 handler或其响应构造函数使用：

| 表 | 用途 | 关键字段（按SQL引用） |
|---|---|---|
| `app_entitlements` | device授权证明、到期状态 | id, admin_user_id, card_id, device_id, status, expires_at, purge_at, created_at |
| `app_cards` | card有效状态及owner校验 | id, admin_user_id, status, manual_disabled, expires_at |
| `app_free_grants` | 免费授权admin scope | device_id, admin_user_id |
| `app_groups` | 返回分组与mode/enabled/sort | id, admin_user_id, name, mode, enabled, sort, created_at；handler使用SELECT * |
| `app_group_members` | assigned group设备成员 | group_id, device_id |
| `admin_app_perms` | free group开关 | admin_user_id, free_group_enabled |
| `app_card_group_mappings` | CARD分组映射 | id, card_id, admin_user_id, group_id, status；当前handler把此表作为可选路径，缺失会标记card_groups_error |
| `app_group_sources` | group-source关系 | group_id, source_id |
| `subscription_sources` | source名称、启用状态 | id, name, enabled |
| `node_records` | 节点快照 | id, source_id, name, protocol, server, port, uri, tier, enabled |
| `source_approvals` | source审核过滤 | source_id, status |
| `app_admin_catalog_state` | generation读取 | admin_user_id, current_generation, updated_at |
| `app_admin_catalog_events` | tombstone与generation事件 | event_id, admin_user_id, generation, event_kind, resource_type, group_id, node_id, created_at, delete_after |
| `app_device_admin_sync_state` | 设备已应用generation | device_id, admin_user_id, applied_generation |
| `app_device_catalog_event_acks` | 排除已ACK tombstone | device_id, event_id |

额外依赖：
- `verifyEntToken`及其配置密钥/pepper来源（不是本批要读取的Secret；不得读取或输出Secret）。
- `groupNodeList`查询source/node并过滤approval；单个分组最多返回2000节点，超出时`nodes_complete=false`。
- `app_groups`在可见组查询中使用`SELECT *`，因此上表只列已明确引用字段，完整返回行schema仍需以部署schema只读盘点为准。
- CARD mapping在当前GET实现中有optional fallback；但若产品验收要求CARD分组必须可见，则不能把缺失mapping表视为完整ready。应由capability/产品策略明确区分“基础GET可响应”和“CARD目录完整可用”。

**重要顺序问题：**V2先调用`readAppCatalogGenerations()`，该函数执行batch INSERT缺失的`app_admin_catalog_state`，再SELECT generation。A readiness必须先于它；readiness不能调用该函数作为探测。

## 4. POST /api/app/groups/ack业务依赖闭包

| 表 | 用途 | 关键字段 |
|---|---|---|
| `app_entitlements` | device/token映射到admin scope | id, admin_user_id, device_id, created_at |
| `app_free_grants` | 额外授权scope | device_id, admin_user_id |
| `app_admin_catalog_state` | generation查询 | admin_user_id, current_generation |
| `app_admin_catalog_events` | event/tombstone校验 | event_id, admin_user_id, generation, event_kind, delete_after |
| `app_device_admin_sync_state` | applied_generation检查与UPSERT | device_id, admin_user_id, applied_generation, snapshot_hash, last_applied_at, last_seen_at |
| `app_device_catalog_event_acks` | ACK写入 | device_id, event_id, admin_user_id, generation, acked_at, result_hash |

- ACK仍调用`readAppCatalogGenerations()`，故B readiness必须先于其state初始化batch。
- ACK要求event为tombstone、generation精确匹配、服务器时间已达delete_after、设备已应用该generation。
- H2 UPSERT仍可在同generation覆盖snapshot_hash。
- H3仍用`INSERT OR IGNORE`，没有003异值冲突trigger。
- `ack_count`仍是请求数组长度，不是inserted rows。
- APP result_hash跨进程重启稳定性未证明，不能仅凭后端trigger设计直接启用异hash409。

## 5. Owner-transfer业务依赖闭包

| 表 | 用途 | 关键字段 |
|---|---|---|
| `app_cards` | card owner/status CAS | id, admin_user_id, status, manual_disabled, expires_at |
| `app_users` | target active及actor角色状态 | id, status, role |
| `user_sessions` | super-admin session校验 | id, user_id, acting_as_user_id, revoked_at, expires_at |
| `app_entitlements` | card entitlement snapshot与owner更新 | id, card_id, admin_user_id, device_id, starts_at, expires_at, purge_at, status |
| `app_groups` | mapping owner/mode校验 | id, admin_user_id, mode |
| `app_card_group_mappings` | active mapping snapshot/revoke | id, card_id, admin_user_id, group_id, status, removed_at, updated_at |
| `app_card_group_mapping_history` | mapping历史append | event_id, admin_user_id, card_id, group_id, action, actor_user_id, request_id, before_json, after_json, created_at |
| `app_admin_catalog_state` | 当前只初始化old owner | admin_user_id, current_generation, updated_at |
| `app_admin_catalog_events` | 当前只为old owner mapping关联groups写refresh | 002事件列 |
| `app_card_owner_transfer_requests` | 幂等回执 | actor_user_id, idempotency_key, card_id, target_admin_id, payload_sha256, response_json, created_at |
| `admin_audit_events` | audit append | actor_user_id, effective_user_id, action, target_type, target_id, request_id, before_json, after_json, result, reason, detail |

- `APP-CARD-GROUP-MAPPING-001.sql`创建mapping/history表并声明mapping owner/mode和append-only triggers。
- `APP-CARD-OWNER-TRANSFER-001.sql`创建idempotency requests表。
- adapter在batch之前读取card、target、entitlements、active mappings；未读取old/new管理员全量`app_groups`。
- plan按entitlement/mapping逐行展开匿名bind，参数规模仍为`10 + 8E + 5M`。
- 当前只有old owner的mapping关联group event；没有new owner完整目录刷新，old owner无mapping时也可能无group event。
- adapter schema check只查11个required table name，不核对columns/index/FK/trigger。
- 因此C readiness必须包含owner-transfer业务表完整结构、mapping history和request unique/index约束、旧新管理员全组snapshot及同batch双边events。

## 6. Manifest对象闭包与限制

JSON manifest已包含：
- 002四表列、PK、unique、FK、CHECK摘要；
- 四个显式索引的table/column顺序；
- 12个trigger名称、目标表、时机和关键语义断言；
- 两个003计划trigger，明确status=not_present_in_candidate；
- A/B/C capability依赖；
- GET/ACK/owner-transfer业务表及字段引用；
- readiness纯只读与失败契约；
- 尚未证实项。

Manifest中不包含伪造的trigger SQL digest。待003 SQL审定后，应保留字符串literal的canonical tokenizer生成digest；digest不能替代SQLite/D1行为测试。

**重要限制：**业务表字段列表是Worker SQL引用闭包，不等于完整表定义。app_groups SELECT *、各基础表实际CHECK/UNIQUE/FK/index、以及线上真实D1 schema均未得到完整证据。应通过Batch77准入契约允许的只读环境inventory补齐；本批未执行该inventory。

## 7. Readiness能力矩阵

| Capability | 需要 | 当前状态 |
|---|---|---|
| A Catalog V2 | 002四表/四索引/12 triggers + GET业务表schema | 002候选DDL静态存在；业务schema/运行时未证实；入口gate缺失 |
| B ACK/H2/H3 | A + 003两个hash conflict triggers + Worker冲突映射 | blocked：003不存在，Worker guards缺失 |
| C Owner transfer | A + 业务schema + old/new groups snapshot CAS + fixed16 binds +双边events | blocked：均未完整实施 |

Readiness应只用sqlite_master及PRAGMA；任何检查失败503 fail closed；不能在gate前调用state initializer、db.batch或业务写；不自动建表/索引/trigger。

## 8. 本批操作和验证状态

完成：
- 重新读取AGENTS、README、功能基线、工具可靠性方案、Batch77、第720批报告/会话、开发进度、最新接手卡。
- 重新读取候选002、Worker、CARD mapping migration、owner-transfer migration/plan/adapter、Batch77只读schema inventory SQL。
- 核对main/candidate实时HEAD及compare。
- 新增机器可读JSON manifest并准备回读JSON解析校验。

未执行：
- 未修改Worker/API/APP/DDL/test/workflow。
- 未创建003 migration。
- 未运行Node/SQLite/Miniflare/workerd或任何SQL。
- 未连接真实D1；未读取真实D1 schema。
- 未读取/修改Secrets或bindings。
- 未cherry-pick/merge/deploy。

## 9. 第722批建议

1. 对JSON manifest进行回读、JSON.parse和对象数量/键集合核验。
2. 补齐基础业务表完整schema证据；区分candidate fixture、candidate migration、main源码、线上D1四种证据层级。
3. 将GET、ACK、owner-transfer的schema依赖转成分层静态source contract，不直接宣称可部署。
4. 形成最小候选readiness模块和测试的变更计划；若需真正修改候选源码/测试，先取得用户明确授权。
5. Batch77 D1 default-deny、无OS级禁网不启动Miniflare、禁止整体merge/deploy等约束持续。

## 10. 回滚

本批新增JSON manifest和审计/会话/进度/接手文档；未更改业务逻辑或数据库。可revert本批文档提交；无需数据库回滚。
