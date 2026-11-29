# Protocol 66｜候选 D1 SQL 计划（非生产适配器）

本目录的 `card-group-admin-sql-plan.mjs` 仅生成候选 D1 SQL statements，不直接执行 SQL；当前 Batch 49 候选 Worker 已通过 `Worker.js` 导入 CARD handler/service/adapter，并在卡密分组路由中使用该 adapter。该源码接线不等于已部署或已在真实 D1/Worker runtime 验证；路由会在缺少候选 mapping、idempotency 或 append-only history 任一表时 fail closed。

## 依赖的候选表

- 历史表：`app_cards`、`app_groups`、`admin_vip_activations`、`admin_audit_events`。
- 候选表：`app_card_group_mappings`、`app_card_group_admin_requests`、`app_card_group_mapping_history`（按卡密/管理员隔离的 append-only 变更日志）。
- 新增的幂等表用于唯一约束 `(admin_user_id, request_id)`、保存 payload SHA-256 和成功响应摘要。未确认真实 D1 schema 前，不能部署这些表。

## 写入顺序

1. 最终条件断言：当前 VIP/体验期仍有效、卡密归属/状态/有效期/手动禁用状态、现有映射 CAS 快照、所有目标组同 owner 且 card mode/enabled。
2. 插入 request idempotency row；重复键让整个 batch 失败，调用方 reread 后比较 payload digest。相同 digest 返回已存结果，不同 digest 返回冲突。
3. CAS 成功后软解绑本次未选择的旧映射。
4. upsert 本次目标映射，恢复 removed 行，不物理删除。
5. 同一 batch 对每个受影响 group 写入 append-only `app_card_group_mapping_history`（actor、request、action、before/after、created_at），并写入通用审计事件。
6. 最后一条 SELECT 返回当前 active mapping rows。

D1 batch 必须整体原子提交。若任何 assertion、唯一约束或 audit insert 失败，mapping、request idempotency row 与 audit 必须整体回滚。

## 关键限制

- VIP 查询采用现有 `admin_vip_activations` 语义：当前时间落在 starts_at/ends_at 区间内的 trial 或 formal 激活均可写；过期只读权限仍需由上层 access adapter 按产品规则提供。
- 卡密 `normal/used` 状态可配置；`inactive`、手动禁用、已过期卡密拒绝。
- 使用 expectedGroupIds 做 compare-and-swap，避免基于旧 UI 快照覆盖另一管理员操作。
- 不查询或返回 `app_cards.code`；序列号脱敏展示不在该 SQL 计划内。
- 计划依赖候选 mapping/request tables 和真实 schema 尚未确认的字段；不允许直接挂入正式 Worker。
- 卡密分组历史使用独立 append-only 表；候选 API 提供 `GET /api/user/app-cards/:cardId/groups/history`，按管理员 scope 读取最近记录，默认 50、最多 100 条。
- 当前仍未实现真实 D1 schema 对照、异常恢复、并发重试和生产 trigger/foreign key 兼容测试。

## A+B 生命周期 V2 增量目录事件接线（候选实现）

当前候选 SQL plan 在 CARD mapping 实际变化时，会在同一 D1 batch 中：
- 保持原有 admin/card/group CAS、mapping 软解绑/恢复与幂等校验；
- 初始化管理员级 `app_admin_catalog_state`（若尚不存在）；
- 仅对旧/新映射集合的对称差 group ID 逐组追加 `upsert/group` catalog event，generation 由数据库触发器严格推进；
- 事件 payload 记录 `card_id` 和该 group 对此卡的映射状态；
- 最后仍在同一 batch 写审计并读取 active mappings。
相同映射快照不生成无意义 generation。事件 ID 由 Worker WebCrypto 随机生成，不接受客户端传入。

这是 Protocol66 隔离 D1 adapter 的候选接线，已由 Batch49 候选 Worker 路由调用；不代表真实 D1 schema 已部署或 Worker runtime 已验证。部署前必须将 V2 DDL 与此 adapter 一起经过 mock-D1 和真实 Staging 审批验证。



