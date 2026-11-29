# 第699批会话记录｜ACK整批回滚Mock修正与Hash向量Schema规范

- 日期：2026-11-30
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-699
- 报告：`docs/audits/StarJump_Worker49_ACK整批回滚Mock修正与H1H2H3向量Schema规范_第699批_2026-11-30.md`
- Worker候选commit：`5352cacd0018ec6e569463719392cbb408dbb5c3`
- Worker候选HEAD：`5352cacd0018ec6e569463719392cbb408dbb5c3`
- APP候选HEAD：`bcb4a9b42ea59c59e734a20dfb48cca29ec58c89`

## 1. 目标与实际发现

按第698批接手要求，审查ACK-C01..C10候选mock测试的整批回滚模型，并建立H1/H2/H3向量schema规范。

读取Worker候选`Worker.js`及`worker-handler.integration.test.mjs`后发现：mock batch失败时恢复event ACK Map和writes，但未恢复`deviceAdminSyncState`。handler在同一批次内先执行H2 upsert，再执行H3 ACK；故障发生于后续H3写入时，旧mock可能留下已回滚批次的H2状态。

## 2. 实际修改

候选分支仅修改：
`backend/worker/V2.5-DEV-B1-CORE-AUTH-49/worker-handler.integration.test.mjs`

- 增加指定event ACK INSERT失败的故障注入。
- batch开始快照H2 sync-state Map。
- ACK batch失败时恢复H2 Map、event ACK Map及writes。
- 强化旧mixed assertion失败测试，明确断言H2状态无残留。
- 新增两事件测试：第一事件ACK写入后第二事件故障，验证首事件ACK和H2推进均回滚，旧H2代次/hash保留。

提交：`5352cacd0018ec6e569463719392cbb408dbb5c3`。

未改Worker.js、APP、DDL/API、Secrets/bindings。

## 3. CI

- Worker Auth49 Run `46290588041` / Job `141433063388` SUCCESS。
  - Worker syntax PASS
  - adapter syntax PASS
  - adapter 15/15 PASS
  - handler integration 157/157 PASS
  - 新增中途ACK insert失败整批回滚测试 PASS
- Lifecycle V2 Run `46290588038` / Job `141433063025` SUCCESS。
  - SQLite-only schema/migration/业务SQL及Worker集成/排序测试全部通过。

这些证据属于GitHub Actions上的Node mock与隔离SQLite；不证明真实D1 batch原子性或生产运行。

## 4. 新增向量规范

新增`docs/protocols/app-groups-v2/hash-vectors/vector.schema.json`及同目录README。
Schema要求verified向量具备APP与Worker两份独立证据；pending向量不允许填入预期canonical bytes/hash。未创建虚构的黄金hash。

## 5. 状态/未完成

- Worker候选HEAD：`5352cacd0018ec6e569463719392cbb408dbb5c3`。
- APP候选HEAD：`bcb4a9b42ea59c59e734a20dfb48cca29ec58c89`。
- H1/H2/H3仍未冻结；APP DEV-A2源码证据尤其H3持久化/重启复用仍未得到可读源码证明。
- ACK逐事件回执未实施；异hash409/H2同代异hash拒绝未实施。
- PR #2未合并，Worker未部署；APP未完成Gradle/Room/真机验证。
- 未连接真实D1、未运行真实Worker runtime、未部署Staging/生产。

## 6. 回滚与第700批

revert候选测试commit `5352cacd0018ec6e569463719392cbb408dbb5c3`即可回滚本批候选测试变更；main向量规范与文档可单独revert。

第700批：无新DEV-A2源码线索时不重复搜索；审查D1真实原子ACK冲突SQL可实现性与并发语义，先做SQL方案/隔离测试，不改handler业务行为。继续不实施异hash409/H2同代异hash拒绝、不改真实D1、不部署、不merge。
