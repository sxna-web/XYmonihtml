# 第683批会话记录｜Worker49 ACK不同result_hash重放冲突语义审计

- 日期：2026-11-29
- 仓库：`sxna-web/XYmonihtml`
- Worker候选分支：`feature/starjump-worker-dynamic-groups-ab`
- Worker候选HEAD：`f5bf5c02b71c4dc381e72531da4ec3bf09573b40`

## 任务
延续第682批，审计同一device/event重复ACK但result_hash不同的处理方式。

## 核验事实
1. 候选DDL `APP-GROUP-SYNC-002.sql` 中`app_device_catalog_event_acks`主键为`(device_id,event_id)`，存储`result_hash`，并以复合外键绑定event/admin/generation。
2. Worker ACK Handler先验证event scope、tombstone/generation、delete_after及applied-generation，然后在batch内执行`INSERT OR IGNORE`。
3. Handler没有读取既有ACK的result_hash，也没有在batch内断言既有hash与本次相同。
4. 同hash重放会被忽略，保留首次记录并返回成功。
5. 不同hash重放也会被忽略，保留首次记录，但当前Handler仍返回成功。
6. 成功响应`ack_count`直接取`acks.length`，不是新增数据库行数，也没有逐event结果回执。
7. Worker只校验result_hash为64位SHA-256 hex，不重新计算客户端快照内容。

## 结论
当前设计保护了首次ACK记录，不会因重复提交覆盖旧hash；但对不同hash重放没有显式冲突语义，成功响应可能让客户端误以为新hash也被接受。建议协议确认后将不同hash重放处理为409 `ACK_RESULT_HASH_CONFLICT`；相同hash继续幂等成功。必须同时加入batch内原子断言，不能仅靠前置SELECT，避免并发竞态。

此建议未冻结、未实施。DEV-A2源码本体及hash canonicalization仍不可读，不能推断APP保证重试hash稳定。

## 本批变更与测试
- 只读静态审计，无源码、测试、DDL变更。
- 未运行Node tests/新CI。
- 未执行真实D1/Worker runtime/APP Gradle/Room/真机/Staging/生产。
- 未部署、未merge、未改Secrets/bindings。

## 下一步
DEV-A2源码可读后核验hash canonicalization及同event重试稳定性；双端确认后再冻结不同hash冲突409语义，并增加同hash、异hash、并发竞态、混合batch回滚及跨设备测试。
