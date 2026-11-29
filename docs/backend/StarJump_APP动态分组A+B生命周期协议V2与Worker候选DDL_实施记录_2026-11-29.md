# StarJump APP 动态分组 A+B｜协议 V2 与 Worker 候选 DDL 实施记录

- 日期：2026-11-29
- 分支：`feature/starjump-worker-dynamic-groups-ab`
- 当前候选 HEAD：`65ab37cd90e2bbe7817b48cce00435ac4d55840c`
- 性质：候选代码与隔离 SQLite 验收，不是 Worker API 完成证明或真实 D1 migration。

## 1. 本批实施

在保留 V1 DDL 历史文件 `APP-GROUP-SYNC-001.sql` 的前提下，新增 V2 候选：
- `tools/database_migrations/migrations/APP-GROUP-SYNC-002.sql`
  - blob `1b9aa5eb2272f5b209cbcde9eb6741de0acbf111`
- `tools/database_migrations/tests/test_app_group_sync_lifecycle_v2.py`
  - blob `0286bb3f531b2a0754b7d71e2b4d2e6c2402d3be`
- `.github/workflows/starjump-dynamic-groups-lifecycle-v2.yml`
  - blob `ba36dbc5d86760e1e2f6f44e93477ed6f6f2781d`
- 统一 API 协议 V2：`docs/backend/StarJump_APP动态分组A+B统一API与生命周期协议_V2_2026-11-29.md`
  - blob `4e4cc26dbc11a8e2c8f148e8f1ae773855524594`

## 2. V2 纠正的结构性问题

V1 的 per-device/per-admin row 把目录 generation 与设备 ACK generation 放在同一状态行，且资源 tombstone 是设备级可变行；无法可靠表达管理员全局目录版本、多个设备独立确认和重复删除历史。

V2 拆分为：
1. `app_admin_catalog_state`：每个管理员唯一的全局 generation。
2. `app_admin_catalog_events`：按 admin + generation 追加事件；同一资源删除、恢复、再次删除均保留独立事件。
3. `app_device_admin_sync_state`：每台设备、每个管理员独立的 applied_generation。
4. `app_device_catalog_event_acks`：每台设备逐 tombstone event_id ACK，复合外键绑定 admin/generation。

V2 增加数据库约束/触发器：
- 每个管理员 generation 必须严格 +1，事件插入后自动推进目录 generation。
- 目录事件与 ACK 历史禁止 UPDATE/DELETE。
- tombstone delete_after 必须非空且等于 created_at + 86400。
- 设备 applied_generation 不能超过管理员目录 generation。
- ACK 必须对应同 admin/generation 的 tombstone、已应用 generation 且服务器时间已到 delete_after。
- ACK 以 device_id + event_id 为幂等键。

## 3. 真实测试证据

- 本地 Python SQLite in-memory 对 V2 DDL 执行 8 项核心不变量测试，8/8 PASS。
- 覆盖管理员 generation 隔离/严格递增、同一管理员多设备独立进度、24h deadline 与 NULL 拒绝、重复删除事件历史保留、ACK scope/generation、ACK deadline、幂等重放、append-only 保护。
- 测试时发现 SQLite CHECK 对 NULL 的三值逻辑会放行；已将 tombstone 条件修正为显式 `delete_after IS NOT NULL`，随后测试通过。
- GitHub commit combined status 当前未返回状态项；不能声称 Actions V2 workflow 已运行或通过。workflow 文件已在候选分支加入，待 GitHub Actions 实际运行核验。

## 4. 与 Worker49 的兼容核查

读取 Worker49 `appGroupsForDevice()`：
- 当前 GET `/api/app/groups` 已支持重复 token、逐 entitlement 验证、多管理员聚合、FREE grant 合并和 CARD provenance。
- 当前 response 仍是旧式聚合 `groups`；没有 schema_version=2、admin-scoped catalogs、generation、tombstones。
- 当前 Worker49 没有 groups ACK route/handler。
- FREE grant 允许无 active card entitlement 的设备读取其管理员 FREE 组；未来 ACK 必须从已验证 token 与已存在 free grant 推导 admin scope，不能只要求 active card token。
- `groupNodeList()` 的节点来自 subscription source 的 node_records，返回稳定 node ID；所有改变 APP 可见结果的写路径都需纳入 generation 事件。

