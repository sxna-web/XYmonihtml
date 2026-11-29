# 2026-11-29｜第656批 CARD owner-transfer 实施门禁恢复与候选分支清理

- 项目：星跃管理平台 V2.5 / StarJump APP CARD 多对多分组
- 用户本轮指令：继续
- 状态：**已暂停 owner-transfer mutation；恢复到无转移 API/无转移 DDL 的候选分支状态；等待用户确认业务规则。**
- 本批依据：main 最新 `AGENTS.md`、第655批接手卡、CARD owner-transfer 影响分析与第655批只读审计记录。

## 1. 开始时检查到的正式门禁

第655批记录已明确：用户尚未确认已激活/已使用卡密是否允许转移；在确认前禁止实现 owner-transfer mutation。

源码风险：
- `appGroupsForDevice()` 的 entitlement 查询要求 `app_entitlements.admin_user_id = app_cards.admin_user_id`。
- 只更新已激活卡的 `app_cards.admin_user_id`，旧 entitlement 与 card owner JOIN 会失配，旧设备可能立即失去 CARD 分组访问；新 owner 不会自动继承 entitlement。
- `app_free_grants` 独立按 device/admin 保存，不会随 card owner 变更自动迁移或撤销。
- CARD mapping 是 admin/card/group 多对多；旧 owner history 必须 append-only 保留，不能改写 owner。

正式来源：
- `docs/handoffs/sessions/2026-11-29-655-super-admin-card-owner-transfer-audit.md`
- `docs/backend/StarJump_CARD卡密归属转移影响分析与待确认规则_2026-11-29.md`

## 2. 本轮候选分支操作与回退

本轮初期曾在 feature 分支短暂搭建 owner-transfer SQL plan、D1 adapter、super-admin route、候选幂等表和测试。该候选实现曾在 GitHub runner 的 SQLite/Node/mock-D1 workflow 中通过 258 项测试（Run `46236681087`），但在重新读取 main 正式门禁后，确认未获用户授权，不能保留为可调用 mutation。

因此已在 feature 分支清理回退：
- 移除 `Worker.js` 的 super CARD owner-transfer route/dispatch/import；
- 移除 owner-transfer SQL plan、D1 adapter、对应 tests；
- 删除候选 migration `APP-CARD-OWNER-TRANSFER-001.sql` 和 SQLite test；
- 从 lifecycle workflow 移除 owner-transfer 专属路径与测试步骤；
- 移除 Worker integration 中 owner-transfer route tests/mock。
- 保留一份明确标注 BLOCKED/DRAFT ONLY 的设计草案：`backend/worker/V2.5-DEV-B1-APP-PROTOCOL-66/CARD_OWNER_TRANSFER_ATOMIC_SPEC.md`（只在 feature 分支，不是批准的 API/DDL）。

**当前候选分支已确认：**
- branch：`feature/starjump-worker-dynamic-groups-ab`
- HEAD：`8d968cdf4ca992ca27c0ebbacba5bd900a9e5c4f`
- Worker.js 不含 `transfer-owner` route，也不导入 owner-transfer adapter。
- Worker integration tests 不含 owner-transfer route tests。
- feature tree 只保留 blocked/draft 规格文档，没有 owner-transfer SQL plan、adapter、migration 或 route。
- 清理后 CI Run `46236974945` SUCCESS：SQLite schema 8 + bulk SQL 7 + CARD mapping/admin SQLite 28；Node tests 12 + 21 + 28 + Worker integration 131；合计 **235 项**通过，Worker syntax PASS。该 Run 验证的是现有动态分组/CARD 功能，不是 owner-transfer 功能。

## 3. 当前真实状态与边界

- 当前没有 owner-transfer API/service/SQL mutation；没有执行真实 D1 DDL/DML。
- 没有部署 Worker、Staging/生产、没有 merge PR、没有修改 Secrets/Cloudflare bindings。
- 未修改 APP ZIP、Room、WorkManager、APK。
- 258 项临时 owner-transfer 候选测试通过记录只用于说明曾验证后回退，不得作为现有功能或当前分支测试状态。
- 第654批 group delete/CARD mode 代码仍保留；第654批历史 CI Run `46234564286` 为 235 项通过。第656批清理后的 Run `46236974945` 也为 235 项通过。

## 4. 唯一待用户确认事项

请用户明确：**超级管理员转移卡密归属时，是否允许转移已经激活/已经使用过的卡密？**

- 若不允许：后续实现只允许未激活、未使用、正常、未手动停用、未过期的卡密转移；已激活/已使用卡密拒绝。
- 若允许：必须先另行冻结旧设备 entitlement 是否迁移/如何保持访问，以及旧/新管理员 FREE grant 的处理规则，再设计原子事务；不得静默迁移或撤销。

用户答复前，只继续与 owner-transfer 无关的已授权任务；不再创建/启用 owner-transfer mutation。
