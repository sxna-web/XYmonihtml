# 第696批｜Worker49 ACK结果摘要持久化Mock与重放冲突集成测试

- 日期：2026-11-30
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-696
- 性质：Worker候选分支离线集成测试增强；不改变Worker业务handler、DDL或协议语义
- main起始HEAD：`af1754347a6728fa6661db389fe62571eb8785e4`
- Worker候选分支：`feature/starjump-worker-dynamic-groups-ab`
- Worker候选起始HEAD：`45fab8d9034f32651a862c93569e14db6b943c69`
- Worker候选最终HEAD：`5e46f294fa07752633159dfe267a80562484a923`
- APP候选HEAD：`bcb4a9b42ea59c59e734a20dfb48cca29ec58c89`（未修改）
- 测试文件最终blob：`dc953af8ec50cf62d05327b13e59afb335a97c1c`
- workflow最终blob：`13692a9c7c08a55d4873a03b8a9153be7d32e32c`

## 1. 本批目标与边界

依第695批接手卡，完善Worker49 integration mock，使其保留每条ACK的`result_hash`，能够覆盖当前handler的真实`INSERT OR IGNORE`语义，并明确暴露同一(device,event)异hash重放仍返回成功的现存缺口。

本批仅修改Worker候选分支的集成测试mock与CI workflow触发分支。没有修改`Worker.js`、数据库migration/DDL、APP源码、ACK API响应或业务规则。没有实施异hash409；APP DEV-A2 H3跨进程持久化证据仍不足，不满足单边改变协议的门槛。

## 2. 实际修改

### 2.1 Worker integration mock

文件：`backend/worker/V2.5-DEV-B1-CORE-AUTH-49/worker-handler.integration.test.mjs`

- ACK mock由仅存储`device_id|event_id`的`Set`改为`Map`。
- 每条模拟ACK记录保存`device_id`、`event_id`、`admin_user_id`、`generation`和`result_hash`。
- 模拟`INSERT OR IGNORE`：相同主键只保留首次插入行，不覆盖首次hash。
- 事件查找mock支持按event_id提供不同事件fixture。
- ACK batch回滚快照由Set改为Map，失败时恢复完整ACK行及hash；既有写日志回滚检查保持。

### 2.2 新增3项集成测试

1. 同一设备/事件异hash重放：当前handler仍返回HTTP 200，保留首次result_hash，明确证明当前行为是静默忽略而非冲突拒绝。
2. 混合批次：同批包含已有事件异hash重放和新事件；新事件可写入，已有事件保留首次hash；`ack_count`仍等于请求数组条数（2），不是新增行数（1）。
3. 设备隔离：同一event由两个device ACK时，按(device_id,event_id)形成两条独立记录，各自保留自己的hash。

既有测试继续覆盖相同hash重放幂等、ACK 100/101边界、混合applied-generation + event ACK断言失败时的mock整批回滚、跨管理员拒绝及deadline检查。

### 2.3 CI触发

文件：`.github/workflows/worker-auth49-tests.yml`

push触发分支由仅`main`扩展为同时包含`feature/starjump-worker-dynamic-groups-ab`，使候选分支每次修改可直接运行同一套Worker syntax、adapter和handler integration测试。

## 3. 实际测试证据

- GitHub Actions Run：`46288254259`
- Job：`141425722773`
- 触发事件：push
- head branch：`feature/starjump-worker-dynamic-groups-ab`
- head SHA：`5e46f294fa07752633159dfe267a80562484a923`（与候选分支最终HEAD一致）
- 结论：SUCCESS
- Worker ES module syntax：PASS
- adapter syntax：PASS
- adapter mock tests：PASS
- Worker handler integration：153/153 PASS，0 FAIL，0 skipped
- 执行命令：`node --experimental-default-type=module --test backend/worker/V2.5-DEV-B1-CORE-AUTH-49/worker-handler.integration.test.mjs`
- Actions job日志已读取，结尾汇总为`# tests 153 / # pass 153 / # fail 0`。

本轮153项包含既有150项及新增3项。CI成功只证明该候选分支的Node测试与语法检查，不代表Cloudflare D1或线上Worker运行通过。

## 4. 关键结论与未解决问题

- 当前Worker仍使用`INSERT OR IGNORE`，未查询/比较既有ACK的`result_hash`。同event异hash重放保留首次hash且handler仍返回成功；本批测试现在能直接捕获此行为。
- `ack_count`是`acks.length`，表示请求条数，不表示数据库新增行数或逐事件摘要确认结果。
- 同一批中旧事件异hash重放不会阻止新事件写入；当前实现不会因为hash不一致触发整批回滚。
- APP DEV-A2实际H3 canonical bytes/version、result_hash持久化字段、cleanup outcome持久化及进程重启后复用同一hash仍缺源码证据。不能据此断言APP没有实现，但不能贸然启用Worker异hash409。
- H2同generation的snapshot_hash可覆盖问题仍独立挂账，不属于本批修改范围。

## 5. 验证边界

已验证：GitHub候选分支文件read-back、Actions触发分支与head SHA、Worker语法、adapter测试、153项Worker handler integration。

未验证：真实D1事务/并发/约束错误映射、Cloudflare Worker runtime、真实Staging/生产、APP Android Gradle、Room instrumentation、WorkManager进程重启/真机、DEV-A2 ZIP/PATCH二进制本体。

未执行：真实D1 DDL/DML、Secrets/bindings变更、Worker部署、PR合并、生产操作。

## 6. 风险、回滚与下一步

- 风险：mock是对ACK写入的有限语义模拟，不是D1实现；Map存储和batch回滚不能证明真实数据库的原子性或竞态行为。
- 回滚：将Worker候选分支回退至起始HEAD `45fab8d9034f32651a862c93569e14db6b943c69`，或分别revert本批测试与workflow两个commit；本批未触及线上数据。
- 下一批优先：继续独立核查ACK的逐事件确认/响应契约与H2同代hash覆盖风险；若无DEV-A2新源码证据，不实施异hash409。可补充mock对批次内重复设备/event、请求失败后重试及写入回滚的边界覆盖，但必须与当前handler语义一致。
- 用户无需重新上传已有资料；本批不需要用户操作。

