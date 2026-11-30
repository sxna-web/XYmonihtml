# 第732批｜B ACK / C Owner-transfer 字段闭包反向核对与 Worker Route Gate 合取审计

- 日期：2026-11-30
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-732
- 归档分支：main
- Worker 候选分支：feature/starjump-worker-dynamic-groups-ab
- Worker49 文件 blob：5d766c2d9c4901aa894839a6645096f1bd6de9b8
- CARD group admin adapter blob：847b442bcd4ee9596de5e65f3f6449dd47120127
- owner-transfer adapter blob：66c28fbb07abf9f9c6867f09e1dfd1719860b870
- owner-transfer SQL plan blob：c44bba356e4f4f41aed4ab167f590b583c33a511
- Matrix：tools/database_migrations/candidate_migrations/APP-GROUP-SYNC-readiness-gap-matrix-v0.1.2.json（blob 77c0077d9523125658974d9699458d60739b62bd）
- Manifest：APP-GROUP-SYNC-schema-manifest-v0.2.4.json（blob b8c477088e5494788b39cf5310da8a0d7918b2c6）

## 1. 范围与结论摘要

本批只读核对 Matrix v0.1.2 对 B ACK、C owner-transfer 的业务字段闭包，复核 shared catalog trigger 集合、A optional CARD mapping 的 degraded 状态传播，并盘点候选 Worker49 中相关 route 与同步日志路径。

结论：
- **B 字段闭包：静态匹配。** 6 张业务表的实际 SQL 字段引用与矩阵列出的字段集合相符；但 003/H2/H3 冲突保护未实现，B 仍 BLOCKED。
- **C 字段闭包：静态匹配。** 11 张表的 adapter/SQL plan 读取与写入字段均能在矩阵声明闭包中找到；但完整 old/new admin snapshot CAS、固定 16 JSON snapshot binds、双边 catalog events 仍缺，C 仍 BLOCKED。
- **Shared catalog store：静态集合匹配候选002。** C 依赖的6个共享触发器与 Matrix/Manifest 候选002共享集合一致；这不是运行时触发器存在或语义验证。
- **A CARD degraded：Worker 侧传播正确。** 活跃 entitlement 的 CARD mapping 缺失/查询异常会设置 card_groups_error=true，appCatalogV2Response 将 snapshot_complete 置 false；FREE-only/expired-only 不执行 CARD 查询且不会因缺表误报。APP 客户端是否遵守该标志并保留 last-known-good 未能核验。
- **Worker bundle：部署门禁仍 BLOCKED。** Worker49 同一候选文件包含 sync commit 和 sync-log routes，SQL 使用 node_sync_logs.trigger_kind/duration_ms/missing_nodes；当前目标 schema 仍 UNKNOWN。A/B/C READY 不能替代该独立 sync-route gate。仓库没有可确认的 Worker Wrangler 配置/部署 workflow，无法据此证明线上实际部署 bundle 与候选文件相同。

## 2. B ACK 六表字段闭包逐项核对

核对对象：Worker.js appGroupsAckForDevice（约6480-6610）、readAppCatalogGenerations、Matrix v0.1.2 B_device_ack_h2_h3。

| 表 | Matrix 声明字段 | Worker49 实际 SQL 字段 | 结论 |
|---|---|---|---|
| app_entitlements | id, admin_user_id, device_id, created_at | SELECT id/admin_user_id；WHERE device_id；ORDER BY created_at | MATCH |
| app_free_grants | device_id, admin_user_id | SELECT admin_user_id；WHERE device_id；ORDER BY admin_user_id | MATCH |
| app_admin_catalog_state | 当前 generation 读取/初始化字段由 shared catalog migration 定义 | readAppCatalogGenerations SELECT admin_user_id/current_generation；初始化 INSERT admin_user_id/current_generation/updated_at | MATCH（候选002列定义；实际 runtime UNKNOWN） |
| app_admin_catalog_events | event_id, admin_user_id, generation, event_kind, delete_after | tombstone SELECT event_id/admin_user_id/generation/event_kind/delete_after；guard EXISTS 同字段 | MATCH |
| app_device_admin_sync_state | device_id, admin_user_id, applied_generation, snapshot_hash, last_applied_at, last_seen_at | 查询 applied_generation；INSERT/UPSERT 六字段并更新 applied_generation/snapshot_hash/last_applied_at/last_seen_at | MATCH |
| app_device_catalog_event_acks | device_id, event_id, admin_user_id, generation, acked_at, result_hash | INSERT 六字段；冲突与存在性查询按 device_id/event_id 等字段 | MATCH |

