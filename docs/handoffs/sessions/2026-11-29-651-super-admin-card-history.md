# 2026-11-29｜CARD 历史分页与超级管理员跨管理员读取补强

- 批次：StarJump APP 6.00.50 Dynamic Groups A+B / CARD History 651
- 仓库：`sxna-web/XYmonihtml`
- 候选分支：`feature/starjump-worker-dynamic-groups-ab`
- 本记录性质：候选 Worker 代码与自动化测试补强；不代表真实 D1、Worker runtime、APP 真机或生产验证。

## 1. 用户确认的关联模型

用户回复“按 vip 管理员分配或你建议”。按此前已记录的建议，采用同一 VIP 管理员 scope 内 CARD 卡密与 CARD 分组多对多：
- 一张卡密可关联一个或多个 CARD 分组；
- 一个 CARD 分组可关联同管理员名下多张卡密；
- 关系唯一键为 `admin_user_id + card_id + group_id`；
- FREE 分组与 FREE grant 完全独立；
- 跨管理员关联拒绝；卡密原文不得作为关联键、URL 参数或日志内容。

## 2. 本批发现并修复的问题

1. 已有独立超管历史路由，但 adapter 的历史读取仍先使用 `card_id + 当前 admin_user_id` 查卡密。卡密转移归属后，旧 owner 的历史即使仍保留，也会被当前 owner 条件误挡。
2. 新增只读 `cardOwner` 查询：按 card ID 读取当前卡密 owner；只有已验证的 super-admin adapter scope 才允许继续按历史原始 `admin_user_id + card_id` 读取旧 owner 事件。VIP adapter 不具备该权限，仍严格拒绝跨 owner 读取。
3. 超管跨管理员历史每页先写 `app_card_groups.history.super_read` 审计，再读取历史；审计写入失败即 fail closed，不返回历史数据。审计不记录 cursor 原文或卡密原文。
4. CARD history 加入稳定 keyset cursor：`created_at DESC, event_id DESC`；opaque base64url cursor 只含 createdAt/eventId，服务端严格校验；limit 默认 50、最大 100，内部读取 limit+1，返回 `next_cursor`。
5. cursor 初版在 Node CI 中出现 `ReferenceError: g is not defined`，定位到 base64url 尾部 padding 正则。改为 `replaceAll(...).split("=")[0]`，保留 canonical re-encode 校验；修复后 service/handler tests 全通过。

## 3. 实际修改与提交

候选分支代码提交：
- `d02eea8a329ccad3a9d5a8304ef351848f867630`
- 涉及：
  - `backend/worker/V2.5-DEV-B1-APP-PROTOCOL-66/card-group-admin-sql-plan.mjs`
  - `backend/worker/V2.5-DEV-B1-APP-PROTOCOL-66/card-group-admin-d1-adapter.mjs`
  - `backend/worker/V2.5-DEV-B1-APP-PROTOCOL-66/card-group-admin-d1-adapter.test.mjs`
  - `backend/worker/V2.5-DEV-B1-APP-PROTOCOL-66/card-group-admin-service.mjs`
  - `backend/worker/V2.5-DEV-B1-CORE-AUTH-49/Worker.js`
  - `backend/worker/V2.5-DEV-B1-CORE-AUTH-49/worker-handler.integration.test.mjs`
- 新增 former-owner history 测试：卡密当前 owner 已改为另一个管理员时，超管仍可按旧管理员 scope 读取历史；VIP adapter 对同一情况返回不可见。
- 代码 CI Run：`46231327017` success。

候选文档：
- API 协议新增 2.5 节，commit：`dbb11b70a70fa635356d0f2bd16cdef19a10d29a`。
- 候选 adapter plan 的 cursor contract commit：`b4c2c81377cd18bd03b7ca5c450d1837291c3939`。
- 候选分支当前文档 HEAD（本次记录时）：`dbb11b70a70fa635356d0f2bd16cdef19a10d29a`。
- main 主设计新增 3.6 节，commit：`24b297d2579bd73a1907590708b2193ba06a78de`。

## 4. 测试证据

