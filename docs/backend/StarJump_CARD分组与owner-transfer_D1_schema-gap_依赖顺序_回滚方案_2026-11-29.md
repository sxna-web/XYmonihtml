# 星跃 V2.5｜CARD 分组与 owner-transfer D1 Schema Gap、依赖顺序与回滚方案

- 日期：2026-11-29
- 项目：`sxna-web/XYmonihtml`
- 状态：**只读审计与候选迁移设计；没有执行真实 D1 DDL/DML。**
- 关联候选分支：`feature/starjump-worker-dynamic-groups-ab`
- 关联候选 CI：Run `46246190133`（#256），SUCCESS；PR #3 已关闭、未合并。

## 1. 证据来源与适用范围

本审计读取 main 已归档的历史结构证据：
- `docs/backend/StarJump_V2.5_starjump-staging_D1结构基准快照_2026-11-28.md`
- `docs/release/V2.5.0_RC1_Worker数据库表字段静态清单_2026-11-28.md`
- `docs/release/V2.5.0_RC1_Worker数据库表字段静态清单_2026-11-28.json`

快照是 2026-11-28 的 `starjump-staging` schema-only 证据。它不是当前实时数据库查询，不是生产证明，也不能保证今天 Staging schema 未变化。任何部署/迁移前必须重新进行只读 schema fingerprint、table_info、index_list、trigger_list 对照。

## 2. 历史快照中已存在的基础表

历史快照中可见以下基础表：
- `app_cards`：包含 id、code、admin_user_id、status、inactive_reason、inactive_at、restored_at、manual_disabled、expires_at、activated_at、used_at、created_at。
- `app_entitlements`：包含 id、admin_user_id、device_id、card_id、starts_at、expires_at、purge_at、status、created_at。
- `app_users`：包含 role、status 等账号字段。
- `user_sessions`：包含 id、user_id、acting_as_user_id、scope_id、token_hash、expires_at、revoked_at、last_seen_at、user_agent。
- `app_groups`、`app_free_grants)。
- `admin_audit_events)：包含 actor/effective/action/target/request/before/after/result/reason/detail/created_at。

以上只代表该日期的历史 Staging 快照；不能代替当前 schema 核验。候选 owner-transfer SQL 仅更新 entitlement 的 admin_user_id，不应改写 entitlement ID、device、starts_at、expires_at、purge_at、status 等字段；FREE grants 不得迁移或删除。

## 3. 历史快照缺失的候选表与 DDL 来源

| 表 | 历史快照 | 候选 DDL 来源 | 用途 |
|---|---|---|---|
| `app_card_group_mappings` | 不存在 | `candidate_migrations/APP-CARD-GROUP-MAPPING-001.sql` | CARD card↔group 多对多映射 |
| `app_card_group_mapping_history` | 不存在 | 同上 | append-only 映射历史 |
| `app_card_group_admin_requests` | 不存在 | 同上 | CARD mapping admin-scoped 幂等 |
| `app_admin_catalog_state` | 不存在 | `candidate_migrations/APP-GROUP-SYNC-002.sql` | 管理员级 generation |
| `app_admin_catalog_events` | 不存在 | 同上 | upsert/tombstone 事件 |
| `app_device_admin_sync_state` | 不存在 | 同上 | 设备×管理员 applied generation |
| `app_device_catalog_event_acks` | 不存在 | 同上 | tombstone ACK |
| `app_card_owner_transfer_requests` | 不存在 | `candidate_migrations/APP-CARD-OWNER-TRANSFER-001.sql` | actor-scoped owner-transfer 幂等 |

另有历史 V1 候选文件 `candidate_migrations/APP-GROUP-SYNC-001.sql`，使用 per-device resource state/items 设计，已被 A+B V2 取代；仅作为历史保留，**不得与 V2 同时应用**。

## 4. 关键触发器缺口

历史快照只显示既有审计 append-only triggers；以下候选触发器不在历史快照中：

### CARD mapping migration
- mapping insert/update owner + group.mode='card' 校验；
- history insert 时 card/group owner 校验；
- history UPDATE/DELETE append-only；
- card/group 有 mapping 历史时禁止物理删除；
- card/group 存在 active mapping 时禁止直接变更 owner；
- active CARD mapping 存在时禁止 group mode 从 card 降级。

### A+B V2 migration
- admin catalog generation 必须逐一递增；
- catalog events append-only；
- device ACK 必须对应已应用、已过 24 小时 deadline 的 tombstone；
- ACK append-only；
- applied_generation 不得超过 catalog generation，也不得回退；
- catalog state 不允许物理删除。

### Owner-transfer
owner-transfer 本身依赖上述 CARD mapping 与 A+B catalog trigger；同一 D1 batch 必须先撤销 mapping、再写旧 owner history、再写旧 owner catalog event，之后才更新 card owner 和 entitlement owner。不能绕过或移除这些 guards。

## 5. 候选迁移文件隔离状态

