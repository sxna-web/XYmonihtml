# 会话归档｜StarJump APP 6.00.50 A+B generation event 首批 Worker 接线

- 日期：2026-11-29
- 主记录仓库：`sxna-web/XYmonihtml`
- Worker 候选分支：`feature/starjump-worker-dynamic-groups-ab`
- 当前候选 HEAD：`1139ccac97234a6c6ffeb52988261a280f2355d6`
- 代码验证 HEAD：`e2ea20758fb57f2b40e291714318a48205beba0e`
- CI Run：`46218098813`
- 性质：候选 Worker handler 集成 + SQLite/mock-D1 自动测试；非真实 Cloudflare D1/Staging/生产验证。

## 1. 强制需求

- 旧五固定槽和静态订阅方案已废弃，不得恢复。
- 本地历史分组、节点、规则不覆盖、不删除、不认领/迁移。
- A+B 必须共用 admin-scoped generation、append-only event/tombstone、per-device ACK、24h cleanup。
- 生产部署、真实 D1 DDL/DML、Cloudflare Secrets/配置修改、PR 合并必须有用户明确授权。

## 2. 本批实际修改

### Batch49 Worker49

文件：`backend/worker/V2.5-DEV-B1-CORE-AUTH-49/Worker.js`

新增 `appCatalogEventStatements(db, adminId, events)`：
- 确保管理员 catalog state 行存在。
- 生成服务端随机 event ID。
- 在管理员 current_generation + 1 位置插入 group upsert/tombstone event。
- 用 SQLite CTE 单次 server clock 计算 created_at 和 delete_after，保证 tombstone delete_after=created_at+86400。
- 事件 statement 由调用方追加到原有 D1 batch，与业务 mutation 同批原子执行。
- 依赖 `APP-GROUP-SYNC-002.sql` V2 tables；真实 D1 缺表时批次会失败关闭。

已接入路由：
- Super admin group create/update/delete。
- Super admin group source attach/detach。
- Super admin group member add/remove。
- VIP admin group create/update/delete。
- VIP admin group source attach/detach。
- VIP admin group member add。
- VIP route 当前没有 member remove handler。

### Protocol66 CARD mapping candidate adapter

文件：
- `backend/worker/V2.5-DEV-B1-APP-PROTOCOL-66/card-group-admin-sql-plan.mjs`
- `backend/worker/V2.5-DEV-B1-APP-PROTOCOL-66/card-group-admin-d1-adapter.mjs`
- 对应两个 test 文件。

mapping set 变化时，针对 expected old group IDs 与 desired new group IDs 并集逐组追加 admin-scoped group upsert event；payload 包含 card_id 和该 group 对该 card 的映射状态。无变化时不增加 generation。事件与 mapping soft remove/restore、idempotency row、audit、最后 mapping read 在同一 D1 batch。event IDs 由 adapter WebCrypto 生成。

该 Protocol66 adapter 仍是候选隔离模块，未导入 Batch49 Worker handler route。

## 3. CI 证据

Run：`46218098813`
- workflow：StarJump Dynamic Groups Lifecycle Schema V2
- code head：`e2ea20758fb57f2b40e291714318a48205beba0e`
- conclusion：success
- steps:
  - SQLite schema invariants：8/8 PASS
  - Protocol66 CARD SQL plan：11/11 PASS
  - Protocol66 CARD adapter：17/17 PASS
  - Batch49 Worker `node --check`：PASS
  - Batch49 Worker handler integration：92/92 PASS
- 合计 128 项测试/断言通过。
- 此 CI 是 GitHub runner SQLite、mock-D1 和 Node handler integration；不等于真实 D1、Cloudflare runtime、Staging 或生产测试。

