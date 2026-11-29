# 第699批｜Worker ACK整批回滚Mock修正与H1/H2/H3向量Schema规范

- 日期：2026-11-30
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-699
- 性质：候选分支测试模型修正、ACK失败路径回归测试、hash向量fixture规范；不改Worker业务实现/API/DDL
- main分支：本批所有文档写入后均已read-back核验；最终分支HEAD以仓库当前main为准（本报告元数据修订提交会继续推进HEAD）
- Worker候选分支：`feature/starjump-worker-dynamic-groups-ab`
- Worker候选最终HEAD：`5352cacd0018ec6e569463719392cbb408dbb5c3`
- APP候选分支：`feature/starjump-app-650-dynamic-groups-ab`
- APP候选HEAD：`bcb4a9b42ea59c59e734a20dfb48cca29ec58c89`

## 1. 本批结论

1. 第697批后ACK mock的batch失败回滚只恢复`eventAckRows`，没有恢复`deviceAdminSyncState`。这意味着既有“整批回滚”测试遗漏了H2内存状态，测试模型不完整。
2. 本批修正mock：ACK batch开始时同时快照event ACK Map和H2 sync-state Map；批次失败时恢复二者，并回滚本批写入记录。
3. 新增故障注入：指定第二条ACK INSERT失败；验证第一条事件ACK和同批H2 generation推进全部回滚，旧H2代次与旧snapshot_hash保持不变。
4. 修正后的Worker候选CI通过：handler integration 157/157、adapter 15/15、Worker/adapter语法检查通过；Lifecycle V2 SQLite-only全工作流通过。
5. 新增H1/H2/H3固定向量JSON Schema及目录规范；当前没有填入任何猜测的canonical bytes或golden SHA。Verified向量必须同时附APP与Worker独立源码/测试证据。
6. 以上是mock与CI证据，不是Cloudflare D1原子事务的实证；不能把mock回滚模拟描述成真实D1验证。
7. 未修改Worker.js、APP源码、DDL/API、Secrets/bindings；未merge/deploy；H1/H2/H3仍未冻结，DEV-A2真实源码证据仍未补齐。

## 2. 本批发现：原mock回滚不完整

文件：`backend/worker/V2.5-DEV-B1-CORE-AUTH-49/worker-handler.integration.test.mjs`

第697批已有mock的`batch(statements)`在ACK batch失败时：
- 截断本批`writes`；
- 恢复`eventAckRows`；
- 没有恢复`deviceAdminSyncState`。

但ACK handler先提交H2 applied-generation upsert，再处理H3 event ACK INSERT。若后续ACK statement失败，D1整批应回滚前面的H2 upsert；原mock却会留下H2 Map的新值。因此原有测试虽然检查了writes和ACK Map，却没有覆盖mock内存状态的完整回滚。

本批把`deviceAdminSyncState`也纳入batch前快照，并在失败时恢复。

## 3. 本批代码修改（仅候选分支测试）

路径：`backend/worker/V2.5-DEV-B1-CORE-AUTH-49/worker-handler.integration.test.mjs`

候选分支提交：
- Commit：`5352cacd0018ec6e569463719392cbb408dbb5c3`
- Blob：`9d2a341b0723aed7e581e0a5e72eab39663a907f`

变更：
1. 新增mock故障注入参数`failAckInsertEventId`，仅对指定event的ACK INSERT模拟失败。
2. ACK batch开始时深拷贝`deviceAdminSyncState`。
3. ACK batch失败时恢复H2 sync-state Map以及事件ACK Map，并移除该batch已记录的writes。
4. 强化既有`mixed applied-generation and event ACK batch rolls back every write on assertion failure`测试，增加H2状态断言。
5. 新增`ACK batch rolls back H2 and earlier event receipts when a later event insert fails`：
   - 预置设备H2代次2及旧hash；
   - 同一batch先把H2推进到代次4；
   - 第一条H3 event ACK模拟成功；
   - 第二条H3 event ACK故障；
   - 断言HTTP失败、第一条event ACK不残留、H2恢复代次2及原hash、batch writes不残留。

未修改：
- `Worker.js`业务处理器、SQL、ACK响应字段、H2 upsert语义、H3 INSERT语义。
- APP源码、D1 migration/schema、API合同、生产Secrets/bindings。

## 4. CI真实结果

代码提交：`5352cacd0018ec6e569463719392cbb408dbb5c3`

