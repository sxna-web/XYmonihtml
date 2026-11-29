# 第681批｜APP ACK分批、Worker响应与本地确认时序审计

- 日期：2026-11-29
- Worker候选分支：`feature/starjump-worker-dynamic-groups-ab`
- Worker HEAD：`548c250f826c6bf371304a006e1fc87a6ee341af`
- Worker源码：`backend/worker/V2.5-DEV-B1-CORE-AUTH-49/Worker.js`
- Worker测试：`backend/worker/V2.5-DEV-B1-CORE-AUTH-49/worker-handler.integration.test.mjs`
- APP参考记录：`docs/app/versions/6.00.50/APP_动态分组A+B_DEV-A2_APP动态同步主链路实施记录_2026-11-29.md`
- 性质：只读静态审计；未修改业务代码。

## 1. APP侧已有的实施记录（仅为报告声明）

DEV-A2实施记录明确描述：
- 完整快照解析成功后，分组/节点/管理员generation/墓碑在同一Room transaction内原子提交；事务提交后才发送generation ACK。
- 墓碑通过WorkManager延迟任务清理；清理后ACK可以重试。
- 本地ACK仅在服务端确认后标记。
- ACK按最多100条分批；每批服务端成功后才标记本地ACK。
- 只提交当前快照管理员范围内的墓碑，避免无权scope阻塞其他管理员。

但是DEV-A2 ZIP/PATCH本体目前仍不可读，以上是实施记录中的声明，尚不能用Kotlin/Room/Retrofit源码或真机日志独立验证。不能据此断言APP实际执行顺序已经验收。

## 2. Worker当前成功响应契约

当前 `POST /api/app/groups/ack` 成功响应：
- `ok: true`
- `data.device_id`
- `data.applied_admin_count`
- `data.ack_count`

其中：
- `applied_admin_count`等于本次请求中applied_generations条目数。
- `ack_count`等于本次请求中acks条目数。
- 这两个值是成功处理的请求条目数，不是数据库新增行数统计。因为event ACK使用`INSERT OR IGNORE`，重复请求仍可能返回相同ack_count。
- Worker没有逐事件返回event_id状态列表，也没有单独的“重复/新插入”计数。
- 成功响应意味着本次Handler组装的D1 batch没有抛出失败；APP可把该HTTP成功响应作为本批业务ACK已被服务端接受的确认点，而不应把ack_count解释为新增记录数。

## 3. Worker批次一致性与失败语义

源码顺序：
1. 校验设备身份与token scope。
2. 读取管理员generation。
3. 校验并加入applied generation断言与upsert语句。
4. 对每个event校验event存在、管理员scope、tombstone类型、generation精确匹配、delete_after已到。
5. 加入服务端batch assertion，要求设备已应用该管理员的对应generation。
6. 加入`INSERT OR IGNORE INTO app_device_catalog_event_acks`。
7. 所有语句一次性调用`db.batch(statements)`。
8. batch抛出断言类错误时返回409 `ACK_STATE_CHANGED`，不返回成功JSON；其他异常向上抛出。
9. 只有batch调用完成后才返回`ok:true`。

因此：
- applied state与event ACK可以在同一请求/同一batch提交；测试覆盖FREE-only grant同时推进generation并ACK tombstone。
- 当ACK依赖同请求中的applied_generations时，Worker语句顺序先写/推进applied state，再执行event ACK对应的generation assertion与insert。
- 若批次任一assertion失败，Handler不返回成功响应；APP不得把该批标记为成功。
- event ACK的`INSERT OR IGNORE`使重复请求具有幂等基础；但当前检索到的集成测试没有专门的“同一event ACK重复提交两次”断言用例，本批不把幂等重放视为已由专门测试证明。

## 4. 现有测试覆盖

已在测试源码中定位：
- FREE-only grant可在同一请求中推进管理员generation并ACK已到期tombstone；断言同一batch包含sync state写入、applied-generation条件和tombstone条件。
- FREE grant不能ACK其他管理员的event，返回403 `ACK_SCOPE_DENIED`，且不产生event ACK写入。
- delete_after未到达时返回409 `ACK_BEFORE_DELETE_DEADLINE`，不写event ACK。
- 设备未应用tombstone generation时返回409 `ACK_STATE_CHANGED`，不产生event ACK实际写入。
- applied generation高于服务端当前generation时返回409 `INVALID_APPLIED_GENERATION`。
- 过期设备绑定entitlement token可用于ACK已应用的历史tombstone。

未找到专门覆盖：
- 重复event ACK的HTTP重放及稳定响应；
- 100/101条ACK数组边界、100/101条applied_generations边界；
- APP端网络超时发生在服务端已提交但客户端未收到响应后的本地状态恢复；
- APP重启/WorkManager重试与Room本地ACK状态竞争；
- 多管理员、多批次中某批成功而下一批失败的逐批状态恢复。