## 2026-11-29｜A+B generation event 候选接线更新

CARD mapping replace 现在会在映射集合实际变化时，仅对 old/new group ID 对称差逐个追加 `upsert/group` catalog events，并与 mapping 软解绑/恢复、幂等记录、审计和最终 mapping read 放在同一 D1 batch。事件 ID 由 adapter 使用 WebCrypto 生成；generation 由 V2 DDL 触发器分配。相同映射集合不生成事件。

对应回归测试覆盖同一批次中的两个 group events 和 no-op 不增 generation。该 Protocol66 adapter 已由 Batch49 候选 Worker 路由导入；历史表仍为隔离候选 schema，真实 D1 未部署或验证。


## 多对多关联规则核对（2026-11-29）

- `app_card_group_mappings` 的候选唯一约束为 `UNIQUE(admin_user_id, card_id, group_id)`，并非 `UNIQUE(card_id)` 或 `UNIQUE(group_id)`：同一管理员的一张卡可关联多个组，同一组也可关联多张卡。
- 插入/更新触发器分别验证卡密和分组都属于同一 `admin_user_id`，且目标分组模式为 CARD。
- mapping replace 只按 `admin_user_id + card_id` 软解绑/恢复，不会删除同一组下其他卡密的关联；APP groups 查询按 `admin_user_id + group_id` 聚合，并收集多张卡密的 `card_ids`。
- 现有 service/adapter 对单卡最多 100 个分组设有防御性上限；这是当前候选实现限制，不代表一对一规则。是否保留该技术上限需在最终容量评估中复核。
- 本节仅记录候选源码静态核查，不代表真实 D1 schema 或生产 runtime 已验证。


## 2026-11-29｜卡密分组 append-only 历史与读取接口

- 新增候选表 `app_card_group_mapping_history`，每个受影响的 card/group 关系变化记录独立事件，保存 admin/card/group、action、actor、request_id、before_json、after_json 和 created_at。
- 新增 UPDATE/DELETE 阻止触发器；历史事件只能追加，纠正通过后续新事件表达。
- CARD mapping replace 将 history event 与 mapping 软解绑/恢复、catalog generation events、幂等请求和 admin audit 放在同一 D1 batch；任何一步失败整体回滚。
- 新增 `GET /api/user/app-cards/:cardId/groups/history`，由服务端有效管理员身份 scope 读取；默认最近 50 条，最多 100 条，不返回卡密原文。
- 新增 service/adapter/handler/Worker integration 和 SQLite schema 测试。候选表尚未部署真实 D1；当前仅为候选实现与测试夹具。

### 2026-11-29｜精确 mapping delta 与 entitlement provenance

- history/catalog event 仅针对 `expectedGroupIds` 与 `groupIds` 的对称差生成：被移除的 pair 写 `mapping_removed`，新增/恢复的 pair 写 `mapping_added`；仍保留的 pair 不写 history、不产生额外 catalog generation。
- APP groups 聚合共享 CARD group 时，同时汇总 `card_ids` 与 `entitlement_ids`，避免同组由多张卡/多个 entitlement 授权时丢失来源。
- 回归测试覆盖 A、B -> B、C 时只记录 A removed 与 C added；另覆盖每个 entitlement provenance 均返回。真实 D1/APP runtime 仍未验证。



## 2026-11-29｜管理员归属转移与历史保留边界

- mapping 唯一键修正为 `UNIQUE(admin_user_id, card_id, group_id)`，与管理员 scope 一致；同一管理员内防重复，归属变更后可在新 scope 建立新的关系行，不覆盖旧管理员历史关系。
- 卡密或 CARD 分组仍存在 active mapping 时，候选 owner-transfer trigger 拒绝直接变更归属；先软撤销全部旧 scope active mappings 后，超级管理员才可转移归属。
- 转移后旧 mapping rows 保持 `removed` 且保留原 admin_user_id；旧 history 不改写、不迁移。新管理员如需分配，创建新 admin/card/group scope 的 mapping row。
- 物理删除 card/group 仍由历史保护 trigger 阻止；软撤销不等于清除历史。
- 当前 VIP 历史接口只允许当前 effective admin 读取自己名下卡密；超级管理员跨管理员历史查询专用接口尚未实现。历史接口目前 limit 1–100，无 cursor 分页和保留/归档策略；这两项列入后续设计，不擅自删除历史。
- 本规则是候选 schema/SQLite 验证，尚未执行真实 D1 migration。超级管理员转移操作应在未来管理服务中先原子撤销旧 mapping、记录事件，再变更 card/group owner；当前 trigger 只负责阻止带 active mapping 的直接转移。


