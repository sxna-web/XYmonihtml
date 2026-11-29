# StarJump V2.5｜第 651 批：CARD 分组关联历史游标分页

- 日期：2026-11-29
- 批次：`V2.5-DEV-B1-APP-PROTOCOL-66-CARD-HISTORY-CURSOR-651`
- 主分支起始 HEAD：`bffd4b3c08dfba94cca7eb289a751c39054e4227`
- 候选 Worker 分支：`feature/starjump-worker-dynamic-groups-ab`
- 候选代码验证 HEAD：`84128886c435d705331407127da08e06d0214745`
- 最新 clean CI：Run `46231257218`，结论 success
- 状态：候选代码与 SQLite/mock-D1/Node 自动化验证通过；未部署、未执行真实 D1。

## 1. 本批目标

继续完善 VIP 管理员卡密驱动的 CARD 动态分组。只读核查发现，超级管理员跨 VIP 管理员读取卡密分组历史的候选路由已存在，因此本批不重复创建路由，而是在现有 VIP/超管历史接口上补齐稳定游标分页。

## 2. 开工读取与核查

已读取：
- `AGENTS.md`
- `docs/星跃管理平台V2.5_功能基线与权限验收规范.md`
- `docs/audits/StarJump_V2.5_工具可靠性项目连续性与总进度控制总方案_V1_2026-11-27.md`
- `docs/handoffs/StarJump_V2.5_最新AI接手卡_2026-11-29.md`
- `docs/handoffs/sessions/2026-11-29-650-vip-card-group-many-to-many.md`
- `docs/app/versions/6.00.50/APP_动态分组与服务端生命周期A+B联合实施设计_V1_2026-11-29.md`
- 候选分支 Protocol66 API 协议、CARD adapter plan、service、handler、D1 adapter、SQL plan、Worker49 与 integration tests。

核查发现：
- Worker49 已有 VIP 自身历史接口：`GET /api/user/app-cards/:cardId/groups/history`。
- Worker49 已有超管跨管理员历史接口：`GET /api/super/app-cards/:cardId/groups/history?admin_id=...`。
- 超管接口要求本人登录的 super_admin session，拒绝 legacy ADMIN_TOKEN 与 acting-as 会话；每页查询写 `app_card_groups.history.super_read` 审计，审计失败时不向调用者返回历史。
- 旧历史接口仅 limit 1–100，无 cursor；排序为 created_at/event_id DESC。
- VIP 接口的 admin scope 从服务端 effective session 推导；请求参数不能扩展管理员范围。

## 3. 本批候选代码变更

候选分支 `feature/starjump-worker-dynamic-groups-ab`：

1. `backend/worker/V2.5-DEV-B1-APP-PROTOCOL-66/card-group-admin-service.mjs`
   - 增加严格校验的 base64url opaque cursor 编解码。
   - cursor 仅包含 `createdAt` 与 `eventId`；拒绝格式错误、过长、控制字符、非法 event ID 和非规范 token。
   - service 使用 limit+1 判断是否有下一页，返回内部 `nextCursor)。

2. `backend/worker/V2.5-DEV-B1-APP-PROTOCOL-66/card-group-admin-sql-plan.mjs`
   - 历史查询增加复合 keyset 条件：`created_at < ? OR (created_at = ? AND event_id < ?)`。
   - 排序固定 `created_at DESC, event_id DESC`，同一时间戳下以 event_id 保证稳定翻页。

3. `backend/worker/V2.5-DEV-B1-APP-PROTOCOL-66/card-group-admin-d1-adapter.mjs`
   - adapter 接受已校验的 cursor，并绑定复合游标 SQL 参数。
   - 不把 cursor 字段拼接为 SQL。

4. `backend/worker/V2.5-DEV-B1-APP-PROTOCOL-66/card-group-admin-handler.mjs`
   - VIP history endpoint 接收 cursor query 参数。
   - 对外统一返回 `next_cursor)。

5. `backend/worker/V2.5-DEV-B1-CORE-AUTH-49/Worker.js`
   - 超管历史路由接收 cursor，拒绝重复 cursor 参数与超长 token。
   - 响应增加 `next_cursor)；每页审计记录增加 has_more，不记录 cursor 内容或卡密原文。
   - 保持原有本人 super_admin session、非 legacy、非 acting-as 权限限制。

6. 测试文件：
   - `backend/worker/V2.5-DEV-B1-APP-PROTOCOL-66/card-group-admin.test.mjs`
   - `backend/worker/V2.5-DEV-B1-APP-PROTOCOL-66/card-group-admin-d1-adapter.test.mjs`
   - `backend/worker/V2.5-DEV-B1-APP-PROTOCOL-66/card-group-admin-sql-plan.test.mjs`
   - `backend/worker/V2.5-DEV-B1-CORE-AUTH-49/worker-handler.integration.test.mjs`

## 4. 测试与排障记录

最终 clean CI：
- Run：`46231257218`
- HEAD：`84128886c435d705331407127da08e06d0214745`
- 结论：success
- SQLite schema：8/8
- Worker bulk catalog SQL：6/6
- CARD mapping/admin SQLite：28/28
- CARD SQL plan：12/12
- CARD D1 adapter：20/20
- CARD service/handler：28/28
- Worker integration：122/122
- 合计：**224 项通过**
- Batch49 Worker syntax：PASS

中间失败与修复：
- Run `46231115204)：cursor base64url encoder 的正则转义错误，导致运行时 ReferenceError；已修正并在后续 run 通过。
- Run `46231207462)：service 单元测试错误地使用 API 层 snake_case 字段；service 内部字段实际为 camelCase；已修正测试。
- Run `46231196310)：handler 对外字段名切换为 `next_cursor` 后，测试断言未同步；已修正测试。
- 最终 Run `46231257218` 对完整候选 HEAD 重新执行，全部通过。

