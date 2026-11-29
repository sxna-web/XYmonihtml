# 第697批｜Worker49 H2同代快照摘要与ACK逐事件响应契约审计

- 日期：2026-11-30
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-697
- 性质：Worker候选分支只读协议审计 + 集成mock回归增强；不改变Worker handler、DDL或API业务语义
- main起始HEAD：`26866782df7dd45008a2c3fffa953d1b90fed3b7`
- Worker候选分支：`feature/starjump-worker-dynamic-groups-ab`
- Worker候选起始HEAD：`5e46f294fa07752633159dfe267a80562484a923`
- Worker候选最终HEAD：`537a2fa4108f815b9b654bf776d010b085b34edf`
- APP候选HEAD：`bcb4a9b42ea59c59e734a20dfb48cca29ec58c89`（未修改）
- 集成测试文件blob：`da73c898940cedf339030dad35444ffede49cb42`

## 1. 本批目标

审计两项独立协议面：
1. H2 applied-generation receipt：同一(device, admin, generation)再次提交不同snapshot_hash时当前Worker如何处理。
2. ACK逐事件确认/响应：当前API是否提供每个event的inserted/already-acked/conflict结果，ack_count是否代表持久化确认条数，以及请求内重复event_id行为。

本批只增强候选分支integration mock与测试；没有修改`Worker.js`、APP、migration/DDL、Secrets、真实数据库或部署配置。

## 2. H2当前源码行为

Worker文件：`backend/worker/V2.5-DEV-B1-CORE-AUTH-49/Worker.js`，函数`appGroupsAckForDevice()`。

applied_generations路径：
- 先校验admin处于设备授权scope，generation为安全整数且不超过当前服务端generation，snapshot_hash为64位小写hex。
- batch内assert要求服务端catalog state存在且generation不超界，并阻止设备已有applied_generation大于本次generation。
- 随后执行`INSERT ... ON CONFLICT(device_id,admin_user_id) DO UPDATE`。
- UPDATE条件为`excluded.applied_generation >= existing.applied_generation`；相等generation允许覆盖`snapshot_hash`及更新时间字段。
- 因此，同一generation不同hash目前可成功并以最后一次hash为准；更高generation可推进，较低generation应被前置batch断言阻止。

解释边界：
- 这是明确的源码行为，不足以单独断言数据损坏。H1字段白名单、canonicalization、APP在同generation重复提交时的hash稳定性仍未冻结；若摘要包含未受generation约束的字段，hash变化可能有不同含义。
- 在H1/H2双端规范与DEV-A2实际实现未核实前，不擅自把同代异hash改成409，也不以服务端现有upsert行为作为协议正确性证明。
- 建议最终契约：同admin/device/generation的snapshot_hash应具有明确且可复现的语义；若确认同一generation必须唯一对应同一摘要，则应采用batch内原子一致性断言（旧行不存在或旧hash相同），不能只靠前置SELECT。兼容性与客户端持久化证明通过后再实施。

## 3. ACK逐事件响应契约审计

当前Worker ACK：
- 请求最大100个applied_generations与100个acks；两者均空时拒绝。
- 请求内重复event_id在服务端循环中被拒绝，返回400 `DUPLICATE_ACK_EVENT`，不进入ACK写入batch。
- 每个event需在设备授权scope、精确匹配tombstone event及generation、达到delete_after，并验证设备已应用对应generation。
- 每个ACK写入`INSERT OR IGNORE`，表唯一键为(device_id,event_id)，保存首次result_hash；当前不读取/比较既有hash。
- 同hash重放和异hash重放均可能被唯一键忽略；异hash重放仍可能返回成功，旧hash不变。
- 混合请求中，旧event冲突被忽略并不妨碍新event插入。
- 成功响应仅返回`device_id`、`applied_admin_count`、`ack_count`；没有逐event receipt，也没有区分inserted/already-acked/hash-conflict。
- `ack_count = acks.length`，是请求条数，不是数据库新增ACK行数、逐event成功回执数或hash一致性证明。
- 应用代次写入与事件ACK写入放入同一个`db.batch`；handler对assert相关失败映射为409 `ACK_STATE_CHANGED`。mock能模拟有限回滚，但不证明真实D1原子性。

### 建议的向后兼容演进（未实施）

阶段0（当前保持）：
- 保留现有响应字段和行为，客户端不可把ack_count解释为逐事件持久化证明。
- 客户端只能在收到整体成功后按当前既有协议标记本批请求完成；若要做到逐事件确认，需要新响应字段或逐event查询能力。

