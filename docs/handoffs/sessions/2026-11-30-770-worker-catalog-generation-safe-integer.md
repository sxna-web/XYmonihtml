# 2026-11-30 会话记录｜第770批 Worker catalog generation safe-integer

## 1. 身份与授权范围

- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-770
- 目标：消除Worker目录generation超过JavaScript safe integer后被Number舍入的风险。
- 用户持续推进授权范围：APP/Worker候选分支代码、测试、候选Schema/迁移和文档；不包含真实D1、生产SQL、Secrets、部署、merge或cherry-pick。
- 仓库：sxna-web/XYmonihtml。
- Worker候选分支：feature/starjump-worker-dynamic-groups-ab。
- 本批最终候选HEAD：04558007945cb4976a4b77afbb478250e8e838f5。
- 本批报告：docs/audits/StarJump_Worker49第770批目录代次JS安全整数边界与原子回滚验证_2026-11-30.md。

## 2. 开始前读取

- AGENTS.md、功能基线、最新AI接手卡、工具可靠性总方案、总进度。
- 第769批报告：docs/audits/StarJump_APP_DEV-A2第769批H1字段Schema与Worker响应一致性审计_2026-11-30.md。
- 第769批会话：docs/handoffs/sessions/2026-11-30-769-h1-schema-worker-response-alignment.md。
- 当前Worker49 Worker.js、APP-GROUP-SYNC-002.sql、Worker bulk event测试、Worker handler integration测试及对应Actions workflow。

## 3. 影响分析与实施

### Worker读取

文件：backend/worker/V2.5-DEV-B1-CORE-AUTH-49/Worker.js

- readAppCatalogGenerations不再Number()强制转换；仅接受非负Number.isSafeInteger。
- 拒绝重复或缺失admin state记录。
- appCatalogV2Response对tombstone generation增加相同safe-integer门禁。
- unsafe generation映射到稳定503 APP_CATALOG_GENERATION_UNSAFE，不返回快照数据。
- 代码Blob：519fa256b610b00c589d1aa0333ded635f3af236。

### 候选DDL

文件：tools/database_migrations/candidate_migrations/APP-GROUP-SYNC-002.sql

- current_generation、event generation、applied_generation、ACK generation均设置0..MAX_SAFE_INTEGER对应边界。
- event generation BEFORE INSERT trigger在current_generation已达MAX_SAFE_INTEGER时RAISE ABORT。
- DDL Blob：85f2d9afc26c058830ad0de5c9a815c8a78d3736。

注意：002为CREATE TABLE IF NOT EXISTS候选基线。若环境已经创建旧表，修改该文件不会自动补CHECK；未来需要单独后续迁移。本批未应用任何真实/远程数据库迁移。

### 测试

- tools/database_migrations/tests/test_app_group_sync_worker_bulk_events.py：增加字段上限、最大代次成功、下一代拒绝、bulk跨上限时event/state/同事务资源变更回滚测试。Blob 7be35c79f23bb7a46406b1b2d1a114be162ed51b。
- backend/worker/V2.5-DEV-B1-CORE-AUTH-49/worker-handler.integration.test.mjs：覆盖MAX_SAFE_INTEGER可读、越界/负数/小数/字符串拒绝、unsafe tombstone generation拒绝。Blob be864ef3e26bdbb52af8a89612ff6bddbde8acf7。

## 4. 中间失败与处理

- Run #29 / #30 / #315 / #316 / #317 / #318 / #319 / #320等中间执行失败，均未作为通过证据。
- 首个根因：Worker严格要求state行存在，但mock没有模拟readAppCatalogGenerations先执行的INSERT ... ON CONFLICT DO NOTHING。已修复mock，使未显式seed的admin state以generation 0返回；没有放宽Worker安全检查。
- 第二个根因：测试曾错误预期unsafe generation返回500；Worker将该安全异常稳定映射为503 + APP_CATALOG_GENERATION_UNSAFE。已按真实响应修正测试。
- 后续增加unsafe tombstone generation测试，确保历史event generation不绕过state检查。
- 所有失败与修复提交保留在候选分支历史中。

## 5. 最终验证证据

### Worker Auth49 Run #34

- Run：46451916193
- Job：141964428805
- 最终：SUCCESS
- Worker syntax、adapter syntax、15 adapter tests、173 Worker handler integration tests、5 SQLite-backed ACK compatibility tests全部通过。

### Dynamic Groups Lifecycle Schema V2 Run #321

- Run：46451916303
- Job：141964428355
- 最终：SUCCESS
- migration runner 25、schema invariants 8、H2/H3 conflict guards 5、Worker bulk catalog event SQLite 10、CARD相关隔离测试/Node tests、Worker syntax、Worker handler integration 173、dynamic group ordering全部通过。
- 目标回归：bulk generation overflow在第二条event越界时，第一条event、generation状态和同一事务中的resource probe变更全部回滚。

