# 星跃管理平台 V2.5｜第658批：CARD owner-transfer 候选 CI 验证与修复记录

- 日期：2026-11-29
- 项目仓库：`sxna-web/XYmonihtml`
- 工作分支：`feature/starjump-worker-dynamic-groups-ab`
- 本批目标：继续第657批 CARD owner-transfer 候选实现；核验真实 GitHub Actions，修复失败并记录测试边界。
- 状态：**候选代码 CI 通过；未合并 main；未部署；真实 D1 未验证。**

## 1. 开始前读取与基线检查

本批重新读取：
- `AGENTS.md`
- `docs/handoffs/StarJump_V2.5_最新AI接手卡_2026-11-29.md`
- `docs/星跃管理平台V2.5_开发进度与测试验收记录.md`
- `docs/audits/StarJump_V2.5_工具可靠性项目连续性与总进度控制总方案_V1_2026-11-27.md`
- `docs/星跃管理平台V2.5_功能基线与权限验收规范.md`
- 候选分支 CARD owner-transfer spec、CARD group adapter plan、SQL plan、D1 adapter、tests、migration、workflow、Worker49 和 integration tests。

候选分支与 main 的比较结果：`feature/starjump-worker-dynamic-groups-ab` 相对 main 显示 ahead 801 / behind 312，状态 diverged。为避免将大量无关/先前动态分组工作带入 main，本批没有创建指向 main 的 PR，没有合并或重置分支。既有备份分支 `backup/starjump-worker-dynamic-groups-ab-before-owner-transfer-2026-11-29` 仍指向 owner-transfer 实施前基线 `8d968cdf4ca992ca27c0ebbacba5bd900a9e5c4f`。

## 2. 本批候选代码与测试改动

候选分支上新增/修复：
- `tools/database_migrations/tests/test_app_card_owner_transfer_candidate.py`
  - 改为通过 Node 调用实际 `card-owner-transfer-sql-plan.mjs` 生成 SQL/binds，再由 Python sqlite3 在隔离 SQLite fixture 中执行真实候选 SQL plan。
  - 覆盖成功转移、entitlement身份/设备/期限保留、FREE grant旧owner保留、共享 group 的其他卡 mapping 不受影响、history旧owner归属、catalog generation、audit失败整批回滚、migration幂等/actor-scoped key、过期/并发快照拒绝。
  - 修正测试幂等键长度，使用符合 API 规则的 8–128 字符键。
- `backend/worker/V2.5-DEV-B1-CORE-AUTH-49/Worker.js`
  - 修复 owner-transfer handler 和 dispatch 两处 route regex 过度转义问题，改为合法的单反斜杠路径分隔符。
  - CORS allow-headers 包含 `Idempotency-Key`。
- `.github/workflows/starjump-dynamic-groups-lifecycle-v2.yml`
  - 增加以候选分支为 base 的 `pull_request` 验证触发器；原 push/workflow_dispatch 保留。
- `backend/worker/V2.5-DEV-B1-APP-PROTOCOL-66/card-owner-transfer-sql-plan.mjs`、`card-owner-transfer-d1-adapter.mjs`、候选 migration、Node tests、Worker integration tests 保持候选状态。

本批关键候选代码提交：
- Python 实际 SQL plan SQLite harness：`e996cee79d9a76c0759fcf621afda1bbdb937b0d`
- stale mapping fixture 修正：`3118b93699ae79c82d782ce645e0249b23a7a652`
- 实际 SQL plan final read-back 断言：`aafbcde111c74793023d83025946860470915529`
- Workflow pull_request trigger：`3f98568c62dd5580c48cfa1895ae7ab62bf9e0fa`
- Worker route regex 修复：`c28f7d3d4f245eb867137c5b37756331dbb099b0`

## 3. CI 触发方式与结果

