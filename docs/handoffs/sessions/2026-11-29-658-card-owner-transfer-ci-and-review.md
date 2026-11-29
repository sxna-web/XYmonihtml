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