### Worker Auth49 Tests
- Run：`46290588041`
- Job：`141433063388`
- 结论：SUCCESS
- Worker ES module syntax：PASS
- Adapter syntax：PASS
- Adapter tests：15/15 PASS，0 fail，0 skipped
- Worker handler integration：157/157 PASS，0 fail，0 skipped
- 新增回归测试：`ACK batch rolls back H2 and earlier event receipts when a later event insert fails`，PASS
- 强化的混合H2/H3 assertion rollback测试：PASS

### Lifecycle Schema V2
- Run：`46290588038`
- Job：`141433063025`
- 结论：SUCCESS
- 本地migration runner安全测试、隔离SQLite schema invariants、Worker bulk catalog SQL、CARD mapping/owner transfer测试、Worker handler集成测试、动态分组排序隔离SQLite测试均通过。

边界：Lifecycle V2使用隔离SQLite；Worker Auth49使用mock DB。以上均不是Cloudflare真实D1事务测试、线上Worker runtime测试或生产验证。

## 5. H1/H2/H3固定向量目录规范

新增：
- `docs/protocols/app-groups-v2/hash-vectors/README.md`
- `docs/protocols/app-groups-v2/hash-vectors/vector.schema.json`

Schema采用JSON Schema Draft 2020-12。要求：
- vector按H1/H2/H3分类，ID前缀一致。
- 未冻结算法的`canonicalization_version`必须为null，不提前编造版本号。
- pending fixture不允许填入预期canonical bytes或SHA。
- verified fixture必须提供原始canonical bytes的hex、SHA-256和至少两份独立证据。
- verified证据必须分别包含APP和Worker实现，记录commit SHA、源码路径、测试路径、测试名和验证时间。
- canonical bytes先逐字节比对，再比较SHA-256。
- 不把mock、SQLite-only或文档样例当作APP/Worker双端实现证据。

尚未创建任何实际H1/H2/H3黄金向量，因为APP真实canonicalizer和字段合同尚未取得。

## 6. 本批读取与版本核验

- 读取根目录`AGENTS.md`、`README.md`、功能基线、开发进度、最新接手卡、工具可靠性总方案。
- 读取Worker候选`Worker.js` ACK handler及`worker-handler.integration.test.mjs` batch/mock/ACK测试实现。
- 读取Worker Auth49 workflow。
- 读取后核对分支HEAD：
  - Worker：`5352cacd0018ec6e569463719392cbb408dbb5c3`
  - APP：`bcb4a9b42ea59c59e734a20dfb48cca29ec58c89`
- 未发现新的APP DEV-A2源码/Artifact证据线索；未重复旧路径/PR/Library搜索，也未要求用户重新上传。

## 7. 未完成事项与风险

1. D1真实batch事务原子性、约束冲突、并发重放仍未验证。
2. H1/H2/H3 canonical bytes、字段白名单、排序、Unicode/null/数字/URI处理和版本域未冻结。
3. APP-E01..E12关键源码证据，尤其H3 hash持久化及跨重启同hash重试，仍未取得可读源码证明；不能推断APP一定没有实现。
4. ACK逐事件receipt仍是提案，未改变旧schema_version=2响应。
5. 异hash409与H2同代异hash规则继续保持不实施。
6. Worker PR #2仍未合并、未部署；APP候选仍未完成Gradle/Room/真机验收。

## 8. 回滚

本批Worker候选只有一个测试文件提交`5352cacd0018ec6e569463719392cbb408dbb5c3`。如需回滚该测试改动，可revert此commit；不涉及Worker.js、APP或数据库数据。
本批main新增的向量规范和批次归档文档如需撤回，单独revert对应main文档commit；不影响业务实现。

## 9. 第700批唯一优先

1. 不重复DEV-A2旧路径搜索。若有新源码/Artifact证据，先核验本体、SHA、解压目录和版本差异，再完成APP-E01..E12证据定位。
2. 无新APP证据时，审查Worker ACK冲突语义的D1可实现性：唯一键、同device/event异hash、同代H2冲突、原子batch失败和并发事务；仅形成SQL方案与隔离测试，不改handler业务行为。
3. 对本批mock回滚补丁做代码复读，确认仅ACK batch恢复新增Map，不改变其他handler测试行为。
4. 继续不实施异hash409/H2同代异hash拒绝，不修改真实D1，不部署、不merge。
