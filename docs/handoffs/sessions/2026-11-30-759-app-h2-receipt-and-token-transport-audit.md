# 第759批会话｜APP端H2回执与Token传输兼容审计

日期：2026-11-30  
批次：SJ-APP-650-DYNAMIC-GROUPS-AB-759  
审计报告：docs/audits/StarJump_APP_DEV-A2第759批APP端H2回执持久化与旧客户端Token传输兼容差异审计_2026-11-30.md  
报告commit：d7cde631a89cc13fca6ef2a40f64931832c166b6

## 开始前
- 重新读取AGENTS.md、README.md、最新接手卡、功能基线、总进度、工具可靠性总方案、APP Groups V2 README、P2候选协议及第758批报告。
- main基线：43f376aec8ec5622f2204c7b92da7b640bfc4265。
- APP P1候选提交：9c52444f684d58e3e4c685cffd0e4e5f67b423eb。
- Worker候选HEAD：69e6d87861c065d03075be92b98b7bd32f7e8679。

## 实际执行
1. 下载Actions Artifact 15356875728；核验外层ZIP SHA-256为4fd83d145a93cd8d924828f98549178e22806ae08c21b3b0c9c4ca47008a5374。
2. 解压内层源码ZIP并核验SHA-256为229ab65f28777d64ac9a84f020f5e58d84d4fbdb35d9c564b5a48cf6230d57d6。
3. 只读检查StarJumpApi.kt、StarJumpCatalogV2.kt、StarJumpDynamicCatalogEntity.kt、SagerDatabase.kt、StarJumpCatalogV2Test.kt、Manifest及Worker49候选对应处理路径。
4. 搜索DAO调用点：insertPendingTombstones/insertAckOutbox/pendingAckOutbox/updateTombstoneOutcome/updateAckAttempt没有业务调用方，只有DAO声明。
5. 搜索WorkManager业务任务：只有SubscriptionUpdater，没有H2 receipt retry、H3 cleanup或ACK replay worker。
6. 核对旧query token transport：APP links使用GET query；APP无Groups V2/ACK API；Worker Groups V2 GET与ACK仍从query读取device_id/token。
7. 形成端到端差异报告。

## 关键实证
- StarJumpApi只有redeem/resolve/links/version；links token仍在URL query。
- APP没有Groups V2/ACK API或DTO，没有transport_version/body credential模式。
- Room v10虽有admin sync state、pending tombstone、ACK outbox表，但没有业务事务调用链；outbox没有原始canonical bytes专用字段。
- H2无法证明Room commit后才生成回执/发送ACK，也没有rollback/no ACK或重启精确重放实现。
- DAO update没有expectedStatus/rowVersion条件；没有原子claim/lease实现证据。
- StarJumpCatalogV2只是parser；BigDecimal.toBigIntegerExact后只检查Long，仍接受1.0/1e2且未限制JS safe integer。
- 现有12个JUnit测试是parser测试，不是H2或transport验收。
- Worker仍使用query凭证；新body transport仅在候选协议文档中定义。
- H1/H2/H3仍BLOCKED / NOT FROZEN。

## 安全边界
未修改APP/Worker业务代码、API、DDL、Room migration或Secrets；未连接真实D1、执行SQL/PRAGMA/DDL/DML；未部署、merge、cherry-pick。用户“继续”未被解释为业务代码修改授权。

## 下一步
需要用户明确允许在隔离候选分支实施APP Groups V2/H1/H2与Worker body transport/H2/H3冲突保护。真实D1与生产部署仍需独立授权。未授权前只做只读核查与文档归档。