已确认的主要目录写入路径：
- 超级管理员 `superAppGroupsRoute`：group create/update/delete、source add/remove、member add/remove。
- VIP 管理员 `userAppGroupsRoute`：group create/update/delete、source add/remove、member add/remove。
- 还需进一步核查 card-group mapping service、节点/来源审批/启停、授权撤销等写路径是否改变 APP 可见目录，并逐一加入事件事务。

## 5. 当前未完成 / 不可误报

- Worker49 尚未新增 generation event writer、groups V2 snapshot decorator 或 ACK route。
- 还未覆盖所有影响 APP 目录的 mutation paths。
- 尚未执行 Worker mock-D1 integration tests。
- 尚未取得 APP DEV1 ZIP 本体；报告记录的 ZIP SHA `e486a034ff8b618302b361d81595249e61b4cdd662a8a500d1626afbad81d32c`，但该文件尚未进入 GitHub，本批 Library 搜索也未找到该 ZIP。不得凭报告重造或猜测 DEV1 源码。
- 未执行真实 D1 DDL/DML、未部署、未修改 Secrets/Cloudflare、未合并 PR。

## 6. 下一步

1. 完成 Worker49 所有 APP 可见目录 mutation path 清单，特别是 CARD mapping service 与来源/节点变化。
2. 编写事务安全的目录事件 helper：确保 admin state 初始化、generation 严格 +1、业务 mutation 与 event 在同一 D1 batch/事务。
3. 实现 GET groups schema_version=2，按 admin 输出 catalogs，并持续返回该 device 未 ACK tombstones；保留 FREE grant 语义。
4. 实现 POST groups ACK，验证 token/free grant scopes、event/generation、applied_generation 和 delete_after；重复 ACK 幂等。
5. 增加 Worker handler integration tests：跨管理员拒绝、free grant、generation 并发、未 ACK 重发、到期 ACK、提前 ACK 拒绝、删除/恢复/再次删除。
6. APP DEV1 ZIP 本体进入 GitHub 后，再核对其 Room v9 实际源码并实现 parser/原子同步/24h cleanup/ACK-after-commit。
7. 任何真实 D1 migration 仍需用户另行明确批准。



## 2026-11-29｜V2 DDL 约束强化与最终本地回归补记

候选分支后续又完成以下修正，覆盖本报告第 1 节早期 blob/HEAD：
- 当前候选分支 HEAD：`bb474d9ade1a621b48a47ae28cc5893e4915a352`。
- 最终 DDL blob：`6fd62f714d28aa867a55d98aa3f44a57b13db23e`。
- 最终测试 blob：`034a1b7ec2cbd98c22d29fd8091f108bc7940dc4`。
- workflow blob：`ba36dbc5d86760e1e2f6f44e93477ed6f6f2781d`。
- 协议文档 blob：`4e4cc26dbc11a8e2c8f148e8f1ae773855524594`。

新增数据库约束：events 与 device sync state 外键绑定管理员目录；catalog state generation 只能按事件严格 +1；catalog state 不允许删除；设备 applied_generation 不允许倒退；ACK 历史不可 UPDATE/DELETE。修正 ACK 测试 fixture，使其具备对应设备/admin applied state；非法 tombstone deadline 测试复用同一个下一代号，确保确实验证 NULL / deadline CHECK，而不是仅被 generation gap 拦截。

最终本地 SQLite in-memory 8 项测试全部通过（8/8 PASS），覆盖管理员隔离、generation 严格连续、设备进度独立且有界、24h deadline 与 NULL 拒绝、重复删除历史、ACK scope/generation/deadline、幂等重放、append-only 与触发器存在。测试运行使用与最终 GitHub DDL/测试脚本一致的完整断言集；不是 Cloudflare D1 测试。

GitHub combined status 对最终 HEAD 返回空 statuses；当前没有可引用的 V2 Actions run 证据，因此 GitHub workflow 执行状态仍标记为待核验，不能声称 CI PASS。


## 2026-11-29｜Worker 逐节点事件与来源/授权可见性续批

