# 星跃管理平台 V2.5｜Issue #4 上线前 Worker / D1 / 后台权限独立审计

日期：2026-12-01  
审计身份：辅助 AI（非主 AI、非项目负责人）  
仓库：`sxna-web/XYmonihtml`  
任务：Issue #4（只读审计阶段）  
状态：**BLOCKED_FOR_RELEASE｜静态代码审计完成第一轮｜未做真实 D1 / Worker runtime / 生产验证**

## 0. 结论摘要

本次审计不建议将当前 `main` 或现有候选分支直接作为 V2.5 上线版本。至少存在以下上线阻断：

1. 当前 `main` 的 `POST /api/super/migrate` 仍可执行 DDL，并允许 legacy `ADMIN_TOKEN` 进入；迁移逐条执行、非原子，多个错误被吞掉，最终只核对表名。
2. 当前 `main` 的 VIP 激活/注册流程存在状态读取失败、试用授予失败和并发续期边界问题。
3. 当前 `main` 的 schema-status 只验证 18 张表名，不能证明列、索引、外键、触发器或 Worker 所需字段齐全。
4. 历史 staging 快照中的 `node_sync_logs` 缺少 Worker 当前读写的三个字段；当前 live staging D1 是否已补齐未知。
5. A+B V2、CARD mapping、Owner Transfer 的完整候选实现位于与 main 分叉的候选分支；当前 main 没有这些 Worker 路由或候选 DDL。
6. 候选 A+B Worker 仍存在 schema readiness 缺口；Owner Transfer 参数量可超过 Cloudflare D1 每条 SQL 语句 100 个 bind 参数的限制。
7. 当前 main 没有集成 RC1 正式后台页面；main 上的 1.4.61 页面是模拟页面。RC1 API 页面在未合并且严重分叉的 Draft PR #2 中，且其 Worker 仍缺 A+B V2 / Owner Transfer。
8. APP A+B 最新接手记录仍标记 H1 未冻结、Room 业务快照应用/H2 ACK/H3 清理未完成；不能把 Worker 候选测试当成 APP↔Worker 端到端验收。

本轮没有修改 Worker、D1 migration、APP DEV-A2、Room、DeviceIdentity、Actions 或部署配置；没有连接任何真实 D1，没有读取或修改 Secrets，没有执行 SQL/PRAGMA/DDL/DML，没有部署。

## 1. 仓库、账号、分支和 Actions 核验

| 项目 | 实际结果 |
|---|---|
| GitHub 账号 | `sxna-web`（本次使用 sx 连接） |
| 仓库 | `sxna-web/XYmonihtml` |
| 仓库权限 | admin / maintain / pull / push / triage 均为 true |
| main HEAD | `d4b026575501e3de12bc2b56e235dda713875001` |
| 指定 SHA | 读取成功，正是 main HEAD |
| 辅助分支 | `ai-assist/worker-d1-launch-audit-20261201` |
| 辅助分支起点 | `d4b026575501e3de12bc2b56e235dda713875001` |
| main 保护状态 | GitHub branch API 返回 `protected:false` |
| 当前 in_progress Actions | 0 |
| 当前 main SHA 的 Worker Actions | 未找到以指定 SHA 为 head 的 Worker run |

分支比较结果（GitHub compare API）：

- `main d4b0265` → `feature/starjump-worker-dynamic-groups-ab 7c98184`：diverged，候选分支 ahead 980 / behind 1196。
- `main d4b0265` → `release/v2.5.0-rc1-converge 6cee416`：diverged，RC1 分支 ahead 518 / behind 1196。
- `feature/starjump-worker-dynamic-groups-ab 7c98184` 与 RC1 分支比较：RC1 分支落后候选分支 462 个提交。

因此不得整分支合并或直接把任一旧候选分支当成 main 的当前实现。需要主 AI 在当前 main 基线上按文件/提交做选择性整合。

现有 PR 状态：

- PR #2：Draft / Open，head 为 `release/v2.5.0-rc1-converge`，未合并。
- PR #5：Draft / Open，包含 2026-12-01 多 AI 并行协作规范，未合并；规范文件 SHA `069491defcd2d532839434a89bc6637bbb04064a`。
- Issue #4：Open。本辅助任务已在 Issue #4 留下范围与路径声明评论（comment id `7303820547`）。

## 2. 关键审计基线与证据文件

### main 当前实际文件

