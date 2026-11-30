# StarJump Worker49 第722批｜SchemaManifest逐项核验与基础业务表证据分层审计

- 日期：2026-11-30
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-722
- main 起始 HEAD：`05263d10209bedde4757172ecd75d0f042b3dd09`
- candidate HEAD：`69e6d87861c065d03075be92b98b7bd32f7e8679`
- compare：diverged；candidate ahead 894 / behind 654；merge base `665c978e4e8d847d6700217175187e3c5a5c7c52`
- 本批范围：只读 GitHub 源码、迁移、历史 schema 快照和文档；无业务源码/DDL/test/workflow改动。

## 1. 本批结论

1. 第721批机器可读 manifest 可正常 JSON 解析；其002对象名称集合与候选原始DDL逐项核对一致：4张表、4个显式索引、12个触发器，名称无遗漏、无多余。
2. 对列定义、主键、NOT NULL、DEFAULT、UNIQUE、FK、CHECK及触发器语义进行了逐段静态对照，未发现需要立即修订manifest的对象遗漏或字段错列。manifest仍是candidate static contract，不是运行时schema证明。
3. `app_groups SELECT *` 的历史完整定义并非完全未知：仓库保留了用户在2026-11-28提供的 `starjump-staging` sqlite_master结构快照，其中定义为 `id, admin_user_id, name, mode, sort, enabled, created_at`。该证据可补充历史schema基准，但不能证明该库当前仍未变化，也不能替代生产schema。
4. 旧版静态字段清单包含18张历史Worker源码内CREATE TABLE定义、22张仅有Worker字段引用的表；其来源是旧Worker blob，不能直接作为当前candidate Worker的完整schema来源。
5. Protocol66隔离fixture显式声明关闭FK且仅建少量基础表，是测试夹具而非完整业务schema；不得用它补齐真实基础表定义。
6. 候选迁移树当前仅有 `APP-GROUP-SYNC-001.sql`、`APP-GROUP-SYNC-002.sql`、`APP-CARD-GROUP-MAPPING-001.sql`、`APP-CARD-OWNER-TRANSFER-001.sql` 四个SQL文件；未发现003迁移。002 manifest文件目前归档在main，而不在candidate分支路径中。

## 2. Manifest与002 DDL逐项核验

来源：
- manifest：`tools/database_migrations/candidate_migrations/APP-GROUP-SYNC-schema-manifest-v0.1.json`，main blob `ddcc850a93360148718866d3ed99dbc50790bfac`
- DDL：`tools/database_migrations/candidate_migrations/APP-GROUP-SYNC-002.sql`，candidate blob `6fd62f714d28aa867a55d98aa3f44a57b13db23e`

机器计数与集合比较：
| 对象 | DDL实际 | Manifest | 集合差异 |
|---|---:|---:|---|
| 表 | 4 | 4 | 无 |
| 显式索引 | 4 | 4 | 无 |
| 触发器 | 12 | 12 | 无 |

逐表核对：
- `app_admin_catalog_state`：3列；PK `admin_user_id`；generation默认0且CHECK非负。
- `app_admin_catalog_events`：11列；PK event_id；两个UNIQUE约束；FK指向catalog_state；generation、event_kind、resource_type、node_id组合及24小时delete_after CHECK均已列入manifest。
- `app_device_admin_sync_state`：6列；复合PK(device_id, admin_user_id)；FK指向catalog_state；applied_generation非负。
- `app_device_catalog_event_acks`：6列；复合PK(device_id,event_id)；复合FK(event_id,admin_user_id,generation)指向events；generation为正数。

12个trigger逐个核对名称、目标表、触发时机和主要断言：generation guard/advance、event append-only、ACK tombstone/deadline/applied-state验证、ACK append-only、sync generation insert/update guard、catalog state generation guard/no-delete、device sync no-generation-rollback。名称与manifest一致。

注意：以上是静态源文件核验；没有执行SQLite/D1 PRAGMA，也没有证明目标数据库已应用002。003两个hash-conflict trigger仍只是manifest中的planned项，candidate migration目录没有003 SQL。

## 3. 基础业务表证据分层

### A级：用户提供的历史D1结构快照（2026-11-28）

文件：`docs/backend/StarJump_V2.5_starjump-staging_D1结构基准快照_2026-11-28.md`，main blob `49f6aebccdf65c6222b3de14c4e69eb22e169b4f`。