- Worker 候选代码验证 HEAD：`59486a3bedad5df9d56f4f6071e1ed0c676aba4c`，分支 `feature/starjump-worker-dynamic-groups-ab`。
- Clean CI Run：`46222099456` success；SQLite schema 8/8、Worker bulk event SQL 3/3、CARD SQL plan 11/11、CARD adapter 17/17、Worker handler 104/104，Worker syntax PASS，共 143 项。
- commitTask 已从 group-only refresh 扩展为逐节点 upsert/tombstone 批量事件；disableMissing=true 才为缺失节点写 24h tombstone。
- 来源停用/拒绝审核/归档/解除归属会追加 per-node tombstones；来源恢复只对 enabled nodes 追加 upsert。
- 卡密激活、已激活卡密手动停用、entitlement rebind/expiry 会追加管理员目录 refresh events；FREE grant 仍永久保留。
- GET V2 tombstone query 已排除被更高 generation 同资源 upsert 取代的旧 tombstone。
- Protocol66 CARD mapping adapter 在 Worker49 候选路由已接入，mapping replace 与事件同 batch。
- 自动化测试不代表真实 D1、Staging、APP 真机或生产验证。V2 DDL 未执行，Worker 未部署，PR 未合并。
- APP DEV1 ZIP 本体仍待取得；APP V2 parser、Room atomic snapshot、WorkManager cleanup、ACK-after-commit 未完成。
- 详细会话归档：`docs/handoffs/sessions/2026-11-29-650-worker-node-visibility-events-and-tombstone-restore.md`。


### 2026-11-29｜group source attach/detach 节点级事件补充

- 候选 Worker 代码验证 HEAD：`b6d3839698a1c62bc0187282c348fd25a13291ba`。
- Clean CI Run：`46222520668` success；SQLite schema 8/8、bulk SQL 3/3、CARD SQL plan 11/11、CARD adapter 17/17、Worker handler 106/106、Worker syntax PASS，共 145 项。
- group source attach 只为目标 group 中 enabled 且 source 可见节点写 upsert；detach 只为目标 group 的节点写 tombstone，不影响同 source 的其他 groups。事件和 association mutation 同一 D1 batch。
- 重复 attach/detach 不推进 generation。
- 详细记录：`docs/handoffs/sessions/2026-11-29-650-worker-node-visibility-events-and-tombstone-restore.md`。
- 仍仅为候选与自动化验证；真实 D1/APP 真机/部署未验证。


### 2026-11-29｜设备级 snapshot diff 与完整性门槛

- 候选代码 HEAD：`8a8c76bf65fdb7b308ef7377ed0c5876d565811b`；Run `46222693351` success，共 145 项自动化测试通过。
- GET V2 增加 `snapshot_complete`。若 card group query error，APP 不得把缺失组当删除，必须保留 last-known-good。
- assigned member/card mapping/entitlement 等设备级可见性变化不能用全局 node tombstone；APP 应在完整 snapshot 下按 admin scope 比较远端映射，对本设备消失的远端映射创建 server_time + 86400 的本地 cleanup deadline。
- 手动节点、其他订阅来源和历史本地组不参与差异/清理。
- APP 端 snapshot diff、Room atomic snapshot、WorkManager cleanup、ACK-after-commit 仍未实现；真实 D1/APP 真机/部署未验证。


### 2026-11-29｜entitlement/card expiry predicate 一致性

- 候选代码验证 HEAD：`dd878150e66570bed90682accd8de113bb91cff2`；CI Run `46223417470` success，共 148 项自动化测试通过。
- Worker entitlement maintenance 同时检查 entitlement expires_at、card.status、manual_disabled 和 card.expires_at；到期/禁用状态更新与 admin catalog refresh events 同一 D1 batch。
- FREE grant 不随卡密到期自动撤销。
- SQLite 直接执行 Worker expiry predicate 测试覆盖四类卡密/授权状态；Worker scheduled maintenance integration test 覆盖同批事件。
- 真实 D1、Staging、APP 设备和生产仍未验证。


### 2026-11-29｜APP FREE/CARD read-path separation

- APP groups 在存在有效 CARD entitlement 时，不再把 `mode='free'` 混入 CARD admin legacy group 查询；CARD entitlement 本身不能隐式授予 FREE group。
- FREE groups 仅从设备既有 `app_free_grants` 读取，且必须满足 `admin_app_perms.free_group_enabled=1` 与 group enabled。关闭开关隐藏 FREE，不删除 grant；CARD groups 保持独立可见。
- CARD mapping query 新增 `app_cards` join，复核当前 owner、`status='used'`、`manual_disabled=0`、card expiry；同时校验 active/unexpired entitlement 和 device token 对应关系。
- 候选代码 HEAD `dfe65887378e777049a3e040caa41530211703ad`；Run `46232372949` success，229 项自动化测试通过、Worker syntax PASS。候选 protocol/plan 文档 commit `1cd27010fec1871a851f0b1d1df9f2aafa92f927`。
- 真实 D1、Worker runtime、部署、Staging/生产、APP 真机未验证；APP V2 客户端闭环与完整超管 owner-transfer service/API 仍待完成。




