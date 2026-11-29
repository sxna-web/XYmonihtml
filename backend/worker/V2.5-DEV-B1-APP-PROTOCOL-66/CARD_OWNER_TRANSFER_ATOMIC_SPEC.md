# Protocol 66｜超级管理员 CARD owner-transfer 原子事务草案（待用户确认）

- 日期：2026-11-29；批次：第655批；候选分支：`feature/starjump-worker-dynamic-groups-ab`
- 基线：`c10f6cb915494958800ca64159f6a8690c956738`（实际分支已前进，实施时必须以最新 HEAD 为准）
- 状态：**BLOCKED / DRAFT ONLY**。本文件只是影响分析后的技术草案，不是已批准业务规则；当前不得实施 owner mutation、创建正式 API 或执行 DDL。
- 当前硬阻断：用户尚未确认“已激活/已使用卡密是否允许转移”。仅更新 card owner 会使旧 entitlement 与 card owner JOIN 失配，可能中断设备 CARD 访问；FREE grant 又独立保留旧 admin scope。
- 推荐默认：先仅允许未激活、未使用、正常、未手动停用、未过期的卡密转移；已激活/已使用卡密拒绝。此建议尚未冻结，不能擅自按此规则写代码。
- 用户确认前，只允许只读审计和方案讨论；本草案不授权新增 route/service/SQL migration。

## 1. 目标与边界

本人登录的有效超级管理员可将一张 APP 卡密从旧管理员转移到新管理员。只更新 `app_cards.admin_user_id`；旧 mapping、history、catalog events、audit 的 `admin_user_id` 均保留旧 owner，不迁移、不改写。新 owner 如需分配 CARD groups，必须在新 owner scope 下新建 mapping。

本次不隐式转移 `app_entitlements`。现有 CARD read path 会复核卡密当前 owner，因此旧 owner entitlement 不会自动成为新 owner entitlement。若产品要求旧设备继续可用，必须另行设计显式 entitlement transfer/rebind，不能在本接口暗中搬迁。

## 2. 候选 API 与身份门禁

`POST /api/super/app-cards/:cardId/transfer-owner`

Body：`{"target_admin_id":"<newOwnerId>"}`；Header：`Idempotency-Key`（8–128 字符）；requestId、actor 由服务端 session/context 产生。

仅允许：
- `ctx.isSuper === true`；
- `ctx.legacy !== true`；
- `ctx.actorId === ctx.effectiveId`（本人会话，拒绝 acting-as）；
- actor 有效且 session 未撤销/过期。

old owner 必须从数据库读取，不接受客户端指定。target 必须从 `app_users` 查询确认存在且 `status='active'`。当前按“有效注册用户可接收卡密，VIP 写权限仍由其自身 VIP/体验状态控制”设计，不在转移时授予 VIP。

## 3. 一个 D1 batch 内的严格顺序

批次外只读预取 card 当前 owner/status、target account、旧 owner+card 的所有 active mappings 和关联 CARD groups；生成 request digest、history event IDs、catalog event IDs（WebCrypto）。

同一 D1 batch 按以下顺序：
1. 最终 CAS 断言：card 仍属于 old owner；old != new；target 仍 active；active mapping 集合与预读快照完全一致；每条 mapping/card/group 均属于 old owner 且 group.mode='card'。
2. 插入独立 `app_card_owner_transfer_requests` 幂等记录（唯一键 actor_user_id + idempotency_key），保存 canonical digest 与结果。
3. 将旧 owner 的全部 active mapping 软撤销为 removed；不 DELETE、不改 owner 字段。
4. 在 card 仍属于 old owner 时，为每条撤销 mapping 追加 `app_card_group_mapping_history` 的 `mapping_removed` 事件，before/after 保存完整 active_group_ids 快照。
5. 为每个受影响 group 追加旧 owner scoped `upsert/group` catalog event，payload 记录 `reason='card_owner_transferred'`、`card_id`、`mapped=false`、`new_admin_user_id`；generation 由候选 DB 机制推进。
6. 最后更新 `app_cards.admin_user_id=newOwnerId WHERE id=cardId AND admin_user_id=oldOwnerId`。
7. 同批写 `admin_audit_events`：actor=本人超管，effective owner=old owner，action=`app_card.owner_transfer`，before/after 只含 owner ID、mapping 数量、request ID；不含卡密原文。
8. 最后读取 card id/current owner/status（不读 code）作为成功结果。

