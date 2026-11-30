# 第733批｜CARD管理独立Schema Gate、Worker同步路由字段闭包与DEV-A2归档核查

- 日期：2026-11-30；批次：SJ-APP-650-DYNAMIC-GROUPS-AB-733；归档分支：main
- Worker候选分支：feature/starjump-worker-dynamic-groups-ab
- Worker49 blob：5d766c2d9c4901aa894839a6645096f1bd6de9b8
- CARD group admin adapter blob：847b442bcd4ee9596de5e65f3f6449dd47120127
- CARD group admin SQL plan blob：6f1a046ffc6fe9995407c3f3a56248e5581dcfd2
- Matrix v0.1.2 blob：77c0077d9523125658974d9699458d60739b62bd
- APP 6.00.50 原始 ZIP blob：176f88023962f27c759157f456cb85e0b295b563

## 1. 本批结论

1. CARD group admin/history 的 Worker wrapper 当前只检查三张 Protocol66 表名：app_card_group_mappings、app_card_group_admin_requests、app_card_group_mapping_history。这不是完整 schema readiness。
2. 实际 CARD admin adapter/SQL plan 还依赖 app_cards、app_groups、admin_vip_activations、admin_user_scopes、app_admin_catalog_state、app_admin_catalog_events、admin_audit_events。只核验三张表会漏掉实际 SQL 依赖。
3. CARD admin 与 C owner-transfer 是不同能力 gate。CARD admin 不应直接继承 C 的 owner-transfer requests 表或完整11表；C 也不应因 CARD admin 专用 admin_requests 表而被扩大。两者共享 mappings/history/catalog event storage 的部分依赖，但路由专属字段/约束/触发器需分别列清。
4. CARD history 复用 CARD group adapter。实际历史查询读取 app_cards、app_card_group_mapping_history，并在读取前写 admin_audit_events；当前三表 preflight 未检查 app_cards 和 admin_audit_events。对纯 history read 而言，检查 mappings/admin_requests 偏宽，但缺少 app_cards/admin_audit_events 是关键漏项。
5. Worker49 同一 bundle 包含 sync commit、用户同步日志、管理端同步日志、同步任务查询。node_sync_logs 三个新增字段在 commit INSERT 和两个 logs SELECT 中使用；其余字段也必须完整兼容。
6. DEV-A2 完整源码 ZIP 与 DEV-A1→DEV-A2 patch 均在 main 目标路径 404；DEV-A2 目录 README 明确仍等待用户上传。DEV-A2 实施报告不能代替实际源码。6.00.50 原始 ZIP 则已存在，blob SHA 与锁定记录一致。

## 2. CARD admin/history Gate 依赖边界

### 当前 Worker 入口与 preflight

- GET/PUT /api/user/app-cards/:cardId/groups 进入 userAppCardGroupsRoute，Worker.js 4375-4417；dispatch regex也覆盖 /groups/history 路径。
- GET /api/super/app-cards/:cardId/groups/history 进入 superAppCardGroupHistoryRoute，Worker.js 4464-4521。
- 两个 wrapper 当前只检查 app_card_group_mappings、app_card_group_admin_requests、app_card_group_mapping_history。
- 检查方式只是 sqlite_master table names，不检查列、索引、唯一约束、外键或 triggers。

### CARD admin 实际 SQL 依赖

| 对象 | 实际用途 | 必需结构 |
|---|---|---|
| app_cards | CARD存在性、归属、状态、manual_disabled、expires_at | SELECT字段/索引 |
| app_groups | 管理员CARD分组、enabled/mode/sort | SELECT字段/索引 |
| app_card_group_mappings | 当前映射读取、active CAS、replace INSERT/UPDATE、removed_at/updated_at | 字段、唯一约束(admin_user_id,card_id,group_id)、索引 |
| app_card_group_admin_requests | 幂等请求读取/写入、payload_sha256/response_json | 字段、唯一约束(admin_user_id,idempotency_key) |
| app_card_group_mapping_history | append-only历史读取/写入、游标字段 | 字段、排序索引、append-only保护 |
| admin_vip_activations | formal/trial有效期写入断言 | user_id/kind/starts_at/ends_at字段与索引 |
| admin_user_scopes | delegated operate/manage写入断言 | id/admin_user_id/target_user_id/scope/revoked_at/expires_at字段与索引 |
| app_admin_catalog_state | 初始化管理员generation | admin_user_id/current_generation/updated_at及唯一键 |
| app_admin_catalog_events | 分组映射变化时写upsert事件 | event字段、generation guard/advance等共享触发器 |
| admin_audit_events | CARD mapping replace审计 | 完整审计字段 |
| Worker auth context | resolveAccess判断canRead/canWrite/isSuperAdmin | 身份、VIP/体验期和委派权限前置校验 |

