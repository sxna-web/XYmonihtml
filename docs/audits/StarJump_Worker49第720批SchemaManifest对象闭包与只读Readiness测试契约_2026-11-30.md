# StarJump Worker49 第720批｜Schema Manifest对象闭包与只读Readiness测试契约

- 日期：2026-11-30
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-720
- main核验基线：`131ef5b3d46aa83ffde2f1f7072930bac9dfc2be`
- candidate：`feature/starjump-worker-dynamic-groups-ab`，实时HEAD `69e6d87861c065d03075be92b98b7bd32f7e8679`
- compare：diverged；candidate ahead 894 / behind 645；merge base `665c978e4e8d847d6700217175187e3c5a5c7c52`
- 本批类型：GitHub源码与DDL只读静态审计、实施契约设计；未实施代码或SQL。

## 1. 本批目标与结论

承接第719批，形成可落地的schema manifest对象清单、A/B/C能力门禁、只读readiness实现契约和静态/运行时测试矩阵；核验候选002 migration完整对象及003是否存在；重新检查ACK/H2/H3和owner-transfer当前缺口。

**结论：**
1. 候选 `APP-GROUP-SYNC-002.sql` 当前包含4张表、4个显式索引、12个触发器；本报告逐项列出其结构和职责。
2. 候选分支不存在 `APP-GROUP-SYNC-003.sql`；候选文件差异清单也没有003。H2/H3两个专用冲突触发器尚未落入migration。
3. 候选ACK入口在调用 `readAppCatalogGenerations()` 后才组装ACK batch；而该函数先batch INSERT缺失的catalog state。当前没有先行readiness门禁，入口调用次序存在写副作用。
4. 候选GET V2也依赖 `readAppCatalogGenerations()`，因此必须在首次state初始化前做A readiness。
5. 候选owner-transfer adapter仍仅核对required table names；SQL plan仍按E/M逐行展开匿名参数，尚未实现固定16项JSON snapshot bind，也未读取old/new管理员完整group snapshots。
6. 003缺失时B能力必须拒绝；不得用SQLite fixture trigger、trigger名称或ACK的INSERT OR IGNORE替代真正的schema与行为证明。

## 2. 本批读取与证据身份

### main
- `AGENTS.md`：blob `1bbd7c32f0cb4f01ce5d4732efd1ed3caede0a0b`
- `docs/星跃管理平台V2.5_功能基线与权限验收规范.md`：blob `dc8f6fcc0f3e2f8ac18ccdb638e34ace1fd1386e`
- `docs/audits/StarJump_V2.5_工具可靠性项目连续性与总进度控制总方案_V1_2026-11-27.md`
- 第719批报告、会话、开发进度、最新AI接手卡
- Batch77：`backend/worker/V2.5-DEV-B1-APP-IDENTITY-77/D1-HARNESS-ADMISSION-CONTRACT.md`

### candidate
- `tools/database_migrations/candidate_migrations/APP-GROUP-SYNC-002.sql`：blob `6fd62f714d28aa867a55d98aa3f44a57b13db23e`
- `backend/worker/V2.5-DEV-B1-APP-PROTOCOL-66/card-owner-transfer-sql-plan.mjs`：blob `c44bba356e4f4f41aed4ab167f590b583c33a511`
- `backend/worker/V2.5-DEV-B1-APP-PROTOCOL-66/card-owner-transfer-d1-adapter.mjs`：blob `66c28fbb07abf9f9c6867f09e1dfd1719860b870`
- `backend/worker/V2.5-DEV-B1-CORE-AUTH-49/Worker.js`：blob `5d766c2d9c4901aa894839a6645096f1bd6de9b8`
- `APP-GROUP-SYNC-003.sql`读取返回404；compare文件清单中也无003。
- GitHub branch API确认candidate HEAD为`69e6d87861c065d03075be92b98b7bd32f7e8679`。

## 3. APP-GROUP-SYNC-002 schema manifest基线

以下清单用于未来机器可读manifest；当前是从候选DDL静态提取的对象契约，不代表真实D1结构已核验。

### 3.1 四张表及列/主键