任一语句失败必须整体回滚：mapping、history、catalog generation/events、幂等记录、owner update、audit 不得部分提交。

## 4. 为什么顺序不可更改

候选 schema 当前有：
- `app_card_group_history_owner_insert`：history INSERT 时要求 card 与 group 仍属于 event.admin_user_id；
- history UPDATE/DELETE append-only triggers；
- `app_cards_owner_transfer_guard`：只要 card 还有 active mapping，拒绝 owner update；
- mapping owner/mode triggers。

因此必须先软撤销 mapping，再在 card 仍属旧 owner 时写 history，之后才可更新 owner。若先更新 owner，旧 owner history insert 会被触发器拒绝；若不先撤销 mapping，owner-transfer guard 会拒绝。

## 5. 幂等、并发与租户隔离

- 同 actor/key/digest：返回首次成功结果，不重复 history/event/audit。
- 同 key 不同 digest：409 `IDEMPOTENCY_CONFLICT`。
- card owner 变化：409 `CARD_OWNER_CONFLICT`。
- mapping 集合变化：409 `CARD_MAPPING_CONFLICT`，要求刷新后重试。
- target missing/disabled：404/409，错误语义在 handler 测试中固定。
- batch 抛错后先查幂等记录；只有确认相同 digest 已成功提交才可恢复成功，不能猜测成功。
- 所有旧 mapping/history/catalog 只能用数据库读取的 old owner；新 owner 不得复用旧 group ID 或 mapping。
- 不允许内存锁代替数据库唯一约束/CAS，不允许拆成两个独立请求。

## 6. 当前实现前置核对

- Worker 登录源码确实查询 `app_users(id, role, status)`，可用作目标账号存在性检查；真实 D1 schema 尚未核实。
- 当前候选 CARD fixture 包含 owner-transfer guard，但没有独立 owner-transfer 幂等表；需新增候选 fixture 表及 SQLite 测试。
- 旧 entitlement 不自动转移是保守默认，管理端必须明确提示。若要迁移 entitlement，必须另立需求、独立审计并设计新 owner授权规则。
- 真实 D1 schema、trigger、generation 触发器执行行为仍未验证。

## 7. 实施验收门槛

候选实现必须新增独立 SQL plan、D1 adapter、service、handler 和 Worker route，并覆盖：
- VIP/过期 VIP/acting-as/legacy ADMIN_TOKEN 全拒绝；
- target active/inactive/nonexistent；
- 0、1、多条 active mappings；
- history trigger 顺序正确，owner update 前写历史；
- active mapping 未撤销时 owner guard 阻止转移；
- mapping/card/group 跨管理员隔离；
- 重复 idempotency same/different digest；
- owner CAS 和 mapping CAS 并发冲突；
- history/catalog/audit/owner update 任一步失败，SQLite 整批回滚；
- 成功后旧 mapping/history 仍保留旧 owner，新 owner无自动 mapping。

本规格不构成生产 migration 或部署授权。CI SQLite/mock-D1 通过也不代表真实 D1/Worker runtime 验证。


## 8. 2026-11-29｜第656批恢复为待确认状态

第656批曾在候选分支短暂创建 SQL plan、D1 adapter、SQLite fixture/migration、Worker route 与 Node/SQLite 测试。复核 main 上第655批交接记录后，发现业务阻断仍未由用户回答：已激活/已使用卡密是否允许转移，以及若允许如何处理旧 entitlement/device continuity/FREE grant。

因此本批已撤下所有 owner mutation 代码和候选迁移文件：
- Worker49 不再导入或路由 transfer-owner；
- 删除 card-owner-transfer-sql-plan、D1 adapter、owner-transfer migration、对应 tests；
- CI 不再引用 owner-transfer migration/实现测试；
- 仅保留本文件作为未批准草案。

曾运行的 Run 46236666899（258项）只验证了当时短暂存在的候选实现，不代表功能批准、生产可用或当前分支仍含该实现。该候选代码现已撤下，不得将该 CI 结果用于交付/部署验收。

当前状态仍为 BLOCKED / DRAFT ONLY。在用户明确回答前，不得重新加入任何 owner mutation route/service/SQL migration，也不得执行真实 D1、部署或合并。


## 9. 2026-11-29｜第657批用户正式批准的实施合同（覆盖前述 BLOCKED 规则）