## 2026-11-29｜CARD mapping history keyset cursor pagination

- VIP history API `GET /api/user/app-cards/:cardId/groups/history` 与超级管理员历史 API `GET /api/super/app-cards/:cardId/groups/history?admin_id=...` 增加可选 `cursor`，默认 limit 50、最大 100。
- 排序固定为 `created_at DESC, event_id DESC`；采用复合 keyset 条件 `created_at < cursor.createdAt OR (created_at = cursor.createdAt AND event_id < cursor.eventId)`，避免同一时间戳多条记录翻页时漏项/重复。
- cursor 是严格校验的 base64url opaque JSON，仅包含 `createdAt` 与 `eventId`；拒绝重复 cursor 参数、过长/畸形/非规范 token、非法 event ID 或控制字符。客户端不得自行构造 SQL 条件。
- adapter 每次按 `limit + 1` 取数判断是否有下一页；响应使用 `next_cursor`，末页为 null。VIP handler 与 super route 的外部字段名统一为 snake_case。
- 超管仍必须使用本人登录的有效 super_admin 会话，不接受 legacy ADMIN_TOKEN 或 acting-as 会话；显式 admin_id 仅作为查询目标，数据库仍按 `admin_user_id + card_id` 严格限定。每一页都追加 `app_card_groups.history.super_read` 审计，审计写入失败则不返回历史数据。
- 最新候选 CI Run `46231257218`，HEAD `84128886c435d705331407127da08e06d0214745` success：SQLite schema 8、Worker bulk SQL 6、CARD mapping/admin SQLite 28、CARD SQL plan 12、CARD adapter 20、CARD service/handler 28、Worker integration 122；合计 **224 项**通过，Batch49 Worker syntax PASS。
- 以上均为 GitHub runner SQLite/mock-D1/Node 候选验证；不代表真实 D1 schema、Worker runtime 或部署已验证。


## 2026-11-29｜超管前 owner 历史读取与审计前置修正

- 卡密转移后，`app_cards.admin_user_id` 代表当前 owner；mapping history 的 `admin_user_id` 保留事件发生时的 owner。超管 adapter 先按 card ID 读取当前 owner，再验证查询目标 admin/card；只有显式由 Worker 超管路由注入 `isSuperAdmin: true` 的 adapter 才能读取旧 owner scope history。VIP adapter 必须要求目标 admin 与当前 card owner 一致。
- Worker super history route 在执行 history SELECT 之前写 `app_card_groups.history.super_read` 审计；审计失败即终止，不读取/返回历史。审计记录目标 admin/card、limit、cursor_present，不记录 cursor token 内容或卡密原文。
- 超管 route 仍要求本人登录的有效 super_admin session，拒绝 legacy ADMIN_TOKEN 和 acting-as；admin_id 仅是目标范围，不是授权依据。
- 对应候选代码 commit `d02eea8a329ccad3a9d5a8304ef351848f867630`；CI Run `46231327017` success，225 项通过（含 former-owner super read / VIP deny 与 audit-before-read integration）。当前 feature branch HEAD `dbb11b70a70fa635356d0f2bd16cdef19a10d29a` 的后续差异仅为 API protocol 文档。
- 不代表真实 D1/Worker runtime/生产验证。


## 2026-11-29｜APP CARD/FREE read-path isolation and current-card recheck

