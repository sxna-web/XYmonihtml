# 第744批会话｜DEV-A2 H3状态机、Room事务与Outbox设计

日期：2026-11-30  
批次：SJ-APP-650-DYNAMIC-GROUPS-AB-744  
对应报告：docs/audits/StarJump_APP_DEV-A2第744批H3状态机Room事务Outbox与对抗测试矩阵_2026-11-30.md

## 本会话目标
承接第743批已确认的Chain引用暂缓、selectedProxy保护和group整组fail-closed规则，形成可供后续源码核对/实现的状态机、Room DAO/Repository职责、事务顺序、outbox重放和对抗测试矩阵。

## 实际读取
- AGENTS.md、README.md、V2.5功能基线、工具可靠性总方案、开发进度、最新AI接手卡。
- 第743批报告与会话记录。
- P2候选协议全文与协议索引。

## 实际执行
- 更新P2候选协议第13节，加入状态机、node/group preflight、DAO职责、Room事务、DataStore竞态、持久化字段、WorkManager恢复和24项对抗测试矩阵。
- 更新协议README入口。
- 新建第744批审计报告。
- 已追加总进度与最新AI接手卡；后续执行read-back核验。

## 关键决定保持不变
- group tombstone整组fail-closed，不做部分删除。
- pending reason多值持久化；阻塞不是H3 outcome，不ACK。
- Room事务内完成preflight、删除和H3 outbox固定；commit后才网络ACK。
- DataStore与Room不能假称同事务；选择协调器覆盖不完整则fail closed。
- ACK丢包/重启只重放固定event_id/result_hash/canonical bytes，不重新计算覆盖。

## 测试和环境
仅文档设计；未运行Android、Gradle、Room instrumentation、WorkManager、Mock API、JCS、Worker或真机测试。未生成golden hash。未连接真实D1、未执行SQL/PRAGMA/DDL/DML、未读取Secrets、未部署/merge/cherry-pick。

## 下一批
第745批优先从P1候选源码ZIP本体逐项审计ChainBean DAO/读写/反序列化、selectedProxy所有写入点、Room v10 pending/outbox字段与索引、WorkManager恢复入口。形成字段映射与SelectionCoordinator覆盖证明；证据不完整则H3继续BLOCKED，不编码。