为了在不向 main 提 PR 的前提下验证候选分支，创建了临时 draft PR：
- PR #3：`[DRAFT CI] 验证 CARD owner-transfer 候选事务`
- Base：`feature/starjump-worker-dynamic-groups-ab`
- Head：`ci/verify-card-owner-transfer-2026-11-29`
- PR merge test commit：`e1beac622c2c63850519b0d101de123ce68fbe1b`，父提交为候选 base `c28f7d3d4f245eb867137c5b37756331dbb099b0` 和临时验证 head `a077dcc2a5434b8720a7d6badbf31b55fd933504)。
- PR #3 在 CI 完成后关闭，`merged=false`；没有合并到 main。临时验证分支仅含 CI 标记文档。

失败与修复轨迹：
1. Run `46244374753`（run #213）失败：Python SQL plan harness 使用 7 字符幂等键，低于 API 8 字符下限；修复为 `key-657-01`。
2. Run `46244479375`（run #215）失败：Worker49 两处 owner-transfer route regex 过度转义，Worker module import 报 `SyntaxError: Invalid regular expression flags`；修复两处 regex。
3. Run `46244565003`（run #217）**SUCCESS**；job `141288662969` 全部步骤成功。

Run #217 实际测试结果：
- Python SQLite：schema invariants 8 项 PASS；bulk catalog SQL 7 项 PASS；CARD mapping/audit history 28 项 PASS；owner-transfer 实际 SQL plan 7 项 PASS。
- Node：CARD SQL plan 12 项 PASS；CARD adapter 21 项 PASS；CARD service/handler 28 项 PASS；owner-transfer SQL plan/adapter 9 项 PASS。
- Worker49：`node --check` syntax PASS；Worker handler integration 133/133 PASS。
- 合计 253 项自动化测试，0 失败；另有 Worker syntax 检查 PASS。
- 证据来源：GitHub Actions Run `46244565003` / job `141288662969`，job logs 已读取核对。

**验证边界：**这是 GitHub Runner 上的隔离 SQLite、Node fake-D1/adapter 和 Worker integration 测试。不是 Cloudflare Worker production runtime、真实 D1、Staging、APP Room instrumentation、真机或生产验证。没有执行真实 D1 DDL/DML。

## 4. 当前候选代码与业务合同

沿用第657批用户确认规则：
1. 超管允许转移 normal/used 卡密，包括已激活/已使用卡密；拒绝不存在、owner 不匹配、手动禁用、过期和不允许状态。
2. 所有关联 entitlement 仅更新 admin_user_id 到新 owner；保留原 ID、device、start、expiry、purge、status 及其他字段。
3. card owner 与 entitlement owner 在同一 D1 batch 更新。
4. 仅撤销目标 card 的旧 owner active CARD mappings；追加 append-only history 和旧 owner catalog generation/events；不触碰同组其他卡 mapping。
5. 新 owner 不自动继承旧 CARD groups，需在自己 scope 重新分配。
6. FREE grant 原样保留旧 owner，不迁移、不删除、不自动创建新 owner grant。
7. 历史 activation events 和既有历史 owner 不回写；新 audit 记录 actor、old/new owner、card、数量和 request ID，不写卡密原文/token/密钥。
8. 仅本人有效 super_admin session；拒绝 legacy ADMIN_TOKEN、acting-as；target account 必须 active；幂等 key actor-scoped。

## 5. 当前状态矩阵

| 层级 | 状态 |
|---|---|
| 业务规则 | 用户已确认 |
| 候选 Worker route / SQL plan / D1 adapter | 已编码，候选分支 |
| SQLite 实际 SQL plan transaction tests | GitHub Actions PASS |
| Node SQL plan / adapter tests | GitHub Actions PASS |
| Worker49 syntax / handler integration | GitHub Actions PASS |
| 真实 D1 schema / trigger compatibility | 未验证 |
| Cloudflare Worker runtime | 未验证 |
| 候选 migration 执行 | 未执行 |
| APP 管理后台 UI | 未接入 |
| APP Room / 真机 / ACK | 未验证 |
| Staging / production | 未执行 |
| PR merge to main | 未执行 |

## 6. 风险与下一步

- 候选分支相对 main ahead 801 / behind 312，仍不可整体合并；必须先做分支差异分层审查，明确动态分组 A+B 依赖、CARD mapping依赖与 owner-transfer 依赖，不能把整个分支直接 PR main。
- 虽然 253 项候选 CI 通过，真实 D1 的现存 schema、触发器、D1 batch changes() 语义、审计表真实字段和部署绑定仍未核验。
- 下一步建议先做 owner-transfer 代码独立复核：核对实际生产 schema manifest、触发器来源、D1 batch statement result 顺序、审计表字段、session有效性和幂等记录保留策略；只读核对，不执行 D1 写操作。
- 随后建立基于 main 的可审查集成计划；只有依赖模块已纳入受控发布批次，才考虑创建 main PR。
- 回滚参考分支：`backup/starjump-worker-dynamic-groups-ab-before-owner-transfer-2026-11-29`，固定基线 `8d968cdf4ca992ca27c0ebbacba5bd900a9e5c4f`。不得强推 main 或用备份覆盖当前分支。
- 未经用户另行明确授权，不执行真实 D1 DDL/DML、Secrets/bindings、Worker部署、Staging/生产、PR merge 或 APK操作。

## 7. 本批收尾

本批会话记录写入 main 后需重新读取核对 SHA；同步更新开发进度、最新 AI 接手卡和 AGENTS。临时 PR #3 已关闭且未合并。


## 8. 第658批补充：原子 session 有效性复核与第二轮 CI

### 8.1 发现与修复

静态复核发现 owner-transfer 外层 resolveSession 虽然校验了本人超管身份，但从鉴权查询到 D1 batch 执行之间仍存在 session 被撤销/账号被停用的 TOCTOU 窗口。为满足“仅本人有效 super_admin session”，候选代码增加事务内复核：
- Worker route 要求 `ctx.session.id` 有效，并把 sessionId 传给 adapter。
- adapter requiredTables 增加 `user_sessions`。
- SQL plan 第一条 CAS 断言同时校验 session id、user_id=actor、acting_as_user_id IS NULL、revoked_at IS NULL、session 未过期，以及 actor role=super_admin、status=active。
- session guard 与 card/target/entitlement/mapping 快照断言在同一 D1 batch 首条 SQL 中；失败则整个 batch 不写入。
- fixture 加入 user_sessions 和 app_users.role；Python SQLite测试覆盖 revoked、acting-as、expired session、actor降级普通用户、actor账号停用；Node测试要求sessionId且断言SQL guard。

相关候选提交：
- SQL plan session CAS：`ec10029cb81d62a2f6a3d069b0dc2edbe4dfa0d8`
- adapter session identity：`e747d56597a50d81c9f8a6bae225d51b00ae582c`
- Worker route session binding：`1b80c316fd65e3483c969fb6ec8977e22b0169b4`
- fixture session schema：`7ba3df91bccd82beb3ef2fd76ba472c3d190c4b1`
- Python session/actor tests：`3579db217fc9072ef7756e1e39e37a2274aff65d)、`714dba0923bbc72d91f8ab68ffd22042ab671680)、最终测试提交 `b1d33e6438e58fb3ddf130814e4cf1866f729e7b`
- Node session contract tests：`c559c7ecfb25b83bf33184489f2641acca457d15)、`c2fee88858f371224edd8b55612104c0d5e79506)、`7e1007702a2e7b4e30952b0a7c7b0a80fd6f85ef`
- candidate spec/adapter plan session notes：`12b49b997c506e3bf06482017a4ef0c6a471ef1c)、`b39d54e5fc93c7bec74b8421cc89d51e64116133`