| 文件 | Blob SHA | 说明 |
|---|---|---|
| `AGENTS.md` | `4f1ad0a52c03ca0f35c668840c7b6c0cf6b86eb9` | 已读取 |
| `docs/星跃管理平台V2.5_功能基线与权限验收规范.md` | `dc8f6fcc0f3e2f8ac18ccdb638e34ace1fd1386e` | 已读取 |
| `docs/audits/StarJump_V2.5_工具可靠性项目连续性与总进度控制总方案_V1_2026-11-27.md` | `b990752ff3080c96eaf64fd5ffdd08f1fd824889` | 已读取 |
| `docs/星跃管理平台V2.5_开发进度与测试验收记录.md` | `6220375dddd351caffd711561d1a4858fe240b84` | 已读取 |
| `docs/handoffs/StarJump_V2.5_最新AI接手卡_2026-12-01.md` | `067b9f88678a736e45d17fa67db6dee15834c545` | 已读取 |
| `backend/worker/V2.5-DEV-B1-CORE-AUTH-49/Worker.js` | `a4689380215e95c1c9f605fc974cc553b3e7037f` | main 当前 Worker |
| `worker-auth-adapter.mjs` | `2f91941c68082a44d5e23e1e25b416ae2901e0f0` | main 当前权限适配器 |
| `worker-handler.integration.test.mjs` | `d0303a2ed5a9e84d938fb95b9d46711444050abd` | 13 个 test() |
| `worker-auth-adapter.test.mjs` | `86e226e1a14c00359f7e23ce08913830f1435814` | 12 个 test() |
| `docs/backend/StarJump_V2.5_starjump-staging_D1结构基准快照_2026-11-28.md` | `49f6aebccdf65c6222b3de14c4e69eb22e169b4f` | 历史 schema-only 快照 |
| `docs/backend/StarJump_V2.5_API接口契约与权限矩阵_V1_2026-11-27.md` | `9f6b81d7a73f6951e9e8288009ea666c4413370d` | 已读取 |
| `docs/backend/StarJump_APP动态分组A+B生命周期协议V2与Worker候选DDL_实施记录_2026-11-29.md` | `06475843b18ba65abbc36eff7a26de8cc16502ac` | 已读取 |
| `docs/backend/StarJump_CARD分组与owner-transfer_D1_schema-gap_依赖顺序_回滚方案_2026-11-29.md` | `8160374eb7ddec3dce01a01f85c26528e2bccdae` | 已读取 |

并行协作规范在 PR #5 的 head 分支读取，不在当前 main 文件树中：`docs/governance/AI并行协作与仓库保护规范_V1_2026-12-01.md`，SHA `069491defcd2d532839434a89bc6637bbb04064a`。该规范要求辅助 AI 独立分支、文件单一负责人、Draft PR 交付、不得整分支合并、真实测试与生产边界分开。

### 候选 Worker / D1 / RC1 文件

| 文件 | Blob SHA | 证据范围 |
|---|---|---|
| 候选 Worker `Worker.js` | `519fa256b610b00c589d1aa0333ded635f3af236` | feature 分支，不是 main |
| 候选 Worker Handler tests | `8eeb8fd575ca12dbac60504d66c460769ee79cf7` | 173 个 handler tests；以实际 branch 文件为准 |
| 候选 SQLite ACK compatibility tests | `59183b5442439374854dd0835b822146a2e9aa1e` | 6 个 test() |
| CARD group adapter | `847b442bcd4ee9596de5e65f3f6449dd47120127` | 候选分支 |
| Owner Transfer adapter | `66c28fbb07abf9f9c6867f09e1dfd1719860b870` | 候选分支 |
| Owner Transfer SQL plan | `c44bba356e4f4f41aed4ab167f590b583c33a511` | 候选分支 |
| A+B V2 migration 002 | `85f2d9afc26c058830ad0de5c9a815c8a78d3736` | 候选分支 candidate_migrations |
| A+B schema manifest v0.2.4 | `b8c477088e5494788b39cf5310da8a0d7918b2c6` | main 中的候选静态清单 |
| A+B runtime evidence v0.1.2 | `ddadc88fee6601427eb6753f4f0baaf0a920abe5` | status = DESIGN_ONLY_NOT_CAPTURED |
| A+B readiness gap matrix v0.1.2 | `77c0077d9523125658974d9699458d60739b62bd` | 静态缺口分析，未做 runtime verification |
| RC1 页面 `releases/v2.5.0-rc1/index.html` | `4ef810baa4b883ed9f8a300e788aff8bb9b67f41` | PR #2 分支 |
| RC1 Worker `Worker.js` | `a5710637ec03e9a40045de50d825b7f87f4dceb5` | PR #2 分支，缺 A+B V2/Owner Transfer |