## 2026-11-29｜第653批 source-sync missing-node tombstone SQL 回归补强

- 候选分支最终测试提交：`9c7be559d4a563ca2f4d1aceb90bad4cb3247709`；Worker49 功能代码未修改，仍以 `dfe65887378e777049a3e040caa41530211703ad` 为已验证代码基线。
- 在 `tools/database_migrations/tests/test_app_group_sync_worker_bulk_events.py` 新增真实源码 SQL 提取 + 隔离 SQLite 执行测试，覆盖 `disableMissing` 的缺失节点候选选择、stage 保留节点排除、最新 tombstone 去重、较新 upsert 恢复、group/admin scope 隔离。
- CI Run `46233355715` SUCCESS：SQLite schema 8、Worker bulk catalog SQL 7、CARD mapping/admin SQLite 28、CARD SQL plan 12、CARD adapter 21、CARD service/handler 28、Worker integration 126；Worker syntax PASS，共 **230 项**。
- 早期 Run `46233289106` 与 `46233323794` 失败均由新测试 fixture/预期错误导致，已修正；最终以 Run `46233355715` 为准。
- 仅增加测试，不修改 Worker 业务代码、DDL 或 APP；仍为 GitHub runner SQLite/Node/mock-D1 测试，不等于真实 D1、Cloudflare Worker runtime、APP 真机或生产验证。
- 真实 D1 migration、Worker 部署、Staging/生产、Secrets/bindings 修改和 PR merge 均未执行。
- 独立记录：`docs/handoffs/sessions/2026-11-29-653-worker-missing-node-tombstone-regression.md`。




## 2026-11-29｜第654批 group delete 保护与 CARD mode 接线

- 候选 Worker HEAD：`c10f6cb915494958800ca64159f6a8690c956738`；CI Run `46234564286` SUCCESS，235 项自动化测试通过，Worker syntax PASS。
- 超管 APP group DELETE 现在与 VIP 路径一致，先检查 `app_card_group_mappings` 历史：有历史返回 409 `APP_GROUP_HAS_CARD_MAPPING_HISTORY`，检查不可用返回 503 fail closed；避免候选 schema 的 group-delete history trigger 将正常业务操作变成数据库异常。并发新增关系仍需由 DB trigger 在最终删除边界保护。
- Worker `APP_GROUP_MODES` 加入 `card`，使 VIP/超管 group create/update 与 CARD mapping schema 的 `mode='card'` 一致。active mapping 存在时禁止 CARD group 改型；active mapping 撤销后允许改型并追加 group upsert event，历史关系不改写。
- group delete 同批删除目标 group source/member associations 与 group row，追加 `resource_type='group'` tombstone、server `delete_after=created_at+86400` 和 audit；不删除共享 `node_records`。APP 需在完整快照和本地 remote mapping scope 内完成到期清理与 ACK。
- 新增/强化 Worker integration tests：VIP/超管 group tombstone payload/scope/deadline/atomic batch、CARD history guard、VIP/超管 CARD create、CARD mode transition。Worker integration 131/131，SQLite schema 8、bulk SQL 7、CARD mapping SQLite 28、CARD SQL plan 12、CARD adapter 21、CARD service/handler 28，合计 235。
- 早期失败 Run `46234267356`、`46234369095` 均是新测试 mock/断言问题，最终已修正；clean runs `46234381519`、`46234420850`、`46234540550`、`46234564286` 均成功。
- 仅为 GitHub runner SQLite/Node/mock-D1/静态 SQL 验证；真实 D1、Worker runtime、APP Room/WorkManager、真机、Staging/生产未验证。APP DEV1 ZIP 仍缺；V2 DDL 未执行；未部署/合并。
- 独立会话记录：`docs/handoffs/sessions/2026-11-29-654-app-group-delete-card-mode.md`。