最终代码 Run `46231327017` success，job `141247565242`：
- SQLite lifecycle schema：8/8
- Worker bulk catalog SQL：6/6
- CARD mapping/admin SQLite：28/28
- CARD SQL plan：12/12
- CARD D1 adapter：21/21
- CARD service/handler：28/28
- Worker handler integration：122/122
- Worker syntax：PASS
- 合计：**225 项通过，0 项失败**。

后续候选文档 Run `46231329491` success，job `141247572721`，同样覆盖 225 项。两次均为 GitHub runner SQLite/in-memory/mock-D1/Node 测试，不是真实 Cloudflare D1 或 Worker runtime 测试。

## 5. 状态边界

已编码/已测试（候选分支）：
- VIP 自身 CARD history scope；
- 独立超管跨管理员 history route；
- 超管 former-owner history 读取；
- 超管只读审计与审计失败 fail closed；
- keyset cursor 分页与 cursor 输入校验。

仍未完成：
- 超级管理员完整 owner-transfer 原子 service/API（撤销旧 mapping、history/catalog/audit 同事务、再变更 owner）；
- history retention/归档策略；当前不得擅自删除历史；
- APP DEV1 ZIP 的完整客户端闭环、Room snapshot/last-known-good/24h cleanup/ACK-after-commit；
- 真实 D1 schema migration、Cloudflare Worker runtime、Staging/生产、APP 真机验证。

本批未执行真实 D1 DDL/DML，未修改 Secrets/bindings，未部署 Worker，未合并 PR。

## 6. 回滚与下一步

- 回滚候选代码时，仅在确认需要回退后 revert commit `d02eea8a329ccad3a9d5a8304ef351848f867630`；不得 force-push，不得触碰 main/真实环境。
- 下一批先核对 owner-transfer 管理服务/API 是否能原子撤销旧 scope active mappings 并保留历史，再审计 history 分页边界/保留策略与 super-admin 读取审计；随后回到 APP 6.00.50 DEV1 ZIP 和客户端闭环。

## 7. 超管 owner-transfer 路由只读核查补充

- 对候选 Worker49 的所有 `UPDATE app_cards` / `UPDATE app_groups` 路径做了只读搜索。
- 当前命中仅为卡密状态/手动禁用/激活状态更新，以及分组名称、模式、启用状态、排序更新；没有 `UPDATE app_cards SET admin_user_id` 或 `UPDATE app_groups SET admin_user_id` 的超管归属转移 API。
- 候选 DDL 的 owner-transfer trigger 仅阻止仍存在 active CARD mapping 时直接改 owner；它不会自动软撤销 mapping，也不会追加 history/catalog/audit，不等于完整转移服务。
- 因此下一批不能直接把 trigger 放行视为转移完成；必须先实现并测试超管原子转移服务/API，保证旧 scope mapping 软撤销、history/catalog/audit 与 owner 更新同事务提交。组归属转移若要支持，需单独核对共享组下其他卡密影响，不能与单卡转移混为一谈。
- 协议状态补充 commit：`44a2c6724b68f0016521452b5a5f018b194fa3fc`。该提交仅修正候选协议文档，不改变代码或测试状态。

## 8. 候选计划文档与后续 CI 补充

- 候选 `CARD_GROUP_D1_ADAPTER_PLAN.md` 新增 former-owner history 与 audit-before-read 说明，commit：`0151c2cd2ec07c9ea036d0f14e0d80387d9f89be`。
- 对应 workflow Run `46231719025` success，job `141248765436`；仍为 SQLite/mock-D1/Node 候选验证，覆盖同一 225 项，Worker syntax PASS。
- 该补充仅为候选计划文档；候选代码验证仍以 `d02eea8a329ccad3a9d5a8304ef351848f867630` / Run `46231327017` 为准。候选 API 协议后续修正 commit：`44a2c6724b68f0016521452b5a5f018b194fa3fc`。

- 协议文档最后一处 audit 字段更正 commit：`03cbe981b07ca7f2867f1cb489144404012fe504`，明确 audit-before-read 只记录目标 admin/card、limit 与 cursor_present，不再记录读取后才知道的 event_count/has_more。