## 3. 已确认发现

### F01｜main 的 DDL migration API 可由 legacy ADMIN_TOKEN 调用（P1 / 高）

证据：

- `Worker.js` main 第 5549–5553 行：`/api/super/schema-status` 与 `/api/super/migrate` 共用路由；判断只有 `!ctx || !ctx.isSuper`，没有拒绝 `ctx.legacy`。代码注释明确写着允许 `ADMIN_TOKEN` legacy 兜底。
- 第 4106–4155 行：POST 请求带 `confirm=yes` 后逐条执行 `MIGRATE_STATEMENTS`、ALTER TABLE、CREATE INDEX。

风险：

- 持有 legacy ADMIN_TOKEN 的调用者可触发 schema DDL。
- DDL 逐条执行，不在一个事务中；中途失败会留下部分变更。
- `node_sync_logs` 三个 ALTER、索引和部分列变更 catch 后忽略错误。
- 审计写入也使用 best-effort catch，不能保证迁移成功必有审计。
- 没有 staging 目标白名单、迁移 checksum、预检查、备份确认、postcondition 完整验证。

对照证据：候选 Worker 分支已有测试 `module Worker migration endpoint remains fail-closed for a direct super-admin session`，候选代码已将旧入口改为 fail-closed；但该实现没有进入当前 main。

建议：在新的、经过审批的迁移流程接管前，先禁用 main 的 POST migrate 路径；拒绝 legacy ADMIN_TOKEN。schema-status 保持纯只读，并验证完整 schema manifest。不得通过本次辅助任务直接执行迁移。

### F02｜VIP 状态读取失败时，卡密激活未 fail closed（P1 / 高）

证据：main Worker 第 3355–3385、3387–3430 行。

- `vipStatus()` 查询失败会返回 `{ unavailable: true, active: false }`。
- `userVipRoute()` 的 `/api/user/vip/activate` 读取 `cur` 后只判断 `cur.active`，没有检查 `cur.unavailable`。
- 当状态读取暂时失败但后续激活 batch 成功时，续期按 now 计算，而不是基于已有有效到期时间；可能消耗卡密并损失剩余权益。

注意：main 的 `worker-auth-adapter` 对 app-groups 等管理写入已有 VIP 查询 fail-closed，main 的 13 项 Worker Handler tests 也覆盖该授权路径；这不能替代对独立 VIP 激活 endpoint 的测试。

建议：激活路径遇到 unavailable 返回 503，不更新卡密、不插入 activation；增加该 endpoint 的查询失败、batch 回滚和并发测试。

### F03｜注册和超管创建普通管理员时，7 天 trial 授予失败被吞掉（P1 / 高）

证据：main Worker 第 407 行附近的注册流程、第 2116 行附近的超管创建用户流程，以及 `grantTrial()`。

- 用户和审计先写入 batch。
- 随后单独执行 `grantTrial(db, id).catch(() => {})`。
- 即使 trial 查询/写入失败，接口仍返回 `trial_days: 7`。

风险：账号注册成功但 VIP trial 实际不存在，接口对外宣称的权限状态不真实。

建议：用户创建、trial activation 和审计采用一致的原子/幂等流程；失败不得返回成功的 7 天体验承诺。增加故障注入测试。

### F04｜并发激活不同 VIP 卡存在续期丢失窗口（P2 / 中高）

证据：main Worker `userVipRoute()` 第 3400–3425 行附近。

- 每次激活先在 batch 外读取 `vipStatus()`。
- 随后按旧的 `cur.until` 计算新 `ends_at`。
- 两个不同卡密并发激活时，可能都读取同一个旧到期时间，并分别写入相同的延后时间，丢失一次延期。

建议：在同一原子数据库操作内基于最新有效 activation 计算续期，或用可靠的每用户串行化/CAS 方案；必须增加并发双卡测试。

### F05｜超级管理员 VIP 卡密列表直接返回明文 code（P2 / 中）

证据：main Worker `superVipRoute()` GET 列表查询包含 `id, code, days, status...`，第 3440 行附近。

边界：接口当前要求超级管理员身份；生成接口本来需要返回卡密供分发，因此“完全不显示明文”不一定符合运营需求。

