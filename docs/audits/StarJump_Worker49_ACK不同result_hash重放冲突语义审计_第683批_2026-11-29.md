# 第683批｜Worker49 ACK 不同 result_hash 重放冲突语义审计

- 日期：2026-11-29
- Worker候选分支：`feature/starjump-worker-dynamic-groups-ab`
- Worker候选HEAD：`f5bf5c02b71c4dc381e72531da4ec3bf09573b40`
- Worker源码：`backend/worker/V2.5-DEV-B1-CORE-AUTH-49/Worker.js`
- 测试源码：`backend/worker/V2.5-DEV-B1-CORE-AUTH-49/worker-handler.integration.test.mjs`
- 候选DDL：`tools/database_migrations/candidate_migrations/APP-GROUP-SYNC-002.sql`
- 本批只读审计；没有修改业务代码、测试、DDL或API。

## 1. 当前数据库约束

候选DDL中的 `app_device_catalog_event_acks`：
- 主键：`PRIMARY KEY (device_id, event_id)`
- 存储字段：`admin_user_id`、`generation`、`acked_at`、`result_hash`
- 复合外键将 `event_id/admin_user_id/generation` 绑定到目录事件。
- 因主键不包含result_hash，同一设备同一event最多只有一条ACK记录；不能为同一event追加第二个hash版本。

## 2. 当前Worker执行路径

`appGroupsAckForDevice()` 对每条ACK：
1. 读取对应目录event。
2. 验证设备管理员授权scope。
3. 验证event为tombstone且generation完全匹配。
4. 验证delete_after已到。
5. 加入服务端断言：设备已应用该管理员对应generation。
6. 执行：
   `INSERT OR IGNORE INTO app_device_catalog_event_acks (..., result_hash) SELECT ...`

同设备同event再次提交时，主键冲突由`OR IGNORE`吞掉。当前路径没有先读取既有ACK的result_hash，也没有在batch中断言“既有hash必须等于本次hash”。

batch完成后成功响应直接使用请求数组长度：
- `data.ack_count = acks.length`
- 并非本次新增数据库行数，也不是逐条hash匹配回执。

因此：
- 首次提交hash=A：插入A。
- 后续提交hash=A：INSERT被忽略，保留A，响应仍按请求条数成功。
- 后续提交hash=B：INSERT仍被忽略，数据库继续保留A，但响应仍按请求条数成功。
- 不同hash冲突不会覆盖首次记录，也不会被当前Handler显式识别。

## 3. 影响判断

这是一个**幂等响应语义不完整**问题，不是数据库记录被覆盖的问题。

当前主键和`INSERT OR IGNORE`保护了首次ACK记录，但成功响应容易被调用端误解为“本次result_hash已被服务端接受”。如果客户端对同一event的hash发生变化，可能掩盖：
- APP端hash canonicalization不稳定；
- 不同版本APP对同一结果计算方式不一致；
- 本地状态/事件结果发生非预期变化；
- 重试队列错误地重建了ACK payload。

同时，Worker只检查result_hash是64位SHA-256 hex格式，不会重新计算客户端结果，因此即使增加hash相等校验，也只能校验客户端提交值是否与首次提交一致，不能证明该hash对应真实本地快照。

## 4. 建议语义（待协议确认，未实施）

建议把重复ACK区分为两类：

- **同hash重放：** 幂等成功；不重复插入，不改变首次acked_at/result_hash。
- **不同hash重放：** 明确冲突，返回409，例如`ACK_RESULT_HASH_CONFLICT`；不得报告该条ACK已成功接受。

建议实现方向：
1. 在ACK处理时读取既有`(device_id,event_id,result_hash)`记录，用于快速给出冲突诊断。
2. 不能只依赖请求前SELECT，避免并发请求竞态。
3. 在同一D1 batch中加入原子断言：该设备/event尚无ACK，或既有result_hash与本次完全一致。
4. 断言失败映射为独立409 `ACK_RESULT_HASH_CONFLICT`，不要与普通`ACK_STATE_CHANGED`混淆。
5. INSERT仍可保留`OR IGNORE`，但只有hash一致断言通过后才允许整批成功。
6. ACK成功响应仍需明确计数语义；若不增加逐event回执，客户端只能把整批成功理解为所有event均已接受或已按相同hash确认。

以上为建议设计，不是当前已实现行为。由于DEV-A2源码本体及hash canonicalization尚不可读，不能确认APP是否保证同一event重试时hash稳定，也不能据此冻结字段语义或直接修改Worker。

## 5. 不建议的处理

- 不要将`result_hash`加入主键：会允许同一设备/event多条ACK，破坏当前“一event一设备一ACK”约束。
- 不要用新hash覆盖旧hash：ACK历史应稳定，覆盖会抹掉首次确认信息。
- 不要仅在Handler前置SELECT后返回冲突而不增加batch原子断言：并发下存在TOCTOU竞态。
- 不要把`ack_count`改成数据库新增行数后就认为解决了hash冲突；相同hash重放新增行数为0，但仍是正常幂等成功。
- 不要把hash格式校验说成内容校验或APP快照验真。

## 6. 兼容、回滚与测试计划

- 本批无代码变更，不需要回滚。
- 若后续经双端协议确认实施，新增测试至少包括：
  1. 首次A后重放A：两次200，记录仍一条且hash=A。
  2. 首次A后重放B：第二次409 `ACK_RESULT_HASH_CONFLICT`，记录仍一条且hash=A。
  3. 两个并发请求分别提交A/B：至多一个hash成为首次记录；另一个必须明确冲突，不能两个都报告hash已接受。
  4. 同批包含多个event，其中一个hash冲突：整批原子失败，其他applied state/event ACK不得部分提交。
  5. 不同设备对同一event各自ACK：按复合主键允许各设备分别留一条。
  6. 相同hash重放仍保持幂等成功。
- 需要确认真实D1唯一约束/事务行为；mock测试不能替代Cloudflare D1并发验证。

## 7. 验证与安全边界

- 已静态核对Worker ACK Handler、候选DDL主键/外键、现有integration test mock。
- 没有运行新Node tests或新CI，因为本批没有代码改动。
- 未运行真实D1、Worker runtime、APP Gradle/Room/真机、Staging或生产。
- 未修改Worker/APP源码、测试、DDL/DML、Secrets/bindings；未部署、未merge。
- 下一步：在DEV-A2源码本体可读后核验hash canonicalization及APP是否对同一event稳定重试；再决定是否将不同hash冲突语义冻结为409并实施双端测试。
