# 星跃 Worker49 第717批｜Owner-transfer 精确 SQL 与 H2/H3 结果契约审计

- 日期：2026-11-30
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-717
- main 起始 HEAD：`b550a0fe9dca75ad6c043206f1002779c9001e29`
- Worker 候选 HEAD：`69e6d87861c065d03075be92b98b7bd32f7e8679`
- compare：`diverged`；candidate ahead 894 / behind 611；merge base `665c978e4e8d847d6700217175187e3c5a5c7c52`；132项文件差异。
- 状态：`OWNER_TRANSFER_SQL_SEQUENCE_SPECIFIED / D1_BIND_LIMIT_BUG_FOUND / RACE_PATCH_DIFFS_SPECIFIED / H2_H3_ERROR_AND_RESULT_CONTRACT_REFINED / NO_CHERRY_PICK`

## 1. 本批重新读取与关键证据

重新读取 AGENTS、README、V2.5功能基线、目录归类规范、工具可靠性总方案、Batch77准入契约、最新接手卡、开发进度、第716批报告/会话及 APP DEV-A2 同步实施记录。实时核对 main/candidate compare。

候选关键文件：
- Worker.js blob：`5d766c2d9c4901aa894839a6645096f1bd6de9b8`
- owner-transfer SQL plan：`c44bba356e4f4f41aed4ab167f590b583c33a511`
- owner-transfer adapter：`66c28fbb07abf9f9c6867f09e1dfd1719860b870`
- APP-GROUP-SYNC-002 migration：`6fd62f714d28aa867a55d98aa3f44a57b13db23e`
- DEV-A2实施记录：`docs/app/versions/6.00.50/APP_动态分组A+B_DEV-A2_APP动态同步主链路实施记录_2026-11-29.md`

本批只读静态审查、协议/SQL设计及官方D1文档核验；未执行测试或SQL。

## 2. 新发现：owner-transfer 当前 CAS statement 超过 D1 单条语句 bind 上限

候选 `buildCardOwnerTransferStatements` 当前首条 assert：
- 固定基础绑定 10 个；
- 每条 entitlement 追加 8 个绑定；
- 每条 active mapping 追加 5 个绑定；
- 总绑定数公式：`10 + 8E + 5M`。

候选代码允许 entitlement 最多1000条、mapping最多100条，但 D1 官方限制为**每条 SQL statement 最多100个 bound parameters**。因此：
- 仅12条 entitlement、0 mapping 时即为106个绑定，已超过限制；
- 11条 entitlement + 1条 mapping 为103个绑定；
- 0 entitlement + 18条 mapping 为100个绑定，达到上限；
- 更高数量虽通过当前 plan 的输入校验，却不能通过 D1 statement 参数上限。

这是候选实现的真实D1兼容性阻断，不能只通过把批次拆开解决，因为CAS与业务写仍需同一原子事务。

### 2.1 推荐最小修复

把逐行展开的 `entitlementChecks` / `mappingChecks` 改为**每类快照一个 JSON bind**，由 `json_each(?)` 对照：

- entitlements：保留 count 相等；再检查当前 card 下不存在任何一行无法在 entitlement JSON snapshot 中按 id、admin_user_id、device_id、starts_at、expires_at、purge_at、status 全字段匹配。
- mappings：保留 active mapping count 相等；再检查当前 card 下不存在任何一行无法在 mapping JSON snapshot 中按 id、card_id、admin_user_id、group_id、status、group admin_user_id、group mode 全字段匹配。
- oldAdmin groups、targetAdmin groups：每边各保留 count 相等 + anti-join 精确集合检查，各使用一个 JSON snapshot bind。
- card、target admin、session 的原有身份/状态条件继续保留。

这样 assert 的绑定数与 E/M/分组数量无关，固定在远低于100的范围；JSON snapshot 本身必须受 D1 最大字符串/行大小 2,000,000 bytes 限制，并对序列化字节数做本地输入校验。不要把“参数数量修复”误称为已通过 D1。

## 3. Owner-transfer 双边 refresh 精确 statement 顺序草案

### 3.1 Batch 外只读预取

adapter 在既有 card/target/entitlement/mapping 读取基础上，再读取：
- oldAdmin 完整 `app_groups`：`SELECT id AS group_id, admin_user_id ... WHERE admin_user_id=? ORDER BY id`；
- targetAdmin 完整 `app_groups`：同样排序；
- 不筛 mode/enabled；PUBLIC、ASSIGNED、FREE、CARD、enabled/disabled group 均进入集合；
- 两边快照均含 group_id/admin_user_id，按 group_id 排序；分别生成独立 event IDs。
- 旧卡 active mapping 仍单独用于撤销和history，不再用 mapping group IDs 代替管理员完整目录快照。