补充：
- ACK 的 token 校验调用 verifyEntToken；外部配置依赖 APP_HMAC_SECRET，缺省回退 SESSION_PEPPER，最小长度32。仅确认静态变量依赖，未读取任何 Secret 值。
- ACK 不查询 GET V2 的 app_groups、app_group_members、app_group_sources、subscription_sources、node_records、source_approvals 或 app_card_group_mappings；Matrix 将 B 与完整 A GET 业务表集合拆分是正确的。
- Worker 当前 ACK handler 在首个 entitlement SELECT 前没有 readiness gate；且 readAppCatalogGenerations 会先 INSERT 初始化 state。Matrix 对 gate 位置的要求正确。
- 两个额外保护触发器 trg_app_device_sync_snapshot_hash_conflict、trg_app_device_event_ack_hash_conflict 属于 003/H2/H3，当前候选迁移目录没有 003，不能因 002 的其他触发器存在就推断 B 完整。
- APP result_hash 跨进程稳定性未由本批静态字段核对证明。

## 3. C Owner-transfer 十一表字段闭包逐项核对

核对对象：
- Worker.js superAppCardOwnerTransferRoute（约4420-4462）
- card-owner-transfer-d1-adapter.mjs（blob 66c28f…）
- card-owner-transfer-sql-plan.mjs（blob c44bba…）

| 表 | Matrix 声明字段 | adapter/plan 实际字段 | 结论 |
|---|---|---|---|
| app_cards | id, admin_user_id, status, manual_disabled, expires_at | SELECT/CAS/UPDATE 使用上述字段 | MATCH |
| app_users | id, status, role | target SELECT id/status；plan actor JOIN 读取 role/status | MATCH |
| user_sessions | id, user_id, acting_as_user_id, revoked_at, expires_at | plan session guard 使用全部字段 | MATCH |
| app_entitlements | id, card_id, admin_user_id, device_id, starts_at, expires_at, purge_at, status | adapter SELECT/normalize + plan snapshot EXISTS/UPDATE 使用上述字段 | MATCH |
| app_groups | id, admin_user_id, mode | mapping LEFT JOIN / assert 使用 id/admin_user_id/mode | MATCH |
| app_card_group_mappings | id, card_id, admin_user_id, group_id, status, removed_at, updated_at | adapter SELECT active mapping；plan assert + UPDATE status/removed_at/updated_at | MATCH |
| app_card_group_mapping_history | event_id, admin_user_id, card_id, group_id, action, actor_user_id, request_id, before_json, after_json, created_at | plan INSERT 使用全部字段 | MATCH |
| app_admin_catalog_state | candidate 002 定义列 | plan INSERT admin_user_id/current_generation/updated_at | MATCH（候选定义；runtime UNKNOWN） |
| app_admin_catalog_events | candidate 002 定义列 | plan INSERT event_id/admin_user_id/generation/event_kind/resource_type/group_id/node_id/payload_json/content_hash/created_at/delete_after | MATCH（候选定义；runtime UNKNOWN） |
| app_card_owner_transfer_requests | actor_user_id, idempotency_key, card_id, target_admin_id, payload_sha256, response_json, created_at | adapter readRequest + plan INSERT 使用全部字段 | MATCH |
| admin_audit_events | actor_user_id, effective_user_id, action, target_type, target_id, request_id, before_json, after_json, result, reason, detail | plan INSERT 使用全部字段 | MATCH |

### C 重要执行顺序与仍存缺口

