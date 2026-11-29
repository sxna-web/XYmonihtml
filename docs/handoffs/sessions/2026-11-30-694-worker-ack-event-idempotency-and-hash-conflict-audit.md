# 第694批会话记录｜Worker49 V2 ACK逐事件幂等与摘要冲突审计

- 日期：2026-11-30
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-694
- 报告：`docs/audits/StarJump_Worker49_V2_ACK逐事件回执幂等与摘要冲突审计_第694批_2026-11-30.md`
- main起始HEAD：`c3ada95b13964bc53556199172fb5a123c7651b2`
- Worker候选HEAD：`45fab8d9034f32651a862c93569e14db6b943c69`
- APP候选HEAD：`bcb4a9b42ea59c59e734a20dfb48cca29ec58c89`

## 1. 任务与授权
按第693批接手卡继续审计Worker ACK同event重试、异hash冲突、多event部分失败和APP pending持久化兼容。用户未授权真实D1、部署、Secrets/bindings或PR merge；本批只读审计。

## 2. 实际读取
- AGENTS.md、README、功能基线、开发进度、最新接手卡、可靠性方案、第693批报告/会话；
- Worker候选分支Worker.js ACK handler（约6480–6613）；
- Worker integration test mock（约130–228）和ACK测试（约623–777）；
- 候选migration APP-GROUP-SYNC-002.sql；
- GitHub branches及Actions runs列表。

## 3. 主要结论
- ACK请求在batch前验证所有事件身份/scope/generation/deadline，之后将applied progress和全部event ACK语句一次性db.batch；断言失败返回409 ACK_STATE_CHANGED。
- 同event同hash重放因PRIMARY KEY(device_id,event_id)+INSERT OR IGNORE而幂等，现有测试只验证此情形。
- 同event异hash重放会静默忽略新INSERT，保留首次hash，但handler仍返回成功；没有比较已存result_hash，没有逐event结果回执。现有mock只保存device/event Set key，不保存hash，测试无法覆盖异hash冲突。
- ack_count是请求acks.length，不代表新增ACK行数或逐条确认结果。
- 候选APP-GROUP-SYNC-002表为(device_id,event_id)主键，复合外键保护admin/generation，ACK append-only triggers禁止UPDATE/DELETE；无异hash重放冲突比较规则。
- 相关H2问题：同device/admin/generation的UPSERT允许覆盖snapshot_hash；generation不倒退，但同代摘要可变。该问题与H3独立处理。
- 多event请求设计为整批成功/失败；mock只模拟ACK batch的有限rollback，不是真实D1事务证据。
- APP DEV-A2 canonicalizer和H3持久化retry源码仍不可读，因此暂不启用异hash409或修改接口回执。

## 4. 建议但未实施
- 后续APP H3持久化语义明确后，在同一batch中加入既有ACK hash一致性断言；相同hash重放成功、不同hash明确409；保持append-only。
- 增加逐event状态回执或将ack_count明确命名为请求条目数；不得误称新增数。
- 扩展A1–A14测试矩阵，覆盖异hash、混合batch回滚、并发A/A与A/B、H2同代异hash、跨设备/管理员隔离、APP重启后持久化重试。
- H2同generation异snapshot_hash单独决策，不能混入H3补丁。

## 5. 测试证据
- 最新Actions #292 / run 46282341528仍SUCCESS，head匹配Worker候选HEAD；本批只查询runs元数据，没有重跑。
- #292既有测试不能覆盖本批异hash冲突缺口。
- 本批没有运行新Node/SQLite/Android/Room/真机/真实D1/Worker runtime测试。

## 6. 文件更新
- 新增审计报告：`docs/audits/StarJump_Worker49_V2_ACK逐事件回执幂等与摘要冲突审计_第694批_2026-11-30.md`
- 新增会话记录：`docs/handoffs/sessions/2026-11-30-694-worker-ack-event-idempotency-and-hash-conflict-audit.md`
- 更新开发进度与最新AI接手卡。
- 未修改Worker/APP代码、测试、DDL/DML、Secrets/bindings。

## 7. 回滚与下一步
仅文档更新，可revert本批文档提交；无业务数据副作用。下一批先核实DEV-A2 H3持久化/重试约定；若源码仍不可读，继续完善隔离SQLite测试替身与A1–A14用例设计，不启用异hash409、不merge/deploy、不连接真实D1。