| 表 | 列（按DDL顺序） | 主键 |
|---|---|---|
| `app_admin_catalog_state` | `admin_user_id TEXT NOT NULL`; `current_generation INTEGER NOT NULL DEFAULT 0 CHECK >=0`; `updated_at INTEGER NOT NULL` | `admin_user_id` |
| `app_admin_catalog_events` | `event_id TEXT NOT NULL`; `admin_user_id TEXT NOT NULL`; `generation INTEGER NOT NULL CHECK >0`; `event_kind TEXT NOT NULL`; `resource_type TEXT NOT NULL`; `group_id TEXT NOT NULL`; `node_id TEXT NULL`; `payload_json TEXT NULL`; `content_hash TEXT NOT NULL DEFAULT ''`; `created_at INTEGER NOT NULL`; `delete_after INTEGER NULL` | `event_id` |
| `app_device_admin_sync_state` | `device_id TEXT NOT NULL`; `admin_user_id TEXT NOT NULL`; `applied_generation INTEGER NOT NULL DEFAULT 0 CHECK >=0`; `snapshot_hash TEXT NOT NULL DEFAULT ''`; `last_applied_at INTEGER NULL`; `last_seen_at INTEGER NOT NULL` | 复合 `(device_id, admin_user_id)` |
| `app_device_catalog_event_acks` | `device_id TEXT NOT NULL`; `event_id TEXT NOT NULL`; `admin_user_id TEXT NOT NULL`; `generation INTEGER NOT NULL CHECK >0`; `acked_at INTEGER NOT NULL`; `result_hash TEXT NOT NULL DEFAULT ''` | 复合 `(device_id, event_id)` |

### 3.2 Unique、FK与CHECK契约

- `app_admin_catalog_events`：
  - UNIQUE `(admin_user_id, generation)`
  - UNIQUE `(event_id, admin_user_id, generation)`（供ACK复合FK引用）
  - FK `admin_user_id -> app_admin_catalog_state.admin_user_id`
  - `event_kind IN ('upsert','tombstone')`
  - `resource_type IN ('group','node')`
  - group事件要求node_id为NULL；node事件要求node_id非NULL。
  - upsert要求delete_after为NULL；tombstone要求delete_after非NULL且等于created_at+86400。
- `app_device_admin_sync_state`：
  - FK `admin_user_id -> app_admin_catalog_state.admin_user_id`
  - `applied_generation >= 0`
- `app_device_catalog_event_acks`：
  - 复合FK `(event_id, admin_user_id, generation) -> app_admin_catalog_events(event_id, admin_user_id, generation)`
  - `generation > 0`
- `app_admin_catalog_state.current_generation >= 0`。

Manifest必须通过PRAGMA实际返回值校验列名、类型、notnull、default、PK序号；不能仅按列名集合判断。复合PK顺序必须按PRAGMA table_info的pk序号验证。Unique约束通过index_list/index_info核验，FK通过foreign_key_list核验。

### 3.3 四个显式索引

| 索引名 | 表 | 列顺序 |
|---|---|---|
| `ix_app_catalog_events_admin_generation` | `app_admin_catalog_events` | `admin_user_id, generation` |
| `ix_app_catalog_events_admin_tombstone` | `app_admin_catalog_events` | `admin_user_id, event_kind, delete_after, generation` |
| `ix_app_device_sync_admin_seen` | `app_device_admin_sync_state` | `admin_user_id, last_seen_at` |
| `ix_app_device_event_acks_event` | `app_device_catalog_event_acks` | `event_id, admin_user_id, generation` |

校验需同时检查索引名称、所属表、unique标志、partial标志（若API返回）和完整列顺序。不能只检查sqlite_master中存在同名index。

### 3.4 002的12个触发器