1. Worker wrapper 在 4445 调用 adapter.transfer；adapter 先于 73-89 行表名预检，在 66-70 行读取幂等请求。因此 readiness 必须放在 wrapper 调用 adapter 前，不能只放在 adapter 当前表名预检后。
2. 当前表名预检只确认 11 张表名字存在，不验证列、索引、FK、唯一约束或触发器。
3. SQL plan 的 assert 参数量仍为固定基础项 + 8×entitlements + 5×mappings 的动态扩张，不是 Matrix 所要求的固定16个 JSON snapshot binds。
4. 当前 plan 只初始化/推进旧管理员 catalog state，并为旧管理员的映射组写 group upsert/refresh event；没有新管理员完整目录快照 CAS，也没有新管理员侧完整目录刷新事件。
5. 当前 owner-transfer 仅按当前映射行构造 groupIds；它没有读取 old/new admin 的完整 group snapshot，因此无法证明转移前后两个目录的完整状态未发生竞态。
6. 当映射为空时，plan 不插入 catalog state/events；但 C readiness 仍应验证共享存储结构和语义，因为同一 route 对有映射的卡密会执行该分支。

## 4. Shared catalog trigger 集合

Matrix v0.1.2 shared_catalog_event_store 声明：
- 表：app_admin_catalog_state、app_admin_catalog_events。
- 共享触发器：
  - trg_app_catalog_event_generation_guard
  - trg_app_catalog_event_advance_generation
  - trg_app_catalog_events_no_update
  - trg_app_catalog_events_no_delete
  - trg_app_catalog_state_generation_guard
  - trg_app_catalog_state_no_delete

逐项对照 Manifest v0.2.4 candidate migration 002：6 个名字均在 002 的12个候选触发器集合内；没有发现 Matrix 对 C 共享触发器名称的遗漏或多列。
限制：这是候选 DDL 静态清单核对；没有当前 D1 sqlite_master/PRAGMA 证据，不能声明运行时存在或语义通过。C 不应错误继承 A 的 GET-only source/node 表，也不应继承 B 的 device ACK 表。

## 5. A optional CARD mapping degraded 传播

Worker49 关键路径：
- appGroupsForDeviceV2 首先验证 entitlement 并计算 activeAdminIds。
- 只有 activeAdminIds.length > 0 时进入 CARD mapping 查询分支。
- 在该分支内先检查 sqlite_master 是否存在 app_card_group_mappings；缺表则 cardGroupsError=true；查询异常也设为 true。
- metadata 在错误时包含 card_groups_error=true。
- appCatalogV2Response 计算 snapshot_complete = metadata.card_groups_error !== true 且所有 groups.nodes_complete === true，再展开 metadata。
- 因此活跃 CARD entitlement 下 CARD mapping 数据不可用时，不会把空 CARD 组作为完整权威快照返回。
- FREE-only/expired-only 分支不查询 CARD mapping，card_groups_ready=false，且不会因为该表不存在而人为标记 CARD error；该分支本来就不提供 CARD 组。

尚未证明：
- 本批没有可核验的 APP 客户端 Kotlin/Room 当前源码；因此无法证明客户端在 snapshot_complete=false 或 card_groups_error=true 时一定拒绝提交快照、不做本地删除、不发送 ACK，并保留 last-known-good。
- 服务端 degraded 标志正确 ≠ 客户端原子同步闭环已完成。客户端闭环继续列为 UNKNOWN/未验证，不得标记通过。

## 6. Candidate Worker49 route inventory 与 gate 合取

本批从候选 Worker49 文件的 fetch dispatch 静态盘点以下与本矩阵有关的路由：

| Route / execution path | Handler / SQL path | Gate |
|---|---|---|
| GET /api/app/groups?schema_version=2 | appGroupsForDevice → appGroupsForDeviceV2；首个业务 SELECT 约6069；catalog state 初始化约6123 | A_catalog_v2 |
| POST /api/app/groups/ack | appGroupsAckForDevice；首个 entitlement SELECT 约6495；catalog state 初始化约6517 | B_device_ack_h2_h3 |
| POST /api/super/app-cards/:cardId/transfer-owner | superAppCardOwnerTransferRoute → adapter.transfer（wrapper约4445） | C_card_owner_transfer |
| GET/PUT /api/user/app-cards/:cardId/groups | userAppCardGroupsRoute（约4375）；当前只做3张表名预检 | CARD group-admin 独立 schema gate，当前不完整 |
| GET /api/super/app-cards/:cardId/groups/history | superAppCardGroupHistoryRoute（约4464）；当前只做3张表名预检 | CARD history 独立 schema gate，当前不完整 |
| POST /api/admin/sync（候选管理路由） | 同步提交链路写 node_sync_logs.trigger_kind/duration_ms/missing_nodes（约1586） | Worker sync-route compatibility |
| GET /api/user/sync-logs | syncLogsRoute 读取 node_sync_logs 三列（约7184-7193） | Worker sync-route compatibility |
| GET /api/admin/sync-logs | admin route 读取 node_sync_logs 三列（约7484-7500） | Worker sync-route compatibility |