### 8.2 最新 CI 验收

- Run `46245083358`（#231）SUCCESS：session guard 第一轮候选测试通过。
- 随后增加 actor role/status negative cases，再运行 Run `46245168557`（#234）**SUCCESS**，job `141290589257`。
- 最终 Run #234 测试：Python SQLite 8 + 7 + 28 + 8；Node 12 + 21 + 28 + 10；Worker integration 133/133；Worker syntax PASS。合计 255 项自动化测试，0 失败。
- PR #3 再次用于触发验证，base 是候选分支；CI 完成后已关闭，`merged=false`，未合并 main。
- 最终测试候选 base commit：`b1d33e6438e58fb3ddf130814e4cf1866f729e7b)；临时 CI head commit：`e521ca79baf5d66ff0aae26615c728a7e5851415)。

### 8.3 历史 Staging schema 快照只读核对

读取候选分支上的 `docs/backend/StarJump_V2.5_starjump-staging_D1结构基准快照_2026-11-28.md`（blob SHA `49f6aebccdf65c6222b3de14c4e69eb22e169b4f`）。文件标注为用户在 2026-11-28 提供的 `starjump-staging` sqlite_master 只读快照，不是生产证明，也不代表当前实时结构。

快照可见基础表/字段：
- `app_cards)：包含 id/code/admin_user_id/days/status/inactive_reason/inactive_at/restored_at/manual_disabled/expires_at/activated_at/used_at/created_at。
- `app_entitlements)：包含 id/admin_user_id/device_id/card_id/starts_at/expires_at/purge_at/status/created_at。
- `app_users)：包含 role/status。
- `user_sessions)：包含 id/user_id/acting_as_user_id/scope_id/token_hash/expires_at/revoked_at/last_seen_at/user_agent。
- `admin_audit_events)：包含 actor/effective/action/target/request/before/after/result/reason/detail/created_at。
- `app_groups)、`app_free_grants) 也存在。

**关键缺口：**该历史 Staging 快照中没有 `app_card_group_mappings`、`app_card_group_mapping_history`、`app_admin_catalog_state`、`app_admin_catalog_events)、`app_card_owner_transfer_requests`。因此当前候选 adapter 在这份快照所代表的 schema 上会按设计 fail closed（schema not ready）；必须先经过独立审批和迁移流程，不能直接部署 owner-transfer route 或执行候选 migration。该快照日期较旧且属于 Staging，不能推断当前实时/生产 schema。