**状态：APPROVED FOR CANDIDATE IMPLEMENTATION ONLY。** 本节覆盖本文件第1、6、7、8节中“待用户确认/禁止实施”的旧状态；旧文字保留作为历史，不再代表当前业务状态。该批准不包含真实 D1 migration、Worker 部署、Secrets/bindings、Staging/生产或 PR merge。

### 9.1 已冻结的业务语义

1. 超级管理员允许转移 `status='normal'` 或 `status='used'` 的卡密，包括已激活/已使用卡密。仍拒绝不存在、owner 不匹配、手动禁用、过期、状态不允许的卡密；VIP expiry 导致的 inactive 状态需按当前真实 schema/status policy fail closed，不得擅自恢复卡密。
2. 转移时对该 card 的所有 entitlement 执行 owner scope 迁移：只更新 `admin_user_id` 为新 owner；必须保留 `id`、`device_id`、`starts_at`、`expires_at`、`purge_at`、`status` 及其他授权字段。不得重新激活、延长/缩短期限、解绑/重绑设备或生成新 entitlement。
3. 当前 APP groups 查询要求 `app_entitlements.admin_user_id = app_cards.admin_user_id`。card owner 与所有关联 entitlement owner 必须在同一 D1 batch 原子更新，任何一边未更新都必须整体失败。
4. entitlement token HMAC 当前输入为 entitlement ID + device ID。保留二者即可保持 HMAC 输入不变；代码测试只证明输入契约，不代表线上 token/secret 已验证。
5. 只软撤销旧 owner + 当前 card 的 active CARD mappings；对每条 mapping 追加旧 owner scope 的 append-only `mapping_removed` history，记录 before/after 快照；每个受影响旧 owner group 写入旧 owner-scoped catalog generation/event。不得触碰同一 group 下其他 card mappings、group owner、group 本身或共享节点。
6. 新 owner 不自动继承旧 owner CARD groups；必须由新 owner 在自己的 scope 下重新创建 mapping。
7. `app_free_grants(device_id, old_admin_id)` 原样保留；不迁移、不删除、不为新 owner自动创建 grant。FREE 与 CARD 继续独立。
8. `app_card_events` 和既有历史/audit 保留事件发生时 owner，不回写历史归属。新转移 audit 记录 actor、old/new owner、card ID、entitlement 数量、mapping 数量、request ID；不含卡密原文、token、密钥。
9. 仅本人有效 super_admin session；拒绝 legacy ADMIN_TOKEN、acting-as/代操作、普通 VIP/用户。old owner 必须从数据库读取；body 只能提供 target_admin_id。target 必须存在且 status='active'。
10. 使用独立幂等记录：同 actor + key + 同 canonical payload 返回原结果且不重复写 history/generation/audit；同 key 不同 payload 返回 409。批次结果未知时只允许查幂等记录恢复，不猜测提交成功。

### 9.2 原子 batch 顺序与 CAS

所有变更必须在单一 D1 batch 中提交，建议顺序：
1. 在 batch 内断言 card 当前 old owner、状态/有效期/manual_disabled、target active、entitlement 集合与预读快照完全一致、active mapping 集合与预读快照完全一致、所有 mapping/group 均属于 old owner 且 group.mode='card'。
2. 插入 owner-transfer idempotency request（actor + key 唯一），并断言插入成功；重复请求在 batch 前先读幂等记录，冲突/不确定时 fail closed。
3. 逐条将目标 card + old owner 的 active mappings 软撤销；最终 UPDATE 仍带 owner/card/group/status predicates。
4. 在 card owner 尚未变化时，为每条 mapping 追加 history；append-only trigger 必须允许 INSERT 且旧 owner/group/card 仍一致。
5. 为每个受影响 group 写 old-owner scoped catalog event/generation；事件只标记目标 card 已不再映射，不做全局 group/node tombstone。
6. 同批更新 `app_cards.admin_user_id`，使用 `WHERE id=? AND admin_user_id=?` CAS。
7. 同批更新该 card 的全部 `app_entitlements.admin_user_id`，带 card_id + old admin scope + entitlement ID/status/device snapshot 条件；验证实际更新行数与预读 entitlement 集合完全相同。
8. 不触碰 `app_free_grants`；不得对其执行 UPDATE/DELETE/INSERT。
9. 同批插入 admin audit 与幂等结果；返回 card ID、old/new owner、迁移 entitlement 数、撤销 mapping 数、request ID。
10. 任一 assertion、history trigger、catalog insert、CAS、entitlement count、audit 或幂等语句失败，D1 batch 整体回滚。

