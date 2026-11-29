# 第682批｜Worker49 ACK 重放、数量边界与混合批次原子性测试补齐

- 日期：2026-11-29
- Worker候选分支：`feature/starjump-worker-dynamic-groups-ab`
- Worker候选HEAD：`f5bf5c02b71c4dc381e72531da4ec3bf09573b40`
- 修改文件：`backend/worker/V2.5-DEV-B1-CORE-AUTH-49/worker-handler.integration.test.mjs`
- 测试文件blob：`709ca3d316a5de69bc0f19b57cbd78fa205aa7de`
- Worker业务源码未修改。
- CI：Actions #286 / run `46273082184`，结论SUCCESS；Worker syntax PASS；Worker handler integration 150/150 PASS，0 fail。

## 1. 本批变更

新增4项ACK测试：
1. **重复event ACK重放幂等：** 同设备、同event、同generation、同result_hash连续请求两次，均返回HTTP 200和ack_count=1；模拟持久化event ACK行集合仍只有1条。并核对成功响应device_id。
2. **event ACK 100/101边界：** 100条请求成功；101条返回400 `ACK_BATCH_TOO_LARGE`，并确认超限时未读取event记录。
3. **applied_generations 100/101边界：** 100个不同管理员进度成功；101项返回400 `ACK_BATCH_TOO_LARGE`，未进入D1 batch。
4. **混合批次失败原子性：** 同请求含applied_generations与tombstone ACK，模拟event applied-generation断言失败，返回409 `ACK_STATE_CHANGED`；模拟事务回滚后没有留下sync-state写入或event ACK记录。

## 2. 测试辅助层修正

- mockDb新增event ACK集合，用于验证重复请求不会产生重复event记录。
- mockDb batch模拟D1事务回滚，但严格限定在包含`INSERT OR IGNORE INTO app_device_catalog_event_acks`的ACK批次。
- 非ACK业务批次保留旧mock行为，避免改变其他handler既有测试契约。
- 第一次提交 #285失败：此前回滚模拟错误扩展到所有批次，导致既有CARD history audit失败用例的mock写入观察值改变；不是Worker业务代码失败。
- 随后将回滚模拟限制在ACK批次，第二次运行#286全绿。

## 3. CI证据

- Actions run：`46273082184`
- Run number：`286`
- Commit：`f5bf5c02b71c4dc381e72531da4ec3bf09573b40`
- Overall：SUCCESS
- `Check Batch49 Worker syntax`：SUCCESS
- `Run Batch49 Worker handler integration tests`：SUCCESS
- Node TAP：150 tests、150 pass、0 fail。
- 同workflow其他SQLite/Protocol66检查步骤也全部SUCCESS。
- 早期失败run #285：`46272944865`；修正后#286成功覆盖。

## 4. 测试结论与边界

本批证明：
- 当前Worker ACK Handler在mock integration环境下，重复event ACK请求得到幂等成功结果。
- 两个ACK数组分别接受100项并拒绝101项。
- 混合applied+event ACK批次在断言失败时，测试模拟D1 batch没有留下部分写入。
- 当前成功响应device_id与ack_count契约通过新增用例。

本批不证明：
- 真实Cloudflare D1并发/事务执行行为；
- 真实Worker runtime或生产访问日志；
- APP Kotlin/Room/WorkManager实际ACK时序；
- APP端网络超时恢复、跨进程重试、多批部分成功处理；
- hash canonicalization一致性。

mock事务回滚用例只验证测试模拟逻辑与Handler语句编排；真实D1原子性仍须在隔离的Cloudflare测试环境或等价真实D1集成测试中验证。

## 5. 变更影响与回滚

- 仅修改Worker integration test文件，无Worker业务代码、路由、API、DDL/DML、Secrets/bindings变化。
- 不改变生产行为。
- 回滚方式：在候选分支撤销本批测试文件commit `f5bf5c02b71c4dc381e72531da4ec3bf09573b40`，或恢复该测试文件之前版本；不会涉及数据回滚。
- 未merge、未部署。

## 6. 下一步

1. 补充重复event ACK不同result_hash重放的策略测试/决策：当前`INSERT OR IGNORE`保留首次记录，第二次不同hash仍可能返回请求计数成功；是否应拒绝冲突hash需协议决策。
2. 补充applied_generation相同代次重复提交、旧generation回退、ACK成功响应错误/计数边界的测试。
3. 为ACK请求增加缺失/错误Content-Type、token/身份Body迁移后的新POST测试（需等双端协议冻结）。
4. DEV-A2源码本体可读后核验APP Room commit、WorkManager重试、100条分批和本地标记时序。

## 7. 安全边界

- 未执行真实D1、Worker runtime、Staging或生产操作。
- 未部署、merge、改Secrets/bindings或数据库结构。
- APP真机/Gradle/Room未运行。
