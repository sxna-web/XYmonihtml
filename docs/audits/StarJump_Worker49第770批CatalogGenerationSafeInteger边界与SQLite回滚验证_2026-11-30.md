# 第770批｜Worker49 Catalog Generation Safe-Integer边界与SQLite回滚验证

日期：2026-11-30  
批次：SJ-WORKER-49-CATALOG-GENERATION-770  
候选分支：feature/starjump-worker-dynamic-groups-ab  
状态：WORKER_SAFE_GENERATION_GUARDS_CONFIRMED / STABLE_ERROR_RESPONSE_ADDED / SQLITE_BOUNDARY_PASS

## 1. 对第769批报告的源码复核纠正

第769批报告曾写Worker readAppCatalogGenerations无safe-integer校验、APP-GROUP-SYNC-002.sql无JS safe integer上限。该判断基于过时的源码摘要，复核当前Worker候选分支后确认不准确，现正式更正：

- Worker readAppCatalogGenerations原本已经检查Number.isSafeInteger(generation)、generation >= 0、admin ID有效、重复admin和缺失admin；unsafe/negative/fractional/nonnumeric generation已有handler测试。
- APP-GROUP-SYNC-002.sql原本已经对current_generation、event generation、applied_generation、ACK generation设置0..MAX_SAFE_INTEGER或1..MAX_SAFE_INTEGER CHECK。
- trg_app_catalog_event_generation_guard原本已经在current_generation达到9007199254740991时RAISE(ABORT,'catalog generation exhausted')。
- 因此safe-integer读取门禁和DDL上限不是本批新实现，也不是当前缺失项。

第769批报告中对应“仍然阻塞H1冻结的实现缺口”第3、4项应以本批更正为准；总进度与最新接手卡已追加纠正。

## 2. 本批实际增量

### 2.1 Worker稳定失败响应

Worker原先对unsafe generation抛RangeError，最终被全局catch归入通用500 INTERNAL_ERROR。本批为该错误设置稳定code：

- code：APP_CATALOG_GENERATION_UNSAFE
- HTTP：503
- 不返回原始数据库值、堆栈或内部表信息。

### 2.2 Tombstone defense-in-depth

appCatalogV2Response返回未ACK tombstones前，逐行验证generation必须是>=1的JavaScript safe integer。即使历史/异常数据绕过正常DDL约束，也不会向APP发布不安全generation。

### 2.3 测试

- Worker handler integration新增/更新：
  - MAX_SAFE_INTEGER generation可读并返回。
  - MAX_SAFE_INTEGER+1、负数、小数、数字字符串generation均fail-closed，返回503 + APP_CATALOG_GENERATION_UNSAFE。
  - tombstone generation超出safe range时fail-closed。
- SQLite-backed Worker compatibility新增：
  - current_generation=MAX_SAFE_INTEGER-1时，最后一个generation=MAX_SAFE_INTEGER事件可成功并推进state。
  - 下一事件因“catalog generation exhausted”被拒绝。
  - 将资源测试行与溢出event放在同一DB.batch；event失败后，先前资源写入回滚、event不落库、generation保持MAX_SAFE_INTEGER。
  - current_generation和device applied_generation超出上限被CHECK/trigger拒绝。

## 3. 提交与CI

候选提交：
- Worker稳定错误码及tombstone guard：d63c78508a1b00ed9a5af2a0405f138f39433fb9
- handler负向/正向测试：04558007945cb4976a4b77afbb478250e8e838f5
- SQLite边界/批次回滚测试：1aad6bca74a4db9a928b2e182341e24b86556413
- 修正SQLite trigger错误文本断言：cf5da070e9a93ad148c4b4f46be4e71bdb460d91
- 修正applied_generation trigger错误文本断言：516f979e79bf7f9043dd2dba2f40d9959b5cd4af

CI：
- Run #36 46452440643 FAIL：SQLite测试只因断言漏掉真实trigger错误文本“catalog generation exhausted”。
- Run #37 46452619506 FAIL：第二处applied_generation断言漏掉真实trigger错误文本“applied generation exceeds catalog”。
- Run #38 46452717230 SUCCESS，HEAD 516f979e79bf7f9043dd2dba2f40d9959b5cd4af。
- Job 141967271155 SUCCESS：
  - adapter mock tests 15/15
  - Worker handler integration 173/173
  - SQLite-backed Worker compatibility 6/6
  - 总计194项测试通过，0失败/跳过。

## 4. 证据边界

SQLite测试使用Node内置node:sqlite的本地内存数据库和D1 API形状适配器，验证候选SQL CHECK/trigger与本地DB.batch事务回滚模型；不是Cloudflare D1/Miniflare/workerd真实运行证据。未连接真实D1，未执行生产SQL/PRAGMA，未部署Worker。

## 5. 当前H1状态与下一步

- Worker generation读取和DDL safe integer门禁已存在；本批增加稳定错误码、tombstone防御检查和SQLite边界/回滚证据。
- H1 canonicalizer仍未实现：Worker stableJson不用于appCatalogV2Response/H1，APP/Worker均无H1 canonical bytes/SHA业务链。
- 下一步第771批：对照P2 candidate，冻结候选H1 canonical JSON/JCS profile的确切输入白名单、domain separation/version、group/node/card/entitlement排序、数字/字符串/Unicode/null/缺失语义；实现Worker和APP纯函数，并用同一组golden canonical bytes/hash做双端逐字节测试。
- H1/H2/H3在双端golden vectors通过且实现调用链接入前仍为NOT FROZEN；不写Room快照、不生成H2 receipt/ACK、不做H3 cleanup。
