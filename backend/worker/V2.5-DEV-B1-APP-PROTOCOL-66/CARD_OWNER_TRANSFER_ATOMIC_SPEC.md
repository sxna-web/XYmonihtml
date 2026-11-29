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