- APP card entitlement alone must not grant an admin's FREE group. The legacy/public/assigned path no longer includes `mode='free'`; FREE groups are merged only from that device's persisted `app_free_grants`.
- FREE group visibility requires both `admin_app_perms.free_group_enabled = 1` and `app_groups.enabled = 1`. Turning the switch off hides the FREE group but does not delete or revoke `app_free_grants`; re-enabling can restore the existing grant.
- CARD group mapping read now joins current `app_cards` and rechecks owner, `status='used'`, `manual_disabled=0`, and card expiry in addition to active/unexpired entitlement, device binding, and token authorization.
- Regression coverage: no implicit FREE grant from CARD entitlement; disabled FREE switch hides retained grant with no card; disabled FREE switch does not hide valid CARD group; card disabled after entitlement pre-read does not expose its mapping.
- Candidate code HEAD `dfe65887378e777049a3e040caa41530211703ad`; Run `46232372949` success: SQLite schema 8, Worker bulk SQL 6, CARD mapping/admin SQLite 28, CARD SQL plan 12, CARD adapter 21, CARD service/handler 28, Worker integration 126; **229 total**; Worker syntax PASS.
- Candidate only. No real D1 migration, Worker deployment/runtime, Staging/production or APP device verification.


## CARD owner-transfer 原子事务（第657批候选实施）

用户已正式批准业务规则，候选 Worker 新增：
- `POST /api/super/app-cards/:cardId/transfer-owner`，仅本人有效 super_admin session；拒绝 legacy ADMIN_TOKEN 与 acting-as。
- 实现文件：`card-owner-transfer-sql-plan.mjs`、`card-owner-transfer-d1-adapter.mjs`；Worker49 已接入路由。
- 候选幂等表迁移：`tools/database_migrations/candidate_migrations/APP-CARD-OWNER-TRANSFER-001.sql`；仅候选，不在生产 migration runner 执行。
- 只读预取 card/target/entitlement/mapping 快照；batch 内再次 CAS 检查 card 状态、manual_disabled、expiry、目标用户 active、entitlement 全字段快照、active mapping 集合。
- 单一 batch 顺序：幂等请求 -> mapping 软撤销 -> 旧 owner append-only mapping history -> 旧 owner catalog state/event -> card owner CAS -> entitlement owner 同步 -> audit -> 最终 owner/count read-back。
- entitlement 只更新 admin_user_id，保留 ID/device/start/expiry/purge/status；不碰 app_free_grants；不改历史 card activation events；新 owner 不自动继承旧 mapping。
- history 必须在 card owner 仍为旧 owner 时插入；mapping 全部撤销后才更新 card owner，以满足现有 history owner trigger 与 owner-transfer guard。
- 同组其他 card mapping 不受影响；catalog event 仅为旧 owner group upsert/refresh，不创建全局 node tombstone。
- Idempotency 同 key+payload replay；同 key 不同 payload conflict；batch异常后只查 request row 恢复，不猜测成功。

**验证边界：**本批候选 SQLite fixture/Node fake-D1 测试与 GitHub Actions 仅验证候选代码和模拟事务。真实 D1 schema、trigger 兼容性、Cloudflare Worker runtime、真实 token continuity、APP Room 快照/ACK、Staging/生产均未验证。不得执行真实 D1 migration 或部署。

### 第658批 owner-transfer session TOCTOU 加固（候选）

owner-transfer route 现在把本人 session ID 传给 D1 adapter；SQL plan 的首条 CAS 断言在同一 batch 内复核 user_sessions 未撤销/未过期、acting_as_user_id 为空，并确认 actor 当前仍为 active super_admin。仅外层 Worker resolveSession 的预检不足以消除“鉴权后会话被撤销”的竞态。此改动尚待新一轮 CI；历史 staging schema snapshot 只能作为 2026-11-28 证据，不能代替当前实时 D1 schema 验证。


### 候选迁移文件位置修正

所有候选 DDL 已移至 `tools/database_migrations/candidate_migrations/`，避免本地 runner 自动加载。执行顺序和版本关系见 CARD_OWNER_TRANSFER_ATOMIC_SPEC 第10节；真实 D1 迁移仍需另行审批。
