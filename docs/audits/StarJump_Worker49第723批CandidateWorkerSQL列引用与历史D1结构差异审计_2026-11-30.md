# 第723批｜Candidate Worker SQL列引用与历史D1结构差异审计

- 日期：2026-11-30
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-723
- main 起始 HEAD：9ea74ba865f99639053b963ecfe4e5f167149afd
- candidate 分支：feature/starjump-worker-dynamic-groups-ab
- candidate HEAD：69e6d87861c065d03075be92b98b7bd32f7e8679
- compare：diverged；candidate ahead 894 / behind 658；merge base 665c978e4e8d847d6700217175187e3c5a5c7c52
- 本批范围：只读提取候选 Worker/Protocol66 SQL列引用，并与2026-11-28历史Staging schema快照、旧Worker静态字段清单和候选迁移逐表比较；仅新增审计/交接文档。

## 1. 结论摘要

1. 对6个含SQL的候选实现文件扫描直接 .prepare() SQL字面量，共434条；结合FROM/JOIN/INSERT/UPDATE列清单和SELECT *位置，建立候选表/列引用矩阵。该扫描是静态提取，不是完整SQL AST解析；动态拼接片段和部分无别名表达式仍需后续复核。
2. 已识别候选当前代码引用的8张candidate-only表，均能在现有候选迁移中找到定义；其列引用与对应候选DDL未发现静态缺列。
3. 对历史快照中存在的基础业务表，当前候选代码提取到的显式列引用总体均能在历史快照中找到，**唯一明确差异集中在 node_sync_logs**。
4. 历史Staging快照中的 node_sync_logs 只有9列：id、source_id、source_name、status、total_nodes、added_nodes、updated_nodes、error_message、created_at；没有 trigger_kind、duration_ms、missing_nodes。
5. 候选Worker在同步提交 INSERT（Worker.js约1586行）以及同步日志读取（约7188、7492、7497行）均引用上述3个缺失列。候选分支没有对应的 node_sync_logs ALTER migration；当前Worker49也没有旧版的3条ALTER尝试。
6. Worker49 的 WORKER_REFERENCED_TABLES 对 node_sync_logs 只做表名存在性观察；APP_SCHEMA_DIAGNOSTIC_TABLES 不包含 node_sync_logs，因此当前 schema-status 不能证明这3列存在。
7. 这只是历史快照与候选源码的静态差异，**不能据此断言当前线上/当前Staging数据库仍缺列**。在取得新鲜、可信的只读schema证据前，node_sync_logs兼容性必须保持 UNKNOWN/BLOCKED，不得将表存在误判为列兼容。

## 2. 读取来源与SHA

### Candidate实现源码
- backend/worker/V2.5-DEV-B1-CORE-AUTH-49/Worker.js：blob 5d766c2d9c4901aa894839a6645096f1bd6de9b8
- backend/worker/V2.5-DEV-B1-CORE-AUTH-49/worker-auth-adapter.mjs：blob 58a1a8e6fc85f96b8aa35847946127d08b5c2320
- backend/worker/V2.5-DEV-B1-APP-PROTOCOL-66/card-group-admin-d1-adapter.mjs：blob 847b442bcd4ee9596de5e65f3f6449dd47120127
- backend/worker/V2.5-DEV-B1-APP-PROTOCOL-66/card-group-admin-sql-plan.mjs：blob 6f1a046ffc6fe9995407c3f3a56248e5581dcfd2
- backend/worker/V2.5-DEV-B1-APP-PROTOCOL-66/card-owner-transfer-d1-adapter.mjs：blob 66c28fbb07abf9f9c6867f09e1dfd1719860b870
- backend/worker/V2.5-DEV-B1-APP-PROTOCOL-66/card-owner-transfer-sql-plan.mjs：blob c44bba356e4f4f41aed4ab167f590b583c33a511

### 历史/候选schema证据
- 用户提供的历史Staging快照：docs/backend/StarJump_V2.5_starjump-staging_D1结构基准快照_2026-11-28.md，blob 49f6aebccdf65c6222b3de14c4e69eb22e169b4f。
- 旧Worker静态字段清单JSON：docs/release/V2.5.0_RC1_Worker数据库表字段静态清单_2026-11-28.json，blob 68454271c38c66e1360e4cd97ce222c85824b89f。
- Schema Manifest v0.1：tools/database_migrations/candidate_migrations/APP-GROUP-SYNC-schema-manifest-v0.1.json，blob ddcc850a93360148718866d3ed99dbc50790bfac。

### Candidate migrations
- APP-GROUP-SYNC-001.sql：blob 5d3e810e6710d5a29999b04919782c3cc329286c
- APP-GROUP-SYNC-002.sql：blob 6fd62f714d28aa867a55d98aa3f44a57b13db23e
- APP-CARD-GROUP-MAPPING-001.sql：blob 1a1ce1a24e72021730cf5faf47f5dabe879aac3b
- APP-CARD-OWNER-TRANSFER-001.sql：blob 1f137060299de621948aa1995bd5fe9560933c61

## 3. Candidate-only表与迁移闭包