GET状态读取使用 app_cards、app_groups、app_card_group_mappings。PUT replace还使用 admin_vip_activations、admin_user_scopes、admin_requests、mapping_history、catalog state/events、admin_audit_events。app_admin_catalog_events仅在映射集合变化时生成，但完整能力gate仍需验证此分支。

### CARD history 专属闭包

superAppCardGroupHistoryRoute先写 admin_audit_events，再调用 adapter.loadCardGroupHistory：
- app_cards：读取card owner；
- app_card_group_mapping_history：按admin/card/cursor读取event_id、group_id、action、actor_user_id、request_id、before_json、after_json、created_at；
- admin_audit_events：记录超级管理员跨管理员历史读取意图。
当前preflight遗漏app_cards和admin_audit_events；对纯history read又额外检查mappings/admin_requests。History不直接依赖C owner-transfer request table，也不继承C完整11表。

### 与A/B/C Gate的复用原则

- A GET V2：app_card_group_mappings是active CARD entitlement条件依赖；FREE-only/无活跃CARD路径不应被该表缺失阻断。
- B ACK：不直接读取CARD mapping/admin request/history；不得把CARD admin gate作为B前置。
- C owner-transfer：需要mappings、history、shared catalog state/events等自身11表闭包；不需要app_card_group_admin_requests（Protocol66 replace幂等表）。
- CARD admin：独立gate，按真实SQL闭包验证；不等同于A/B/C任何一个gate。
- CARD history：独立只读/审计gate，至少验证app_cards、mapping_history、admin_audit_events的列/索引/约束/触发器要求。
- 不应把所有能力依赖简单求并集后在每个路由统一强制；保留route-specific gate与共享storage子集。

## 3. Worker49 Sync Route 完整静态闭包

### 路由清单

| 路由 | 处理逻辑 | 依赖重点 |
|---|---|---|
| POST /api/admin/sync | 选择可同步来源并调用runSync | subscription_sources、source_ownership、source_approvals及sync engine闭包 |
| GET /api/user/sync-logs | syncLogsRoute | node_sync_logs完整查询列；source_ownership |
| GET /api/admin/sync-logs | admin route | node_sync_logs完整查询列 |
| GET /api/admin/sync-tasks | admin route | sync_tasks查询列 |

### Sync engine 表闭包

| 表 | 实际使用字段/作用 |
|---|---|
| subscription_sources | id/name/url/tier/enabled/priority；来源选择与抓取 |
| source_ownership | source_id/user_id；来源归属及lease fencing |
| source_approvals | source_id/status；只同步approved或无审批记录来源 |
| subscription_sync_state | source_id/generation/lease_owner/lease_token_hash/lease_expires_at/updated_at/last_success_at/last_manifest_hash/last_task_id |
| sync_tasks | id/source_id/generation/lease_owner/lease_token_hash/actor_user_id/trigger_kind/status/staged_count/node_count/updated_at/error_message/manifest_hash/missing_count/committed_at |
| sync_task_stage | task_id/seq/node_key/payload |
| sync_task_manifests | task_id/node_count/stage_hash/canonicalization_version |
| node_records | id/source_id/source_name/name/protocol/server/port/uri/fingerprint/tier/enabled/last_seen/created_at/updated_at |
| node_identity_aliases | source_id/identity_key/fingerprint/updated_at |
| node_sync_logs | id/source_id/source_name/status/total_nodes/added_nodes/updated_nodes/error_message/trigger_kind/duration_ms/missing_nodes/created_at |
| source_quota | source_id/status/profile_title/total_bytes/upload_bytes/download_bytes/used_bytes/remaining_bytes/expires_at/last_success_at/last_attempt_at/error_message/updated_at |
| app_group_sources | source_id/group_id；目录事件规划读取 |
| app_groups | id/admin_user_id；目录事件规划读取 |
| app_admin_catalog_state | admin_user_id/current_generation/updated_at；目录变化时使用 |
| app_admin_catalog_events | event_id/admin_user_id/generation/event_kind/resource_type/group_id/node_id/payload_json/content_hash/created_at/delete_after |
| admin_audit_events | sync.start / sync.failed / sync.commit审计字段 |
| admin_audit | POST /api/admin/sync汇总写入action/detail |

