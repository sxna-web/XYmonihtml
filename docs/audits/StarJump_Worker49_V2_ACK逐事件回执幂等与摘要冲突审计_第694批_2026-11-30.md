# 第694批｜Worker49 V2 ACK逐事件回执幂等与摘要冲突审计

- 日期：2026-11-30
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-694
- 性质：Worker ACK只读源码/候选DDL/集成测试审计；未实施协议或业务代码修改
- main起始HEAD：`c3ada95b13964bc53556199172fb5a123c7651b2`
- Worker候选HEAD：`45fab8d9034f32651a862c93569e14db6b943c69`
- APP候选HEAD：`bcb4a9b42ea59c59e734a20dfb48cca29ec58c89`
- Worker.js blob：`5d766c2d9c4901aa894839a6645096f1bd6de9b8`
- Worker integration test blob：`709ca3d316a5de69bc0f19b57cbd78fa205aa7de`
- 候选ACK migration blob：`6fd62f714d28aa867a55d98aa3f44a57b13db23e`

## 1. 本批范围与安全边界

围绕第693批接手卡要求，审查：
- 同一event同一result_hash重试；
- 同一event不同result_hash冲突；
- 同批多event的部分失败；
- applied_generation与event ACK混合提交的原子性；
- APP本地持久化重试对H3的要求。

本批只读取候选Worker、候选migration、mock与integration tests、Actions元数据。未修改Worker/APP代码、测试、DDL/DML、Secrets或bindings；未触发CI；未连接真实D1；未部署、未merge。

## 2. ACK handler当前实际流程

候选Worker文件：`backend/worker/V2.5-DEV-B1-CORE-AUTH-49/Worker.js`，函数`appGroupsAckForDevice()`，约6480–6613行。

### 2.1 请求校验与授权范围

- `schema_version`必须为2。
- `applied_generations`和`acks`分别最多100条；两者均空时拒绝。
- token验证出的entitlement管理员范围与设备FREE grants合并为授权scope。
- applied progress必须落在scope内，同一请求不能重复admin；generation不可超过服务端目录generation；snapshot_hash必须是64位小写hex。
- event_id必须有效且同一请求不能重复；generation必须大于0；result_hash必须是64位小写hex。
- event必须存在、属于授权scope、event_kind=tombstone、generation精确匹配，且服务端时间已达到delete_after。

### 2.2 原子batch结构

在batch中按顺序加入：
1. applied-generation状态断言；
2. applied-generation INSERT/UPSERT；
3. 每个event的tombstone/期限断言；
4. 每个event的applied-generation覆盖断言；
5. 每个event的ACK INSERT OR IGNORE。

最终执行一次`db.batch(statements)`。断言失败映射为409 `ACK_STATE_CHANGED`。因此候选代码设计上将同一请求内的applied progress和event ACK放在一个batch中；不能据此宣称真实D1已验证事务原子性。

## 3. 已证实的ACK幂等行为与缺口

### 3.1 同event、同result_hash重试

候选SQL：
`INSERT OR IGNORE INTO app_device_catalog_event_acks ...`
主键为`(device_id,event_id)`。

同设备、同event再次插入时冲突被忽略，数据库保留首次ACK记录。现有integration test第644–658行测试同一body重放两次，期望两次HTTP 200且eventAckRows只有1条。

### 3.2 同event、不同result_hash重放（已定位缺口）

当前INSERT OR IGNORE没有在冲突时比较已存`result_hash`：
- 首次写入hash=A；
- 后续相同device_id/event_id提交hash=B；
- 主键冲突被IGNORE；
- handler没有读取/比较既有hash，也没有逐event冲突回执；
- 最终仍可能返回HTTP 200。

因此当前行为是“首次写入胜出，后续冲突被静默忽略”，而不是“相同摘要幂等、不同摘要冲突拒绝”。这会掩盖APP重试时H3输入发生变化的问题。

### 3.3 当前测试未覆盖此分支

integration test mock在第185行只将`device_id|event_id`放入Set，不保存result_hash。第644–658行只验证同hash重放和行数为1；没有测试异hash冲突，也无法模拟该冲突语义。

mock的batch在第208–228行只对ACK batch做写入回滚模拟。这是测试替身逻辑，不是D1事务实测。

## 4. 相关H2 applied-generation风险

同一handler对`app_device_admin_sync_state`使用UPSERT：
- generation较新时推进；
- generation相同也允许更新`snapshot_hash`及时间；
- generation不能倒退。

因此相同(device,admin,generation)提交不同snapshot_hash时，当前SQL会以新值覆盖旧值。Worker仍只验证64位hex，不重算快照摘要。此为H2/H1关联的另一个摘要一致性缺口，不应和H3 event ACK混为一个问题。

在APP canonicalizer、重试持久化与摘要版本未核实前，不能直接规定同generation异hash必然是攻击/错误；也可能暴露APP构建不稳定、协议版本不一致或数据修复路径。需要先得到DEV-A2真实实现证据。

## 5. 多event批次与部分失败

当前handler在执行batch前先读取并验证请求内全部event：
- event不存在、scope不符、类型/generation不匹配、未到期限等，整个请求在batch前返回错误；
- batch内任一assert失败，设计上整个batch失败；
- 现有integration test第703–717行覆盖混合applied+event ACK的断言失败，并检查无写入残留；
- 第719–746行覆盖跨管理员与过早ACK拒绝；
- 第749–765行覆盖未应用generation时失败。