候选 SQL 统一放在：
- `tools/database_migrations/candidate_migrations/APP-CARD-GROUP-MAPPING-001.sql`
- `tools/database_migrations/candidate_migrations/APP-GROUP-SYNC-002.sql`
- `tools/database_migrations/candidate_migrations/APP-CARD-OWNER-TRANSFER-001.sql`
- `tools/database_migrations/candidate_migrations/APP-GROUP-SYNC-001.sql`（旧 V1，仅历史）

候选 mapping 表/历史/幂等表 DDL 已从基础 SQLite fixture 中移除；Python tests 现在从独立候选 migration 安装这些表，确保 migration 文件本身被执行验证，而不是由 fixture 预先建表。

**重要：** `tools/database_migrations/runner.py` 是本地临时 SQLite verifier，不是 Cloudflare D1 migration runner。它只扫描 `tools/database_migrations/migrations/`，当前正式本地列表保持 `CORE-MIG-001`、`NTF-001)、`NTF-002`。所有候选 SQL 移出该目录，防止本地 runner 自动加载未批准业务 DDL。不得把 candidate_migrations 目录交给该 runner 作为生产迁移工具。

## 6. 推荐依赖顺序（设计，不是执行授权）

0. **只读 preflight**：获取最新 staging schema fingerprint、table_info、index_list、trigger_list；核实 app_cards/app_entitlements/app_users/user_sessions/app_groups/app_free_grants/admin_audit_events 的当前字段与候选 SQL 完全兼容。若任一基础表不符，停止。
1. **CARD mapping core**：候选 `APP-CARD-GROUP-MAPPING-001.sql`，创建 mapping/history/admin request tables、索引和所有 owner/mode/history/delete guards。
2. **A+B V2 lifecycle**：候选 `APP-GROUP-SYNC-002.sql`，创建管理员 catalog generation/events、设备进度、ACK 和相关 guards。V1 不应用。
3. **Owner-transfer idempotency**：候选 `APP-CARD-OWNER-TRANSFER-001.sql`，创建 owner-transfer request table/index。
4. **Worker route 接线**：仅在前述 schema postcondition 全部验证后，才评估部署包含 owner-transfer route 的 Worker；必须保持 schema-not-ready fail closed。
5. **Staging 验收**：真实 D1 schema/trigger、Cloudflare Worker runtime、审计记录、幂等重试、并发冲突与 APP groups read path 独立验收；Staging 通过不等于生产授权。
6. **生产**：必须另行审批、备份、回滚演练和明确部署授权。

## 7. 回滚与失败恢复原则

- 候选 migration 均为 additive create/index/trigger；不设计 DROP，不删除历史。
- 部署前先备份并保存当前 schema fingerprint；migration 后逐表、逐索引、逐 trigger 核对 postcondition。
- 任一迁移中断或 postcondition 不匹配：停止后续 migration，保留已创建对象，重新只读核对；不得盲目 DROP 或手工修表。
- 若 Worker 代码上线后需要回滚，优先关闭 owner-transfer route/功能开关或回滚 Worker 代码；保留 schema、mapping history、catalog events、ACK 和 audit，不做破坏性清理。
- 幂等记录和 append-only history 不得因回滚而删除；重复迁移必须先核对 checksum/schema，不能仅依赖 CREATE IF NOT EXISTS 掩盖字段差异。
- 当前没有真实 D1 迁移或部署授权；本节仅为未来实施方案。

## 8. 最新候选 CI 验证

Run `46246190133`（#256）SUCCESS，job `141293764604`：
- local-only migration runner safety：25 项 PASS，确认 active migrations 仅 CORE/NTF 三项；
- A+B V2 SQLite：8 项 PASS；
- Worker bulk catalog SQL SQLite：7 项 PASS；
- CARD mapping/admin SQLite：28 项 PASS；
- CARD owner-transfer SQLite：8 项 PASS；
- CARD SQL plan：12 项 PASS；
- CARD D1 adapter：21 项 PASS；
- CARD service/handler：28 项 PASS；
- owner-transfer SQL plan/adapter：10 项 PASS；
- Worker49 syntax：PASS；
- Worker integration：133/133 PASS。

合计 280 项自动化测试，0 失败。全部是 GitHub Runner 本地 SQLite/Node/fake-D1/Worker integration 测试，不代表真实 D1 或 Cloudflare Worker runtime 已验证。

PR #3 仅用于以候选分支为 base 触发 CI，已关闭、未合并。候选分支与 main 仍严重 diverged，不允许整体合并。

## 9. 下一步

1. 继续只读核对 candidate_migrations 的每条 DDL 与历史 schema snapshot 的字段差异；
2. 独立审查所有 trigger 顺序、D1 支持性、表保留策略与 migration id/checksum；
3. 将候选分支拆分为基础 CARD mapping、A+B V2 lifecycle、owner-transfer 三个可审查发布批次；
4. 只有当前真实 Staging schema read-only 证据和用户明确授权到位后，才进入实际 D1 migration 计划。
