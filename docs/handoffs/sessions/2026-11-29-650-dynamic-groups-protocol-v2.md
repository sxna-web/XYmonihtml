# 会话归档｜StarJump APP 6.00.50 动态分组 A+B 生命周期协议 V2

- 日期：2026-11-29
- 仓库：`sxna-web/XYmonihtml`
- 主文档分支：`main`
- Worker 候选分支：`feature/starjump-worker-dynamic-groups-ab`
- 本记录性质：本轮实际读取、候选源码提交、SQLite 测试与未完成项记录；不代表 Worker handler、真实 D1 或部署完成。

## 1. 用户要求 / 不可变约束

- 用户连续要求“继续”，此前明确“上面的 AB 结合”“一定不要用错方案”。
- 彻底废弃旧五个固定槽位与 APK 静态订阅 URL 路径。
- 既有本地分组、节点、规则不覆盖、不删除、不自动认领/转换为新动态组。
- A（APP）与 B（Worker）共用 admin-scoped generation、稳定 server group/node identity、append-only tombstone event、24h deadline 和逐 event ACK。
- 未经明确授权，不执行真实 D1 DDL/DML、不部署、不改 Secrets/Cloudflare、不合并 PR。

## 2. 本轮开始前读取记录（GitHub main）

| 文件 | Blob SHA |
|---|---|
| `AGENTS.md` | `84251aed2072f318347a01aee77121544aed17c8` |
| `README.md` | `5f44ae8abb27bc9539e1cd53d1ee4aaffc984cc5` |
| 最新 AI 接手卡（开始读取版本） | `b55b8fcef1c0f75dfffd88a098aadffe0573cd3a` |
| 功能基线 | `dc8f6fcc0f3e2f8ac18ccdb638e34ace1fd1386e` |
| 总进度（开始读取版本） | `8794fb42eb15fe5f4519b06a24f2095bc403a27a` |
| 工具可靠性总方案 | `bc574c337386910bd6b160aa89fc429768cd95af` |
| A+B 主设计 V1 | `ceaa941287906d663757df3d2878c01720edc1d4` |
| APP DEV1 报告 | `ea40937c0682a52cf68b5419cc52defef48f6deb` |
| Worker V1 DDL 报告 | `3e7bc2fe791ef6305f2eb46b08a234f1339a5229` |
| V1 DDL 静态复核 | `0bcf7f4ccd6ae1ad28cef9195e8ac13e6f4567ef` |
| 前一会话归档 | `9afdd66bed3074d73eacd079de13fea5575c0bef` |

同时读取并复核：补充 A+B 联合基线、DEV1 详细报告、Worker V1 SQL、V1 SQLite tests、Worker49 源码、card-group-admin adapter/service/handler。

## 3. 本轮重要源码核查结果

Worker49 `Worker.js` blob `a5710637ec03e9a40045de50d825b7f87f4dceb5`：
- `appGroupsForDevice()` 当前 GET `/api/app/groups` 支持重复 token、逐 entitlement 校验、多管理员聚合、FREE grant 合并和 CARD provenance。
- 旧 response 仍只有聚合 `groups`；无 schema_version=2、per-admin catalogs/generation、tombstones；没有 ACK route/handler。
- FREE grant 在无 active card entitlement 时也可以返回其管理员 FREE 组；ACK 授权必须支持已存在 free grant scope，不能只要求 active card token。
- `groupNodeList()` 从 `app_group_sources`、`subscription_sources`、`node_records` 读取节点，节点行含稳定 `n.id`。
- 超级管理员 `superAppGroupsRoute` 主要写路径：
  - group create/update/delete：Worker.js 约 5020、5038、5051 行；
  - source add/remove：约 5064、5074 行；
  - member add/remove：约 5086、5096 行。
- VIP 管理员 `userAppGroupsRoute` 主要写路径：
  - group create/update/delete：约 5146、5165、5189/5191 行；
  - source add/remove：约 5208、5224 行；
  - member add/remove：约 5238 及后续删除路径。
- CARD mapping 不在 Worker.js 内直接写 SQL，而通过 Protocol66 的 `createCardGroupD1Adapter` / `createCardGroupAdminService` / `createCardGroupAdminHandler`；已读取 D1 adapter blob `d21bab8eb8a5b9fe4b858c17b5936a09ed99f87b`、service blob `baedc2c11fb64bb7c1e17c3eaca0ec6981794a14`、handler blob `37295fb3ebbf793ab646af00eb5e9170f9c4c3ca`。还需读取 SQL plan 并把 mapping mutation 与 generation event 纳入同一 batch。
- 因此 generation event 不能只加到 app_groups create/update/delete；还需覆盖 source/member visibility changes、CARD mapping replace、node/source enable/approval changes、entitlement/grant scope changes等实际影响 APP snapshot 的写路径。

## 4. V1 DDL 的问题与 V2 候选实施

