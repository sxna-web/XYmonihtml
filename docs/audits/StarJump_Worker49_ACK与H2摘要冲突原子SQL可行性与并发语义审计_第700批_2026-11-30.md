# 第700批｜Worker ACK/H2摘要冲突原子SQL可行性与并发语义审计

- 日期：2026-11-30
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-700
- 性质：候选SQL设计审计 + 最小隔离SQLite语义验证；不修改Worker handler、APP、候选DDL/API或真实D1
- main起始HEAD：`946a962a340891c0dbc2dbd0f7aa0be4bf8df30f`
- Worker候选分支：`feature/starjump-worker-dynamic-groups-ab`
- Worker候选HEAD：`5352cacd0018ec6e569463719392cbb408dbb5c3`
- APP候选分支：`feature/starjump-app-650-dynamic-groups-ab`
- APP候选HEAD：`bcb4a9b42ea59c59e734a20dfb48cca29ec58c89`

## 1. 本批结论

1. ACK异hash冲突可在SQLite层用 `BEFORE INSERT` trigger + `RAISE(ABORT,...)`表达，不需要改变现有主键，也不需要先SELECT再INSERT。
2. 在同一(device_id,event_id)下，同admin/generation/result_hash重放可继续由现有 `INSERT OR IGNORE` 幂等处理；若已存记录的admin、generation或result_hash不同，触发器在唯一键冲突处理前中止INSERT。
3. 若冲突发生于Worker同一次 `db.batch(statements)`，Cloudflare D1官方文档说明批次是SQL事务，任一语句失败会终止并回滚整批；因此可保持H2 applied-generation与所有H3 ACK的整批原子语义。此为官方API契约支持的设计结论，不是本项目真实D1运行证据。
4. D1单库单线程、batch语句顺序执行且非并发的官方说明，支持“并发请求的batch串行处理、冲突检查与INSERT不被另一batch插入打断”的设计模型；仍须通过Cloudflare本地D1/Worker集成测试验证错误映射与并发实测。
5. H2同代异snapshot_hash可用独立UPDATE trigger表达，但H1/H2尚未冻结，APP DEV-A2的canonicalization与重启后重试证据不足，因此本批只给出独立候选，不建议启用。
6. 本批本地Python SQLite 3.46.1合成模型12/12断言通过。没有运行完整候选migration、Cloudflare D1、Worker runtime或并发集成测试。
7. 未修改Worker.js、APP源码、候选DDL/API、Secrets/bindings；未执行真实D1 DDL/DML；未部署、未merge。

## 2. 本批复核的真实仓库基线

- Worker候选当前HEAD：`5352cacd0018ec6e569463719392cbb408dbb5c3`；第699批只修改integration test mock，没有修改Worker.js。
- Worker ACK handler仍在 `backend/worker/V2.5-DEV-B1-CORE-AUTH-49/Worker.js` 的 `appGroupsAckForDevice()`。
- 候选DDL：`tools/database_migrations/candidate_migrations/APP-GROUP-SYNC-002.sql`，blob `6fd62f714d28aa867a55d98aa3f44a57b13db23e`。
- ACK表当前约束：PRIMARY KEY `(device_id,event_id)`；复合外键 `(event_id,admin_user_id,generation)`；`result_hash TEXT NOT NULL DEFAULT ''`；ACK append-only trigger禁止UPDATE/DELETE；现有validate trigger检查精确tombstone、deadline和设备已应用generation。
- H2表主键 `(device_id,admin_user_id)`；`applied_generation`、`snapshot_hash`及更新时间保存在同一行；现有Worker UPSERT允许同代hash覆盖。
- 当前ACK handler仍使用 `INSERT OR IGNORE`，不比较已存result_hash；成功响应仍只有device_id/applied_admin_count/ack_count，其中ack_count为请求数组长度。
- 当前Worker catch只映射既有assert/tombstone/generation错误；尚无 `ACK_RESULT_HASH_CONFLICT` 专属错误映射。

## 3. H3 ACK冲突保护候选SQL（设计草案，未实施）

建议在候选migration中新增独立trigger；不改变现有主键、复合外键、append-only规则：

```sql
CREATE TRIGGER IF NOT EXISTS trg_app_device_event_ack_hash_guard
BEFORE INSERT ON app_device_catalog_event_acks
WHEN EXISTS (
    SELECT 1
      FROM app_device_catalog_event_acks old
     WHERE old.device_id = NEW.device_id
       AND old.event_id = NEW.event_id
       AND (
           old.admin_user_id IS NOT NEW.admin_user_id
           OR old.generation IS NOT NEW.generation
           OR old.result_hash IS NOT NEW.result_hash
       )
)
BEGIN
    SELECT RAISE(ABORT, 'ACK_RESULT_HASH_CONFLICT');
END;
```