环境由GitHub Actions提供：Python 3.12、Node.js 22；仅候选分支、内存/隔离SQLite与Mock Worker测试。未连接真实D1。

## 6. 提交与复读

- Worker safe generation初始提交：2eca00bef4722c72ddea382beb56bca952077435。
- 候选DDL提交：9df95f1e489b79d547f5f77214b63bbb41c18850。
- bulk SQLite测试提交：11235e3ab86eb5e082c1048a6e524127222314f2。
- Worker集成测试提交：deb82be1c2a7324dcd7e731845c8439c9c7defa8。
- mock初始化修复：a66704612d61bc25476c67d5eede34885b9d95f2。
- Worker 503稳定错误映射：d63c78508a1b00ed9a5af2a0405f138f39433fb9。
- 最终测试覆盖提交：04558007945cb4976a4b77afbb478250e8e838f5。
- 批次报告提交：bf93c2172e15c3c41919cb532b75bb55a00bb069。
- 最终候选HEAD和4个关键文件Blob已通过GitHub fetch read-back核对。

## 7. 未完成、风险与回滚

- H1 canonicalizer/JCS/SHA仍未实现；没有golden bytes/hash，H1 NOT FROZEN。
- H2 receipt commit/replay与ACK-after-Room-commit仍未实现。
- H3 cleanup仍BLOCKED；Chain raw BLOB strict scan、跨进程SelectionCoordinator、canonical bytes outbox与Worker冲突保护等硬门禁未解除。
- 本批只修改候选DDL文件；对已经存在的旧表没有升级效果。未来若需要迁移已创建的环境，必须单独设计新migration、检查现存数据和回滚路径。
- 回滚候选代码可通过revert本批候选提交链；不要回滚或修改真实数据库，因为本批未触碰数据库。

## 8. 下一会话唯一首要任务

第771批：形成H1 canonicalization v1实施契约与双端独立测试入口设计，重点解决：
1. canonical root envelope：domain和version是否/如何进入canonical bytes；
2. H1字段白名单及各字段必需/nullable/空串语义；
3. groups/nodes/card_ids/entitlement_ids的稳定身份排序；
4. RFC 8785 JCS对象键、数字、字符串序列化；
5. UTF-8、未配对surrogate拒绝、NFC/NFD保留；
6. APP DTO与Worker49 response字段逐项映射；
7. 双端独立canonical bytes输出与逐字节比较测试入口。

不得用stableJson或JSON.stringify直接伪造golden hash。双端实现和逐字节证据齐全前，不写Room、不生成H2 receipt/ACK、不做H3 cleanup。

## 9. 安全边界与用户操作

- 用户无需下载、上传或手动运行任何文件。
- 未连接真实D1、未执行生产SQL/PRAGMA/DDL/DML、未读Secrets、未部署、未merge/cherry-pick。
- 未生成APK、未做真机测试、未验证生产Worker或APP↔Worker端到端。


## 10. 后续复验补充｜Worker Run #38

- 后续SQLite safe-integer边界/批次回滚测试追加后，当前候选HEAD：516f979e79bf7f9043dd2dba2f40d9959b5cd4af。
- Run #38：46452717230，Job 141967271155 SUCCESS。
- adapter mock 15/15、Worker handler integration 173/173、SQLite compatibility 6/6；合计194项通过，0失败/跳过。
- Run #36/#37失败仅为断言文本未包含SQLite trigger真实错误消息，修正后Run #38通过。
- 这仍是候选Worker + Node内置SQLite/D1 API形状适配器验证，不是Cloudflare D1/workerd/生产验证。


## 10. Run #38追加SQLite D1-shape adapter验收

- Worker候选分支HEAD后续更新为 `516f979e79bf7f9043dd2dba2f40d9959b5cd4af`。
- 新增测试文件：`backend/worker/V2.5-DEV-B1-CORE-AUTH-49/worker-handler.sqlite-compat.integration.test.mjs`，Blob `59183b5442439374854dd0835b822146a2e9aa1e`。
- Run #38 `46452717230` / Job `141967271155` SUCCESS：15 adapter、173 handler integration、5 SQLite-backed ACK compatibility测试全通过。
- SQLite D1-shape adapter直接使用候选DDL：MAX_SAFE_INTEGER作为最后一代允许；超限event通过D1 batch写入时触发拒绝，batch前置资源mutation和overflow event均回滚；超限state/applied generation被拒绝。
- 报告追加commit：`a238f48e80d1905ecf45da14a8b5ffa1f5fdf962`。
- 最终Worker候选HEAD以`516f979e79bf7f9043dd2dba2f40d9959b5cd4af`为准；Run #34/#321仍是主要实现与全套候选schema验收，Run #38为追加SQLite adapter回归。
