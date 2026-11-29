# 第698批｜APP/Worker H1/H2/H3双端冻结证据清单与ACK逐事件回执兼容提案

- 日期：2026-11-30
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-698
- 性质：跨端协议证据审计、APP源码验收清单、ACK响应向后兼容提案；仅文档设计，不改变业务代码/API/DDL
- main起始HEAD：`2bd5b73d96f26d0afec130a2cd2e06d2af159d58`
- Worker候选分支：`feature/starjump-worker-dynamic-groups-ab`
- Worker候选HEAD（本批核对基线）：`537a2fa4108f815b9b654bf776d010b085b34edf`
- APP候选分支：`feature/starjump-app-650-dynamic-groups-ab`
- APP候选HEAD（本批核对基线）：`bcb4a9b42ea59c59e734a20dfb48cca29ec58c89`

## 1. 本批结论

1. H1（管理员目录内容摘要）、H2（设备已应用代次回执）、H3（精确墓碑事件清理结果摘要）必须分开定义、分别版本化；目前没有足够APP源码证据冻结任一摘要的最终canonical bytes。
2. DEV-A2实施记录能证明Room v10管理员作用域墓碑映射、WorkManager延迟清理、清理后ACK可重试、服务端确认后标记本地ACK；但没有说明H3 hash持久化字段、canonicalization version、cleanup outcome稳定表示、进程重启后复用同一hash。因此“有ACK重试流程”不等于“跨重启复用同一H3摘要”。
3. Worker当前ACK成功响应只有`device_id`、`applied_admin_count`、`ack_count`；其中`ack_count`等于请求数组长度，不是新增ACK行数或逐事件确认结果。
4. Worker对同一(device_id,event_id)使用`INSERT OR IGNORE`。异hash重放可能保留首次hash但仍返回成功；混合批次可能继续插入新事件。当前行为是源码观察事实，不是最终协议认可。
5. H2同一(device_id,admin_user_id,generation)允许后一次snapshot_hash覆盖前一次；在H1 canonicalization与APP同代重试稳定性未冻结前，不认定为确定缺陷，也不修改为409。
6. 本批形成可执行的APP证据清单、H1/H2/H3冻结表、ACK逐事件回执兼容提案及测试矩阵。没有新的DEV-A2二进制/源码证据，不重复旧路径搜索，不要求用户重新上传。

## 2. 事实、证据与未证明事项

### 2.1 已有文档可证明的APP行为

依据：
- `docs/app/versions/6.00.50/APP_动态分组A+B_DEV-A2_APP动态同步主链路实施记录_2026-11-29.md`
- `docs/handoffs/sessions/2026-11-29-664-app-dev-a2-dynamic-sync.md`
- `app/versions/6.00.50/DEV-A2/README.md`

可确认的设计/实施记录：
- Room v10增加管理员作用域远端分组/节点映射、管理员同步代次、待清理墓碑映射。
- 快照在Room事务内原子写入，提交后ACK。
- WorkManager执行延迟墓碑清理；ACK可重试；服务端确认后才标记本地ACK。
- 墓碑延迟清理为24小时；本地差异墓碑与服务端墓碑分开；资源恢复时按规则取消。
- 快照不完整时不应把截断数据当完整目录。
- 旧五固定槽位和固定订阅URL不恢复。

不能据此确认：
- Kotlin真实DTO字段、类型、nullable/default、序列化名称。
- Room真实表名、实体、列名、索引、DAO查询及排序。
- H1/H2/H3的canonicalizer实现、输入字段、字节编码、版本域。
- H3 cleanup outcome的枚举/字段、结果持久化列及其事务边界。
- 同一event在进程死亡、WorkManager重排、HTTP响应丢失后是否复用原result_hash。
- ACK批次混合成功/失败的APP响应解析与pending状态变更细节。

### 2.2 当前工件可读性边界

本批重新读取main的DEV-A2 README与实施记录；README仍登记DEV-A2 ZIP/PATCH名称、预期大小和SHA，但这些元数据不是二进制本体已可读取、解压和复算SHA的证明。APP候选分支当前HEAD仍为`bcb4a9b42ea59c59e734a20dfb48cca29ec58c89`，没有本批新源码证据。此前已核验的旧路径/分支/PR/Library搜索不重复执行。

不得将原始6.00.50基线或DEV-A1源码推断为DEV-A2实现。

## 3. H1/H2/H3双端冻结最小证据清单

### 3.1 APP必须提供/核验的源码证据

