# 第756批｜Worker H2/H3冲突保护候选测试契约与兼容边界审计

- 日期：2026-11-30
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-756
- 状态：STATIC_REVIEW_COMPLETE / CANDIDATE_TEST_CONTRACT_ONLY / P2_BLOCKED / NO_RUNTIME_CHANGE
- 主仓库：sxna-web/XYmonihtml
- 起始main HEAD：ece7e2ab1d9f7874fa23e6e697373c5233a955f7
- Worker候选分支：feature/starjump-worker-dynamic-groups-ab
- Worker候选HEAD：69e6d87861c065d03075be92b98b7bd32f7e8679

## 1. 范围
本批只读复核Worker候选ACK/H2实现与现有SQLite测试，并形成候选测试契约。没有修改Worker业务代码、候选DDL、API、真实D1、APP源码或Room migration。

## 2. 现有实现与测试缺口
### 2.1 H2 applied-generation receipt
Worker49第6539-6548行的UPSERT前置assert只拒绝stored applied_generation大于请求generation；UPSERT使用excluded.applied_generation >= existing.applied_generation。因此同设备/管理员/同generation但snapshot_hash不同的请求仍会覆盖既有snapshot_hash，与pending H2-04的conflict_same_generation_different_hash契约不一致。更高generation可推进；更低generation被拒绝；同代hash冲突缺少原子拒绝条件。

### 2.2 H3 event ACK
Worker49第6589-6598行仍使用INSERT OR IGNORE写入app_device_catalog_event_acks。唯一键冲突时既有ACK保留，但不同admin/generation/result_hash没有稳定冲突语义；handler catch未见ACK_RESULT_HASH_CONFLICT专属映射；候选migration APP-GROUP-SYNC-002.sql没有result_hash冲突guard。不同hash重复请求可能仍以成功响应结束。

### 2.3 现有SQLite测试边界
tools/database_migrations/tests/test_app_group_sync_lifecycle_v2.py的setUp直接执行候选APP-GROUP-SYNC-002.sql；测试覆盖ACK身份/事件/管理员/generation scope、append-only及同hash重复键只保留一行，但没有对同device/event不同result_hash进行拒绝断言。测试没有临时自建hash guard，因此证明的是当前002 DDL现状，不证明hash冲突保护已存在。单纯DDL测试也不能证明HTTP 409映射。

## 3. H2候选原子语义与测试矩阵
H2仍是应用回执，不是独立digest；逻辑身份为(device_id, admin_user_id)，状态为generation + H1 snapshot_hash。H2向量保持pending，直到APP/Worker互操作通过。

| 场景 | 期望 | 事务要求 |
|---|---|---|
| 首次提交generation G/hash A | 接受并持久化 | 与同次本地完整快照事务一致 |
| 同G/hash A精确重放 | 幂等成功，不改既有hash | 不产生第二条逻辑回执 |
| 同G/hash B且B不同于A | 409冲突，保留A | 冲突断言与UPSERT同一D1 batch |
| G-1/hash任意 | generation回退拒绝 | 不留下部分写入 |
| G+1/hash C | 接受推进 | 只允许严格更高generation推进 |
| batch中任一assert失败 | 整批失败 | 不留applied receipt、不发送成功ACK |
| commit后响应丢失再重启 | 原样重放已持久化receipt | 不重新计算/覆盖既有receipt |

数据库保护逻辑草案（不是可执行migration）：同一batch内断言不存在旧回执，或请求generation严格高于旧generation，或generation相等且snapshot_hash完全相等；UPSERT只允许严格更高generation更新，同代同hash幂等no-op，同代异hash原子拒绝。不得只做batch前SELECT。错误码/HTTP映射须在兼容评审冻结后确定。

## 4. H3 ACK候选原子语义与测试矩阵
| 场景 | 期望 | 验证层 |
|---|---|---|
| 首次(device,event,admin,generation,hash A) | 新增ACK | SQLite候选DDL + handler integration |
| 完全相同元组重放 | 幂等成功，原acked_at/hash不变 | DDL + handler |
| 同device/event但hash不同 | 409 ACK_RESULT_HASH_CONFLICT | DDL trigger + handler mapping |
| 同device/event但admin不同 | 同一冲突语义，不得静默忽略 | DDL + handler |
| 同device/event但generation不同 | 同一冲突语义，不得静默忽略 | DDL + handler |
| 混合batch含一个冲突ACK | 整批原子失败 | Worker batch integration |
| 并发相同元组请求 | 最多一条记录，其余精确重放 | 并发隔离测试 |
| 并发不同hash请求 | 一个先成功，另一个稳定409，只保留一个hash | 并发隔离测试 |