当前候选实现引用的8张新表均有对应候选迁移定义：

| 候选表 | 定义来源 | 静态列引用核对 |
|---|---|---|
| app_admin_catalog_state | APP-GROUP-SYNC-002 | 引用列均在DDL中 |
| app_admin_catalog_events | APP-GROUP-SYNC-002 | 引用列均在DDL中 |
| app_device_admin_sync_state | APP-GROUP-SYNC-002 | 引用列均在DDL中 |
| app_device_catalog_event_acks | APP-GROUP-SYNC-002 | 引用列均在DDL中 |
| app_card_group_mappings | APP-CARD-GROUP-MAPPING-001 | 引用列均在DDL中 |
| app_card_group_mapping_history | APP-CARD-GROUP-MAPPING-001 | 引用列均在DDL中 |
| app_card_group_admin_requests | APP-CARD-GROUP-MAPPING-001 | 引用列均在DDL中 |
| app_card_owner_transfer_requests | APP-CARD-OWNER-TRANSFER-001 | 引用列均在DDL中 |

APP-GROUP-SYNC-001另创建 app_group_sync_state、app_group_sync_items；本轮候选实现SQL扫描未发现对这两张旧模型表的直接引用。此结论不构成删除或修改旧迁移的授权。

candidate迁移目录未发现 APP-GROUP-SYNC-003；H2/H3 hash-conflict trigger仍缺，沿用第722批 B blocked 结论。

## 4. 历史基础表列引用差异

### 4.1 node_sync_logs（阻断项）

历史快照CREATE TABLE定义只有：
- id
- source_id
- source_name
- status
- total_nodes
- added_nodes
- updated_nodes
- error_message
- created_at

候选Worker额外引用：
- trigger_kind
- duration_ms
- missing_nodes

候选代码位置：
- Worker.js约1586行：INSERT node_sync_logs，写入上述3列。
- Worker.js约7188行：VIP同步日志查询读取上述3列。
- Worker.js约7492及7497行：后台同步日志列表读取上述3列。

旧版 CORE-AUTH-48 Worker曾在旧 migrateRoute 中尝试三条 ALTER TABLE，但每条均以 try/catch 忽略错误；这既不是本批当前candidate代码，也不是字段已成功落库的证据。当前 CORE-AUTH-49 candidate Worker没有这三条ALTER。候选migration目录也没有 node_sync_logs 扩列迁移。

更重要的是，Worker49的 WORKER_REFERENCED_TABLES 说明只核对表名；APP_SCHEMA_DIAGNOSTIC_TABLES没有 node_sync_logs。因此 schema-status 的表存在结果不能证明其列结构兼容。

**状态：历史快照与candidate SQL存在3列差异；当前目标D1真实状态未知；必须BLOCKED/UNKNOWN。** 不得擅自新增迁移或执行DDL。

### 4.2 其余历史表

本轮扫描到的其他历史基础表显式引用列均能在2026-11-28快照中找到。app_groups的SELECT *历史缺口已由快照补齐：历史字段为 id、admin_user_id、name、mode、sort、enabled、created_at；候选Worker中识别到12处 app_groups SELECT *。

旧静态字段清单本身是旧Worker SQL字段提示，不是完整schema。与历史快照对比，多个表在历史快照中还有额外列（如 user_sessions.created_at、admin_user_scopes.granted_at、source_ownership.assigned_at、sync_tasks.canonicalization_version 等）；这些是旧清单不完整，不应误判为候选代码缺列。node_sync_logs则相反：旧清单明确列出的三个ALTER目标字段，在历史快照中均未出现。

## 5. CI与验证边界

- Candidate HEAD 69e6d87861c065d03075be92b98b7bd32f7e8679。
- Worker Auth49 Run 46295899846：SUCCESS；Job 141449684564。
- 实际日志：Worker handler integration 157/157、adapter mock 15/15、SQLite ACK compatibility 5/5；Worker与adapter syntax checks PASS。
- 这些是GitHub Runner上的Node/mock/隔离SQLite测试；不证明Cloudflare真实D1列结构、真实Worker runtime、Staging或生产兼容。
- 本批静态提取未执行SQL/SQLite/Node/Miniflare/workerd；未连接D1；未读取Secrets/bindings；未改Worker/API/APP/DDL/tests/workflow；未merge/cherry-pick/deploy。

## 6. 下一批与安全边界

第724批建议：
1. 将manifest evidence metadata设计为v0.2草案：区分历史用户提供快照、旧Worker字段提示、candidate migration、candidate当前SQL引用、未知/缺证据；不得把历史快照升级为当前运行时证明。
2. 对 node_sync_logs 单独建立列级差异与证据阻断项，确认schema-status不能只靠表名放行。
3. 在没有用户提供的新鲜只读schema快照前，不对node_sync_logs当前真实状态下结论；不连接D1、不执行SQL/DDL、不读取Secrets/bindings。
4. A/B/C readiness实施、candidate Worker/tests/DDL修改仍需用户明确授权；candidate分支与main不得整体合并。

回滚：本批仅新增文档；可revert本批文档提交，无数据库回滚事项。
