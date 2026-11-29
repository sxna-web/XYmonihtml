# 第703批｜Worker49 ACK SQLite测试入口串行语义与CI证据复核

- 日期：2026-11-30
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-703
- main起始HEAD：aacdce3f00b8b415cdb5ff8898ee7e6a9f7bc6d7
- Worker候选分支：feature/starjump-worker-dynamic-groups-ab
- 第702批候选HEAD：cdea92c0926f6f75b8a1330339e3768d311f37ba
- 本批候选HEAD：69e6d87861c065d03075be92b98b7bd32f7e8679
- 测试文件blob：66acf7af55bc80ce7e55f3a3a0fbbab096b9e8e4
- Worker.js blob：5d766c2d9c4901aa894839a6645096f1bd6de9b8（未修改）
- DDL blob：6fd62f714d28aa867a55d98aa3f44a57b13db23e（未修改）
- workflow blob：6343a0ad0d0d9d1d8fb29e4106de3497b309fd5e（未修改）

## 1. 本批结论

1. 再次核对候选分支workflow：push分支包括main与feature/starjump-worker-dynamic-groups-ab；paths覆盖Worker49目录及workflow文件；测试步骤使用Node 22的--experimental-sqlite。候选分支push符合workflow声明的触发条件。
2. GitHub combined status对本批候选HEAD返回空statuses；commit workflow runs接口返回空数组，且工具定义明确只筛选PR触发runs。没有取得push workflow run、job或log。通过GitHub Actions网页和Web读取的尝试也未能取得运行数据。CI状态继续为PENDING_EVIDENCE；既不能说未触发，也不能说通过。
3. 对测试源码、Worker ACK handler与完整候选DDL进行了静态逐段核对。factory名称、migration相对路径、设备ID与event ID格式、free-grant授权scope、tombstone过期时间、ACK触发器前置条件和Worker通用500错误隐藏行为之间没有发现新的确定性阻断错误。
4. 发现原测试用例将Promise.all请求描述为“concurrent”，但fixture只有一个同步Node SQLite连接，DB.batch使用BEGIN IMMEDIATE/COMMIT/ROLLBACK同步串行执行；该模型只能观察异步handler请求交错后在单连接上的串行效果，不是真实并行事务，也不代表Cloudflare D1并发调度。
5. 已仅修订两个测试标题并增加顶部边界注释，明确Promise.all请求由单同步SQLite连接串行化。没有改变测试逻辑、Worker行为、DDL或workflow。
6. 修订后文件已重新fetch核对blob SHA 66acf7af55bc80ce7e55f3a3a0fbbab096b9e8e4；旧的“concurrent same-hash/different-hash”标题均已消失，串行边界注释存在。

## 2. 静态检查细节

- Test imports Worker.js as an ES module; workflow使用Node 22和--experimental-default-type=module。
- migration路径从backend/worker/V2.5-DEV-B1-CORE-AUTH-49向上三级到仓库根，再进入tools/database_migrations/candidate_migrations/APP-GROUP-SYNC-002.sql，层级正确。
- fixture预建的app_entitlements/app_free_grants最小表满足当前ACK handler读取字段；测试通过FREE grant构造admin scope，不需要卡密token。
- seedAdmin先建app_admin_catalog_state，再按generation顺序插入tombstone event；DDL trigger推进current_generation；delete_after使用created_at+86400，fixture时间早于当前服务器时间，满足ACK期限。
- seedDeviceProgress先创建设备已应用状态；seedAck使用已存在的tombstone与设备进度；测试专用hash guard仅在内存SQLite中创建。
- Worker ACK route先读取FREE grant scope，再读取event与server time，最后将applied progress与event ACK语句放入db.batch；本地adapter显式模拟事务，冲突时ROLLBACK。
- Worker当前没有ACK_RESULT_HASH_CONFLICT专属409映射；测试断言通用500且不泄露marker/hash，符合当前源码行为。本批不更改这一业务语义。
- 两个Promise.all用例在单个DatabaseSync连接上执行；SQLite API同步执行，不能验证数据库层真正并行竞争、D1锁行为或跨连接事务隔离。

## 3. 执行测试与工具限制

- 检查执行环境Node版本：Node v22.16.0，npm 10.9.2。
- 尝试从GitHub raw URL取得候选Worker.js、测试文件与DDL以在当前容器执行Node测试；容器DNS解析失败（Temporary failure in name resolution），三个文件均未下载。
- 因源码未能落入本地执行目录，本批没有运行node --experimental-sqlite测试命令；无退出码、无测试数、无本地PASS结果。
- GitHub connector combined status与commit workflow runs查询均未提供push run/job/log；浏览器tab读取无可用来源tab；Web读取Actions页失败。
- 因此本批只有静态审查和候选测试标题/注释修订；CI仍PENDING_EVIDENCE。

## 4. Miniflare/workerd决策

- 本批没有新增Miniflare/workerd依赖或配置。仓库仍没有Worker49专用Wrangler配置、隔离D1 binding/database ID或本地workerd测试配置的可核实证据。
- 本地Miniflare/workerd可作为后续独立测试环境，但需要明确Node/npm依赖锁定、Worker模块入口、D1 binding、临时数据库每次测试隔离、KV/缓存/队列/环境变量等非D1依赖stub与网络边界。
- 即便本地workerd/Miniflare D1测试通过，也只属于本地模拟运行时证据，不等于托管Cloudflare D1、Staging或生产验收。
- Batch77真实D1 harness门禁不变：default-deny、精确database ID与Worker binding独立核验、独立读/写/清理授权。未满足前不得连接远端D1。

## 5. 影响与安全边界

- 本批候选分支只修改测试文件标题与注释；未修改Worker.js、APP、DDL、API、hash vectors或workflow。
- 未连接Cloudflare；未读取/使用Secrets；未执行真实D1 SQL；未部署Staging/生产；未merge；未改Secrets/bindings。
- 未实施异hash409、H2同代hash guard或ACK receipt。

## 6. 状态

| 项目 | 状态 |
|---|---|
| 候选workflow push配置 | 静态核对完成 |
| ACK fixture路径/数据前置条件 | 静态核对，未实际执行 |
| Promise.all/SQLite串行语义标注 | 已修订并read-back |
| 本地Node测试 | 未执行（源码下载受DNS阻断） |
| GitHub Actions run/job/log | PENDING_EVIDENCE |
| Miniflare/workerd | 未实施 |
| Cloudflare托管D1 | 未连接/未测试 |

## 7. 回滚

如需回滚本批文案性测试调整，将候选测试文件恢复至修订前blob 22f77ca2287e2a0e4bf15808751c046b75b86322。该回滚仅恢复测试名称/注释，不涉及业务代码和数据库。

## 8. 第704批唯一优先事项

1. 获取候选HEAD 69e6d87861c065d03075be92b98b7bd32f7e8679对应GitHub Actions真实run/job/log。当前connector不提供push-run枚举，优先通过可登录Actions UI核对；不得反复提交相同文件制造触发。
2. 一旦取得日志，按实际失败点修复；若CI成功，记录run ID、job ID、测试数与步骤结论。
3. 若仍无法取得Actions日志，继续保持PENDING_EVIDENCE；可在具备仓库源码文件的本地环境执行Node 22测试，但必须保存命令、退出码和完整结果，且不得把本地SQLite结果标为D1。
4. 再独立设计完全本地Miniflare/workerd方案；真实D1、Staging、生产与部署仍需独立授权。