| # | 名称 | 时机/目标 | 必须验证的语义 |
|---:|---|---|---|
| 1 | `trg_app_catalog_event_generation_guard` | BEFORE INSERT / `app_admin_catalog_events` | state必须存在；新generation必须等于当前generation+1 |
| 2 | `trg_app_catalog_event_advance_generation` | AFTER INSERT / `app_admin_catalog_events` | 同步推进对应admin state generation并更新updated_at |
| 3 | `trg_app_catalog_events_no_update` | BEFORE UPDATE / events | 拒绝修改append-only事件 |
| 4 | `trg_app_catalog_events_no_delete` | BEFORE DELETE / events | 拒绝删除append-only事件 |
| 5 | `trg_app_device_event_ack_validate` | BEFORE INSERT / ACKs | 只允许已应用且过delete_after期限的精确tombstone ACK |
| 6 | `trg_app_device_event_acks_no_update` | BEFORE UPDATE / ACKs | ACK append-only |
| 7 | `trg_app_device_event_acks_no_delete` | BEFORE DELETE / ACKs | ACK append-only |
| 8 | `trg_app_device_sync_generation_guard_insert` | BEFORE INSERT / sync state | admin state存在且applied_generation不超当前generation |
| 9 | `trg_app_device_sync_generation_guard_update` | BEFORE UPDATE OF applied_generation,admin_user_id / sync state | 更新后admin state存在且generation不超当前generation |
| 10 | `trg_app_catalog_state_generation_guard` | BEFORE UPDATE OF current_generation / catalog state | generation只能恰好+1 |
| 11 | `trg_app_catalog_state_no_delete` | BEFORE DELETE / catalog state | 不允许删除state |
| 12 | `trg_app_device_sync_no_generation_rollback` | BEFORE UPDATE OF applied_generation / sync state | 不允许applied_generation倒退 |

Manifest对trigger至少记录：name、type=trigger、tbl_name、timing、event（INSERT/UPDATE/DELETE）、UPDATE OF列集合、WHEN条件、关键语义断言和来源migration。触发器名称相同但目标表、时机、UPDATE OF列或SQL body被改动，均不得判为ready。

## 4. 003预期对象与缺失状态

候选分支目前没有003 migration。下一候选migration设计应新增两个对象，不覆盖002：

1. `trg_app_device_sync_snapshot_hash_conflict`
   - BEFORE UPDATE，目标 `app_device_admin_sync_state`
   - 对相同device/admin，当NEW.applied_generation=OLD.applied_generation且NEW.snapshot_hash与OLD.snapshot_hash不同，抛出精确marker `APP_SNAPSHOT_HASH_CONFLICT`。
   - 同代同hash允许幂等；高generation允许推进；低generation继续由既有rollback guard拒绝。
2. `trg_app_device_event_ack_hash_conflict`
   - BEFORE INSERT，目标 `app_device_catalog_event_acks`
   - 当相同(device_id,event_id)已存在，但admin_user_id、generation或result_hash任一不同，抛出 `ACK_RESULT_HASH_CONFLICT`。
   - 完全相同重放允许由精确冲突处理变为no-op，不覆盖首次acked_at/result_hash。

003不存在时，B readiness必须失败关闭；不得把002存在、ACK表可插入、SQLite测试夹具trigger或Worker catch通用错误当作替代。

**风险保留：**APP DEV-A2跨进程重启的result_hash稳定性仍缺源码证据。即使未来003 trigger实现，也必须先证明同一ACK结果在重启后生成相同hash，否则异hash409可能把合法重试误判为冲突。

## 5. 分层readiness契约

### A：Catalog V2读取/事件写入能力
要求：
- 002四表、列、PK/unique/FK/CHECK完整；
- 4个显式索引列序正确；
- 002的12个trigger全部存在且SQL语义匹配；
- 相关业务表/列由具体入口的dependency manifest补齐。
用途：GET groups V2、catalog event producer。

### B：设备ACK/H2/H3能力
要求：
- 完整满足A；
- 003两个专用trigger存在、目标表/时机/SQL语义及marker正确；
- H2/H3 Worker SQL冲突处理与trigger契约匹配。
用途：POST groups/ack。003缺失时拒绝ACK写入。

### C：Owner-transfer目录事件能力
要求：
- 完整满足A；
- owner-transfer业务表、字段、唯一约束、FK及查询/更新所需列全部ready；
- old/new admin完整groups snapshot、state初始化、逐group事件处于同一D1 batch；
- 固定16项JSON binds和count/anti-join CAS契约落实。
若该请求还写设备sync state或ACK，则必须额外满足B。

