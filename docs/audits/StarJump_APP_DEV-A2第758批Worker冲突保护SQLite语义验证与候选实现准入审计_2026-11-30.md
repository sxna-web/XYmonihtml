# 第758批｜Worker冲突保护SQLite语义验证与候选实现准入审计

- 日期：2026-11-30
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-758
- 状态：STATIC_REVIEW_COMPLETE / SQLITE_TRIGGER_SEMANTICS_PASS / WORKER_RUNTIME_UNVERIFIED / P2_BLOCKED
- 主仓库：`sxna-web/XYmonihtml`
- main基线：`f2e0b0f2b1bb5e0e5efa895984f273df4a36f5a9`
- Worker候选分支：`feature/starjump-worker-dynamic-groups-ab`
- Worker候选HEAD：`69e6d87861c065d03075be92b98b7bd32f7e8679`

## 1. 本批目标与边界

在第757批Actions证据受连接器能力限制的情况下，继续推进可在隔离环境完成的Worker冲突保护验证准备。只读复核候选Worker、候选migration和SQLite兼容集成测试；另在临时内存SQLite数据库验证候选ACK trigger的SQL语义。

本批没有修改Worker/DDL/API/APP/Room migration或业务测试，没有创建APP-GROUP-SYNC-003；没有连接真实D1、执行真实环境SQL/PRAGMA/DDL/DML、读取Secrets/bindings、部署、merge或cherry-pick。

## 2. 源码实证

### 2.1 Worker候选

- 文件：`backend/worker/V2.5-DEV-B1-CORE-AUTH-49/Worker.js`
- Blob：`5d766c2d9c4901aa894839a6645096f1bd6de9b8`
- 候选HEAD：`69e6d87861c065d03075be92b98b7bd32f7e8679`

H2 applied-generation逻辑：
- 前置assert只拒绝数据库中已有generation大于请求generation；
- UPSERT更新条件仍为 `excluded.applied_generation >= app_device_admin_sync_state.applied_generation`；
- 未比较同generation下既有snapshot_hash与请求snapshot_hash是否相同。
结论：同代异hash仍可能覆盖既有回执；同代同hash应幂等no-op，更高代才允许推进。

H3 ACK逻辑：
- 使用 `INSERT OR IGNORE` 写入 `app_device_catalog_event_acks`；
- catch目前只把若干通用assert/ACK校验错误映射为409 `ACK_STATE_CHANGED`，没有专用 `ACK_RESULT_HASH_CONFLICT` 映射。
结论：唯一键冲突可保留旧行，但不同result_hash/admin/generation尚无稳定、明确的冲突响应契约。

### 2.2 候选DDL

- 文件：`tools/database_migrations/candidate_migrations/APP-GROUP-SYNC-002.sql`
- Blob：`6fd62f714d28aa867a55d98aa3f44a57b13db23e`

本体包含ACK身份、tombstone期限、applied generation和append-only约束；未包含按(device_id,event_id)比较既有admin_user_id、generation、result_hash的冲突trigger。

### 2.3 现有Worker集成测试

- 文件：`backend/worker/V2.5-DEV-B1-CORE-AUTH-49/worker-handler.sqlite-compat.integration.test.mjs`
- Blob：`66acf7af55bc80ce7e55f3a3a0fbbab096b9e8e4`

测试在文件内通过 `installTestOnlyAckHashGuard()` 临时创建trigger，并明确注释该trigger不属于候选migration。现有测试观察到trigger错误被Worker generic catch转换为HTTP 500；Promise.all测试使用单个同步SQLite连接，文件注释已明确它不是实际并行D1竞争测试。

因此，现有集成测试能证明“测试临时安装guard时，Worker会收到数据库异常并回滚”，不能证明候选DDL已具备guard，也不能证明专用409映射已实现。

## 3. 临时SQLite trigger语义验证

在独立内存SQLite数据库中，使用最小ACK表与候选BEFORE INSERT trigger结构执行隔离验证。测试输入：
1. 已存在(device,event,admin,generation,hash A)，再次插入完全相同身份与hash；
2. 同device/event但hash变为B；
3. 同device/event但admin变化；
4. 同device/event但generation变化。

