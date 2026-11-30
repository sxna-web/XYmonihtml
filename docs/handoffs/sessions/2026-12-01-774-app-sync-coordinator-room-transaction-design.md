# 2026-12-01 会话记录｜第774批 APP同步协调器与Room原子事务接线设计

## 1. 批次与目标

- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-774
- 目标：基于第773批完整源码审计，设计Groups V2 → Planner → H1 → Room → H2 ACK的唯一安全接线方案。
- 本批只读源码/协议核查与设计文档；没有修改APP/Worker业务代码、API、Room schema/DAO、DDL、workflow或生产环境。
- 报告：docs/audits/StarJump_APP_DEV-A2第774批APP同步协调器与Room事务接线实施设计_2026-12-01.md

## 2. 本批新增核查

- 完整DEV-A2源码Artifact 15402767843中的StarJumpEntitlementStore：readAll()会在DAO整体错误时返回空列表，单条token解密失败也会被静默丢弃；未来同步必须增加strict read result，凭证读取失败不能降级成tokens=[]。
- StarJumpApi.acknowledge()只检查HTTP 200与JSON ok=true，没有核验响应data.device_id、applied_admin_count和ack_count。
- Worker ACK响应的两个count是请求条目数；ACK route不重算H1。
- Worker当前ACK route把H2_RECEIPT_HASH_CONFLICT、H3_ACK_RESULT_HASH_CONFLICT映射为409；候选DDL 002含对应immutable identity triggers。
- Worker handler mock中仍有测试断言“不同result_hash重放被忽略并返回200”；候选DDL SQLite conflict guard测试则验证不同hash应触发H3_ACK_RESULT_HASH_CONFLICT。需把handler mock与DDL trigger行为对齐，不能用旧mock结果代表DDL行为。
- ProxyGroup/ProxyEntity/StarJumpDynamicCatalogDao/SagerDatabase完整源码已核对；WorkManager依赖和SubscriptionUpdater CoroutineWorker已存在，默认WorkManager进程为应用:bg。
- StarJumpPendingTombstoneEntity以(deviceId,eventId)为主键，面向server event ACK；设备级权限消失但无server tombstone的local-only cleanup没有清晰origin模型，不能伪造event_id。
- ProxyGroup.starJumpRemote与starJumpBuiltIn是不同语义；不得互相替代。备份/恢复是否保留remote marker与maps需在实现前专项审计。

## 3. 设计决策

- 唯一Coordinator负责strict entitlement read、Groups V2 fetch、strict parse/completeness、current ownership load、Planner、Plan-bound H1，输出PreparedSnapshot。
- 网络、解析、Planner、H1全部在Room事务外完成；失败保留LKG。
- H1输入必须由同一次Planner Plan生成，不允许调用方传任意AdminCatalog/hash。
- Room阶段未来用RoomDatabase.withTransaction覆盖本地ProxyGroup/ProxyEntity、显式remote maps、server tombstones与admin appliedGeneration/H1 receipt；任何一步失败整批回滚。
- H2 receipt与目录数据同事务提交；commit后才发送ACK。网络失败从持久化sync state重试。
- ACK response需校验device_id与两个count；H2 conflict/ACK_STATE_CHANGED不盲目重发旧hash。
- server tombstone与device-local absence分开；local-only cleanup记录模型未确认前不删除。
- H3 cleanup保持BLOCKED，直到raw ChainBean BLOB scanner和跨进程SelectionCoordinator ownership proof完成。

## 4. 下一批

第775批建议先实施阶段A纯内存预检与strict entitlement read result，加入Plan-bound H1 PreparedSnapshot与测试；暂不写Room、不ACK、不做H3 cleanup。Room事务阶段另行审查影响分析、回滚与故障注入计划。

## 5. 永久边界

- H1-01..07逐向量verified，但H1 profile仍CANDIDATE / NOT FROZEN。
- 不写Room snapshot、不创建H2 receipt/outbox、不发送ACK、不执行H3 cleanup，除非相应阶段通过独立实施计划与测试。
- 不连接真实D1、不执行SQL/PRAGMA/DDL/DML、不读取Secrets、不部署Worker/APP、不merge/cherry-pick。
- 不把CI/SQLite/Node验证说成真实Room instrumentation、真实D1、Worker runtime或真机/生产验证。