| 证据编号 | 必须定位的APP实现 | 必须摘录/验证的内容 | 通过标准 |
|---|---|---|---|
| APP-E01 | V2 GET请求/响应DTO | schema_version、catalog、group、node、tombstone、completeness、metadata字段及JSON名称 | 每个字段有真实类型、nullable/default、缺省处理 |
| APP-E02 | Retrofit/HTTP API接口与调用方 | GET/ACK endpoint、请求头、token集合、请求体、HTTP错误解析 | 能从真实调用链定位，不以文档样例代替 |
| APP-E03 | H1 canonicalizer | 输入DTO/实体、字段白名单、排序、UTF-8/Unicode、数字/null处理、JSON/二进制编码 | 代码路径完整，能输出确定字节并由独立测试复算 |
| APP-E04 | H2 applied-generation写入 | Room事务、admin/generation/snapshot_hash字段、写入与ACK调用顺序 | 只有目录事务提交后才形成/发送H2；失败不推进 |
| APP-E05 | Room实体/DAO | 远端组、远端节点、管理员代次、墓碑映射、pending ACK实体及索引 | 表/列/主键/唯一键/外键/DAO SQL与迁移版本可核验 |
| APP-E06 | H3 cleanup实现 | 事件精确匹配、资源身份、清理前后状态、结果枚举/计数、被新generation替代的处理 | 不按名称匹配；不误删新资源/其他管理员数据 |
| APP-E07 | H3 canonicalizer与持久化 | event identity、cleanup outcome、hash version、result_hash的存储位置 | cleanup结果与hash在同一Room事务固定，重启可原样读取 |
| APP-E08 | WorkManager/Worker重试 | unique work策略、约束、退避、重复执行、进程死亡、响应丢失 | 同一pending event始终重放原hash，不因重新计算而漂移 |
| APP-E09 | ACK DTO/响应解析 | 请求最大100、重复event处理、响应字段、批次整体错误/逐事件结果 | 明确每个event的状态转移，旧响应/新响应均有测试 |
| APP-E10 | 设备身份/数据恢复 | device_id绑定、数据库备份/恢复、设备更换、pending event恢复 | 不把其他设备的ACK复制到当前设备；不丢失或伪造确认 |
| APP-E11 | 排序与展示 | Repository/DAO/UI排序与Worker数组顺序 | 展示排序与摘要排序明确分离，UI排序不会隐式改变hash |
| APP-E12 | 固定向量测试 | APP输出canonical bytes与SHA256期望值 | 同一向量由APP与Worker独立实现得到逐字节一致结果 |

每项证据记录：源码路径、类/函数、行范围、DEV-A2文件SHA-256、相关测试路径、实际测试命令和结果。只有设计说明、类名清单或构建日志不算实现证据。

### 3.2 Worker必须提供/核验的证据

| 证据编号 | Worker位置 | 冻结前核验 |
|---|---|---|
| WRK-E01 | GET V2 response builder | 字段白名单、scope、completeness门禁、数组排序、截断行为 |
| WRK-E02 | generation event writers | 每个APP可见目录mutation与generation/event同业务事务覆盖 |
| WRK-E03 | H2 ACK upsert | 同代相同/不同hash、高代、低代、并发写入的预期语义 |
| WRK-E04 | H3 ACK handler | 事件身份/管理员/generation/deadline/device applied generation校验 |
| WRK-E05 | ACK persistence schema | 唯一键(device,event)、复合归属约束、append-only规则 |
| WRK-E06 | ACK response contract | 每事件状态、整批原子性、旧客户端兼容、错误码 |
| WRK-E07 | D1兼容测试 | 约束冲突、batch原子性、并发重放、实际D1语义；mock不得代替 |
| WRK-E08 | 版本/能力协商 | 旧schema_version=2客户端不被新字段/新状态破坏 |

Worker目前只校验客户端摘要为64位小写hex，不重算摘要；不能把格式验证说成内容验证。

## 4. H1/H2/H3冻结表（当前均未冻结）

### H1：单管理员目录内容摘要

候选对象：某一管理员、某一generation对应的目录内容。建议把管理员身份与generation作为显式输入域或明确绑定上下文，避免跨管理员/跨代摘要复用。

候选字段方向（仅供双端逐项确认，不是最终白名单）：
- admin_user_id
- generation
- groups及其稳定排序后的内容
- group内nodes及其稳定排序后的内容
- 需要证明节点来源/卡密授权关系时，只纳入能改变APP可见目录语义的稳定provenance字段