实际结果：
- 完全相同元组：由主键冲突忽略，保留原acked_at/hash，幂等通过；
- hash不同、admin不同、generation不同：均抛出 `ACK_RESULT_HASH_CONFLICT`；
- 四种尝试后数据库仍只保留最初一行，原hash未被覆盖。

**结论：隔离SQLite已验证该BEFORE INSERT + RAISE(ABORT) trigger在 `INSERT OR IGNORE` 场景下可区分精确重复与身份/hash冲突。**

边界：这是临时最小SQLite语义测试，不是完整候选migration测试，不是Worker handler集成测试，不是Cloudflare D1/workerd测试，也不是生产验证。

## 4. 候选实现的最小修复契约

### H3 ACK

候选APP-GROUP-SYNC-003 migration应：
- 在ACK表上增加BEFORE INSERT guard；
- 对相同(device_id,event_id)，若admin_user_id、generation、result_hash全部相同，则允许幂等重复；
- 任一字段不同则 `RAISE(ABORT,'ACK_RESULT_HASH_CONFLICT')`；
- 不更新或替换首次ACK，不改变既有主键，不放宽append-only；
- trigger必须真实存在于候选migration文件中，测试不得自行补装trigger来制造通过。

Worker handler应将数据库返回的精确冲突标识映射为HTTP 409、稳定错误码 `ACK_RESULT_HASH_CONFLICT`；不得把冲突当作成功ACK或泄漏hash/token。需用实际D1兼容运行环境确认错误字符串是否被封装/改写，不能只凭SQLite micro-test确定。

### H2 applied-generation

候选批处理需在同一D1 batch内原子拒绝以下情况：
- 已有applied_generation大于请求generation；
- generation相同但snapshot_hash不同。

UPSERT只允许严格更高generation更新（`>`）；同代同hash作为幂等no-op。不可只做batch前SELECT；必须以同一batch内断言/约束保证竞争条件下fail-closed。批处理任一断言失败时，H2与H3均不得留下部分写入。

## 5. 测试放行清单

1. 从空SQLite数据库执行候选APP-GROUP-SYNC-003完整migration，不注入任何测试trigger。
2. DDL验证精确重复成功、异hash/异admin/异generation冲突，且首次ACK不变。
3. Worker handler验证专用409和错误码；确认普通错误仍保持既有错误语义。
4. H2验证首次写入、同代同hash重放、同代异hash冲突、generation回退、更高代推进。
5. 混合H2/H3 batch在晚到冲突时整体回滚。
6. 使用真实隔离D1/workerd测试环境验证D1 batch与trigger错误传播；单连接SQLite Promise.all不作为并发证明。
7. 单独进行真正并发竞争测试，确认相同元组最多一条ACK，不同hash只有一个获胜且另一个稳定409。

## 6. Schema Actions状态

第757批已记录当前连接器不能列出指定workflow全部runs或触发workflow_dispatch；本批没有获得新的run ID/job/log。官方Draft 2020-12验证继续为PENDING / UNVERIFIED，不得标记PASS或FAIL。

## 7. 风险、授权与回滚

- 本批没有业务代码、DDL或数据库变更，无代码回滚事项。
- APP-GROUP-SYNC-003与Worker handler修改此前被列为需单独授权的候选业务实现；本批没有将“继续”扩大解释为生产或候选业务代码修改授权。
- 真实D1、生产环境、Secrets、部署、merge和cherry-pick均未触碰。
- 如后续获准，仅在隔离候选分支实施；先运行完整SQLite/Worker测试并复读候选文件，再进行独立审查。任何D1或生产动作仍须另行明确授权。

## 8. 下一步

1. 在获得候选代码修改授权后，创建APP-GROUP-SYNC-003隔离migration与Worker handler冲突映射，按本报告测试矩阵补齐测试。
2. 在未获得该授权前，继续只读梳理旧客户端传输兼容协商及APP端H2回执缺口，不改业务代码。
3. 官方Schema Actions仍需由有页面权限的操作者触发workflow_dispatch并提供run ID/URL，之后读取job steps与完整日志。
4. P2/H1/H2/H3仍BLOCKED / NOT FROZEN；H3 cleanup继续BLOCKED。