### 8.4 最新分支差异与状态

- 候选分支最新已知代码提交：`b1d33e6438e58fb3ddf130814e4cf1866f729e7b`。
- 与 main 比较已进一步 diverged：ahead 821 / behind 316，128 个文件差异；不得整体合并。
- 最新 Run #234 已通过，但仍仅为 GitHub Runner SQLite/Node/Worker integration。真实 D1、Cloudflare Worker runtime、APP Room/真机、Staging/生产仍未验证。
- 临时 PR #3 已关闭、未合并；未执行 D1 DDL/DML、Secrets/bindings、部署或 main merge。
- 下一步：基于历史 staging snapshot 与当前候选代码形成逐表 schema gap/依赖矩阵；先确认候选迁移与 A+B DDL的依赖顺序和 rollback plan，仍只读设计，不执行 D1 写操作。


### 8.5 最终 read-back 校验

- main 中 AGENTS、最新 AI 接手卡、开发进度和本会话记录均已读回，确认 Run #234、session guard 和 schema gap 已写入。
- 因随后新增 4 个 main 文档记录提交，最新 compare 结果更新为：候选分支 ahead 821 / behind 320，128 个文件差异，仍为 diverged；候选代码 head 仍为 `b1d33e6438e58fb3ddf130814e4cf1866f729e7b`。
- PR #3 最终状态 closed、merged=false；Run `46245168557` 最终 completed/success。
- 本节为最新 read-back 数字，覆盖本文件第8.4节中当时的 behind 316。


### 8.6 Staging schema evidence 已归档到 main

为遵守项目资料统一存放 main 的规则，将候选分支中已有的 2026-11-28 静态证据文件原样复制到 main（仅文档，不改写内容）：
- `docs/backend/StarJump_V2.5_starjump-staging_D1结构基准快照_2026-11-28.md`，main commit `1ba95294edd9fc024947ec4e2cbe1ff86bb69cfb`。
- `docs/release/V2.5.0_RC1_Worker数据库表字段静态清单_2026-11-28.md`，main commit `dbbbc1f2fe605cce50b76cb310bf4d54bc12d449`。
- `docs/release/V2.5.0_RC1_Worker数据库表字段静态清单_2026-11-28.json`，main commit `93fdbb62b8b9b2d4292d29ddb2ade145d5cfcd88`。