能力依赖应显式表达为manifest capability graph；入口只能请求自己需要的能力，不能以B缺失为由错误阻断只需A的GET，也不能让ACK绕过B。

## 6. Readiness实现契约

1. 必须是纯只读函数：只执行sqlite_master与PRAGMA读取，不执行INSERT/UPDATE/DELETE、不运行migration、不创建ledger、不修复schema。
2. 检查顺序：读取sqlite_master对象清单；按固定表名执行PRAGMA table_info、index_list/index_info、foreign_key_list；校验manifest；最后核验trigger目标表和SQL契约。
3. 所有入口必须在任何catalog state初始化、任何业务写、任何batch之前完成readiness。
4. GET V2必须在首次调用`readAppCatalogGenerations()`之前检查A。ACK必须在调用该函数之前检查B。owner-transfer adapter必须在读写业务前检查C。
5. 当前`readAppCatalogGenerations()`会batch INSERT缺失state，不能把它当作只读探测函数，也不能先调用后检查。
6. readiness不得跨请求永久缓存true；本批建议每次请求核验，若将来要短TTL缓存需独立定义迁移失效机制。
7. schema缺失/语义不符：HTTP 503 `APP_CATALOG_SCHEMA_NOT_READY`；sqlite_master/PRAGMA读取失败：HTTP 503 `APP_CATALOG_SCHEMA_CHECK_UNAVAILABLE`。
8. 错误响应只返回能力层、对象名和稳定错误码；不得回显SQL、bind值、数据库凭证、敏感数据。
9. readiness结果不允许静默降级到旧版不完整目录，不允许自动创建缺失表/索引/trigger。

### Trigger语义验证策略
不能只用trigger name，也不建议用简单substring断言SQL语义。未来manifest应从审定的候选migration生成trigger SQL canonical token digest：
- tokenizer保留字符串字面量、操作符、标识符和关键字；
- 仅忽略空白及SQL注释，不能把不同字符串marker归一化为相同值；
- manifest固定每个trigger的目标表、时机、UPDATE OF列和canonical digest；
- runtime读取sqlite_master.sql并按同一规则规范化后比对。
这能锁定审定DDL文本，但不能替代SQLite/D1行为测试；trigger的实际RAISE传播、UPSERT触发顺序必须单独测试。digest应在003 SQL审定后生成，当前不得伪造hash。

## 7. 自动化测试计划（本批未实施/未运行）

### 7.1 Schema manifest positive/negative
- 完整002结构：A ready。
- 逐一删除四表、关键列、PK列序、unique约束、复合FK、4索引：A not ready。
- 索引同名但错表、错列、错顺序、unique/partial属性不符：A not ready。
- 逐一删除12 triggers；trigger错目标表、错时机、UPDATE OF列缺失、WHEN条件变更、marker/关键语义改变：A not ready。
- sqlite_master/PRAGMA抛错、返回畸形结果：CHECK_UNAVAILABLE。
- 完整002+正确003两trigger：B ready；缺任意003 trigger、marker错误、目标表错误：B not ready。
- 只满足A：GET可用，ACK必须503；不能因B缺失误判A不可用。

### 7.2 Readiness side-effect barrier
对GET V2、ACK、owner-transfer分别注入readiness失败：
- HTTP 503及稳定错误码；
- readiness检查期间无INSERT/UPDATE/DELETE；
- 不调用`readAppCatalogGenerations()`；
- 不执行db.batch；
- 不生成event、ACK、sync state、owner-transfer request、audit；
- readiness通过后才允许进入后续处理。
用可观察的DB spy记录prepare SQL和batch调用序列，明确验证门禁早于所有写语句。

### 7.3 编号16 binds tokenizer
- SQL tokenizer忽略单引号/双引号/反引号/bracket标识符中的问号、行注释、块注释；
- 接受重复`?1..`?16；拒绝匿名`?`、`?0`、`?17+`、编号空洞；
- SQL中1..16每个编号至少出现一次；
- `.bind()`参数数目必须恰16，顺序严格对应第719批参数映射；
- 不允许把字符串中的`?17`误识别为绑定参数；
- JSON快照字段和count字段逐项配对，不允许undefined/NaN/错误类型。
注意：这是计划中的源码静态测试，不代表候选当前已通过。