上述证据仅证明 GitHub runner 上的隔离 SQLite/mock-D1/Node 自动化与语法检查；不证明真实 Cloudflare D1、Worker runtime、APP 真机或生产环境。

## 5. 候选协议文档

- `backend/worker/V2.5-DEV-B1-APP-PROTOCOL-66/CARD_GROUP_D1_ADAPTER_PLAN.md` 已追加 CARD mapping history keyset cursor 约定。
- `docs/backend/StarJump_APP动态分组A+B统一API与生命周期协议_V2_2026-11-29.md` 已追加第 2.4 节，说明 VIP/超管两个 history API、游标格式、稳定排序、limit+1、next_cursor、审计与 fail-closed。
- 文档提交：adapter plan `b4c2c81377cd18bd03b7ca5c450d1837291c3939)；统一 API 协议 `cbda40722c6c10bcd231815a53461f638eaafa14)。

## 6. 权限与数据安全边界

- VIP 管理员只能通过服务端 effective session 读取本人名下卡密历史。
- 超管跨管理员历史走独立 `/api/super/` 路由，目标 admin_id 只是查询过滤条件，不是授权凭据。
- 超管要求本人登录的 super_admin 会话；legacy ADMIN_TOKEN 与 acting-as 会话拒绝。
- 超管每一页均写审计；审计失败不向调用者返回历史数据。
- cursor 仅控制同一 admin/card 范围内的分页位置，不改变数据授权范围。
- 不返回卡密原文、兑换码或 token。
- 不删除或覆盖 append-only 历史。

## 7. 未完成事项与风险

- 历史保留/归档期限、永久删除审批和数据导出政策尚未冻结；不得自行删除历史。
- 超管历史路由当前查询完成后再单独写审计；审计失败时不返回数据，但查询与审计不是同一原子批次。后续如要进一步强化，应评估可原子审计的读路径，不得降低 fail-closed。
- 历史 API 目前只有 limit+cursor 的 keyset 分页；前端历史浏览 UI 尚未在本批实施。
- 超管 owner transfer 完整原子 service/API 尚未实现；当前候选 trigger 只阻止存在 active mapping 时直接改 owner。
- APP DEV1 源码 ZIP 本体仍未在当前仓库找到；APP V2 parser、Room 原子 snapshot、last-known-good、WorkManager 24h cleanup、ACK-after-commit 尚未闭环。
- 真实 D1 schema inspection/migration、Worker runtime、Staging、生产、APP 真机与 instrumentation 均未执行。

## 8. 数据库/API/Worker/APP/部署状态

- 候选 D1 SQL plan / adapter：已修改并通过隔离测试。
- 真实 D1：未连接、未读取、未执行 DDL/DML。
- Worker 候选源码：已修改；语法与 integration tests 通过。
- Worker 部署：未执行。
- Cloudflare Secrets/bindings：未修改。
- Staging/生产：未部署、未验证。
- APP 6.00.50：未修改二进制 ZIP/Kotlin；客户端动态同步仍未完成。
- PR merge：未执行。

## 9. 回滚与下一步

回滚：
- 候选分支可按本批文件提交逆序 revert；不回滚或改写 main 中的历史业务规则。
- 本批没有真实数据库数据写入，因此不涉及 D1 数据回滚。
- 不要把候选分页代码 cherry-pick 到生产 Worker；必须先通过完整 schema/runtime 审查。

下一批优先：
1. 复核 super history route 的 read-audit 是否需要同批原子化；维持审计失败不返回数据。
2. 补齐历史保留/归档策略设计，但未经用户确认不执行删除。
3. 继续检查 APP DEV1 ZIP 与 APP V2 客户端闭环；没有 ZIP 本体不得从旧版本重造。


## 10. 后续候选分支补充核验（2026-11-29，覆盖本记录第 3/4/6 节的较早状态）