风险：普通列表读取即可取得全部卡密原文，没有单独 reveal/export 动作和对应审计。

建议：列表默认脱敏；查看/复制/导出使用独立授权动作、审计记录和限量导出。保留管理员按需重新分发能力。

### F06｜main schema-status 只检查表名，不能证明 schema ready（P1 / 高）

证据：main Worker 第 4082–4102 行。

- `REQUIRED_TABLES` 只列 18 张表。
- GET schema-status 只查询 `sqlite_master type='table'`。
- 没有检查必需列、索引、外键、触发器或字段类型。
- 因此只要表名存在，接口就可能返回 `ready:true`，即使 Worker SQL 所需字段缺失。

建议：以版本化 schema manifest 为唯一来源，完整检查 table/column/index/FK/trigger 定义；检查失败返回 503，不自动写入或迁移。

### F07｜历史 staging 快照与 Worker 的 node_sync_logs 字段不一致（P1 / 当前状态未知）

证据：

- 历史 `starjump-staging` schema snapshot（2026-11-28）第 162 行的 `node_sync_logs` 定义没有 `trigger_kind`、`duration_ms`、`missing_nodes`。
- main Worker 第 1063、4996、5281–5287 行附近写入/读取这些列。
- main `migrateRoute` 尝试添加三列，但第 4138–4142 行 catch 所有异常，不报告失败。
- main schema-status 不验证这些列。

结论必须限定：**2026-11-28 历史快照未包含这些列；当前 live staging D1 是否已补齐未知。** 没有连接当前 staging D1，也没有执行 PRAGMA/SQL。

建议：经授权后仅对隔离 staging 做只读 schema capture，生成脱敏 manifest；确认后再规划独立迁移，禁止把历史快照当作当前实时证明。

### F08｜main、RC1 UI、A+B Worker 候选不是同一套可验收版本（P1 / 高）

证据：

- main Worker SHA `a468938...` 不包含 `readAppCatalogGenerations`、`/api/app/groups/ack`、CARD mapping 表或 Owner Transfer route。
- RC1 页面 `releases/v2.5.0-rc1/index.html` 在 Draft PR #2 分支；静态扫描得到 53 个不同 API path 字符串。
- main 的 `星跃模拟后台 1.4.61.html` 静态扫描为 0 个 fetch、0 个 `/api/` 路径，是模拟页面，不是 API 接入页面。
- RC1 Worker SHA `a571063...` 同样不含 A+B V2 ACK 或 Owner Transfer。
- A+B Worker 候选 SHA `519fa256...` 有相关路由，但位于与 main diverged 的 feature 分支。

建议：主 AI 在当前 main 基线上逐文件整合 Worker/API/HTML/DDL；不得直接 merge 整条分叉分支。完成 API 路由覆盖矩阵、权限矩阵和前后端同一 commit 的验收。

### F09｜候选 A+B read path 在完整 schema readiness 前先写 catalog state（P1 / 高）

证据：候选 Worker SHA `519fa256...` 第 5994–6000 行：

`readAppCatalogGenerations()` 先执行 batch INSERT `app_admin_catalog_state` 初始化，再读取 generation。GET V2 和 ACK 路径会调用该函数。

风险：若部分 catalog 表存在、其他依赖表/触发器缺失，初始化 batch 可能先成功，随后查询/业务读取失败，留下部分初始化状态。readiness 必须是纯只读且先于任何 catalog state 初始化。

建议：实现 route-scoped schema readiness；覆盖 A+B 四表、四索引、15 个当前候选触发器及其 SQL 语义。readiness 失败返回 503，不能写入。

### F10｜候选 CARD / Owner Transfer schema preflight 只检查表名（P1 / 高）

证据：

- 候选 Owner Transfer adapter `66c28f...` 的 requiredTables 查询只检查 sqlite_master 表名。
- 候选 Worker `APP_SCHEMA_DIAGNOSTIC_TABLES` 只列 CARD 相关表，不包含 A+B 四张 catalog/sync/ACK 表。
- 当前 schema diagnostic 没有为 A+B 触发器定义完整的 readiness gate。
- 仅表名存在不能证明列、索引、FK、trigger body 与 migration 版本一致。

建议：按 capability 分层检查 schema；所有检查必须在业务 batch/state initialization 前执行，且只读。

### F11｜Owner Transfer 单条 assert SQL 可能超过 D1 100 bind 参数限制（P1 / 高）

证据：