### 3.2 单一 D1 batch 顺序

推荐实现顺序（全部一个 `db.batch(statements)`）：

| 顺序 | statement | 目的/失败效果 |
|---|---|---|
| 0 | 合并 CAS assert | card状态、target admin、super-admin session、entitlement完整快照、mapping完整快照、old/new admin完整group集合均必须与预读一致；任一变化立即终止 |
| 1 | 插入 owner-transfer idempotency request | 唯一键竞争由数据库裁决 |
| 2 | `changes()=1` assert | 并发重复请求失败，adapter随后按原key读取已提交receipt并回放 |
| 3 | active mappings软撤销 | 只撤销当前card + oldAdmin + active |
| 4 | mapping changes count assert | 必须精确等于预读mapping数 |
| 5..(5+M-1) | 每条mapping写history | 旧管理员归属历史不迁移 |
| 后续 | card owner CAS update | oldAdmin→targetAdmin，保留原status/manual_disabled/expires_at条件 |
| 后续 | card changes assert | 必须恰好1行 |
| 后续 | 所有关联entitlements admin_user_id更新 | 只更新当前card + oldAdmin |
| 后续 | entitlement changes count assert | 必须恰好等于预读E |
| 后续 | oldAdmin state初始化 | `INSERT ... ON CONFLICT DO NOTHING`；即使old组为空也执行 |
| 后续 | targetAdmin state初始化 | 同上，即使target组为空也执行 |
| 后续 | oldAdmin group events | 按group_id逐条插入完整快照upsert event |
| 后续 | targetAdmin group events | 按group_id逐条插入完整快照upsert event |
| 倒数2 | audit insert | 只记必要的管理员/card引用和计数，不写card code/token |
| 最后 | final owner/entitlement count SELECT | adapter验证最终card owner与entitlement数 |

预计 statement 数：`13 + M + G_old + G_new`（M为active mapping数；G_old/G_new为两管理员group数；不含未来额外receipt查询）。最终实现必须由代码中的显式index map生成，不能靠手算固定偏移。

### 3.3 generation trigger 顺序

APP-GROUP-SYNC-002：
- BEFORE INSERT要求event generation等于当前state generation+1；
- AFTER INSERT把state current_generation推进到NEW.generation。

因此必须维持**每个group一条独立INSERT statement**，并在同一个D1 batch内顺序执行。先初始化两个state row，再依次写oldAdmin events、targetAdmin events；同一管理员下一条INSERT会读取上一条trigger推进后的current_generation。不要把多个group压成无ORDER BY保证的bulk INSERT；也不要把两边拆成两个batch。

event payload建议只放目录刷新所需的非敏感原因/范围字段，例如`reason=card_owner_transferred`、`visibility_scope_changed=true`、旧/新管理员标识；不得放card code、entitlement token或其他凭证。是否携带card内部ID须经APP响应暴露面审查，不是generation正确性的必要条件。

若某一侧group集合为空：仍初始化state row，不伪造group event，也不强行推进generation。APP端通过完整快照的admin scope metadata识别scope新增/移除；不能仅依赖该管理员的event log。

### 3.4 D1 batch大小与执行边界

核对 Cloudflare 官方 D1 Limits（2026-11-20更新）、D1Database.batch 和 D1Result 文档：
- https://developers.cloudflare.com/d1/platform/limits/
- https://developers.cloudflare.com/d1/worker-api/d1-database/
- https://developers.cloudflare.com/d1/worker-api/return-object/
- 官方 limits 当前没有公布一个固定的 batch statement 数量上限；文档举例说明单次batch可包含2000条statement。
- batch内每条statement仍分别受单条限制：SQL文本100KB、绑定参数100、字符串/BLOB/行大小2,000,000 bytes等。
- 整个batch请求受30秒查询执行/请求时限约束；Worker CPU/内存也仍适用。
- D1 batch保证statement按数组顺序串行执行，任一statement失败会中止并回滚整个batch，结果数组按输入statement顺序对应。

因此不能写死“D1最多100条/1000条batch statements”。owner transfer应按`13+M+G_old+G_new`计算、限制JSON snapshot字节数，并基于真实业务最大group规模做离线性能压测；在group数量上限/30秒最坏情况未测定前，不应宣称可无界处理。若需要业务硬上限，须由产品规则和实测共同确定，不由本批凭空设数。

