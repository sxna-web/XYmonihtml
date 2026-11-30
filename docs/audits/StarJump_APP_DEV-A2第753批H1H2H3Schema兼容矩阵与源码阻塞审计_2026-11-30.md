# 第753批｜H1/H2/H3 Schema、兼容矩阵与源码阻塞审计

- 日期：2026-11-30
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-753
- 状态：STATIC_AUDIT_COMPLETE / P2_BLOCKED / NO_BUSINESS_CODE_CHANGE
- APP 候选分支：`feature/starjump-app-dev-a2-rebuild`
- APP HEAD：`9c52444f684d58e3e4c685cffd0e4e5f67b423eb`
- Worker 候选分支：`feature/starjump-worker-dynamic-groups-ab`
- Worker HEAD：`69e6d87861c065d03075be92b98b7bd32f7e8679`

## 1. 本批输入与身份核验

- 最新 main：`5175aed4994bd2547319e2440ea0bf67b0c9aab7`。
- APP P1 Run：`46374968606`，Run #33，结论 success；Artifact ID：`15356875728`。
- 下载外层 Artifact ZIP SHA-256：`4fd83d145a93cd8d924828f98549178e22806ae08c21b3b0c9c4ca47008a5374`。
- 内层 DEV-A2 P1 源码 ZIP SHA-256：`229ab65f28777d64ac9a84f020f5e58d84d4fbdb35d9c564b5a48cf6230d57d6`。
- 内层 PATCH SHA-256：`928500955634bdb31a4afb315a14b642b252abfd918345f4fdf0615e074c4c80`。
- 三项均与仓库已有审计记录一致；外层、内层 ZIP 完整性检查通过。
- 注意：Artifact 是 P1 源码候选，不是 APK，也不是最终 DEV-A2 clean ZIP/PATCH 归档。main 的 `app/versions/6.00.50/DEV-A2/` 当前仍只有 README 与 rebuild-overlay；最终完整 ZIP/PATCH 尚未归档到 main。

## 2. Schema 与 fixture 检查

- H1/H3 hash schema 与 H2 receipt schema均可解析为 JSON。
- 当前 active fixtures：H1-01..04、H3-01/03/04、H2-01..04，共 11 项。
- 使用本批编写的轻量校验器覆盖当前 schema 使用的 type/required/enum/const/pattern/min/max/items/allOf/if-then/not/anyOf/contains 等关键约束；11/11 fixtures 通过。
- 该检查不是官方 JSON Schema Draft 2020-12 validator，不宣称完整规范验证。
- 结构扫描发现 schema 对嵌套对象约束不足：
  - H1/H3 hash schema 的 input 仅声明 object，未定义 H1 与 H3 的 oneOf 字段结构，也未关闭额外字段。
  - H2 receipt schema 的 input 与 expected_behavior 未设置 additionalProperties=false；prior_receipt 也未关闭额外字段。
  - 因此 11/11 通过只表示现有样例符合当前宽松schema，不代表字段白名单已被schema强制执行。
- H2 当前只覆盖首次回执、同值幂等、设备隔离、同代异hash冲突；缺少代次回退、Room事务回滚不得回执/ACK、进程重启后原回执重放三个关键场景。
- H2 schema 虽枚举 reject_generation_regression，但没有对应fixture；也没有表达“无回执/不ACK”的 expected state。H2-04 的冲突预期依赖能力协商，但fixture没有显式能力模式字段。

## 3. APP P1 静态源码核验

### 3.1 P1范围

- 当前 overlay 包含 V2 parser、Room v10 entities/DAO、SagerDatabase migration 与 parser tests。
- 未发现 Groups V2 GET/ACK Retrofit API、H1/H2/H3 canonicalizer、SHA计算、完整快照同步事务、H2回执调用链、H3清理/ACK outbox replay业务链。
- 因此 P1 不能称为完整 DEV-A2 动态同步实现。

### 3.2 整数语义缺口

- `StarJumpCatalogV2.integer()` 使用 BigDecimal.toBigIntegerExact()，再检查 Long bitLength。
- 这会接受数值上可整除的 `1.0` 与 `1e2`，不满足协议“仅JSON整数词法、拒绝小数/科学计数法”的要求。
- 仅限制 Long 范围，没有限制 JavaScript safe integer ±(2^53−1)；APP可接受Worker JS无法精确表达的整数。
- 必须在 parser 层按原始数字词法拒绝 decimal/exponent，并增加 2^53−1、2^53、2^53+1、Long边界与负数场景；未修复。

### 3.3 Chain 扫描阻塞

- ChainBean 存于 ProxyEntity 的 Kryo BLOB，`TYPE_CHAIN=8`；`ChainBean.proxies` 保存 ProxyEntity ID。
- 当前 `KryoConverters.deserialize` 捕获 KryoException 后继续 initializeDefaultValues 并返回对象；不能把默认空 proxies 当成“无引用”。
- ChainBean.deserialize 没有本任务要求的严格版本/长度/尾随字节/截断校验。
- 当前 ProxyEntity DAO 的 getAll() 返回经过 TypeConverter 的实体；未发现可供 H3 使用的 raw BLOB 全量投影与 strict decoder DAO。
- 任何损坏或无法解析的 Chain BLOB 必须使扫描结果 scan_failed，禁止误判无引用。