候选DDL trigger设计要点：BEFORE INSERT检查同一(device_id,event_id)既有行；admin_user_id、generation、result_hash全部相同则允许INSERT OR IGNORE按主键幂等忽略；任一字段不同则RAISE(ABORT,'ACK_RESULT_HASH_CONFLICT')。不更新/替换首次ACK，不改变唯一键，不允许UPDATE/DELETE。trigger必须在候选migration文件内创建，禁止只在Python测试setUp中临时创建。

## 5. 必须新增的隔离测试层
1. DDL测试：从空SQLite数据库执行完整候选migration，不注入额外trigger；覆盖同hash重复、异hash、异admin、异generation、append-only。
2. Worker handler测试：真实调用候选handler，确认同hash重放成功、异hash映射稳定HTTP 409及错误码；响应不能报告冲突ACK成功。
3. 批次原子性：一个请求内包含有效H2推进/ACK与一个冲突ACK；整个batch失败后不得有部分applied-generation或ACK写入。
4. 并发：两个并发请求分别提交相同/不同hash，验证只保留唯一稳定记录，不能依赖前置SELECT。
5. 回归：保持100/101数组边界、跨管理员scope、过期token仅ACK tombstone、FREE grant scope、tombstone期限与applied_generation门禁。
6. 候选DDL来源：测试必须执行被审查的migration文件本身，禁止测试自建trigger替候选DDL补能力。

## 6. 旧客户端与传输兼容边界
当前GET Groups V2与ACK的device_id/token仍在query路径；ACK body包含schema_version/applied_generations/acks。历史建议把device_id与完整entitlement_tokens迁入POST body，但字段名、旧客户端兼容窗口、能力协商及错误回退策略尚未冻结。不允许APP单边改为body/header，也不允许Worker无兼容策略突然拒绝旧query请求。

需先定义显式capability/version negotiation：旧客户端继续使用旧契约，新客户端声明并使用新契约；服务端验证身份来源不能混用或回退补齐。token不得写入日志；迁移需评估代理/访问日志泄露、CORS、缓存键、请求大小、重试与错误语义。兼容窗口结束条件必须基于实际APP版本/设备采用率证据，不凭日期猜测。

## 7. 放行门禁与禁止事项
以下全部通过前，H2/H3不得标记verified：候选migration本体包含原子hash guard；DDL与Worker handler两层异hash冲突测试通过；batch原子性和并发测试通过；H2同代hash冲突及代次回退通过；旧客户端能力协商/迁移契约经双端评审冻结；APP canonicalization与持久化回执能够提供稳定重试证据。

H3本地清理仍额外受Chain raw BLOB strict scan、覆盖所有:bg选择写入口的跨进程SelectionCoordinator、Room canonical bytes outbox与事务重启恢复约束。任何一项未证明，H3 cleanup继续BLOCKED。

## 8. 本批验证与安全边界
- GitHub候选Worker49、APP-GROUP-SYNC-002.sql及现有SQLite测试均为只读静态检查。
- 未运行Node/SQLite/Worker handler测试；未创建/修改候选DDL或业务代码。
- 未连接真实D1；未执行SQL/PRAGMA/DDL/DML；未读取Secrets/bindings；未部署、merge、cherry-pick。
- 本文是候选测试契约，不代表H2/H3行为已经实现或测试通过。

## 9. 下一步
1. 将矩阵拆成APP-GROUP-SYNC-003候选migration及独立SQLite测试（仅在单独获准后写入候选分支）。
2. 再补Worker handler稳定409映射、混合batch原子性与并发测试。
3. 单独评审transport capability negotiation与旧客户端迁移窗口。
4. 获取官方Schema workflow Actions run/job/log；若未执行或失败，先解决该验证门禁。