## 4. 四个竞态路径最小补丁 diff 设计

以下均为设计，未修改Worker.js。

### 4.1 userAppGroupsRoute PUT

当前：batch外`own(id)`读完整group；batch内UPDATE只按id/admin条件；后续无条件发group upsert event。card→非card的active mapping检查也在batch外。

最小补丁：
1. 在batch首部加group完整快照CAS：id/admin_user_id/name/mode/enabled/sort/created_at与预读值一致。
2. 若mode从card改为非card，在同一batch加入`NOT EXISTS active app_card_group_mappings`断言；原batch外history检查保留为快速拒绝，但不作为最终授权。
3. UPDATE WHERE带上预读旧字段CAS。
4. UPDATE后立即加`assertStmt(changes()=1)`，再追加catalog event和audit。
5. 明确记录`updateIndex`；现有`updated[0]`不能在新增guard后继续当作UPDATE结果索引。
6. assert失败映射409 `APP_GROUP_STATE_CHANGED`；整批回滚，不产生孤儿event。

### 4.2 userAppGroupsRoute member POST

当前：batch外own group；批内`INSERT OR IGNORE ... SELECT ... WHERE EXISTS`，没有批内group/admin assert，之后无条件event。

最小补丁：
1. batch首部加入`EXISTS app_groups(id,admin_user_id)`断言。
2. 将宽泛`INSERT OR IGNORE`收窄为准确的成员唯一冲突处理（前提是先核实成员表唯一键）。
3. 若保留重复POST幂等成功，应显式区分inserted/replayed；只在实际新增时写catalog event/audit。实现时要确保state初始化语句不会覆盖`changes()`所指的成员INSERT结果。
4. 至少先落实group存在assert，保证并发删除先提交时batch直接失败，不再写upsert event。
5. 返回201/200语义须与真实inserted/replayed状态一致。

### 4.3 userAppGroupsRoute source POST

当前：batch外验证`source_ownership(source_id,user_id)`；`catalogPlan.guard`只复核group归属和app_group_sources关系快照；批内INSERT虽含ownership EXISTS，但ownership不存在时INSERT可能0行，后续目录事件仍无条件执行。

最小补丁：
1. 在同一batch、catalog event之前加入`EXISTS source_ownership WHERE source_id=? AND user_id=?`断言。
2. 同时保留group/admin与app_group_sources快照guard。
3. INSERT改为精确冲突处理，之后检查`changes()=1`；若已有关系按幂等路径处理，不重复生成事件。
4. 事件、节点upsert与关联关系必须同batch；任何guard失败整批回滚并返回409/404的稳定业务码。
5. 不能只依赖INSERT中的WHERE EXISTS，因为它把权限状态失效转化为0行写入，并不会自动中止后续event statement。

### 4.4 userAppCardsRoute activated-card disable

当前：batch外读card的status/activated_at/used_at；若已激活/使用则预读admin完整groups；批内UPDATE只按id/admin条件，无card快照CAS与changes assert，后续event无条件。

最小补丁：
1. 预读字段扩展到`status, activated_at, used_at, manual_disabled, expires_at`。
2. 若已经manual_disabled=1，按幂等no-op处理，不重复推进generation/audit。
3. 否则batch首部加card存在/owner/状态/激活/使用/过期/disabled全字段CAS，并保留admin group snapshot guard。
4. UPDATE WHERE重复相同旧值条件；紧接`assertStmt(changes()=1)`。
5. 再写admin-wide group events和audit；明确update result index。
6. CAS失败映射409 `CARD_STATE_CHANGED`；若卡片在batch前已转移或删除，不能向旧admin错误发event。

## 5. H2/H3完整statement与结果契约

### 5.1 H2 applied generation

当前Worker在每个applied admin上执行：
- batch外读取server generation；
- batch内通用assert（server generation仍不低于incoming，stored applied_generation不能更高）；
- UPSERT允许`excluded.applied_generation >= stored.applied_generation`，同代不同hash仍覆盖。

目标语义：
- 新行：允许；
- 更高generation：推进；
- 同generation同snapshot_hash：幂等，只更新last_seen_at，不改变last_applied_at/hash；
- 同generation异snapshot_hash：409 `APP_SNAPSHOT_HASH_CONFLICT`；
- 低generation：409，禁止回退。