### 3.4 SelectionCoordinator 阻塞

- Manifest 中多个后台组件位于 `:bg` 进程；QuickToggleShortcut 与 AutoNodeStartup 有后台选择写入。
- selectedProxy / selectedProxyManuallyChosen 写入分散于 QuickToggleShortcut、AutoNodeStartup、SwitchActivity、ConfigurationFragment、MainActivity、GroupManager、ProfileManager。
- 当前源码未发现 SelectionCoordinator；现有局部锁不能覆盖全部写入路径。
- selectedProxy 位于 PublicDatabase/DataStore，H3数据位于独立 SagerDatabase；MultiInstanceInvalidation 不是跨进程互斥锁，也不能提供跨库原子事务。
- 在所有写入口统一协调、跨进程锁覆盖 snapshot→preflight→Room commit 之前，H3继续 fail closed。

### 3.5 Room v10持久化缺口

- 当前 pending tombstone 无 pending reason 集合、重试时间、错误分类、rowVersion/CAS 字段。
- ACK outbox 有 resultHash/version/cleanupOutcomeJson/attempts 等字段，但没有 canonical bytes 专用持久化字段。
- 不允许从 JSON 或重新计算来恢复历史 terminal outbox 的原始 canonical bytes。
- 本批不创建 Room v11 migration，不执行数据库操作。

## 4. Worker 候选兼容核验

- 当前 Worker候选 HEAD：`69e6d87861c065d03075be92b98b7bd32f7e8679`；Worker.js blob：`5d766c2d9c4901aa894839a6645096f1bd6de9b8`；APP-GROUP-SYNC-002.sql blob：`6fd62f714d28aa867a55d98aa3f44a57b13db23e`。
- GET groups V2 与 POST ACK 仍从 query 读取 device_id 和 token；未见本协议候选 transport_version body 路由/能力协商落地。
- H2 applied_generations SQL 使用 `WHERE excluded.applied_generation >= existing.applied_generation`；同代不同 snapshot_hash 会更新覆盖旧值。没有同代异hash guard。
- H3 event ACK 使用 `INSERT OR IGNORE`，接口响应只返回 ack_count/applied_admin_count/device_id，没有逐事件 inserted/replayed/conflict receipt。
- 候选 APP-GROUP-SYNC-002.sql 中 ACK 表主键为 (device_id,event_id)，但未发现 result_hash 冲突 guard trigger。
- SQLite兼容测试文件自行创建了 ACK hash guard trigger，并测试异hash时由通用500处理；该测试触发器不在候选 migration SQL 中，不能据此证明候选DDL已保护冲突。
- 现有 handler 对未知数据库错误会走通用错误路径；没有稳定的 ACK_RESULT_HASH_CONFLICT 409语义。
- 因此 H2/H3 server-side冲突保护、能力协商与旧客户端兼容尚未闭合；不得启用新冲突语义或宣称双端一致。

## 5. 本批结论

1. 11/11 active fixtures通过本批轻量关键规则检查，但schema存在嵌套字段未闭合与行为覆盖缺口。
2. APP P1仍缺完整同步/API/canonicalizer/ACK/H3业务链；整数词法与safe integer不一致。
3. Chain raw BLOB strict scan、跨进程SelectionCoordinator、Room持久化原始canonical bytes均未实现。
4. Worker同代异H1覆盖、H3异hash冲突无显式receipt；测试中的触发器并不在候选DDL中。
5. **H1/H2/H3继续 BLOCKED / NOT FROZEN；H3清理业务代码继续禁止实施。**

## 6. 第754批建议

1. 先加强schema：H1/H3 input采用严格分支结构与additionalProperties=false；H2 input/expected_behavior/prior_receipt闭合。
2. 增加H2-05 generation regression、H2-06 Room rollback/no receipt/no ACK、H2-07 restart replay fixtures，全部保持pending。
3. 对APP parser建立原始JSON数字词法与JS safe integer拒绝测试；不生成golden hash。
4. Worker先设计并隔离验证H2 same-generation hash conflict、H3 event hash conflict guard、稳定冲突响应与旧客户端能力协商；未有兼容矩阵前不修改现有路由语义。
5. 先实现SelectionCoordinator与所有调用点迁移、Chain raw BLOB strict scanner、Room v11字段/回滚方案评审；H3继续等上述证据齐全。
6. 不连接真实D1、不执行SQL/PRAGMA/DDL/DML、不读取Secrets、不部署、不merge/cherry-pick、不覆盖原始ZIP或DEV-A1。

## 7. 测试边界

已执行：
- GitHub Run/Artifact身份与SHA核对。
- 外层/内层ZIP完整性检查。
- 11项fixture的JSON解析与本批轻量schema关键规则检查。
- APP/Worker源码静态检索与指定代码段审阅。

未执行：
- 官方 JSON Schema Draft 2020-12 validator。
- APP Gradle/JUnit、Room compiler/instrumentation、parser数字边界测试。
- Worker完整测试套件、真实D1、Cloudflare Worker runtime。
- H1/H2/H3 JCS/SHA跨端互操作、WorkManager重启、跨进程锁、坏Chain BLOB扫描、真机测试。
- 生产部署或任何数据库写入。