注意：D1 batch 的真实事务与 trigger 行为尚未在 Cloudflare D1 runtime 验证。候选 SQLite fixture 只作离线结构测试，不能替代真实环境。

### 9.3 必测场景

- 本人 super_admin 成功；legacy、acting-as、VIP、普通用户拒绝。
- target 不存在/disabled、target=old owner、card missing/owner conflict。
- normal 未激活与 used 已激活卡；manual_disabled、expired、inactive fail closed。
- entitlement 0/1/多条（若 schema允许），迁移前后所有保留字段完全一致；token HMAC 输入 tuple 完全一致。
- mapping 0/1/多条；共享 group 下其他 card mapping 不受影响。
- 每条撤销 mapping 都有旧 owner history；每个受影响 group 只写必要 catalog event；新 owner 无自动 mapping。
- FREE grant 行集合前后完全一致，且不存在新 owner 自动 grant。
- card 与 entitlement owner 同步；任何部分更新、CAS race、snapshot drift 都整体回滚。
- 同 key 同 payload 幂等；同 key 不同 payload conflict；未知 batch outcome 通过 request row 安全恢复。
- history/catalog/audit 任一 insert 失败时，card/entitlement/mapping/request 均无部分提交。
- 不记录或返回 card code、token、secret。

### 9.4 数据库与发布边界

- migration、SQLite fixtures、SQL plan 和 mock-D1 tests 仅作为候选文件，需在实施前核对当前 branch HEAD、实际 schema SQL、owner/history triggers 与 CI workflow。
- 未经用户另行明确授权，不得执行真实 D1 DDL/DML、Cloudflare 部署、Secrets/bindings 修改、Staging/生产验证或 PR merge。
- APP DEV1 ZIP/Room V2 client 未完成，不能声称设备端已经执行目录同步或24小时清理；本候选只保证 Worker 数据契约与测试覆盖。

### 9.3 第658批安全加固：事务内复核本人超管 session

- Worker 外层仍先执行 session authentication；owner-transfer handler 额外要求 `ctx.session.id`。
- SQL plan 第一条原子断言再次检查 `user_sessions.id`、`user_id=actorId`、`acting_as_user_id IS NULL`、`revoked_at IS NULL)、session 未过期，以及 actor 的 `role='super_admin'`、`status='active'`。
- 该检查与 card/target/entitlement/mapping snapshot CAS 在同一 D1 batch 的首条 SQL 内，避免外层鉴权完成后 session 被撤销/账号被停用的 TOCTOU 窗口。
- 需要 `user_sessions` 真实表；2026-11-28 `starjump-staging` 历史只读快照包含此表和所需字段，但该快照不是当前实时/生产证明。候选 SQLite fixture 加入 session 表用于隔离验证。
- 第658批 Run #217 测试了旧版本；事务内 session guard 是后续候选改动，必须等待下一轮 CI 重新验证。


### 10. 2026-11-29｜候选迁移隔离与执行顺序

- 候选 migration 文件统一放在 `tools/database_migrations/candidate_migrations/`，不得放入 `tools/database_migrations/migrations/`；后者由 `runner.py` 自动扫描，当前仅包含 CORE-MIG-001 与 NTF-001/002。
- CARD mapping 独立候选迁移：`APP-CARD-GROUP-MAPPING-001.sql`，创建 mappings/history/admin idempotency tables 与 owner/mode/history/delete guards。
- A+B V2 候选迁移：`APP-GROUP-SYNC-002.sql`，创建 admin catalog state/events、device sync state、tombstone ACK 与 generation/append-only triggers。
- owner-transfer 候选迁移：`APP-CARD-OWNER-TRANSFER-001.sql`，创建 actor-scoped idempotency request table。
- 推荐依赖顺序：先确认既有基础表结构；再 CARD mapping migration；再 A+B V2 lifecycle migration；再 owner-transfer idempotency migration；最后才允许评估 Worker route 的 Staging 接线。三份 migration 仍是 candidate-only。
- `APP-GROUP-SYNC-001.sql` 是被 V2 取代的历史 V1 设计，仅保存在 candidate_migrations 作为历史，不与 V2 同时应用。
- 第658批 CI Run #256 将 runner safety tests 加入 workflow，确认候选迁移不进入 active runner；该 runner 只对本地临时 SQLite 有效，不是 D1 migration runner。