建议语句：
1. 同batch保留server current_generation上界与stored generation不高于incoming的assert。
2. 增加数据库原子hash冲突保护：新候选migration单独增加`BEFORE UPDATE OF applied_generation,snapshot_hash` trigger；当`NEW.applied_generation=OLD.applied_generation AND NEW.snapshot_hash<>OLD.snapshot_hash`时`RAISE(ABORT,'APP_SNAPSHOT_HASH_CONFLICT')`。
3. UPSERT的WHERE暂保留`excluded.applied_generation >= stored.applied_generation`，使同代异hash进入UPDATE trigger并被拒绝；不能改成只允许同hash，否则冲突会变成0 changes静默no-op。
4. `last_applied_at`仅在generation严格推进时更新；同代同hash replay只更新`last_seen_at`。
5. trigger缺失/旧schema时必须fail closed；先通过schema readiness检查确认新trigger存在，再开放该语义。

### 5.2 H3 tombstone event ACK

当前Worker每条ACK：
- batch外读event；
- 验证scope、tombstone、generation、delete_after；
- batch内重验event deadline及device applied_generation；
- 使用`INSERT OR IGNORE`写ACK；
- catch仅映射assert/tombstone/generation错误为`ACK_STATE_CHANGED`；没有`ACK_RESULT_HASH_CONFLICT`专门映射。

目标语义：
- 首次ACK：新增；
- 同device/event且admin、generation、result_hash全相同：replay；
- 同device/event但上述任一字段不同：409 `ACK_RESULT_HASH_CONFLICT`；
- 事件身份、设备scope、tombstone、期限、applied generation仍按当前严格规则验证。

建议语句：
1. 保留同batch event identity/deadline/applied-generation断言。
2. 新候选migration单独增加ACK BEFORE INSERT trigger：同device/event已有行，且admin、generation或result_hash任一不同，`RAISE(ABORT,'ACK_RESULT_HASH_CONFLICT')`。
3. Worker写入改成精确`ON CONFLICT(device_id,event_id) DO NOTHING`，不使用宽泛`INSERT OR IGNORE`。
4. 完全一致重放由唯一键DO NOTHING，不覆盖首次acked_at/result_hash。
5. trigger与Worker必须同版本上线；缺trigger时fail closed，不能仅靠batch外SELECT。

### 5.3 错误映射设计

当前`assertStmt`以`json_extract('assert-failed','$')`制造SQLite malformed JSON错误；不同assert的错误通常无法从这个通用错误文本可靠区分。

推荐：
- hash冲突由专用SQLite trigger的`RAISE(ABORT,'APP_SNAPSHOT_HASH_CONFLICT')` / `RAISE(ABORT,'ACK_RESULT_HASH_CONFLICT')`提供稳定内部marker；
- Worker catch仅匹配这两个精确marker并返回对应409稳定code；
- 通用assert失败继续映射`ACK_STATE_CHANGED`或对应业务状态409；
- 未识别D1/约束/网络异常保持通用500/503，不把SQL、trigger原文、hash回显给APP；
- marker传播格式仍须在隔离SQLite与获准D1 runtime分别验证，不能仅凭本地SQLite断言Cloudflare包装一致。

因此H2/H3需要一个新的候选后续migration（建议`APP-GROUP-SYNC-003.sql`）增加两个hash冲突trigger；保留002历史文件不覆盖。该migration本批未创建、未执行。

### 5.4 ACK结果索引与计数

构建statements时同步记录：
- `h2UpsertIndexes[]`：每个admin progress UPSERT在batch中的精确index；
- `h3InsertIndexes[]`：每个event ACK INSERT在batch中的精确index；
- `ackEventIds[]`：与H3 insert index一一对应，仅存非敏感内部ID；
- `statementCount`：构建完成后冻结，供返回结果长度校验。

batch成功后：
1. 要求results数组长度等于statementCount；
2. 每个H3 insert result必须有有限整数`meta.changes`且只能为0或1；
3. `ack_inserted_count = sum(changes)`；
4. `ack_replayed_count = ack_requested_count - ack_inserted_count`；
5. 若result缺失、changes缺失或超出0/1，返回503 `ACK_RESULT_UNCONFIRMED`，不得猜0，也不得让APP把本批标记confirmed。

Cloudflare D1官方D1Result定义包含每条语句的`meta.changes`；batch返回数组按输入statement顺序排列。ACK表触发器仅校验、不额外写行时，可用对应insert index的changes计数。