因此当前接口采用“整批成功/整批失败”的设计，不是逐event部分成功。返回`ack_count: acks.length`只反映请求长度，不能解释为新增行数或逐条接受数。

但现有mock的rollback只在特定ACK batch路径中模拟；没有真实D1事务验证，也没有多event中途某一INSERT约束失败的真实D1测试。

## 6. 候选DDL的约束事实

候选migration：`tools/database_migrations/candidate_migrations/APP-GROUP-SYNC-002.sql`：
- `app_device_catalog_event_acks`主键`(device_id,event_id)`；
- 复合外键`(event_id,admin_user_id,generation)`指向append-only event；
- `trg_app_device_event_ack_validate`要求事件是精确tombstone、ACK时间达到delete_after、设备已应用对应generation；
- ACK表有禁止UPDATE/DELETE触发器；
- 没有已读到的trigger或constraint要求冲突重放的result_hash与首次值相同，因为INSERT OR IGNORE根本不会触发UPDATE。

该migration明确标记candidate-only，不得执行到真实D1。历史Staging schema snapshot不包含该候选表，不能作为已部署证据。

## 7. 安全的后续修复候选（未实施）

在APP DEV-A2 H3持久化语义核实后，可评审以下最小服务端改动：

1. 保持`(device_id,event_id)`唯一键与ACK append-only，不更新既有ACK。
2. 对每个event，在同一D1 batch中加入冲突断言：若同device/event已有ACK，要求其admin_user_id、generation、result_hash与本次完全一致；若result_hash不同则让整批fail closed，并返回明确冲突码（例如`ACK_RESULT_HASH_CONFLICT`）。断言必须位于batch内，不能只做batch前SELECT，以免并发竞态。
3. 相同hash重放继续幂等成功；首次ACK仍插入一次。
4. 将`ack_count`定义明确：要么保留并改名/说明为requested_ack_count；要么返回逐event结果（accepted/already_acked/conflict），不能把请求长度伪装成新增数。真实D1 batch result meta.changes语义须先验证。
5. H2同generation异snapshot_hash另设独立兼容决策，不能顺手混入H3 patch。
6. 若APP允许历史客户端不持久化H3 hash、重启后重新生成不同值，先修APP端持久化/重试，再启用服务端冲突拒绝；否则可能把旧客户端合法重试永久卡住。
7. 保持所有event ACK与applied progress同一原子batch；不要拆成每event独立提交，否则会改变整批原子语义。

以上仅为候选设计，不是批准实施方案。本批没有修改代码。

## 8. 必需的回归测试矩阵（下一轮实施前）

- A1：首次event ACK写入，返回新建/接受。
- A2：同device/event、同admin/generation/hash重放，幂等成功，数据库仍1行。
- A3：同device/event、不同result_hash重放，409明确冲突，原hash不变。
- A4：同device/event但generation/admin不匹配，fail closed。
- A5：同批两个event，一个为已存在同hash、另一个为新event，整批成功且逐条状态准确。
- A6：同批包含异hash冲突，整批回滚；applied progress也不得推进。
- A7：同批第二个event的deadline/assert失败，第一个新event也不得留下ACK。
- A8：同event并发/交错重试A/A与A/B，最终只保留一个hash，A/B必定得到冲突结果。
- A9：同generation同snapshot_hash重放；H2状态不倒退。
- A10：同generation异snapshot_hash，按APP canonicalization/version兼容决策验证，不与H3混测。
- A11：不同device对同一event分别ACK，彼此隔离。
- A12：同设备不同管理员同名资源/不同event，scope严格隔离。
- A13：ACK前置deadline、generation、device entitlement/FREE scope边界回归。
- A14：APP进程重启后重试pending H3，必须复用持久化的同一event result bytes/hash。

## 9. 证据状态与测试边界

- 候选Worker HEAD仍为`45fab8d9034f32651a862c93569e14db6b943c69`。
- 最新Actions run仍为#292 / `46282341528` SUCCESS，head匹配候选HEAD；本批只重新查询workflow runs元数据，没有重跑CI。
- 既有#292证据不覆盖本批新发现的异hash冲突行为；当前测试文件确实缺少该用例。
- 未运行Node/SQLite新测试、Android Gradle/Room/真机、真实D1/Worker runtime、Staging/生产。

## 10. 下一批首要任务

1. 先寻找DEV-A2源码是否有新可读证据；不得将原始6.00.50基线当作DEV-A2，也不要求用户重复上传。
2. 若仍无APP源码，先只读核对APP DEV-A2实施记录/协议对H3 result hash持久化和重试的明确约定；未能证明稳定重试前，不启用异hash409。
3. 将A1–A14转为候选Worker隔离SQLite/handler测试方案；先证明测试替身能保存result_hash并模拟唯一键冲突与batch rollback。
4. 单独记录H2同generation异snapshot_hash覆盖问题，等待H1/H2协议决策。
5. 保持候选分支，不merge/deploy，不连接真实D1。

## 11. 回滚/影响

本批仅新增/更新审计文档；无业务数据写入。若文档结论有误，revert本批文档提交即可。无代码回滚、无数据库回滚事项。
