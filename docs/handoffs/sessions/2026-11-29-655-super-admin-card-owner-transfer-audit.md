# 2026-11-29｜第655批超级管理员 CARD owner-transfer 只读影响审计

- 项目：星跃管理平台 V2.5 / StarJump APP CARD 多对多分组
- 目标：开始下一优先项“超级管理员 CARD 卡密归属转移”，先核实当前 Worker、CARD adapter、candidate schema 与 entitlement/FREE 语义，避免错误转移数据。
- 状态：只读审计完成；未写 owner-transfer API；等待用户确认已激活/已使用卡密是否允许转移。
- 候选分支审计 HEAD：`c10f6cb915494958800ca64159f6a8690c956738`。

## 1. 审计对象

- `backend/worker/V2.5-DEV-B1-CORE-AUTH-49/Worker.js`
- `backend/worker/V2.5-DEV-B1-APP-PROTOCOL-66/card-group-admin-service.mjs`
- `backend/worker/V2.5-DEV-B1-APP-PROTOCOL-66/card-group-admin-handler.mjs`
- `backend/worker/V2.5-DEV-B1-APP-PROTOCOL-66/card-group-admin-d1-adapter.mjs`
- `backend/worker/V2.5-DEV-B1-APP-PROTOCOL-66/card-group-admin-sql-plan.mjs`
- `backend/worker/V2.5-DEV-B1-APP-PROTOCOL-66/fixtures/card-group-admin-candidate-schema.sql`
- A+B V2 API 协议、CARD mapping/history 实施记录与第654批最新接手卡。

## 2. 关键源码事实

1. 没有发现超级管理员卡密 owner-transfer route/service，也没有 `UPDATE app_cards SET admin_user_id=...`。
2. 现有 super CARD history endpoint 只读，不承担转移。
3. Candidate schema trigger 仅阻止 active mapping 状态下直接改 card/group owner；它不会自动软撤销 mapping、写 history/catalog/audit/idempotency。
4. CARD mapping 以 `admin_user_id + card_id + group_id` 唯一，允许一卡多组/一组多卡。转移时只能撤销该 card 的旧 owner mapping，不得影响同 group 的其他 card。
5. 旧 mapping history 是 append-only 且保留事件发生时的 admin scope；不能把旧历史改写成新 owner。
6. Worker `appGroupsForDevice()` 的 entitlement 主查询要求 `app_entitlements.admin_user_id = app_cards.admin_user_id`；CARD mapping read 又要求 entitlement、card、mapping、group 的 admin scope一致。若已激活卡只更新 card owner，旧 entitlement JOIN 将失配，设备可能立即失去 CARD 目录访问，新 owner 也不会自动继承 entitlement。
7. `app_free_grants` 独立按 device/admin 保存，FREE grant 不随卡密到期自动撤销；卡密 owner 变更本身不会自动移动/删除旧 FREE grant，也不会自动给新 owner 新 grant。

## 3. 未实施原因与安全建议

用户此前已确认 CARD 多对多分组、FREE 独立与历史保留方向，但没有明确已激活/已使用卡密能否转移，以及 entitlement/device continuity/FREE grant 应如何处理。不能擅自假设。

建议默认仅允许未激活、未使用、正常、未手动停用且未过期的卡密转移；已激活/已使用卡密先拒绝，直到用户确认是否允许以及如何迁移 entitlement。该建议尚未生效，不得作为已确认规则。

详细影响分析：`docs/backend/StarJump_CARD卡密归属转移影响分析与待确认规则_2026-11-29.md`，main commit `24320931fe1633f910aa8c8096901d3d70bd4c2c`。

## 4. 本批执行边界

- 只读审计 Worker49、Protocol66 service/adapter/SQL plan 与候选 schema/trigger。
- 未修改 Worker 业务代码、DDL、APP ZIP、真实 D1、Cloudflare Secrets/bindings。
- 未执行真实 D1 DDL/DML、Worker 部署、Staging/生产、PR merge、APK build/sign。
- 无新增测试；本批是源码影响审计，不标记功能实现或测试通过。

## 5. 下一步阻断

需要用户回答一个关键规则：超级管理员转移卡密归属时，是否允许转移已经激活/使用过的卡密？
- 若不允许：实现只限未激活卡密的原子 owner transfer。
- 若允许：先冻结 entitlement 与设备访问连续性、旧/新 FREE grant 的处理规则，再设计原子事务和回归测试。

无论选择哪种规则，旧 owner mapping 必须逐条软撤销、追加 append-only history、旧 owner catalog events、幂等记录和 audit，再执行 owner CAS；不得转移/覆盖共享 group owner 或其他 card mapping。