默认排除候选：
- server_time、请求/响应HTTP envelope、trace/request ID
- 其他管理员catalog
- 与目录内容无关的设备授权状态/令牌/限流metadata
- tombstone事件队列（H3单独处理）
- snapshot_complete、nodes_complete、错误标记等完整性门禁字段（这些先决定是否允许应用快照，不应被当作普通目录内容；最终仍需双端确认）

必须明确：空字符串与null、缺字段与默认值、整数与数字字符串、Unicode规范化、URI大小写/转义、对象键顺序、数组顺序、重复元素、unknown field处理。不能只说“JSON稳定排序”。

### H2：设备已应用代次回执

候选对象：APP完成某管理员完整快照Room事务后，对(device_id, admin_user_id, generation)持久化的snapshot_hash回执。

待冻结：
- H2是否直接复用H1，还是增加独立domain/version前缀。
- 同代重复提交同hash必须幂等。
- 同代不同hash究竟属于协议冲突、同代允许更新，还是因generation生成规则不够强而可合法发生；须由APP/Worker共同证明。
- 高代推进与低代回退的拒绝语义。
- Room事务失败、进程死亡、HTTP响应丢失时，H2状态和网络重试关系。

当前Worker源码允许同代snapshot_hash覆盖；本批不修改。

### H3：单个墓碑事件的清理结果摘要

候选对象：一个精确event_id在一个设备上执行本地清理后的稳定结果，不是整个目录快照，也不是HTTP请求体。

至少需要稳定表达：
- event_id、admin_user_id、generation、resource_type、group_id/node_id（以真实协议身份字段为准）
- cleanup outcome（例如 deleted / already_absent / superseded_by_newer_generation / not_applicable 等枚举仅为讨论示例，必须由实际实现与产品语义确认）
- 若需要计数，计数范围、去重规则与零值定义
- canonicalization version/domain

必须排除：
- 当前时间、执行耗时、WorkManager run ID、随机request ID、设备本地路径、异常堆栈、重试次数
- 与该event无关的其他管理员/组/节点状态

持久化要求：
- cleanup outcome、canonicalization version、result_hash与pending/confirmed状态必须在一个Room事务内保持一致。
- 同一event的hash一旦用于首次网络提交，就不可因后续重新执行cleanup或canonicalizer升级而重算覆盖。
- canonicalizer升级后，旧pending event仍按存储的旧版本/旧hash重试；新事件才使用新版本。
- 服务端ACK成功但响应丢失时，APP以同hash重放；收到明确确认后才将pending改为confirmed。
- 数据库恢复/设备更换时，按device scope制定恢复策略，禁止跨设备复用ACK。

## 5. ACK逐事件回执兼容提案（未实施）

### 5.1 目标

- 保留现有schema_version=2旧客户端的响应字段和行为。
- 新客户端可选择接收逐event receipt。
- 每个event明确为新插入或已存在且摘要一致。
- 已存在event摘要不一致时，不再静默成功；但必须等APP H3跨重启稳定hash通过证据门槛后再启用。
- 保持当前设计的整批原子性：任何event冲突时，不能部分确认其他event或applied generation。

### 5.2 建议的渐进式请求/响应

旧客户端请求（保持不变）：
- schema_version=2
- applied_generations
- acks

新客户端请求可在完成能力协商后增加可选字段，例如：
- ack_receipts_version=1

成功响应保留旧字段：
- device_id
- applied_admin_count
- ack_count（继续表示本次请求的acks条目数；不得重新解释成新增行数）

仅对显式请求逐事件回执的新客户端增加：
- ack_results: 每个请求event一条结果，至少包含event_id与status
- status候选值：inserted（本次首次持久化）、already_acked（已有记录且result_hash完全一致）
- 可增加ack_result_count，但不得让其与ack_count含义混淆

异hash冲突建议：
- 返回HTTP 409及稳定错误码（建议名：ACK_RESULT_HASH_CONFLICT），包含冲突event_id；不回显已存result_hash。
- 同一请求内其他新event及applied_generations不得部分提交；整批回滚。
- 该冲突行为仅在新客户端明确声明receipt能力、APP已证明同event跨重启稳定hash后启用。旧客户端在过渡期维持旧行为，或通过明确的API capability/version gate隔离。
- 若当前D1无法在同一原子batch内实现可靠hash比较与冲突回滚，则先不启用该行为；不得用batch前SELECT代替原子约束。

请求内重复event_id仍应在写入前返回400 DUPLICATE_ACK_EVENT，不产生任何ACK写入。

