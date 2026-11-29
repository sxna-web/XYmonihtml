# 第701批｜ACK本地SQLite Worker Handler兼容测试入口与D1运行时边界审计

- 日期：2026-11-30
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-701
- 性质：候选分支新增离线SQLite-backed Worker.fetch兼容测试入口；不是Cloudflare D1、Miniflare或workerd测试
- main起始HEAD：`22debb0c57d3fb954a3d2015790515478e4b5055`
- Worker候选分支：`feature/starjump-worker-dynamic-groups-ab`
- Worker候选HEAD：`72e4efbf5fa7f37480f95973aef6980ce2f5127f`
- Worker.js blob：`5d766c2d9c4901aa894839a6645096f1bd6de9b8`（未修改）
- 新增测试blob：`7619406ed158a4ad066b68d62250983d5d2e6435`
- Workflow blob：`6343a0ad0d0d9d1d8fb29e4106de3497b309fd5e`
- APP候选HEAD：`bcb4a9b42ea59c59e734a20dfb48cca29ec58c89`

## 1. 本批结论

1. Worker49仓库目前没有可核实的Wrangler配置、Miniflare/workerd运行配置或专用隔离D1 binding/database ID；Worker49现有CI仅运行Node mock/语法测试。
2. 仓库Batch 77的`D1-HARNESS-ADMISSION-CONTRACT.md`明确要求D1 harness默认拒绝、不得从Secrets/配置/通用凭据库隐式发现凭据，真实D1写入必须有精确的隔离环境身份与独立读/写/清理授权。生产和`starjump-staging`不能被推定为隔离测试库。
3. 为在不连接Cloudflare、不使用凭据、不访问网络的前提下推进，Worker候选分支新增一个Node 22内置`node:sqlite`的离线SQLite-backed Worker.fetch测试入口。它读取完整候选`APP-GROUP-SYNC-002.sql`并执行真实Worker.js的`fetch()`路由；本地适配器只实现本测试需要的D1 statement API形状和事务接口。
4. 测试夹具在内存SQLite中注入H3 hash guard trigger；该trigger仅存在于测试内存数据库，**没有写入候选migration**。
5. 当前Worker对`ACK_RESULT_HASH_CONFLICT`不做409专属映射；handler会继续抛出，外层fetch返回通用500并隐藏SQL marker。异hash409仍未实施。由于APP DEV-A2的H3跨重启hash稳定性证据仍不足，不应在本批启用409。
6. 新测试代码和workflow已提交Worker候选分支；GitHub connector当前未返回该HEAD的CI status/check run，故**没有可验证的本批CI通过证据**。不得把测试文件已提交写成测试已通过。
7. 该SQLite适配器明确不是Cloudflare D1、Miniflare或workerd；其事务回滚由测试适配器显式`BEGIN IMMEDIATE/COMMIT/ROLLBACK`模拟，不证明Cloudflare D1真实batch行为或并发调度。

## 2. 本批实际变更

仅在Worker候选分支：
- 新增`backend/worker/V2.5-DEV-B1-CORE-AUTH-49/worker-handler.sqlite-compat.integration.test.mjs`。
- 更新`.github/workflows/worker-auth49-tests.yml`，增加Node 22 `--experimental-sqlite`本地测试步骤。
- Worker.js、APP源码、候选DDL、API、Secrets/bindings、部署配置均未修改。

测试入口设计：
- 每个测试使用独立`:memory:` SQLite数据库。
- 先创建ACK handler需要的最小辅助表，再执行完整候选`APP-GROUP-SYNC-002.sql`。
- 通过D1形状适配器调用实际`worker.fetch()`的POST `/api/app/groups/ack`路由。
- 不读取Wrangler配置、GitHub Secrets、环境变量凭据；不访问Cloudflare或任何网络服务。
- 测试内存中单独创建`trg_test_ack_result_hash_guard`；不得把它误认为候选migration或已批准数据库变更。