## 5. APP与Worker之间需要冻结的客户端确认状态机

以下是建议的验收状态机，不是当前APP源码已证实实现：

1. `SNAPSHOT_PARSED`：完整快照解析通过。
2. `ROOM_COMMITTED`：该管理员的分组、节点、generation、墓碑在同一Room事务成功提交。
3. `ACK_PENDING`：待发送generation progress或已到期墓碑ACK进入持久化待处理队列。
4. `ACK_IN_FLIGHT`：发送一个最多100条的业务批次；保留批次身份和条目列表。
5. `ACK_CONFIRMED`：仅当收到HTTP 2xx且JSON `ok=true`、响应device_id与本机一致、响应计数与本批请求计数一致时，才把本批对应条目标记服务端确认。
6. `ACK_RETRYABLE`：网络超时、断连、5xx、响应无法解析、响应计数不匹配时，不标记确认；保持待处理并安全重试。
7. `ACK_REJECTED`：明确4xx业务拒绝时，不把它当成功；按错误码处理。409 `ACK_STATE_CHANGED`应重新获取完整快照/重新计算本地状态，而不是无限原样重试旧hash/旧generation。
8. 本地标记确认必须按批次精确更新，不能因一个管理员或一批成功而清空其他管理员/其他批次的待处理项。

注意：由于Worker返回的是请求条目计数而不是逐event回执，APP必须保留本批请求清单，并将响应计数与本批提交条数对齐。不能用全局pending总数对比响应值。

## 6. 关键风险与待验证点

- **R1：ACK确认响应计数是请求数，不是新增行数。** APP必须按批次请求条目数核对，不能把ack_count当作新插入数据库行数。
- **R2：超时不等于服务端失败。** 服务端可能已经提交batch但响应丢失；APP必须保留本批并重试。Worker的INSERT OR IGNORE为重复event ACK提供幂等基础，但需补充重复请求测试。
- **R3：DEV-A2本体不可读。** 当前无法证明Room本地ACK标记确实在响应验证之后，也无法证明每批100条的切分、管理员过滤和重启恢复正确。
- **R4：Hash canonicalization未知。** Worker只检查64位hex格式，不重新计算snapshot_hash/result_hash；不得冻结JSON序列化、排序、空值、数字格式或字段排除规则，直到取得APP源码和固定向量。
- **R5：同请求混合applied与event ACK是受支持的。** 现有Worker集成测试已覆盖FREE-only场景；APP是否在真实实现中采用该组合仍需源码核验。
- **R6：ACK只表示服务端接受客户端对墓碑已应用/已清理的确认，不代替Room事务成功证据。** APP应先完成对应本地事务/清理，再发送相应ACK。

## 7. 建议补充测试

Worker：
1. 同一device/event/generation/result_hash重复提交两次，两次均安全成功且不重复插入。
2. 重放时result_hash不同的策略明确（当前INSERT OR IGNORE保留首次写入；是否应拒绝hash冲突需产品/协议决策）。
3. ACK数组100项通过、101项拒绝；applied_generations数组同样覆盖。
4. 混合applied+acks的批次中，任一event断言失败时，applied state也不得部分提交。
5. ACK成功响应的device_id/applied_admin_count/ack_count契约测试。
APP：
1. Room事务失败不发送generation ACK。
2. Room提交成功但网络超时，重启后保留ACK_PENDING并安全重试。
3. 服务端已提交但响应丢失，重复ACK后本地才标记ACK_CONFIRMED。
4. 100条分批、101条拆成100+1；第一批成功第二批失败只标记第一批。
5. 多管理员批次隔离、当前快照scope过滤、旧hash/generation遇409重新同步。
6. WorkManager重复触发、前后台同步并发、进程重启不会提前清空pending。
7. response `ok=false`、错误device_id、计数不一致、非JSON响应均不得标记成功。

## 8. 验证边界

- 已静态读取DEV-A2实施记录、Worker ACK Handler和集成测试相关段落。
- 未读取DEV-A2 ZIP/PATCH本体；没有Kotlin/Room/Retrofit实际源码证据。
- 未运行Node integration、node --check或新CI。
- 未执行Android Gradle、Room instrumentation、真机、真实D1、Worker runtime、Cloudflare日志、Staging或生产E2E。
- 未修改业务代码、DDL/DML、Secrets/bindings；未部署、merge。

## 9. 下一步
优先补齐Worker重复ACK、100/101边界、混合批次失败原子性与响应契约测试设计；APP源码可读后再对照客户端状态机逐项核验。不得在缺少DEV-A2源码证据时声称APP端ACK-after-commit和重试状态机已经验收。