- 候选 `card-owner-transfer-sql-plan.mjs` SHA `c44bba...` 的 assertBinds：固定 10 个 + 每条 entitlement 8 个 + 每条 mapping 5 个。
- adapter 接受最多 1000 entitlements 和 100 mappings。
- 参数量公式：`10 + 8E + 5M`。
- 只要 E=12、M=0，就达到 106；最大允许输入会达到 8610。

Cloudflare D1 官方限制：每条 query 最多 100 个 bound parameters；batch 内每条 statement 仍分别受该限制约束。参考：https://developers.cloudflare.com/d1/platform/limits/ （页面于 2026-11-30 更新）。

建议：采用已审查的固定参数方案（例如固定 16 binds + JSON/集合校验，具体以安全 SQL 设计复核为准），或在保持同一原子事务的前提下重构。不能简单拆成多个 batch，否则会破坏 owner/card/entitlement/mapping/history/catalog/idempotency/audit 的原子性。

### F12｜候选 ACK 冲突错误映射在 Worker Handler 与 SQLite compatibility 中不一致（P2 / 中）

证据：

- 候选 Worker Handler 对已识别的 H2/H3 conflict marker 映射 409。
- 候选 `worker-handler.sqlite-compat.integration.test.mjs` SHA `59183b...` 第 224、300 行附近明确测试 trigger marker / different-hash conflict 被当前 generic handler 映射为 500。
- SQLite 测试同时验证 ACK 旧值未被覆盖、batch 先前写入回滚，因此数据保护有证据；问题在 API 错误语义不一致。

建议：统一真实 D1 trigger error marker 与 Worker catch mapping；同 hash replay 应幂等成功，不同 hash 冲突应稳定 409；增加真实 D1-shape 与 Worker handler 组合测试。

### F13｜A+B schema manifest 与当前候选 DDL 不一致（P2 / 中高）

证据：

- main 中 manifest v0.2.4 SHA `b8c477...` 声明 12 个 trigger，并把两个 H2/H3 hash conflict triggers 标记为 planned/not present。
- feature 候选 migration 002 SHA `85f2d9...` 实际包含 4 tables、4 indexes、15 triggers，其中包含 H2/H3 conflict guard triggers。
- manifest source_commit 为 `69e6d878...`，与当前候选 Worker branch HEAD `7c98184...`、Worker blob `519fa256...` 不同。
- main 的 candidate_migrations 目录包含 manifest，但不包含当前 feature 分支中的 SQL migration 文件。

建议：从同一 candidate commit 的 SQL 重新生成 manifest，记录精确 Worker/DDL blob SHA；保留旧 manifest，不覆盖历史版本。

### F14｜A+B APP 端到端链路尚未达到验收状态（P1 / 高，APP 文件未修改）

证据：最新 main handoff（`067b9f...`）第 771–795、817–882、923–972 行：

- H1 canonicalization 仍为 CANDIDATE / NOT FROZEN，虽有 fixture-level verified 向量，但 APP API/Planner 与 Worker.js 尚未真正调用 H1 canonicalizer。
- 尚无完整 Groups snapshot → Planner → Room 原子应用 → H2 receipt/outbox → ACK 业务调用链。
- Room 业务 apply、H2 ACK、H3 cleanup 仍未完成。
- 这属于 APP DEV-A2 主 AI 负责范围，本辅助任务只读核对，没有修改 APP/Room/DeviceIdentity/Actions。

建议：主 AI 按最新 handoff 继续完成 APP 端业务接线与真实构建/Room instrumentation；在此之前不得标记 A+B E2E ready。

### F15｜main 分支未启用 GitHub branch protection（P2 / 治理风险）

证据：GitHub branches API 对 `main` 返回 `protected:false`。PR #5 协作规范也记录 Rulesets API 为空/branch protection 读取受限。

建议：仓库管理员配置 main PR-only、至少一次审查、必需 CI、禁止 force push/删除；完成后从 GitHub 重新读取确认，不得只凭设置截图声称生效。

## 4. 已存在的正向安全控制

以下是已在源码/测试中看到的正向控制，不代表整个平台已验收：