该快照包含sqlite_master原始CREATE TABLE文本，可用于历史基准核对以下GET/ACK/owner-transfer依赖表：
- `app_groups`：完整字段为id、admin_user_id、name、mode、sort、enabled、created_at；解决了第721批“SELECT *完整行结构未知”的历史证据缺口。
- `app_cards`、`app_entitlements`、`app_free_grants`、`app_group_members`、`admin_app_perms`、`app_group_sources`。
- `subscription_sources`、`node_records`、`source_approvals`。
- `app_users`、`user_sessions`、`admin_audit_events`。

快照是2026-11-28用户提供的starjump-staging结构证据，不是本批重新连接数据库所得；不能推断其后无变化，不能当作生产schema证据，也不能推断candidate新增表已存在。

### B级：历史Worker源码内CREATE TABLE清单

文件：`docs/release/V2.5.0_RC1_Worker数据库表字段静态清单_2026-11-28.json`，main blob `68454271c38c66e1360e4cd97ce222c85824b89f`。

清单自述来源是旧Worker blob `5da7aa3582558d9da2c2a0ad25a63c5e95e9fe63`，包括18张源码内DDL表、22张仅由Worker SQL字段引用的表、40张去重表、17个索引。它是历史静态来源；A_SOURCE_DDL也不证明线上当前结构，B_WORKER_SQL_FIELD_REFERENCES更不等于完整CREATE TABLE。只能作为字段线索，不能替代candidate当前Worker和D1结构。

### C级：候选迁移与测试夹具

- `APP-CARD-GROUP-MAPPING-001.sql`：candidate blob `1a1ce1a24e72021730cf5faf47f5dabe879aac3b`。创建mapping、mapping_history、admin_requests三表，5个显式索引及10个触发器；文件明确依赖既有app_cards/app_groups，且明确“不添加外键”。
- `APP-CARD-OWNER-TRANSFER-001.sql`：candidate blob `1f137060299de621948aa1995bd5fe9560933c61`。仅创建owner-transfer幂等请求表及一个索引。
- `fixtures/card-group-admin-candidate-schema.sql`：candidate blob `4c314b57fb107adcc2e9471bbd09ed98616f7695`。开头明确 `PRAGMA foreign_keys = OFF`，且仅为隔离候选fixture；不可当成业务正式schema。
- candidate迁移目录递归清单只发现001/002/Mapping/Owner-transfer四份SQL，未发现003或这些基础业务表的独立candidate CREATE TABLE迁移。

## 4. 当前Schema readiness依赖的准确边界

- A Catalog V2：002四表、4索引、12 triggers，加GET业务基础表；历史快照可以提供部分基础表结构基准，但仍需确认目标环境当前结构。
- B ACK/H2/H3：A + 003两个hash conflict triggers + Worker冲突错误映射；003缺失，保持blocked。
- C Owner transfer：A + mapping/history/request相关结构 + 双边完整groups snapshot CAS + fixed16 JSON binds + 同批双边events；当前仍blocked。
- GET/ACK在readAppCatalogGenerations前必须先做只读readiness；该函数会batch INSERT state，不得把它作为探测。
- `app_groups SELECT *`：历史快照已给出2026-11-28定义；readiness仍应核对目标数据库当前实际列集合，不能仅靠静态快照放行。

## 5. 风险与下一步

1. 对002 manifest未发现对象集合错误；无需仅为批次编号改动manifest版本。
2. 后续若要提升manifest，应补充source evidence metadata（历史快照日期/blob、candidate migration blob、证据等级），并把历史schema与当前D1运行时状态明确分离。
3. 需要针对candidate Worker当前SQL实际引用列做自动化静态提取，并与历史快照/旧静态字段清单逐表diff；不能直接将旧18+22表清单复制成candidate schema。
4. A/B/C readiness实现和测试仍需单独授权；本批没有修改业务代码、测试或迁移。
5. Batch77继续default-deny：不连接D1、不执行SQL、不读取Secrets/bindings；不启动Miniflare/workerd；不整体merge候选分支。

## 6. 本批测试与操作边界

已执行：
- GitHub只读文件读取与候选分支递归tree读取。
- JSON.parse：PASS。
- DDL与manifest对象名集合比较：4/4 tables、4/4 indexes、12/12 triggers，差异均为空。
- 对候选002表定义、约束、触发器及mapping/owner-transfer迁移进行静态文本核验。

未执行：
- 未执行SQL、SQLite、Node测试、Miniflare或workerd。
- 未连接或读取当前Cloudflare D1。
- 未修改Worker/API/APP/DDL/test/workflow/Secrets/bindings。
- 未cherry-pick、merge、部署。

## 7. 回滚

本批仅新增审计/会话/进度/接手文档；不涉及业务数据或数据库。可分别revert本批文档提交，无需数据库回滚。