补充：
- app_admin_catalog_state/events、app_group_sources、app_groups属于“有可见目录变化时”的条件依赖；对完整sync commit能力仍需纳入兼容性闭包。
- source_quota写入失败会被catch且不阻断节点同步主流程，是辅助/可选记录能力。
- node_sync_logs写入位于commit D1 batch内；缺字段会导致整个同步提交batch失败。两个logs GET route也直接SELECT三个新增字段。
- sync_task_manifests是sealTask依赖；sync_tasks/stage/manifest/state是同步核心。

### node_sync_logs 精确字段门禁

Worker49约1586-1589行INSERT：
- 基础列：source_id、source_name、status、total_nodes、added_nodes、updated_nodes、error_message
- 新增列：trigger_kind、duration_ms、missing_nodes
- 时间/主键列：created_at、查询用id

约7187-7192、7491-7499行SELECT：
- id、source_id、source_name、status、total_nodes、added_nodes、updated_nodes、trigger_kind、duration_ms、missing_nodes、error_message、created_at。

表名存在不够；三列必须作为独立required columns，其他查询列亦需完整兼容。历史Staging快照缺三列；当前真实D1 schema仍UNKNOWN。不得根据CORE-AUTH-48旧版try/catch ALTER推断CORE-AUTH-49目标库已补齐。

### Overall Worker bundle gate

若部署完整Worker49候选文件，A/B/C、CARD admin/history、sync commit/log/tasks均是独立route gate。Worker overall readiness应按bundle内所有可达业务route的schema/trigger/config gate求合取。当前node_sync_logs三列UNKNOWN，sync-route gate BLOCKED；包含这些sync routes的完整Worker49 bundle overall仍BLOCKED。该候选route inventory不是线上部署版本证明；production bundle commit仍UNKNOWN。

## 4. DEV-A2 / 6.00.50 文件核查

GitHub main路径读取结果：
- app/versions/6.00.50/StarJump-6.00.50-source.zip存在；blob SHA 176f88023962f27c759157f456cb85e0b295b563。本批未下载/解压二进制。
- app/versions/6.00.50/DEV-A2/StarJump-6.00.50-DynamicGroups-AB-DEV-A2-source.zip返回GitHub 404。
- app/versions/6.00.50/DEV-A2/StarJump-6.00.50-DynamicGroups-AB-DEV-A1-to-DEV-A2.patch返回GitHub 404。
- app/versions/6.00.50/DEV-A2/README.md明确两个文件仍待上传，并记录目标大小/SHA-256。
- DEV-A2实施报告和协议审计不能代替源码包；客户端snapshot_complete=false、last-known-good、ACK-after-commit及hash canonicalization的真实实现仍未独立复核。

若要继续APP客户端精确核验，需先把DEV-A2 ZIP与patch上传到README指定目录；本批Worker只读工作不依赖用户现在上传。

## 5. 验证范围与限制

已执行：重新读取main基础规则/接手卡/功能基线/总进度/工具可靠性方案/第732批记录；读取candidate Worker49、CARD admin adapter、SQL plan；静态提取CARD admin/history依赖、sync commit/log/tasks路由与字段；检查6.00.50和DEV-A2二进制路径存在性。

未执行：未下载/解压二进制；未运行Node、SQLite、Miniflare、workerd、CI或JSON Schema validator；未执行SQL/PRAGMA；未连接D1/Staging/Production；未读取Secrets/bindings；未修改Worker/API/APP/DDL/tests/workflow；未部署、未merge/cherry-pick。

## 6. 状态与下一步

| 项目 | 当前状态 |
|---|---|
| CARD admin gate | 当前三表名preflight不完整；完整SQL依赖已静态列出 |
| CARD history gate | 当前preflight不精确：缺app_cards/admin_audit_events，另有不必要检查 |
| A/B/C gate边界 | 可独立区分；共享catalog子集不能抹平route-specific闭包 |
| Sync route schema | 静态闭包已提取；node_sync_logs三列UNKNOWN，BLOCKED |
| Worker overall bundle | BLOCKED；线上bundle identity UNKNOWN |
| DEV-A2源码ZIP/PATCH | GitHub路径404；等待用户上传 |
| APP last-known-good实际行为 | UNKNOWN，源码不可读取 |
| D1/生产 | 未连接/未验证 |

第734批唯一首要任务：把CARD admin/history和sync route的字段/索引/unique/FK/trigger要求转成Matrix v0.1.3草案（保留v0.1.2原件），再对照候选migration文件检查覆盖情况；仍只读，不实施readiness、不执行迁移、不连接D1。APP源码未上传时，客户端行为继续UNKNOWN。

## 7. 回滚

本批仅新增审计/会话文档并更新进度、接手卡；无业务源码、DDL、测试、workflow或数据库变更。文档回滚可revert本批文档提交。
