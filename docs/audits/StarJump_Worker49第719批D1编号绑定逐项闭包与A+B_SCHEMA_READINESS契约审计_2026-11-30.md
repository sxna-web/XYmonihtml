# 星跃 Worker49 第719批｜D1编号绑定逐项闭包与A+B schema readiness契约审计

- 日期：2026-11-30
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-719
- main 起始 HEAD：7922ab9f4983c60c10494219cddac8ee49ddb14b
- Worker 候选 HEAD：69e6d87861c065d03075be92b98b7bd32f7e8679
- compare：diverged；candidate ahead 894 / behind 635；merge base 665c978e4e8d847d6700217175187e3c5a5c7c52
- 状态：ORDERED_BIND_SYNTAX_CONFIRMED / CANDIDATE_STILL_EXPANDED_BINDS / SCHEMA_READINESS_GAP_CONFIRMED / FAIL_CLOSED_CONTRACT_DESIGNED / NO_RUNTIME_TEST / NO_D1_ACCESS

## 1. 本批执行边界

已重新读取根目录 AGENTS.md、README、最新AI接手卡、功能基线、开发进度、工具可靠性总方案、Batch77 D1 harness准入契约、第718批报告/会话；重新读取候选 owner-transfer plan/adapter、APP-GROUP-SYNC-002.sql、Worker.js，并实时compare main/candidate。

本批仅做源码静态核对、D1官方文档核验和schema readiness设计。没有修改Worker/API/APP/DDL/test/workflow；没有执行SQL/migration；没有运行Node/SQLite/Miniflare/workerd；没有连接真实D1；没有读取/修改Secrets或bindings；没有cherry-pick/merge/部署。

## 2. D1 ?NNN 编号绑定：官方语法确认

Cloudflare D1官方 Prepared statement methods 文档（Last updated 2026-11-20）明确：
- D1支持Ordered参数 ?NNN 与Anonymous参数 ?；
- ?NNN的编号代表第NNN个绑定参数；
- bind(v1,...,vN)可按编号绑定，官方示例使用SQL ?2 与 ?1；
- 每条query最多100个bound parameters；
- JSON数组可以作为单个字符串参数并通过 json_each(?1) 展开。

因此第718批固定16项方案的占位符语法成立，不再属于“需要先验证D1是否支持编号参数”的未知项。仍需在获准的隔离测试环境验证具体CAS SQL和绑定数组，但不需要用匿名问号重复绑定同一个值。

官方资料：
- https://developers.cloudflare.com/d1/worker-api/prepared-statements/
- https://developers.cloudflare.com/d1/platform/limits/

## 3. 16项绑定参数闭包表

SQL使用 ?1 至 ?16，JS必须按序调用 .bind(v1,...,v16)。SQL中同一值重复使用时，重复写同一编号，不增加绑定值。所有16个编号都必须至少出现一次；静态检查需确认最大编号恰为16、无编号0、无大于16的编号、没有意外匿名 ?。

| 编号 | JS bind位置 | 绑定值 | SQL用途 |
|---:|---:|---|---|
| ?1 | 1 | cardId | card、entitlement、mapping关联条件 |
| ?2 | 2 | oldAdminId | card原owner、entitlement/mapping/group owner |
| ?3 | 3 | expectedCardStatus | card状态CAS |
| ?4 | 4 | expectedManualDisabled | card手动禁用CAS |
| ?5 | 5 | expectedCardExpiresAt | card expires_at nullable CAS |
| ?6 | 6 | targetAdminId | target active校验、新owner groups快照 |
| ?7 | 7 | sessionId | 超管session校验 |
| ?8 | 8 | actorId | session.user_id及super_admin actor校验 |
| ?9 | 9 | entitlementSnapshotJson | entitlement完整快照JSON |
| ?10 | 10 | entitlementCount | entitlement行数 |
| ?11 | 11 | mappingSnapshotJson | active card mapping完整快照JSON |
| ?12 | 12 | mappingCount | active mapping行数 |
| ?13 | 13 | oldGroupsSnapshotJson | 原管理员完整分组ID/owner快照JSON |
| ?14 | 14 | oldGroupCount | 原管理员分组数 |
| ?15 | 15 | newGroupsSnapshotJson | 新管理员完整分组ID/owner快照JSON |
| ?16 | 16 | newGroupCount | 新管理员分组数 |

### 3.1 必须出现的SQL约束

