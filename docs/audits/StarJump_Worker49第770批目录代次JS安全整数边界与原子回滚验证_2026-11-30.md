# 第770批｜Worker49目录代次 JavaScript 安全整数边界与原子回滚验证

日期：2026-11-30  
批次：SJ-APP-650-DYNAMIC-GROUPS-AB-770  
状态：TESTED_PASS / ISOLATED_SQLITE_AND_WORKER_TESTS_ONLY

## 1. 目标与范围

承接第769批，消除Worker目录generation超出JavaScript安全整数范围后被Number舍入、APP拒绝或H1身份不稳定的风险。

本批只修改Worker候选分支、候选APP-GROUP-SYNC-002.sql与隔离测试：
- 不修改APP业务代码、Room schema/migration或H1/H2/H3 canonicalizer。
- 不连接真实D1、不执行生产SQL/PRAGMA/DDL/DML、不读取Secrets、不部署、不merge/cherry-pick。
- 不生成H1 canonical bytes/SHA，不提交H2 receipt/ACK，不启动H3 cleanup。

## 2. 起始状态与源码依据

- Worker候选分支：`feature/starjump-worker-dynamic-groups-ab`
- 起始Worker HEAD：第769批审计时的候选分支；当前完成HEAD见第5节。
- 主要代码：`backend/worker/V2.5-DEV-B1-CORE-AUTH-49/Worker.js`
- 候选DDL：`tools/database_migrations/candidate_migrations/APP-GROUP-SYNC-002.sql`
- 隔离SQL测试：`tools/database_migrations/tests/test_app_group_sync_worker_bulk_events.py`
- Worker handler集成测试：`backend/worker/V2.5-DEV-B1-CORE-AUTH-49/worker-handler.integration.test.mjs`

第769批已确认APP parser拒绝超过 (2^{53}-1) 的generation，而Worker原先将DB值直接Number()转换，候选DDL也没有对应上限。

## 3. 本批变更

### 3.1 Worker generation读取与响应 fail-closed

`readAppCatalogGenerations()`现在：
- 仅接受真实JS Number且满足`Number.isSafeInteger(value)`、非负。
- 不再对异常值进行Number强制转换或`|| 0`回退。
- 拒绝重复管理员行、缺失管理员状态行，避免部分目录被当成完整快照。
- generation越界时抛出带稳定错误码的内部错误；API返回503 `APP_CATALOG_GENERATION_UNSAFE`，不输出不安全快照。

`appCatalogV2Response()`对返回的tombstone generation也执行正整数safe-integer检查；不能仅依赖catalog state校验而漏掉历史event行。

### 3.2 候选DDL上限

`APP-GROUP-SYNC-002.sql`以下字段统一限制在JavaScript安全整数范围：
- `app_admin_catalog_state.current_generation`：0..9007199254740991
- `app_admin_catalog_events.generation`：1..9007199254740991
- `app_device_admin_sync_state.applied_generation`：0..9007199254740991
- `app_device_catalog_event_acks.generation`：1..9007199254740991

generation分配触发器在当前generation已达到MAX_SAFE_INTEGER时，先行`RAISE(ABORT, 'catalog generation exhausted')`，再校验新event必须严格+1。这样单条group/node event与bulk node event都受同一数据库门禁保护。

### 3.3 测试覆盖

新增/扩展的隔离测试包括：
1. 所有generation相关表定义包含MAX_SAFE_INTEGER上限。
2. 超出safe integer的catalog state与device applied generation写入被拒绝。
3. generation从MAX_SAFE_INTEGER-1可合法推进至MAX_SAFE_INTEGER。
4. 达到MAX_SAFE_INTEGER后再分配下一代，触发器明确拒绝，已有event与state保持不变。
5. Worker实际读取generation时，MAX_SAFE_INTEGER接受；MAX_SAFE_INTEGER+1、负数、小数、数字字符串均fail-closed。
6. Worker返回的unsafe tombstone generation同样fail-closed。
7. Worker真实bulk INSERT SQL在MAX_SAFE_INTEGER-1起始、两条event跨越上限时失败；第一条event、generation推进和同一事务中的资源变更全部回滚。

测试mock也修正为模拟Worker先执行的`INSERT ... ON CONFLICT DO NOTHING`：缺失的admin state会以generation 0初始化；这避免把mock缺陷误判为Worker生产逻辑失败。

## 4. 中间失败与修复记录

- 初轮Worker集成测试失败：严格检查缺失state行后，mock没有模拟Worker前置INSERT初始化generation 0。修正mock以符合真实SQL顺序，不放宽Worker检查。
- unsafe generation测试初次断言500，但Worker已按安全策略映射为503 + `APP_CATALOG_GENERATION_UNSAFE`。修正测试断言为稳定503错误码。
- 随后增加unsafe tombstone generation负向测试，并由最终CI验证通过。
- 中间失败Run均保留为排障记录，不作为通过证据。

## 5. 最终候选提交与文件Blob

- Worker候选HEAD：`04558007945cb4976a4b77afbb478250e8e838f5`
- Worker.js Blob：`519fa256b610b00c589d1aa0333ded635f3af236`
- APP-GROUP-SYNC-002.sql Blob：`85f2d9afc26c058830ad0de5c9a815c8a78d3736`
- Worker bulk event测试Blob：`7be35c79f23bb7a46406b1b2d1a114be162ed51b`
- Worker handler集成测试Blob：`be864ef3e26bdbb52af8a89612ff6bddbde8acf7`