保留 V1 `APP-GROUP-SYNC-001.sql` 历史文件，不覆盖。V2 新增：
- `tools/database_migrations/migrations/APP-GROUP-SYNC-002.sql`
- `tools/database_migrations/tests/test_app_group_sync_lifecycle_v2.py`
- `.github/workflows/starjump-dynamic-groups-lifecycle-v2.yml`
- 协议：`docs/backend/StarJump_APP动态分组A+B统一API与生命周期协议_V2_2026-11-29.md`

当前候选分支 HEAD：
`bb474d9ade1a621b48a47ae28cc5893e4915a352`

最终 blob：
- DDL：`6fd62f714d28aa867a55d98aa3f44a57b13db23e`
- Tests：`034a1b7ec2cbd98c22d29fd8091f108bc7940dc4`
- Workflow：`ba36dbc5d86760e1e2f6f44e93477ed6f6f2781d`
- Protocol V2：`4e4cc26dbc11a8e2c8f148e8f1ae773855524594`

V2 表：
1. `app_admin_catalog_state`：管理员级全局 generation。
2. `app_admin_catalog_events`：append-only upsert/tombstone event；每个 admin generation 唯一且严格 +1。
3. `app_device_admin_sync_state`：每台设备/管理员独立 applied_generation。
4. `app_device_catalog_event_acks`：设备对每个 tombstone event_id 独立 ACK，复合外键绑定 admin/generation。

V2 触发器/约束：
- generation event 只允许当前 generation +1，插入后推进 admin catalog state。
- event / ACK 历史禁止 UPDATE/DELETE。
- tombstone delete_after 必须非空且严格为 created_at + 86400。
- device applied_generation 不得超过 catalog generation、不得回退。
- ACK 必须匹配具体 tombstone/admin/generation、设备已应用该 generation，且 server time 已到 delete_after。
- catalog event 与 device state 外键约束管理员 scope。

## 5. 本地测试证据

使用 Python SQLite in-memory 对最终 V2 schema 和 8 项测试断言执行本地回归：
- 8/8 PASS。
- 覆盖 admin generation 隔离/连续递增、设备 applied generation 独立/有界/不可回退、24h deadline/NULL 拒绝、同资源多次 tombstone 历史、ACK scope/generation/deadline、ACK 幂等重放、append-only 和触发器。
- 曾遇到 CHECK NULL 三值逻辑放行，已显式加入 `delete_after IS NOT NULL`；测试非法 deadline 使用同一个 next generation，确保真正触发 deadline/null 约束。
- 这不是真实 D1，也不是 Worker mock-D1 integration。
- GitHub combined status 对最终 HEAD 返回空 statuses；未取得 Actions V2 workflow run 证据，故 Actions 状态待核验，不得说 CI PASS。

## 6. 文档记录

- A+B V2 实施记录：`docs/backend/StarJump_APP动态分组A+B生命周期协议V2与Worker候选DDL_实施记录_2026-11-29.md`，commit `cc03b7d76eca2352209e61df52ae3cde4a5077ce`。
- 总进度已追加 V2 最终候选结构和测试记录。
- 最新 AI 接手卡已追加 V2 指针。
- AGENTS 已增加 V2 候选读取和不得误用真实 D1 的强制要求。

## 7. 尚未完成 / 下一步

1. 读取 Protocol66 `card-group-admin-sql-plan.mjs`，梳理 CARD mapping 的具体 SQL 写入和事务边界。
2. 盘点所有影响 APP 可见目录的 Worker49 写路径：groups、sources、members、CARD mappings、node/source status/approval、free grant/entitlement revocation。
3. 实现通用 generation event writer，并保证业务 mutation + event + audit 同一 D1 batch/transaction；事件必须从服务端真实状态推导，不能信任请求体 admin/card。
4. 实现 GET groups schema_version=2：每 admin catalogs/generation、current groups、device 未 ACK tombstones；一致性快照要防止并发写入混合 generation。
5. 实现 POST groups ACK：active token + free grant scope 推导、tombstone 精确校验、applied generation、server deadline、幂等。
6. 增加 Worker handler integration tests：FREE-only、multi-admin、多 token、跨管理员拒绝、并发 generation、未 ACK 重发、提前 ACK 拒绝、到期 ACK、删除/恢复/再次删除。
7. APP DEV1 ZIP 本体仍未上传 GitHub；报告记录 SHA `e486a034ff8b618302b361d81595249e61b4cdd662a8a500d1626afbad81d32c`、2,389,676 bytes。本轮 Library search 未找到该 ZIP；不得从报告重造。取得本体后核对 Room v9 migration 和 API client，再继续 APP parser/atomic sync/WorkManager cleanup/ACK-after-commit。
8. 不执行真实 D1 DDL/DML、不部署、不合并 PR，除非用户另行明确授权。