- card：?1、?2、?3、?4、?5；target active：?6；session：?7、?8。
- entitlement：DB count = ?10；json_array_length(?9)=?10；数据库→JSON anti-join与JSON→数据库 anti-join；比较id、admin_user_id、device_id、starts_at、expires_at、purge_at、status全部字段。
- mapping：DB active mapping count = ?12；json_array_length(?11)=?12；双向集合anti-join；比较id、card_id、admin_user_id、group_id、status，并JOIN app_groups验证group owner和mode仍是oldAdmin/card。
- old groups：DB owner集合count = ?14；JSON数组长度相等；双向anti-join；每项比较group_id与admin_user_id=?2。
- new groups：DB owner集合count = ?16；JSON数组长度相等；双向anti-join；每项比较group_id与admin_user_id=?6。
- JSON数组为空必须传字符串 []，count传整数0；不允许把空数组传NULL。
- 所有绑定值禁止undefined；nullable时间字段必须显式写入JSON null，并在JS对象构造阶段验证字段存在。

### 3.2 双向集合等价，不能只有单向 anti-join

只验证“数据库每行都能在JSON找到”不足以证明两个集合相等。每个快照必须同时做到：

1. 数据库行数等于绑定count；
2. JSON数组长度等于绑定count；
3. 不存在数据库行无法在JSON中按主键+完整白名单字段找到；
4. 不存在JSON元素无法在数据库中按主键+完整白名单字段找到；
5. JS预检拒绝重复主键、重复group_id、缺失属性、错误类型、非法owner和排序不稳定。

count + 双向anti-join保证集合基数与内容一致；JS重复ID检查使失败原因更明确。不能只靠JSON长度或只靠DB count。

### 3.3 NULL、JSON类型和字段缺失

- JSON显式null由 json_extract(...) 读取为SQL NULL；使用SQLite IS语义与nullable数据库字段比较。
- JSON属性缺失也可能使 json_extract 返回SQL NULL，因此不能把“字段缺失”和“显式null”混为一谈。JS必须用 Object.hasOwn/等价自有属性检查确保每个白名单字段存在；再验证值类型。
- 对nullable字段额外检查 json_type(json,'$.field') 是 'null' 或预期类型；禁止用简单的 IS NULL 同时接受缺字段。
- entitlement的device_id/status/id/admin_user_id必须是非空字符串；时间字段只能是明确约定的字符串或null。
- mapping状态必须是active，group_admin_user_id必须等于oldAdminId，mode必须为card。
- group快照的group_id/admin_user_id必须是合法字符串；快照查询应包含管理员所有mode及enabled/disabled状态的分组，不能按mode过滤。

### 3.4 UTF-8大小与SQL限制

- 对四个JSON字符串分别用 new TextEncoder().encode(json).byteLength 计算UTF-8字节数，不用JS .length代替。
- 任一绑定字符串超过D1 2,000,000 bytes限制时，batch前失败关闭；实际应预留明显余量，不把2MB当作目标容量。
- SQL文本仍须小于100KB；固定16 binds不代表SQL文本、JSON值、batch时长或Worker内存没有限制。
- 四类快照都必须在batch外预读，随后在同一batch的首条CAS中进行集合比对，避免预读后变化未被发现。

## 4. 候选源码现状：固定16 binds尚未实施

### 4.1 owner-transfer SQL plan

文件：backend/worker/V2.5-DEV-B1-APP-PROTOCOL-66/card-owner-transfer-sql-plan.mjs

静态确认：
- 当前仍为 entitlementChecks = entitlements.map(...) 与 mappingChecks = mappings.map(...)逐条展开匿名 ?。
- 当前首条assert绑定公式仍是 10 + 8E + 5M。
- entitlements每条8 binds，active mappings每条5 binds。
- 当前SQL没有四组JSON快照、没有固定16编号参数，也没有old/new完整groups集合CAS。
- 不能把第718/719批文档方案写成“代码已修复”。

### 4.2 owner-transfer adapter

文件：backend/worker/V2.5-DEV-B1-APP-PROTOCOL-66/card-owner-transfer-d1-adapter.mjs

静态确认：
- 预读card、target admin、entitlements、active mappings。
- 未预读old admin与target admin的完整 app_groups 集合。
- 当前requiredTables只查询表名存在性；不检查列、索引、外键、002触发器或003 H2/H3触发器。
- batch当前仅为old admin mapping涉及的group初始化state并逐条发event；没有new admin全组刷新，也没有empty-group双边state init。
- owner-transfer现状不能作为双边目录刷新完整的实现证据。

## 5. A+B schema readiness fail-closed契约

### 5.1 分层能力门禁

不能用单个“4张表存在”结果代表A+B协议已就绪。至少区分：

**A. Catalog V2读取/事件写入门禁**
- 002四表完整存在：app_admin_catalog_state、app_admin_catalog_events、app_device_admin_sync_state、app_device_catalog_event_acks。
- 四表关键列、主键/唯一键、外键符合002契约。
- 002全部12个触发器存在、绑定正确表、操作时机正确。
- 四个002索引存在且列序符合migration定义。
- Catalog event generation、append-only、ACK tombstone/deadline/applied-state约束全部在场。