主要提交链：
- Worker safe generation读取：`2eca00bef4722c72ddea382beb56bca952077435`
- 候选DDL上限与触发器：`9df95f1e489b79d547f5f77214b63bbb41c18850`
- SQLite bulk overflow/rollback测试：`11235e3ab86eb5e082c1048a6e524127222314f2`
- Worker generation/response集成测试：`deb82be1c2a7324dcd7e731845c8439c9c7defa8`
- mock generation 0初始化模拟：`a66704612d61bc25476c67d5eede34885b9d95f2`
- Worker稳定503错误码映射：`d63c78508a1b00ed9a5af2a0405f138f39433fb9`
- 最终测试断言与tombstone覆盖：`04558007945cb4976a4b77afbb478250e8e838f5`

## 6. GitHub Actions验收

### Worker Auth49

- Run #34：`46451916193`
- Job：`141964428805`
- 结果：SUCCESS
- Worker ES module syntax、adapter syntax、15项adapter tests、173项Worker handler integration tests、5项SQLite-backed ACK compatibility tests全部通过。

### Dynamic Groups Lifecycle Schema V2

- Run #321：`46451916303`
- Job：`141964428355`
- 结果：SUCCESS
- migration runner 25项、schema invariants 8项、H2/H3 conflict guards 5项、Worker bulk catalog event SQLite 10项、CARD mapping/admin SQL与相关Node测试、Worker syntax、173项Worker handler tests、dynamic group ordering测试全部通过。
- 关键针对性结果：bulk generation overflow与同事务回滚测试10/10通过；Worker handler integration 173/173通过。

以上均为GitHub候选分支CI与隔离SQLite/Mock测试，不代表真实D1兼容、生产Worker、APP↔Worker E2E或部署通过。

## 7. 数据库与兼容性注意

本批修改的是候选迁移文件`APP-GROUP-SYNC-002.sql`的建表约束。它使用`CREATE TABLE IF NOT EXISTS`，**不会给一个已经按旧定义创建的表自动补加CHECK约束**。若未来某个隔离/正式环境已经应用旧版002，必须先设计独立、可回滚的后续迁移并核对现存数据；不得通过重跑修改后的002声称完成升级。

本批没有连接任何真实D1，也没有对现存数据库执行迁移。

## 8. 结论与下一批

- Worker读取generation、tombstone generation与候选DDL分配边界已实现并通过隔离CI。
- generation最大可用值为9007199254740991；再推进会fail-closed，避免进入JS Number不精确区间。
- H1仍未冻结：APP/Worker尚无H1 canonicalizer/JCS与SHA业务调用链；本批未生成golden bytes/SHA。
- H2/H3仍未冻结；Room原始canonical bytes outbox、ACK-after-commit/重放、Chain strict BLOB scanner与跨进程SelectionCoordinator等阻塞不变。

**第771批唯一首要任务：**在不触碰业务数据与生产环境的前提下，形成H1 canonicalization v1实施契约与双端独立测试入口设计：明确canonical root envelope（domain/version如何进入canonical bytes）、字段白名单、ASCII集合排序、JCS对象键/数字/字符串编码、UTF-8与surrogate拒绝、缺失/null/空串归一规则；逐项映射APP DTO与Worker49 response。不得从`stableJson`或`JSON.stringify`直接生成golden SHA；只有双端真实实现后才能逐字节核验。H1未冻结前不写Room、不生成H2 receipt/ACK、不做H3 cleanup。

## 9. 用户操作与安全边界

- 用户无需下载、上传或手动运行任何文件。
- 本批只写入Worker候选分支与隔离测试；没有更新main中的业务代码。
- 真实D1 default-deny；未执行生产SQL/PRAGMA/DDL/DML、未读Secrets、未部署、未merge/cherry-pick。


## 10. 后续复验补充（Run #38）

- 在既有Run #34 / Run #321成功基础上，追加的SQLite safe-integer边界/批次回滚测试通过Worker Auth49 Run #38：46452717230，Job 141967271155 SUCCESS。
- 当前候选HEAD：516f979e79bf7f9043dd2dba2f40d9959b5cd4af。
- 最新Run #38汇总：adapter mock 15/15、Worker handler integration 173/173、SQLite-backed compatibility 6/6；总计194项通过，0失败/跳过。
- Run #36 46452440643与Run #37 46452619506失败仅为测试断言没有匹配SQLite trigger的真实错误文本（catalog generation exhausted / applied generation exceeds catalog）；修正断言后Run #38通过，不是generation安全门禁失效。
- Run #38为候选分支CI + Node内置SQLite/D1 API形状适配器，不代表真实Cloudflare D1、workerd或生产验证。未连接D1、未部署。


## 10. Run #38补充验收（2026-11-30）

第770批最终又增加了Worker真实SQLite D1-shape adapter边界回归：

- Worker候选分支HEAD后续更新为：`516f979e79bf7f9043dd2dba2f40d9959b5cd4af`。
- 新增/调整文件：`backend/worker/V2.5-DEV-B1-CORE-AUTH-49/worker-handler.sqlite-compat.integration.test.mjs`，Blob `59183b5442439374854dd0835b822146a2e9aa1e`。
- Run #38：`46452717230` / Job `141967271155` SUCCESS。Worker syntax、adapter syntax、15项adapter tests、173项handler integration、5项SQLite-backed ACK compatibility tests全部通过。
- SQLite-backed测试直接使用候选DDL与D1 adapter形状，验证MAX_SAFE_INTEGER可作为最终generation；下一代通过Worker D1 batch写入时被trigger/CHECK拒绝，前置resource mutation和overflow event均回滚；unsafe state/applied generation也被拒绝。
- 因此本批最终Worker候选HEAD应以`516f979e79bf7f9043dd2dba2f40d9959b5cd4af`为准。第5节原始HEAD `045580...`是Run #34/#321共同验收时的HEAD；Run #38是追加的最终SQLite兼容性回归证据。