### 预期行为

| 输入 | 预期 |
|---|---|
| 首次(device,event,admin,generation,hash=A) | 正常插入 |
| 同device/event、同admin/generation/hash=A重放 | trigger条件不成立；唯一键冲突由INSERT OR IGNORE忽略；原记录不变 |
| 同device/event、hash=B | BEFORE INSERT trigger执行RAISE(ABORT)，拒绝该语句 |
| 同device/event但admin或generation不一致 | trigger拒绝；复合外键仍作为独立保护 |
| 不同device对同event提交不同hash | 允许各设备分别持有ACK，符合(device,event)主键作用域 |
| 一个batch先写入新event，后遇到既有event异hash | 后续语句失败；D1 batch事务应回滚前面新event及同批H2写入 |

### 为什么不只用batch前SELECT

前置SELECT和最终INSERT之间存在竞态窗口。两个请求可能同时读到“尚无ACK”，之后各自尝试写入不同hash。把比较放在数据库写入触发器中，使检查与唯一键冲突处理位于同一数据库语句；再由D1 batch事务保证同批其他语句回滚，避免TOCTOU。

### 为什么保留INSERT OR IGNORE

相同hash重复请求仍应幂等，不应因唯一键冲突变成失败。SQLite 3.46.1本地验证确认：BEFORE INSERT trigger中的RAISE(ABORT)不会被INSERT OR IGNORE吞掉；同hash重复则不触发冲突条件，仍由唯一键忽略。D1/Worker runtime仍需复测。

## 4. Worker错误映射候选（未实施）

若采用上述trigger，Worker需把数据库错误中的稳定标记映射为独立409：

- `ACK_RESULT_HASH_CONFLICT` → HTTP 409 / code `ACK_RESULT_HASH_CONFLICT`。
- 其他现有applied-generation、deadline或catalog状态断言仍按既有错误契约处理。
- 不回显已存hash、请求hash、SQL、表结构或内部异常堆栈。
- 不应把所有trigger/constraint错误都映射为hash冲突。
- 必须在Cloudflare D1/Worker runtime验证错误消息是否保留trigger marker；若被包装/改写，需另行设计稳定错误识别，不能猜测。
- 冲突时不返回部分成功receipt；H2 applied progress和本批所有ACK必须整批失败。

现有 `ack_count` 保持“请求条目数”的历史含义，不得重新解释为新增ACK数或逐事件确认数。逐event receipt仍属于第698批兼容提案，未实施。

## 5. H2同代摘要冲突候选（独立、未批准）

只有APP与Worker共同证明“同一device/admin/generation必须唯一对应同一snapshot_hash”后，才评审独立trigger：

```sql
CREATE TRIGGER IF NOT EXISTS trg_app_device_sync_same_generation_hash_guard
BEFORE UPDATE OF applied_generation, snapshot_hash
ON app_device_admin_sync_state
WHEN NEW.applied_generation = OLD.applied_generation
 AND NEW.snapshot_hash IS NOT OLD.snapshot_hash
BEGIN
    SELECT RAISE(ABORT, 'APP_SYNC_HASH_CONFLICT');
END;
```

预期：
- 同代同hash：允许幂等重试。
- 同代异hash：拒绝更新，保留首次hash。
- 更高generation：允许推进并提交新hash。
- 更低generation：仍由现有generation rollback guard/Worker条件阻止。
- H2错误应使用独立409标识，不与H3 ACK冲突混淆。

**本批不建议启用此trigger。** H1/H2 canonical bytes、字段白名单、排序、Unicode/null/数字处理未冻结；APP DEV-A2同代重试与进程重启后hash复用尚无可读源码证明。另需先盘点既有 `snapshot_hash=''` 记录；不能擅自回填或伪造hash。

## 6. 事务与并发语义

### 6.1 D1官方契约

本批查阅Cloudflare官方文档：
- D1 Database API：`https://developers.cloudflare.com/d1/worker-api/d1-database/`。D1Database.batch()内语句按顺序执行；批次是SQL transaction；任一语句失败会中止并回滚整个批次。
- D1 Limits：`https://developers.cloudflare.com/d1/platform/limits/`。每个D1数据库为单线程，逐个处理查询；并发请求可能排队，队列满时可能返回overloaded。

这两条官方契约支持以下候选模型：两个独立ACK batch不会在同一batch内部交错执行；第一个batch完成后，后一个batch的冲突trigger读取到已提交ACK。此处只说明官方API契约与设计推论，不等于本项目已连接或测试D1。