阶段1（双端契约确认后）：
- 对ACK逐event返回稳定结果，例如event_id + status（inserted / already_acked）；若hash不一致，返回明确冲突而非静默忽略。
- 冲突检测必须在同一D1 batch中执行一致性断言，确保并发下旧hash不被覆盖，且冲突时整批行为有明确契约。
- 如继续使用整批原子性，任一event冲突应使同batch的applied progress与其他event ACK整体失败；不得返回部分成功却让APP误标整批完成。
- 可保持旧`ack_count`字段作为兼容请求计数，新增`ack_results`数组；或引入schema_version=3，需先盘点现有APP调用方。
- 实施前必须取得APP DEV-A2真实ACK DTO、pending持久化、Room事务、重启后重试语义和H3 canonicalization证据。

## 4. 本批实际修改与测试

仅修改：
`backend/worker/V2.5-DEV-B1-CORE-AUTH-49/worker-handler.integration.test.mjs`

- mock新增`deviceAdminSyncState` Map，按(device_id,admin_user_id)模拟upsert，保存applied_generation与snapshot_hash。
- 新增H2行为测试：同generation第二次提交不同snapshot_hash当前返回200，mock最终保存第二个hash。
- 新增ACK重复event_id输入测试：返回400 `DUPLICATE_ACK_EVENT`，且没有ACK INSERT batch。
- 新增ACK响应形状测试：只含聚合count和device_id，不提供逐event结果回执。
- 第696批的异hash重放/混合新旧event/跨设备隔离测试继续保留。
- 未修改Worker handler、SQL、DDL、API响应、APP源码或生产数据。

### CI过程与结果

第一次提交：
- HEAD：`ee26351abfa1906b92d2b27af5c657fc2da73399`
- Worker Actions Run `46289021854`失败，156项中155通过、1失败。
- 失败仅在新增重复event输入测试对`db.batches.length===0`的过宽断言：mock还记录了非ACK的请求批次；HTTP 400与`DUPLICATE_ACK_EVENT`断言已通过。
- 修正为只断言不存在包含ACK INSERT的batch，不改变业务代码。

最终提交：
- HEAD：`537a2fa4108f815b9b654bf776d010b085b34edf`
- Worker Auth49 Run `46289101899` / Job `141428370763`：SUCCESS。
- Worker ES module syntax PASS；adapter syntax PASS；adapter mock tests 15/15 PASS；Worker handler integration 156/156 PASS，0 fail、0 skipped。
- Lifecycle V2 workflow Run `46289101910` / Job `141428370528`：SUCCESS；SQLite-only schema及该workflow其余步骤通过。
- 两个run的head SHA均匹配最终候选HEAD。

## 5. 风险与待办

1. H2同代异hash覆盖为当前明确源码行为，但是否属于协议错误，取决于H1/H2 canonicalization与APP稳定重试语义；尚未冻结。
2. ACK response仅聚合计数，不能证明每个event都新增或hash一致；客户端若将ack_count理解成逐event确认会产生错误假设。
3. ACK异hash重放静默忽略仍是已知缺口；不实施409，直到APP DEV-A2 H3稳定持久化证据到位。
4. mock对upsert/ACK写入仅做有限状态模拟；不证明真实D1 transaction、触发器、约束或并发竞态。
5. DEV-A2可读Kotlin源码、Room实体/DAO、WorkManager重启重试、canonicalization版本与黄金向量仍未取得新证据。

## 6. 验证边界

已验证：GitHub文件read-back；Worker候选分支最终HEAD；Worker syntax、adapter syntax、15项adapter mock、156项handler integration；Lifecycle V2隔离schema workflow成功。

未验证：真实D1、Cloudflare Worker runtime、并发竞争、生产/Staging；APP Gradle、Room instrumentation、WorkManager进程重启、真机；H1/H2/H3双端hash一致性。

未执行：真实D1 DDL/DML、Secrets/bindings变更、Worker部署、PR合并、生产操作。

## 7. 回滚与下一批

- 回滚：revert本批候选分支测试文件commit `ee26351abfa1906b92d2b27af5c657fc2da73399`及修复commit `537a2fa4108f815b9b654bf776d010b085b34edf`，或恢复本批起始HEAD `5e46f294fa07752633159dfe267a80562484a923`。
- 下一批优先：整理H1/H2/H3跨端冻结所需的最小APP证据清单，并建立ACK响应V2兼容提案；如没有DEV-A2源码新证据，不重复旧路径扫描，不实施异hash409/同代异hash409。
- 用户无需重传已有资料，本批无需用户手动操作。