**向后兼容：**当前`ack_count`是请求数组长度，尚无可读DEV-A2 DTO源码证明APP是否依赖它。实施前建议先保留旧`ack_count`语义，新增`ack_requested_count`、`ack_inserted_count`、`ack_replayed_count`；待APP响应解析核验后，再决定是否在协议版本内重定义`ack_count`。不要静默改变旧字段含义。

## 6. DEV-A2 hash稳定性证据复核

本批在main检索并回读第684、685、686、695、698批相关审计及DEV-A2实施记录：
- DEV-A2实施记录可证明Room快照事务提交后才ACK、WorkManager延迟清理、ACK重试流程；
- 但DEV-A2 ZIP/PATCH本体在仓库当前可读证据仍未出现，不能检查Kotlin canonicalizer、H3 cleanup outcome持久化字段、canonicalization version或Room重启恢复；
- 第686/698批要求H1/H2/H3分域版本、字段白名单、排序/UTF-8/null规则、固定向量；没有最终冻结规范；
- 第695批要求pending event跨进程重启/WorkManager重排/HTTP响应丢失后复用持久化原hash，当前仍无源码证据。

结论：H3跨重启同event hash稳定性**未证明**；H1/H2 canonical bytes也未冻结。不得现在启用异hash409、不得自行猜canonicalization算法、不得单边改APP DTO。

## 7. 本批测试矩阵（未运行）

### Owner transfer
- old/new group集合：两边均空、仅old有、仅new有、两边都有；
- group模式覆盖PUBLIC/ASSIGNED/FREE/CARD，enabled与disabled；
- mapping 0/1/100边界；entitlement 0/11/12/1000边界；
- 断言CAS bind count固定小于100；JSON snapshot byte size门禁；
- old/new group并发增删、entitlement字段变化、mapping变化、session撤销，任一失败整批回滚；
- old/new event逐条generation连续；空集合仅初始化state；
- card/entitlement owner、mapping history、audit、idempotency receipt与两个目录generation全部原子。

### 四处竞态
- PUT vs group delete / group mode改动 / active card mapping新增；
- member POST vs group delete / 重复member POST；
- source ownership revoke vs source attach / 已attach重复请求；
- activated-card disable vs owner transfer / card delete / 重复disable；
- 注入event失败，确认业务mutation与audit整批回滚。

### H2/H3
- H2首次、高代、同代同hash、同代异hash、低代、不同admin隔离、并发异hash；
- H3首次、同hash replay、异hash、admin/generation mismatch、跨设备、非tombstone、deadline未到、applied generation不足、混合batch中一条失败全回滚；
- D1 result index/changes计数、response旧字段兼容、缺失meta结果失败关闭。

SQLite只验证SQLite兼容和单连接顺序；不能证明D1真实并发/trigger包装。Miniflare/workerd仍须先有OS级禁网隔离。真实D1仍受Batch77 default-deny。

## 8. 本批结论与执行边界

- 新发现候选owner-transfer assert按当前允许的E/M规模可超过D1每条SQL最多100 bind parameters，必须先改成固定数量JSON snapshot binds。
- owner-transfer双边完整group refresh已细化到单batch语句序列；D1逐条statement trigger顺序与结果索引有官方契约支持。
- 四条竞态路径均有最小补丁设计，未修改源码。
- H2/H3建议专用RAISE触发器提供可映射冲突码，须新增候选migration 003；ACK计数建议先新增字段保持旧字段兼容。
- DEV-A2实际hash实现仍不可读，H3跨重启hash稳定性未证明。

未修改业务Worker/API/APP/DDL/test/workflow；未执行SQL/migration；未运行Node/SQLite/Miniflare/workerd；未连接真实D1；未访问/修改Secrets/bindings；未cherry-pick/merge/部署。Batch77 default-deny持续有效。

## 9. 第718批优先任务

1. 将owner-transfer固定JSON CAS的SQL/bind顺序整理成逐占位符表，并静态复核每条语句均≤100 binds、每个JSON快照字节边界。
2. 为两个hash trigger形成候选migration 003草案及SQLite fixture设计；核对D1/SQLite trigger错误marker传播，不执行。
3. 检查四个竞态补丁设计是否遗漏userAppGroupsRoute其余PUT字段、card-group history和source node event快照边界。
4. 汇总ACK/GET V2/event producers的main最小移植单元；继续禁止整体merge/cherry-pick，除非另行完成独立复核与授权。