- main `resolveSession` 派生 actor/effective identity；管理 API 不应信任 request body 提供的身份。
- `worker-auth-adapter` 对 app-groups 等敏感写操作使用 server-resolved context、VIP 分类和资源 owner 条件；VIP 查询失败时 fail closed。
- user API 需要有效 session，拒绝 legacy ADMIN_TOKEN；辅助会话按 read/operate/manage scope 限制。
- 大多数 super API 要求 super_admin session，拒绝 legacy token 和 acting-as 会话；VIP 卡密接口要求本人 super session。
- 候选 CARD group mapping 采用 D1 batch、幂等请求、历史记录、catalog event 与审计同批提交。
- 候选 Owner Transfer 路由要求本人 super session、拒绝 legacy/acting-as，并对 card/entitlement/mapping 状态做 CAS；但仍受 F10/F11 readiness/bind 限制。

**例外：** main 的 `/api/super/migrate` 是上述 legacy token 限制的例外，见 F01。

## 5. Actions / 测试证据与边界

| 测试来源 | 分支/Commit | 结果 | 能证明什么 | 不能证明什么 |
|---|---|---|---|---|
| main Worker Handler test 文件 | main / d0303a2 | 13 个 test() | 当前 main 测试源码覆盖范围 | 本次没有在 d4 上运行 |
| main Auth Adapter test 文件 | main / 86e226e | 12 个 test() | 当前 main 授权适配器测试源码覆盖范围 | 不等于真实 D1 |
| Worker Auth49 Run #76 | feature / 7c98184 | SUCCESS | Worker Handler 173/173、Auth Adapter 15/15、SQLite ACK compatibility 6/6、syntax PASS（GitHub Runner） | 不等于 main、Cloudflare D1 或生产 Worker |
| Dynamic Groups Lifecycle Run #328 | feature / 7c98184 | SUCCESS | 候选 migration/SQLite/Node 生命周期与 CARD 测试组通过 | 不等于真实 D1 migration 或 APP 真机 |
| DEV-A2 Run #192 | APP DEV-A2 branch / 3ed3e66 | FAILURE | 当前最近记录为失败；辅助任务没有重跑/取消/修改 | 不作为 Worker 审计测试结果 |

本轮 Actions 检查没有发现 in_progress run。指定 main SHA `d4b0265...` 没有找到对应 Worker workflow run。候选分支 Run #76/#328 的测试证据不能替代 main 测试，也不能替代真实 D1 / workerd / staging / production 验收。

## 6. 修复优先级建议

1. **P1-立即处理：** 禁用 main 的 `POST /api/super/migrate`，移除 legacy ADMIN_TOKEN 迁移入口；schema-status 保持只读。
2. **P1：** VIP 激活 unavailable fail closed；trial 授予与注册原子化；并发续期改为数据库内最新值计算。
3. **P1：** 建立完整 schema readiness；先核对 staging 当前只读 schema；修正 node_sync_logs 字段与 manifest 证据。
4. **P1：** A+B 四表/索引/触发器 readiness 必须在 GET/ACK/Owner Transfer 的任何 state initialization 或业务 batch 前运行。
5. **P1：** Owner Transfer bind 参数方案重构并增加最大 entitlement/mapping 测试，保留同一 D1 batch 原子性。
6. **P1：** 主 AI 在当前 main 基线上选择性整合 Worker、migration、RC1 UI 与 APP A+B；禁止整分支合并旧候选线。
7. **P2：** 卡密明文列表改为默认脱敏 + 单独审计 reveal/export；ACK conflict 统一 409；schema manifest 重新生成。
8. **P2：** main 启用 branch protection；增加 main SHA 对应的 Worker/SQLite/静态检查 CI。

## 7. 本批执行决定

- 只读审计完成第一轮；本批不修改业务代码。
- 暂不修复 Worker.js 或 DDL：这些是高价值共享文件，尚未取得主 AI 对文件写入负责人/无冲突的确认；同时缺少当前 staging schema 证据和 main 基线上的可运行回归结果。
- 不把 SQLite/Mock/Node 测试说成真实 D1。
- 不连接或修改生产 D1，不读取/修改 Secrets，不部署，不合并。
- 所有修复建议由主 AI 复核后，再指定文件负责人和独立测试范围。

## 8. 交接给主 AI

请主 AI 复核本报告的 F01–F15，尤其优先确认：

1. 是否立即禁用 main 的 `/api/super/migrate`；
2. 是否指定辅助 AI 负责 main Worker 的后续最小修复文件，避免与主 AI 当前分支冲突；
3. 是否授权仅对隔离 staging 采集新的只读 D1 schema evidence；
4. 是否以当前 main SHA 为基线，选择性移植 A+B / CARD 候选实现，而非整分支合并。

本报告只代表辅助 AI 的独立审计意见，不代表主 AI 最终决策、项目验收或上线批准。