快照只代表 2026-11-28 的 starjump-staging schema-only 证据；不是实时或生产证明。后续 D1 任务必须先读取，不得重复要求用户提供同一份快照。


## 9. 第658批补充：候选迁移目录隔离与完整 schema gap

### 9.1 迁移 runner 风险与修复

复核 tools/database_migrations/runner.py 后确认：它是本地临时 SQLite verifier，会扫描 tools/database_migrations/migrations/*.sql，并要求 CORE-MIG-001 先于其他迁移；test_runner.py 固定要求 active list 只有 CORE-MIG-001、NTF-001、NTF-002。

此前 APP 候选 SQL 放在 active migrations 目录，会污染本地 runner。CI Run 46245995453（#252）首次加入 runner safety test 时失败，定位到遗留 V1 APP-GROUP-SYNC-001.sql 排在 CORE 前；并非真实 D1 故障。现已将所有 APP 候选迁移移出 active 目录：
- candidate_migrations/APP-CARD-GROUP-MAPPING-001.sql
- candidate_migrations/APP-GROUP-SYNC-001.sql（旧 V1，仅历史）
- candidate_migrations/APP-GROUP-SYNC-002.sql（当前 A+B V2）
- candidate_migrations/APP-CARD-OWNER-TRANSFER-001.sql

旧 active 路径下的 APP-GROUP-SYNC-001/002、CARD mapping、owner-transfer 文件均已删除；相关 SQLite tests 已改为显式读取 candidate_migrations。workflow 增加 runner safety tests。现在 runner active migrations 清单回到 CORE/NTF 三项，不会自动加载候选业务 DDL。

### 9.2 失败轨迹

- Run 46245995453（#252）失败：runner safety test通过，但 A+B V2 tests 仍读取旧 migrations/APP-GROUP-SYNC-002.sql 路径，FileNotFoundError。
- 修正 test_app_group_sync_lifecycle_v2.py 和 test_app_group_sync_worker_bulk_events.py 路径为 candidate_migrations 后，Run 46246190133（#256）SUCCESS。

### 9.3 最终 Run #256 测试结果

job 141293764604：
- local-only migration runner safety：25 PASS；
- A+B V2 SQLite：8 PASS；
- Worker bulk catalog SQLite：7 PASS；
- CARD mapping/admin SQLite：28 PASS；
- CARD owner-transfer SQLite：8 PASS；
- CARD SQL plan：12 PASS；
- CARD D1 adapter：21 PASS；
- CARD service/handler：28 PASS；
- owner-transfer SQL plan/adapter：10 PASS；
- Worker49 syntax PASS；
- Worker integration：133/133 PASS。

合计 280 项自动化测试，0失败。均为 GitHub Runner 本地 SQLite/Node/fake-D1/Worker integration，不是 Cloudflare D1/Worker runtime/生产验证。PR #3 已关闭、merged=false。

### 9.4 新增 schema gap 方案文档

已在 main 创建：
docs/backend/StarJump_CARD分组与owner-transfer_D1_schema-gap_依赖顺序_回滚方案_2026-11-29.md
main commit 07ebff408d40856348ea28ca078f5d1684dad2e1。

该文档记录历史 staging snapshot 中的基础表、缺失 CARD mapping/history/admin request/catalog/device ACK/owner-transfer tables、候选 migration 来源、推荐依赖顺序、rollback 原则和验收边界。关键结论：2026-11-28 snapshot 不包含任何候选 mapping/catalog/owner-transfer 表；候选 route 在该 schema 上应 fail closed。候选 DDL 仍未执行真实 D1。

### 9.5 最新候选分支文件与发布边界

- 候选 mapping migration 已从 fixture 分离，Python tests 执行独立 SQL migration；候选 V1、V2、owner-transfer migrations 均位于 candidate_migrations。
- 不得把 candidate_migrations 目录接入 runner.py；该 runner 仅用于本地临时 SQLite。
- PR #3 最终关闭、未合并；未执行真实 D1 DDL/DML、Worker部署、Secrets/bindings、Staging/生产或 main merge。