计划断言覆盖5组：
1. 首次ACK与同hash重放幂等，最终一条记录。
2. 异hash触发器marker不泄露；当前实现返回通用500，首次hash保留。
3. 后续H3冲突发生时，同批先前H3写入和另一管理员H2进度均回滚。
4. 两个并发同hash请求返回两个成功响应、数据库只有一条ACK。
5. 两个并发异hash请求只有一个成功，另一个当前返回通用500，首次写入hash保留。

**以上为测试源码中的断言目标；本批尚未取得CI执行日志，不能标注为运行通过。**

## 3. 关键兼容性发现

### 3.1 错误映射

- 当前`appGroupsAckForDevice()` catch仅映射assert/tombstone/generation错误为`ACK_STATE_CHANGED`。
- `ACK_RESULT_HASH_CONFLICT`不匹配现有catch条件，因此继续抛出。
- Worker外层catch将未识别异常转换为通用500；不向客户端暴露trigger marker、SQL或hash。
- 409映射仍属未实施候选。只有APP H3 result_hash持久化、canonicalization版本及进程重启后同event重试复用同hash得到双端证据，并且用户批准协议后，才能另批实施。

### 3.2 原子性与并发

- 测试适配器按顺序执行batch语句并在异常时整体ROLLBACK。
- 本地SQLite同步事务使并发请求在同一连接上串行执行；可验证SQL trigger/唯一键和Worker handler交互。
- 不能据此声称Cloudflare D1的trigger错误包装、实际batch回滚、并发队列、过载行为或workerd兼容性已经通过。

## 4. D1运行时门禁与未解决事项

- Batch 77 admission contract：`backend/worker/V2.5-DEV-B1-APP-IDENTITY-77/D1-HARNESS-ADMISSION-CONTRACT.md`。
- 当前未发现专用隔离D1 binding/database ID；无Wrangler配置；无可读Miniflare/workerd测试入口。
- 本批没有创建Cloudflare D1 runner、配置binding、读取或使用凭据、连接D1、执行D1 SQL、创建真实表或migration。
- 如后续确需Cloudflare D1本地/远端运行时测试，必须先区分：
  1. 本机/CI完全离线的Miniflare/workerd临时数据库（不得接Cloudflare账户）；
  2. 远端disposable D1（必须完整满足Batch 77身份验证与单独授权门禁）。
- 生产与Staging都不是默认测试目标；不得从成功连接或数据库友好名称推断隔离身份。

## 5. CI与验证状态

- 新测试文件已提交，workflow已增加执行步骤。
- 对候选HEAD `72e4efbf5fa7f37480f95973aef6980ce2f5127f`查询combined status未返回任何status；PR workflow查询也未返回run（该查询接口只返回PR触发run）。
- 因此：本批无可验证的CI run ID/job ID/log；测试执行状态为`PENDING_EVIDENCE`。
- 不得写“5/5通过”“D1通过”或“真实并发通过”。

## 6. 未修改/未执行

- 未修改Worker.js、APP源码、候选migration、API、hash vectors、Secrets/bindings。
- 未执行真实D1 DDL/DML/migration；未连接Cloudflare；未使用Miniflare/workerd；未部署Staging/生产；未merge PR。
- 未实施异hash409、H2同代异hash409、逐event receipt。
- APP DEV-A2 H3跨重启hash持久化证据仍不足。

## 7. 第702批唯一接手

1. 首先核实候选HEAD `72e4efbf5fa7f37480f95973aef6980ce2f5127f`是否触发Worker Auth49 workflow；取得真实run/job/log后再判定本批测试是否通过。若未触发，先核实Actions状态和workflow事件，不重复提交相同文件。
2. 若测试失败，按实际日志修复SQLite适配器/fixture，不改Worker业务行为和候选migration。
3. 测试通过后，评估是否需要一个完全本地、无Cloudflare凭据/无外网运行的Miniflare/workerd临时D1 harness；必须先复核Batch 77 admission contract并明确标注其与真实D1的证据边界。
4. 继续等待APP DEV-A2可读源码证据；不启用异hash409，不修改H2 hash规则。
5. 不连接真实D1、不部署、不merge、不改Secrets/bindings。