### 5.3 兼容边界

- 旧客户端忽略未知响应字段，因此只对 opt-in 请求返回新增字段。
- 旧客户端对409的处理可能是通用失败/无限重试；因此不能对所有schema_version=2客户端直接全局切换异hash409。
- 新客户端必须把inserted与already_acked都视为该event已被服务端确认；只有整批成功且每个event都有receipt后，才能逐项清除pending。
- 任何冲突/状态变化/数据库异常导致整批失败时，不得提前标记任何event或H2 applied generation已确认。
- `ack_count`继续保留历史请求计数语义，不能改成成功条数以免旧客户端统计兼容性变化。
- 具体字段名、状态码、协商字段和API schema版本仍须经APP调用点盘点及Worker API测试确认；本节是设计提案，不是已批准接口。

## 6. 双端固定向量与测试矩阵

### 6.1 H1向量

| ID | 输入变化 | 预期验证 |
|---|---|---|
| H1-01 | 相同对象重复计算 | 字节与hash完全一致 |
| H1-02 | 对象键顺序变化 | 按冻结规范保持一致 |
| H1-03 | group数组输入顺序变化 | 按冻结排序键归一；若顺序有业务意义则明确保留 |
| H1-04 | node数组输入顺序变化 | 同上，明确唯一稳定排序键 |
| H1-05 | Unicode NFC/NFD等价文本 | 按冻结规范一致或明确区分 |
| H1-06 | null、缺字段、默认值 | 行为明确且跨端一致 |
| H1-07 | 数字、数字字符串、边界整数 | 类型与编码一致，不隐式转换 |
| H1-08 | URI大小写、百分号转义、空格 | 不做未定义的“清洗”或重写 |
| H1-09 | 添加server_time/request_id | H1不变化（若最终确认排除） |
| H1-10 | 添加其他管理员catalog | 当前管理员H1不变化 |
| H1-11 | 修改当前管理员节点内容 | H1变化 |
| H1-12 | generation变化但内容相同 | 按冻结domain规则明确变化/不变 |

### 6.2 H2向量

| ID | 场景 | 预期验证 |
|---|---|---|
| H2-01 | Room快照事务成功后提交H2 | H2只指向已提交generation/hash |
| H2-02 | Room事务中途失败 | 无H2推进、无ACK |
| H2-03 | 同代同hash重试 | 幂等 |
| H2-04 | 同代异hash重试 | 按冻结规则明确拒绝/允许，不能未定义覆盖 |
| H2-05 | 更高generation | 正常推进 |
| H2-06 | 更低generation | 拒绝回退 |
| H2-07 | HTTP响应丢失后重试 | 复用原generation/hash |
| H2-08 | 进程死亡后恢复pending | 从Room读取原hash，不重算漂移 |
| H2-09 | 两个管理员相同generation | scope独立 |
| H2-10 | 多设备同管理员 | 设备回执互不覆盖 |

### 6.3 H3/ACK向量

| ID | 场景 | 预期验证 |
|---|---|---|
| H3-01 | 精确墓碑正常删除 | 结果枚举与hash稳定 |
| H3-02 | 资源本来已不存在 | outcome明确且重试稳定 |
| H3-03 | 更高generation已恢复资源 | 不误删新资源，结果稳定 |
| H3-04 | 同名不同ID资源 | 不串删、不串hash |
| H3-05 | 多管理员同名组/节点 | admin/resource scope隔离 |
| H3-06 | 24小时未到 | 不提前清理/ACK |
| H3-07 | cleanup后Room事务失败 | 不生成已确认pending hash |
| H3-08 | cleanup+hash持久化后进程崩溃 | 恢复后hash字节完全一致 |
| H3-09 | WorkManager重复执行 | outcome/hash不变 |
| H3-10 | canonicalizer升级，旧event仍pending | 按旧版本/旧hash重放 |
| H3-11 | Worker已写入ACK但HTTP响应丢失 | 同hash重放得到already_acked |
| H3-12 | 同event同hash重复 | already_acked |
| H3-13 | 同event异hash | 新协议明确冲突，不静默成功 |
| H3-14 | 请求内重复event_id | 400，零ACK写入 |
| H3-15 | 混合已确认event与新event | 每个event都有receipt |
| H3-16 | 混合批次其中一event异hash冲突 | 整批回滚，无部分确认 |
| H3-17 | 混合批次中途数据库约束失败 | applied generation与所有ACK整批回滚 |
| H3-18 | 同event不同device | ACK按device隔离 |
| H3-19 | 已确认event+新event+HTTP响应丢失 | 重试结果逐项稳定 |
| H3-20 | 设备更换/备份回滚 | 不跨device伪造receipt |
| H3-21 | 超过100项分批 | 批次边界、部分批次确认可恢复 |
| H3-22 | 过期entitlement仅用于清理ACK | 不恢复CARD读取权限 |
| H3-23 | FREE开关关闭 | 不误撤销既有FREE grant |
| H3-24 | tombstone与H1目录hash分离 | H1不因无关事件队列变化而变化 |