此前失败记录也保留：
- Run `46218012410`：新增 Worker tests 后 3 个断言 regex 写错。
- Run `46218066140`：修复后仅剩一个重复旧 regex 断言。
- Run `46218098813`：最终修复，全部通过。
- Run `46217802115`：SQLite trigger catalog assertion 查询 sqlite_master 类型错误；随后已修正为独立查询 trigger。

## 4. generation coverage 未完成清单

以下 APP 可见目录变更尚未接入：
1. subscription_sources create/edit/enable/disable。
2. source_approvals approve/reject/review。
3. source_ownership assign/unassign。
4. commitTask node_records batch upsert / stale node disable。
5. runNodeLifecycle 自动删除 node_records。
6. entitlement expire/purge/revoke、card manual disable、free grant revoke 等授权可见性变化。
7. node-level tombstone 事件的逐节点删除、恢复与重删历史。
8. GET /api/app/groups schema_version=2 per-admin catalogs/generation/tombstones。
9. POST /api/app/groups/ack：token + FREE grant scopes、applied_generation、deadline、idempotency。

不得把当前首批 group events 说成所有 APP 可见目录已完整覆盖。

## 5. 当前文件指针

- V2 DDL：`tools/database_migrations/migrations/APP-GROUP-SYNC-002.sql` blob `6fd62f714d28aa867a55d98aa3f44a57b13db23e`。
- V2 SQLite tests：`tools/database_migrations/tests/test_app_group_sync_lifecycle_v2.py` blob `bca62839aa7c915b6e59308269d5c7a767937b7f`（最终测试脚本版本）。
- Worker.js：本批代码提交后 blob `6f1afd86a62cd5613ee3ad1a22feaef169fc71e5`（后续未再改 Worker.js）。
- Worker integration tests：blob `4d9191a27899f8e932a3752d0859f70a91e2794c`。
- CARD SQL plan：blob `b5563db169dca739aed71334037778b0d67ff862`。
- CARD adapter：blob `6ce1395d2383992429a3296d6d4c3e19d93d491f`。
- CARD SQL plan tests：blob `bd2589879aed0a82317b8a59f6bde3b551a93893`。
- CARD adapter tests：沿用原测试文件，已在 Run 46218098813 通过。
- V2 protocol doc 最新 blob：`8689c1afb63388eed0c9199f1e18b7f1690e4f10`。

## 6. 文档留档

已更新：
- `AGENTS.md`
- `docs/星跃管理平台V2.5_开发进度与测试验收记录.md`
- `docs/handoffs/StarJump_V2.5_最新AI接手卡_2026-11-29.md`
- `docs/backend/StarJump_APP动态分组A+B统一API与生命周期协议_V2_2026-11-29.md`
- `backend/worker/V2.5-DEV-B1-APP-PROTOCOL-66/CARD_GROUP_D1_ADAPTER_PLAN.md`

## 7. 下一步顺序

1. 把 source create/edit/enable/approval/ownership 变化接入 affected groups generation event，确保 same-batch + CAS。
2. 把 commitTask node_records upsert/stale-disable 与 runNodeLifecycle node delete 接入 node-level events/tombstones，不能只用 group name 匹配。
3. 将 card mapping service 接入正式 Worker route 前先补真实 adapter integration test，核对真实 D1 schema/foreign keys。
4. 完成 GET groups V2 consistent snapshot、未 ACK tombstone 重发。
5. 完成 ACK route，按 token + FREE grant 计算 admin scopes。
6. APP DEV1 ZIP 本体上传后再做 Room mapping、atomic snapshot、24h cleanup、ACK-after-commit。
7. V2 DDL 仅候选；任何真实 D1 migration 需用户另行明确批准。

## 8. 明确未做

- 未执行真实 D1 DDL/DML。
- 未修改 Cloudflare Secrets、Worker deployment、环境绑定。
- 未部署 Staging/生产。
- 未合并 PR。
- 未修改 APP 6.00.50 ZIP/源码；DEV1 ZIP 本体仍待用户上传。
- 未生成 APP 签名密钥。