**B. ACK/H2/H3写入门禁**
- 满足A。
- 003两个专用hash conflict trigger均存在且定义正确：
  - trg_app_device_sync_snapshot_hash_conflict：BEFORE UPDATE，目标表 app_device_admin_sync_state，比较同代snapshot_hash，冲突marker为 APP_SNAPSHOT_HASH_CONFLICT。
  - trg_app_device_event_ack_hash_conflict：BEFORE INSERT，目标表 app_device_catalog_event_acks，同device/event的admin_user_id、generation、result_hash任一不一致时抛 ACK_RESULT_HASH_CONFLICT。
- Worker H2 UPSERT必须让同代异hash进入UPDATE trigger；H3使用精确 ON CONFLICT(device_id,event_id) DO NOTHING。
- 任一003 trigger缺失或SQL定义不符，ACK route整体拒绝处理applied progress/acks，不可只降级其中一项。

**C. Owner-transfer目录事件写入门禁**
- 除owner-transfer业务表/列/约束外，必须满足A中的catalog state/event表与generation guard/advance trigger。
- old/new完整group snapshots、双边state初始化与逐group event必须在同一业务batch。
- Owner-transfer是否必须依赖H2/H3 trigger由调用能力区分；但若同一请求还要写设备sync state/ACK，则必须满足B。

### 5.2 结构检查方式

Cloudflare D1 SQL statements文档列明可使用：
- sqlite_master 查询表、索引、触发器及其原始SQL；
- PRAGMA table_info("TABLE_NAME") 检查列；
- PRAGMA index_list("TABLE_NAME") 与 PRAGMA index_info("INDEX_NAME") 检查索引列；
- PRAGMA foreign_key_list("TABLE_NAME") 检查外键。

建议readiness实现先以一条只读 sqlite_master 查询取得目标表/索引/trigger的 type,name,tbl_name,sql，再用固定表名的PRAGMA检查列、主键、索引、外键。不要把用户输入拼进PRAGMA对象名。

仅检查trigger名字不够：还必须核对 tbl_name、BEFORE/AFTER事件时机和SQL语义片段/规范化定义。若trigger名称存在但SQL body不符合契约，仍视为not ready。可以将migration SQL规范化后计算指纹并与代码内固定期望值比较，但需处理SQLite存储SQL文本的规范化差异；指纹规则本身也要测试。

### 5.3 002必须检查的12个trigger

| Trigger | 目标表 | 关键约束 |
|---|---|---|
| trg_app_catalog_event_generation_guard | app_admin_catalog_events | state存在；NEW.generation=current+1 |
| trg_app_catalog_event_advance_generation | app_admin_catalog_events | INSERT后推进state |
| trg_app_catalog_events_no_update | app_admin_catalog_events | append-only |
| trg_app_catalog_events_no_delete | app_admin_catalog_events | append-only |
| trg_app_device_event_ack_validate | app_device_catalog_event_acks | tombstone、deadline、applied_generation |
| trg_app_device_event_acks_no_update | app_device_catalog_event_acks | append-only |
| trg_app_device_event_acks_no_delete | app_device_catalog_event_acks | append-only |
| trg_app_device_sync_generation_guard_insert | app_device_admin_sync_state | applied_generation不超catalog |
| trg_app_device_sync_generation_guard_update | app_device_admin_sync_state | admin/generation归属合法 |
| trg_app_catalog_state_generation_guard | app_admin_catalog_state | generation只能+1 |
| trg_app_catalog_state_no_delete | app_admin_catalog_state | state保留 |
| trg_app_device_sync_no_generation_rollback | app_device_admin_sync_state | applied_generation不得回退 |

002显式索引：
- ix_app_catalog_events_admin_generation → app_admin_catalog_events(admin_user_id,generation)
- ix_app_catalog_events_admin_tombstone → app_admin_catalog_events(admin_user_id,event_kind,delete_after,generation)
- ix_app_device_sync_admin_seen → app_device_admin_sync_state(admin_user_id,last_seen_at)
- ix_app_device_event_acks_event → app_device_catalog_event_acks(event_id,admin_user_id,generation)

### 5.4 readiness执行时序与错误语义

- 所有A+B V2/ACK/owner-transfer event writer在任何catalog state初始化、业务写入、batch之前执行readiness检查。
- 当前候选 readAppCatalogGenerations() 会通过batch INSERT缺失的catalog state；因此不得把它放在readiness之前。readiness本身必须纯只读。
- readiness检查失败：HTTP 503，稳定错误码建议 APP_CATALOG_SCHEMA_NOT_READY；检查查询本身失败：HTTP 503，APP_CATALOG_SCHEMA_CHECK_UNAVAILABLE。
- 返回体只列出缺失/错误对象名称和能力层级，不回显SQL、绑定值、数据库凭证或敏感信息。
- 不得自动创建表、trigger、index、migration ledger或“修复”schema；Worker runtime只能检查，migration由单独审批流程处理。
- readiness不得缓存为跨请求永久true；migration可能在Worker isolate存活期间变更。若后续要缓存，必须定义短TTL、部署版本和失败失效策略并单独评审。
- 检查逻辑只读取schema，不写业务数据；不把“查询成功但trigger缺失”当作ready。