### 6.4 ACK兼容/回归测试

| ID | 客户端/服务端组合 | 预期 |
|---|---|---|
| ACK-C01 | 旧schema_version=2客户端+新Worker | 原响应字段与原兼容行为不破坏 |
| ACK-C02 | 新客户端未opt-in receipt | 仍按旧响应解析 |
| ACK-C03 | 新客户端opt-in receipt+新Worker | 每个event返回inserted/already_acked |
| ACK-C04 | 新客户端opt-in+重复event_id | 400 DUPLICATE_ACK_EVENT |
| ACK-C05 | 新客户端opt-in+异hash冲突 | 409稳定错误码、整批无写入 |
| ACK-C06 | 新客户端收到旧Worker响应 | 不把ack_count误认为逐event receipt；保持pending或走明确兼容策略 |
| ACK-C07 | ACK响应缺少event receipt | 不清除对应pending event |
| ACK-C08 | 部分receipt数组/重复receipt/未知event | 整批响应校验失败，不提前标记 |
| ACK-C09 | applied_generations与acks同批 | 失败时两者原子回滚 |
| ACK-C10 | ACK超过100项 | 客户端正确分批，逐批持久化确认 |

## 7. 实施门槛与禁止事项

满足以下条件前，不进入Worker业务实现：
1. APP-E01至APP-E12的关键源码证据已取得，特别是APP-E07/E08证明H3跨重启稳定。
2. H1/H2/H3各自canonicalization version、字段白名单、排序、null/Unicode/数字编码和至少一组双端固定向量经APP与Worker独立复算一致。
3. ACK旧/新客户端调用方盘点完成，确认能力协商和409处理兼容。
4. Worker候选mock覆盖逐事件receipt、hash冲突、混合批次整批回滚；再进行D1兼容测试。
5. 真实D1测试/迁移、Worker部署、PR合并仍须单独授权；本提案不构成授权。

明确禁止：
- 不因本提案直接修改Worker.js、APP源码、DDL/API或真实D1。
- 不启用全局异hash409，不改变H2同代hash语义。
- 不把ack_count解释为新增行数或逐事件确认。
- 不用batch前SELECT替代原子冲突保护。
- 不把mock/SQLite-only测试说成真实D1事务验证。
- 不重复旧DEV-A2路径/分支/PR/Library扫描；没有新工件线索时不要求用户重传。
- 不合并PR、不部署、不修改Secrets/bindings。

## 8. 本批实际执行与验证

- 读取根目录AGENTS、README、功能基线、开发进度、最新AI接手卡、工具可靠性总方案、第695/697批报告与会话、DEV-A2实施记录、DEV-A2 README、APP第664批会话。
- 复核main及Worker/APP候选分支已登记HEAD；读取Worker候选H2/ACK审计报告与第697批测试结论。
- 未取得新DEV-A2源码本体或二进制可读证据；没有重复旧路径扫描。
- 本批新增的是协议审计与验收设计文档；未运行新测试/CI。
- 未修改Worker.js、APP源码、测试代码、DDL/API、Secrets/bindings；未连接真实D1/Worker runtime；未执行Android Gradle/Room instrumentation/真机/Staging/生产；未merge/deploy。

## 9. 下一批（第699批）唯一优先

1. 若出现新的DEV-A2 ZIP/PATCH/Actions Artifact可读线索，先核对文件本体、大小、SHA-256、解压目录和DEV-A1→DEV-A2差异，再定位APP-E01至APP-E12源码。
2. 若没有新源码证据，不重复旧搜索；把ACK-C01至C10转为Worker候选integration mock测试设计/实现审查，先确认现有mock的D1 batch回滚模型足以表达整批失败；不改变handler业务语义。
3. 建立H1/H2/H3 canonical vector JSON schema与独立双端fixture目录规范，但不填入猜测的期望hash。
4. 继续保持不实施异hash409/同代异hash409；不改生产D1、不部署、不merge。