本会话归档后，候选分支又追加了一项重要安全修正：超级管理员需要能够查询卡密转移前旧管理员 scope 下的历史，而 VIP 管理员仍不能跨 owner 读取。

- 候选代码提交：`d02eea8a329ccad3a9d5a8304ef351848f867630`；该提交在第 651 批 224 项代码验证 HEAD `84128886c435d705331407127da08e06d0214745` 之后，对 adapter/service/SQL plan/Worker49/integration tests 作了追加修正。
- `CARD_GROUP_READ_SQL.cardOwner` 先按 card ID 读取当前 owner；adapter 再验证目标管理员 scope：非超管必须与当前 owner 一致；只有服务端注入 `isSuperAdmin === true` 的超管适配器才可按原始 `admin_user_id + card_id` 读取前 owner 历史。VIP adapter 不具有该能力。
- 超管历史路由将 `app_card_groups.history.super_read` 审计移动到读取历史之前；审计写入失败时，不执行历史读取并 fail closed。审计仅记录目标 admin/card、limit 和 cursor 是否存在，不记录 cursor 内容或卡密原文。
- cursor encoder 改为 `replaceAll("+", "-").replaceAll("/", "_").split("=")[0]`，避免旧正则在 Node 执行环境中出现 `ReferenceError: g is not defined`；仍保留 canonical re-encode 校验。
- 新增 adapter 回归：卡密已转移给新 owner 后，超管可读旧 owner history，VIP 仍被拒绝跨 owner；integration 测试覆盖审计先于历史读取。
- 新代码 CI Run `46231327017` success，代码 HEAD `d02eea8a329ccad3a9d5a8304ef351848f867630`：SQLite schema 8、Worker bulk SQL 6、CARD mapping/admin SQLite 28、CARD SQL plan 12、CARD adapter 21、CARD service/handler 28、Worker integration 122，合计 **225 项**通过，Worker syntax PASS。
- 文档 CI Run `46231329491` success，验证相同 225 项。当前候选分支 HEAD `dbb11b70a70fa635356d0f2bd16cdef19a10d29a`，其相对 `cbda40722c6c10bcd231815a53461f638eaafa14` 的后续提交仅修改 API protocol 文档；代码验证证据仍由 Run `46231327017` 对应代码 HEAD 提供。
- 本节为后续补充，覆盖本记录较早的 224 项状态；当前最新候选验证基线应采用 **225 项**。真实 D1、Worker runtime、Staging/生产、APP 真机仍未验证。


## 11. 最新候选分支与文档 CI 最终指针（2026-11-29）

- CARD adapter plan 已补充“超管前 owner 历史读取与审计前置修正”，候选文档 commit：`0151c2cd2ec07c9ea036d0f14e0d80387d9f89be`。
- 当前候选分支 HEAD：`0151c2cd2ec07c9ea036d0f14e0d80387d9f89be`；该提交及其父级后续差异为文档说明，功能代码验证 HEAD 仍为 `d02eea8a329ccad3a9d5a8304ef351848f867630`。
- 最新 workflow Run `46231719025` success，对应文档 HEAD `0151c2cd2ec07c9ea036d0f14e0d80387d9f89be`；重新执行 225 项测试（8 + 6 + 28 + 12 + 21 + 28 + 122），全部通过，Worker syntax PASS。
- 该 Run 与代码 Run `46231327017` 均通过；代码功能证据仍由后者直接绑定到代码 HEAD `d02eea8a329ccad3a9d5a8304ef351848f867630`，文档 HEAD Run 再次确认 225 项测试未受文档更新影响。


## 12. 协议文档审计字段与 owner-transfer 状态校准（2026-11-29）

- 候选 API protocol 后续文档提交 `44a2c6724b68f0016521452b5a5f018b194fa3fc` 修正了“审计先写入、后读取”与 event_count/has_more 不可能预先知道的矛盾；随后提交 `03cbe981b07ca7f2867f1cb489144404012fe504` 将 2.4 节旧描述同步改为仅记录目标 admin/card、limit 与 cursor_present。
- 当前候选分支 HEAD：`03cbe981b07ca7f2867f1cb489144404012fe504`；相对代码验证 HEAD `d02eea8a329ccad3a9d5a8304ef351848f867630` 的后续提交均为协议/计划文档，不改功能代码。最近完整 225 项验证 Run `46231719025` 对应 plan 文档 HEAD `0151c2cd2ec07c9ea036d0f14e0d80387d9f89be` success；代码 Run `46231327017` 对应代码 HEAD success。
- 最新只读源码审计确认 Worker49 没有 `UPDATE app_cards SET admin_user_id` 或 `UPDATE app_groups SET admin_user_id` 的管理路由。owner-transfer trigger 只是保护栏，不会自动撤销 mapping，也不构成完整转移流程；超管 owner-transfer 原子 service/API 仍未实现。
- 由于 `03cbe...` 是文档修正，未另起功能代码测试；真实 D1/Worker runtime/部署仍未验证。