## 6. 候选 Worker 现状：readiness缺口已确认

### 6.1 Owner-transfer

adapter当前只查 sqlite_master 中requiredTables名字。它不验证列、index、foreign key、002的12个trigger，也不验证003两个hash trigger。即使表存在但关键trigger缺失，当前逻辑仍会继续组装业务batch。

### 6.2 ACK route

候选 appGroupsAckForDevice()：
- 读取entitlement、FREE grant与catalog generations；
- readAppCatalogGenerations()会先初始化缺失的catalog state；
- H2 UPSERT直接覆盖同generation的snapshot_hash；
- H3使用 INSERT OR IGNORE；
- 没有在入口检查H2/H3 trigger readiness；
- ack_count仍等于请求数组长度，而非真实新增行数。

因此不能只在owner-transfer adapter里补trigger检查；ACK route必须在任何catalog state写入前执行B门禁。GET V2同样要在readAppCatalogGenerations()前执行A门禁，避免未迁移/不完整schema产生副作用或返回伪完整快照。

## 7. 测试与验证矩阵（本批未运行）

### 7.1 编号参数静态检查
- SQL tokenizer必须忽略字符串字面量、注释中的问号，提取实际参数tokens。
- 允许 ?1.. ?16重复引用；拒绝匿名?、?0、?17及编号空洞。
- .bind()必须恰有16个值且顺序匹配表3。
- SQL中每个参数编号至少出现一次；四个JSON与count对应正确。
- 对SQL文本长度、四JSON UTF-8 bytes、undefined值、JSON parse与字段own-property执行单元测试。

### 7.2 CAS集合测试
- E/M/G_old/G_new分别为0、1、阈值附近和较大值；
- JSON重复ID、额外JSON元素、缺少DB元素、DB并发新增/删除、owner变更、字段变更；
- nullable字段显式null与字段缺失必须区分；
- mapping group被删除、转mode、换owner、disabled/enabled变化；
- old/new groups空集合、单边空、双边非空、混合mode、enabled/disabled。

### 7.3 schema readiness测试
- 002全量schema + 003两trigger齐全：ready；
- 每个表、列、PK/unique/FK、index、12个002trigger、2个003trigger逐一删除/错表/改时机/改marker：必须not ready；
- trigger名称相同但SQL body语义改变：not ready；
- sqlite_master/PRAGMA查询错误：CHECK_UNAVAILABLE；
- 确认readiness运行期间没有INSERT/UPDATE/DELETE；
- ACK/GET/owner-transfer入口在readiness失败时均不得触发 readAppCatalogGenerations() 或任何batch写入；
- 仅满足A时GET V2可按A能力运行；ACK必须满足B；owner-transfer事件写入必须满足C。

当前OS级网络隔离条件仍不满足Miniflare/workerd启动要求；本批没有运行SQLite/Miniflare/workerd。上述仅为测试设计，不是测试结果。

## 8. main最小移植与分支策略

- ACK handler函数级可与Protocol66管理模块解耦，但当前H2/H3结果契约与schema readiness缺失，不得移植上线。
- GET groups V2依赖A+B四表及CARD mapping/entitlement/group模型，必须整体核对，不得只复制handler。
- owner-transfer当前plan/adapter既有bind超限，也缺双边groups snapshot及schema readiness，必须在main基线上独立最小重写，不可覆盖Worker.js。
- main/candidate仍diverged，candidate ahead894/behind635；merge base 665c978e4e8d847d6700217175187e3c5a5c7c52。禁止整体merge/cherry-pick。

## 9. 结论与下一步

本批新增确定性证据：
1. D1官方明确支持 ?NNN，固定16项bind方案语法成立；
2. 候选owner-transfer仍在逐行展开参数，未实施固定bind；
3. 候选owner-transfer schema check只检查表名；
4. ACK/GET V2在catalog state初始化前没有schema readiness gate；
5. ACK当前H2/H3语义与002/003 trigger readiness均未完成。

下一批优先形成可供实现的静态schema manifest与测试代码计划；若要在候选分支实施，先单独取得用户对候选分支源码/测试修改的明确授权。不得把候选分支当成真实D1试验场。Batch77真实D1 default-deny继续。

回滚：本批只新增/更新审计文档、会话、进度和handoff；未修改业务源码、DDL或线上资源，可revert对应文档提交，无数据库回滚。