### 6.2 两个并发请求的预期矩阵

| 并发请求 | 预期最终状态 |
|---|---|
| A(hash=X) 与 B(hash=X) | 一个首次插入，另一个幂等成功；一条ACK |
| A(hash=X) 与 B(hash=Y) | 先执行者成为首次hash；后执行者409；最终一条ACK，hash为先执行者值 |
| 两请求均含H2推进+多个H3，其中一个event异hash | 冲突请求的整批H2和H3均回滚 |
| 不同device对同event提交不同hash | 各自独立成功；每device/event最多一条 |
| 同一请求重复event_id | 保持现有请求前400 DUPLICATE_ACK_EVENT |

“先执行者”由D1实际调度决定，不能假设固定请求胜出。客户端必须能安全处理409并保留pending记录。

## 7. 本地隔离SQLite验证

环境：Python 3.13.5 / SQLite 3.46.1 / in-memory SQLite；使用最小合成events、sync_state、ack三表与候选触发器，不是完整APP-GROUP-SYNC-002 migration。

12/12断言通过：

1. H3同hash重放幂等，数据库仍一行。
2. H3异hash重放触发ACK_RESULT_HASH_CONFLICT。
3. H3首次hash保持不变。
4. H2同代同hash允许。
5. H2同代异hash触发APP_SYNC_HASH_CONFLICT。
6. H2冲突后原hash保持。
7. H2更高generation允许推进。
8. H2推进+新H3 ACK+旧event异hash冲突时，事务整体回滚。
9. 回滚后H2 generation/hash恢复原值。
10. 回滚后本批新event ACK不存在。
11. 原有ACK记录及hash保留。
12. 不同device对同event可分别保存ACK。

特别验证：SQLite 3.46.1中，BEFORE INSERT trigger的RAISE(ABORT)在INSERT OR IGNORE下仍然报错；同hash重复仍被唯一键忽略。

边界：
- 本地模型显式使用BEGIN/COMMIT/ROLLBACK；不证明Cloudflare D1实际运行时的trigger错误包装、Worker错误映射或并发行为。
- 没有运行完整候选DDL、GitHub Actions新CI、Cloudflare D1本地Worker测试或真实D1。
- 没有执行任何线上SQL、DDL/DML或migration。

## 8. 下一阶段测试计划

### SQLite/候选migration层
- H3首次插入、同hash重放、异hash拒绝、admin/generation不匹配拒绝。
- 同hash重放不得修改首次acked_at/result_hash。
- 异hash冲突不得覆盖首次记录。
- 不同device同event隔离。
- 混合batch中后续冲突时，H2、此前新ACK和本批其他写全部回滚。
- H2同代同hash/异hash/更高代/更低代分别测试；H2测试仅在协议批准后加入正式候选migration。

### Cloudflare D1/Worker本地集成层（必须另行完成）
- 加载完整candidate migration，使用真实D1 binding/兼容运行时运行trigger。
- 验证trigger错误原文是否包含稳定marker，以及Worker是否映射409且不泄露SQL。
- 两个并发fetch：相同hash与不同hash各测一组，断言最终行数、保留hash、HTTP状态。
- 混合H2/H3 batch中途触发冲突，读取数据库确认整批回滚。
- 100条ACK边界、FREE-only、expired entitlement ACK scope、跨管理员拒绝继续回归。
- D1 runtime测试成功后，仍需真实Staging schema只读核验与用户明确授权，才可讨论迁移；不能把本地D1测试当作真实Staging或生产验证。

## 9. 未完成事项、风险与回滚

- APP DEV-A2 H3 hash持久化、canonicalization version及重启复用证据仍未取得可读源码证明；不启用异hash409。
- H1/H2/H3未冻结；H2同代异hash拒绝仍未批准。
- ACK逐event receipt仍是协议提案；ack_count继续为请求条目数。
- D1官方文档支持batch事务/单线程语义，但本项目尚未完成D1本地Worker集成和并发测试。
- 本批只新增审计文档；无业务代码、DDL、数据、Secrets或部署变化。回滚只需revert本批main文档提交，不需业务回滚。
- 不操作真实D1、不部署、不merge、不修改Secrets/bindings。

## 10. 第701批唯一接手

先建立Cloudflare D1本地Worker集成测试设计/运行入口，验证H3 trigger错误传播与并发batch结果；同时继续等待可读APP DEV-A2源码证据，不重复旧路径搜索。H3冲突trigger只作为候选，不改Worker handler或候选DDL；H2规则继续独立冻结。真实D1/Staging/生产仍需另行授权。