重要边界：
- 本批盘点的是 Worker49 候选源文件内 route dispatch 和其调用路径，不是线上已部署版本证明。
- 当前仓库没有可确认的该候选 Worker Wrangler 配置/Worker 部署 workflow；不能声称已证明 production bundle exact commit。
- Worker49 同一文件包含上述 sync commit/log 路径；因此只要部署完整 Worker49 文件，overall deployment readiness 必须包含 sync-route gate。node_sync_logs 三列仍 UNKNOWN，overall bundle gate BLOCKED，即使未来 A/B/C 各自满足也不能绕过。
- node_sync_logs 不属于 A/B/C catalog dependency closure；它独立阻断同步相关 routes 与包含它们的完整 Worker bundle。
- schema-status 的诊断表名列表不能替代上述列级 gate。

## 7. 本批测试与验证

已执行：
- 从 GitHub main 重新读取 AGENTS、README、最新接手卡、功能基线、工具可靠性方案、总进度、第731批报告/会话、Matrix v0.1.2、Manifest v0.2.4、Runtime record v0.1.2。
- 从 candidate branch 读取 Worker49、CARD group admin adapter、owner-transfer adapter、owner-transfer SQL plan；按源文件 SHA 定位函数和 SQL。
- 对 B 六表、C 十一表进行人工静态字段逐项比对；shared catalog 六个触发器与 Manifest 002 名称集合核对。
- 从 Worker49 fetch dispatcher 静态盘点 A/B/C/CARD admin/history 与 sync route 路径。
- 确认 Matrix JSON 可解析（GitHub fetch 后 JSON.parse）。

未执行：
- 未运行 JSON Schema validator、Node test、SQLite、Miniflare、workerd、CI。
- 未执行任何 SQL/PRAGMA；未连接 D1/Staging/Production。
- 未读取 Secrets、bindings 或任何凭证值；未创建信任根/密钥。
- 未修改业务源码、DDL、tests、workflow；未部署、未 merge/cherry-pick。

## 8. 状态结论

| 项目 | 当前结论 |
|---|---|
| B 六表字段闭包 | 静态 MATCH；003/H2/H3 未满足 |
| C 十一表字段闭包 | 静态 MATCH；CAS/固定16 binds/双边事件未满足 |
| shared catalog 六触发器 | 候选002名称 MATCH；runtime UNKNOWN |
| A Worker degraded 标志 | 静态传播 MATCH |
| APP last-known-good 行为 | UNKNOWN，缺少可核验客户端源码/测试 |
| CARD admin/history schema | 仅表名 preflight，不是完整 readiness |
| node_sync_logs 三列 | UNKNOWN；sync-route BLOCKED |
| exact production Worker bundle | UNKNOWN；无部署版本证据 |
| Worker整体部署 | BLOCKED |

## 9. 下一批建议

第733批只读优先：
1. 复核 A/B/C 与 CARD admin/history readiness 之间的 gate 复用边界，避免把 table-name preflight 当 schema gate。
2. 继续从 Worker49 逐条提取 sync route 的表/列闭包，明确 node_sync_logs 三列 gate 对完整 bundle 的影响及其他独立 schema gates。
3. 核对 APP DEV-A2/6.00.50 客户端工件是否已进入 GitHub 可读状态；若仍无 Kotlin 源码，不得猜测客户端 snapshot_complete/last-known-good 行为。
4. 继续只读，不实现 gate、不连接 D1、不运行迁移。

## 10. 回滚

本批仅新增审计/会话记录并更新进度、接手卡；无业务源码、数据库或部署变更。文档回滚可按本批 Git commit revert；保留 Matrix v0.1.2 原件。