### 7.4 JSON集合CAS fixture
对E(entitlements)、M(active mappings)、G_old、G_new分别覆盖：
- 空数组、单条、多个、阈值附近及大集合；
- 重复主键、缺字段、额外字段、错误类型、非法owner；
- nullable字段显式null与字段缺失；
- JSON多一条/少一条、DB多一条/少一条；
- DB行在预读后并发新增/删除/改owner/改status/改expires_at；
- mapping group被删除、mode变化、owner变化、enabled变化；
- old/new一侧为空、两侧都空、混合mode与enabled状态；
- 四个JSON各自UTF-8 byte数边界及超过2,000,000 bytes拒绝；
- SQL文本超过100KB拒绝；bind固定16且不随E/M增长。

### 7.5 H2/H3冲突和结果统计
- H2：同代同hash重放、同代异hash冲突、高代推进、低代拒绝。
- H3：同device/event完全同admin/generation/result_hash重放；任一维度不同冲突。
- trigger marker在SQLite和获准D1 runtime中的异常传播、Worker catch映射分别验证。
- ACK statement index与batch结果逐项对应，统计inserted/replayed/requested；保留旧`ack_count`语义直到APP DTO兼容契约确认。
- 在APP跨进程hash稳定性未证明前，不启用异hash409产品行为。

## 8. 本批复核的候选源码缺口

### Owner transfer
- SQL plan仍使用匿名问号逐条展开：`10 + 8E + 5M`；没有固定16项JSON snapshot。
- adapter只预读card、target、entitlements、active mappings；没有预读old/new管理员完整`app_groups`。
- schema check只检查required table names，不检查列、index、FK、002/003 trigger。
- 因此仍存在D1 100 bind上限风险、双边generation refresh不完整和schema readiness缺失。

### ACK/H2/H3
- ACK入口先调用`readAppCatalogGenerations()`；该函数先batch INSERT缺失state。
- H2 UPSERT仍允许同generation更新snapshot_hash。
- H3仍使用`INSERT OR IGNORE`；没有异值冲突trigger。
- ACK返回`ack_count: acks.length`，代表请求数量而非实际新增行。
- 003 migration不存在；APP跨重启result_hash稳定性仍未证明。

### GET V2
- GET V2也调用会初始化state的`readAppCatalogGenerations()`；A readiness必须在其之前。
- GET V2还依赖真实card mapping、entitlement、group等业务schema；四张catalog表ready并不等于整个GET数据闭包ready。

## 9. 本批未执行项目与安全边界

- 未修改Worker/API/APP/DDL/test/workflow。
- 未创建003 migration或schema manifest代码。
- 未运行Node、SQLite、Miniflare、workerd或任何SQL。
- 未连接真实D1；未执行真实D1 schema读取、DDL或DML。
- 未读取/修改Secrets或bindings。
- 未部署、未merge、未cherry-pick。
- 当前环境缺OS级网络隔离能力；不得启动Miniflare/workerd。
- Batch77远端D1 default-deny继续有效；Cloudflare截图显示的staging Worker/D1属于生产环境，不得据名称当作disposable。

## 10. 下一步与回滚

下一批建议顺序：
1. 先在文档层把manifest转成正式机器可读JSON草案，包含4表、约束、4索引、12个002 triggers、2个003预期trigger及A/B/C capability dependencies。
2. 在用户明确授权后，才创建独立候选分支实现readiness模块和静态测试；不直接修改main Worker、不合并候选分支。
3. 先做纯静态tokenizer/manifest tests；运行环境具备OS级禁网隔离后，才考虑本地隔离SQLite/Miniflare测试。
4. 003 migration必须独立审定、独立测试，不能覆盖002。
5. DEV-A2跨重启hash稳定性证据未取得前，H3异hash409继续阻断。

回滚：本批只归档审计/会话/进度/handoff文档；不涉及业务代码、数据库或线上资源。可revert本批文档提交，无数据库回滚步骤。
