# 第690批｜Worker49排序补丁数据库结构与查询联接审计

- 日期：2026-11-29
- main 起始 HEAD：`e689a1a07248cbe357535e01f77a4c6ec2667a31`
- Worker 候选分支：`feature/starjump-worker-dynamic-groups-ab`
- Worker 候选 HEAD：`f5bf5c02b71c4dc381e72531da4ec3bf09573b40`
- Worker.js blob：`8b91ea34c185c80d855fb9670ed21b3e44ef8d2e`
- integration test blob：`709ca3d316a5de69bc0f19b57cbd78fa205aa7de`
- APP 动态分组分支 HEAD：`bcb4a9b42ea59c59e734a20dfb48cca29ec58c89`
- 本批性质：只读静态审计；没有修改 Worker/APP 业务代码、测试或 DDL。

## 1. 本批结论

第688批排序补丁草案不能原样直接实施，原因不是发现了权限逻辑错误，而是基础表结构证据不完整，并且 CARD 查询草案有一处排序优先级调整：

1. 候选 V2 DDL 能证明 `app_admin_catalog_events.event_id` 是 TEXT 主键，且 `(admin_user_id, generation)` 唯一；因此 tombstone 的 `ORDER BY admin_user_id, generation` 在该候选结构下已经是全序，追加 event_id 只是防御性冗余，不是当前 DDL 下的必要 tie-break。
2. 候选 DDL/夹具没有提供 `node_records` 与 `app_groups` 基础表的正式建表定义。Worker 查询确实使用 `n.id`、`g.id`，但本轮无法证明这两个字段的实际类型、主键/唯一约束、索引或字段 collation。不能把“代码中使用 ID”写成“数据库已证实 ID 唯一”。
3. 第688批 CARD 候选排序把 `g.id` 放在已有的 `m.card_id` 前面，会改变原有 card_id 优先级。若目标是只追加稳定键并保留现有排序语义，应将 group ID 放在 card_id 后面，再以 entitlement ID 作为最终键。
4. 现有 mockDb 对 group/node/tombstone 查询返回预置数组，不执行 SQL ORDER BY；CARD mock 还用 `find()` 为每条 mapping 取一个 entitlement，无法模拟同卡同设备多条 entitlement 的 join cardinality。当前 150 项 CI 不覆盖本轮排序 tie-break。
5. APP 6.00.50 原始基线的 Room `userOrder` 排序证据不代表 DEV-A2 动态目录的 Repository/UI/hash 处理；DEV-A2 实际源码仍未取得可读证据。

因此本批修正第688批草案，仍不改 Worker 业务代码；排序补丁保持待实施，需先取得基础表 schema 与 DEV-A2 hash/排序证据。

## 2. 逐表结构与字段证据

### 2.1 `node_records n` 与 2001 条边界

Worker `groupNodeList(db, groupId)` 查询：

- FROM `app_group_sources gs`
- JOIN `subscription_sources s ON s.id = gs.source_id`
- JOIN `node_records n ON n.source_id = s.id`
- SELECT `n.id, n.name, n.protocol, n.server, n.port, n.uri, n.tier`
- 当前排序 `ORDER BY n.name ASC LIMIT 2001`
- 返回时取前 2000 条；结果数大于 2000 时 `complete=false`。

本轮可证实：
- `n.id`、`n.name` 是查询中实际使用的列；`n.id`也被作为节点返回身份。
- `LIMIT 2001` 是检测超限的哨兵策略，2001 行时仅返回 2000 行并标记不完整。
- 当前查询按名称排序，完全同名时数据库不保证相对顺序；并列顺序会影响 2000/2001 截断边界。
- `groupNodeList()` 是共享 helper，V2 与 legacy 的组装路径都会调用它。

本轮不能证实：
- 仓库当前候选 DDL 未包含 `node_records` 的 CREATE TABLE，因此不能确认 `n.id` 是 TEXT/INTEGER、PRIMARY KEY/UNIQUE，亦不能确认 `n.name` 的列级 collation、索引定义或实际查询计划。
- `app_group_sources` 基础表定义也未在本轮可读候选 DDL 中提供，不能证明 group/source 关联唯一，亦不能仅凭 join 断言每个 node row 在该 group 只出现一次。
- 不得将 SQLite 默认排序行为当成已核实的生产列 collation；列定义可能显式声明 collation。

候选建议仍是 `ORDER BY n.name ASC, n.id ASC LIMIT 2001`，但只有在基础 schema 确认 `n.id` 唯一且稳定后，才可将其视为完整确定性排序。否则需要找到真正唯一的最终键或复合键。不要添加 `COLLATE BINARY`，以免擅自改变既有名称排序语义。

### 2.2 `app_groups g`

Worker V2/legacy 查询均使用 `g.*`，并以 `g.id` 做 groupMap identity、路由读取和映射关联；创建路径写入 `app_groups(id, admin_user_id, name, mode, sort)`。

本轮可证实：
- `g.id` 是 Worker 逻辑上的分组 ID；CARD mapping 候选表将 `group_id` 作为 TEXT 存储，并通过 trigger 检查 `app_groups.id = NEW.group_id`、管理员归属及 `mode='card'`。
- CARD mapping 候选表本身不创建 `app_groups`，也没有对其增加外键。

本轮不能证实：
- 未找到 `app_groups` 基础表 CREATE TABLE 定义；不能据此断言 `g.id` 实际类型、主键/唯一性、sort/created_at 类型与索引。
- `g.id` 作为最终排序键的建议依赖其唯一性，实施前必须取得正式基础 schema 证据。

V2 public/assigned、legacy public/assigned、FREE 及 expired/FREE-only 查询均可在保留现有排序列的前提下追加 group ID；但应先确认该 ID 唯一。

### 2.3 CARD mapping 与 entitlement join

候选文件 `tools/database_migrations/candidate_migrations/APP-CARD-GROUP-MAPPING-001.sql` 明确：

- `app_card_group_mappings.id TEXT PRIMARY KEY`
- `card_id TEXT NOT NULL`、`admin_user_id TEXT NOT NULL`、`group_id TEXT NOT NULL`
- `UNIQUE(admin_user_id, card_id, group_id)`
- 索引：`(admin_user_id, card_id, status)` 与 `(group_id, status))。

候选 fixture `backend/worker/V2.5-DEV-B1-APP-PROTOCOL-66/fixtures/card-group-admin-candidate-schema.sql` 明确：
- fixture 中 `app_entitlements.id TEXT PRIMARY KEY`
- `app_entitlements(card_id, admin_user_id)` 有候选索引 `ix_candidate_entitlements_card_owner)。
- 该 fixture 是隔离候选结构，不是实际 D1 schema 证明。

Worker CARD 查询：
- `app_card_group_mappings m` JOIN `app_entitlements e`，按 `card_id + admin_user_id` 关联，并按 device/status/expiry 过滤；
- JOIN `app_cards c` 与 `app_groups g`，同时验证管理员归属、卡密有效状态和 group mode；
- SELECT `g.*, m.card_id, e.id AS entitlement_id`；
- 当前 ORDER BY 保留 `g.admin_user_id, g.sort, g.created_at, m.card_id`；
- V2 与 legacy 各有一份相似 CARD SQL，并非共享同一个 SQL helper。

join cardinality：
- mapping 的唯一键允许同一张卡映射多个不同 group；不允许同一 admin/card/group 重复 mapping。
- entitlement 并没有在本轮候选 fixture 中对 `(card_id, admin_user_id, device_id)` 建唯一约束；同卡同设备若有多条有效 entitlement，JOIN 可以返回多行。
- Worker 用 `authorizedIds` 过滤 entitlement，再以 `admin_user_id + group.id` 作为 groupMap key 聚合；`card_ids` 与 `entitlement_ids` 在 JS 中去重，之后分别 sort。
- `e.id` 在候选 fixture 中是主键，可作为候选最终键；但真实 D1 基础 schema 仍需核实。

**第688批排序草案需要修正：**原查询已按 `m.card_id` 排序。将 `g.id` 插入到 `m.card_id` 前会改变既有 card_id 优先级，不符合“只追加 tie-break、不改变既有排序”的目标。兼容性更好的候选顺序应为：

```sql
ORDER BY g.admin_user_id,
         g.sort ASC,
         g.created_at ASC,
         m.card_id ASC,
         g.id ASC,
         e.id ASC
```

V2 与 legacy 两处均需同样评估。此顺序保留原有 card_id 优先级，再对同 card 下多个 group 和同 group/card 下多 entitlement 行提供后续键。最终仍以正式 schema 确认 `g.id/e.id` 唯一性为前提。

### 2.4 Tombstone event 与 join cardinality

候选 V2 DDL `APP-GROUP-SYNC-002.sql` 明确：
- `app_admin_catalog_events.event_id TEXT PRIMARY KEY NOT NULL`
- `UNIQUE(admin_user_id, generation)`
- `app_device_admin_sync_state` 主键 `(device_id, admin_user_id))
- `app_device_catalog_event_acks` 主键 `(device_id, event_id))，并有 event/admin/generation 复合外键。

Worker tombstone 查询以 device_id 与管理员同步状态 JOIN，再 LEFT JOIN event ACK；查询只取未 ACK、未被更高 generation 同资源事件 supersede 的 tombstone。

结论：
- 按候选 V2 DDL，sync-state join 对每个 device/admin 至多一行，ACK join 对每个 device/event 至多一行；event_id 本身唯一。
- `ORDER BY e.admin_user_id, e.generation` 已受 `UNIQUE(admin_user_id, generation)` 约束，不会出现同管理员同 generation 的并列。因此第688批追加 `e.event_id ASC` 在该候选 schema 下是防御性冗余，而非必要 tie-break。
- 若真实 D1 schema 未采用该唯一约束，则 event_id 追加仍可作为排序防护；但当前不能声称真实 D1 已满足或缺少该约束。
- V2 DDL 仅为候选文件，未在真实 D1 执行；上述 join cardinality 结论仅对该候选结构成立。

## 3. SQL 路径共享与响应顺序

- `groupNodeList()` 是 V2/legacy 共用节点查询 helper；节点顺序直接来自 SQL rows。
- V2 与 legacy 的 public/assigned 查询分别写在不同路径中，排序修改必须双处覆盖。
- V2 与 legacy 的 CARD mapping SQL 也分别存在，不能只修改其中一处。
- FREE 查询在 V2 active、V2 expired/FREE-only 与 legacy 路径分别执行；排序补丁需逐个核对，不可误认为共用。
- Tombstone 查询位于 V2 response helper；legacy 响应没有该 tombstone SQL。
- groupMap 保留组第一次插入的顺序；CARD 查询结果顺序可能影响某个组首次插入的位置。nodes 数组直接使用 `groupNodeList` SQL 顺序。CARD 的 card_ids/entitlement_ids 在输出前 JS sort，因此 SQL 行序不会改变这两个数组最终的排序结果，但会影响 groupMap 首次插入顺序和多行聚合过程。

## 4. mockDb dispatch 与当前测试缺口

测试文件 `worker-handler.integration.test.mjs` 的 mockDb `all()`：
- `FROM app_groups g` 走通用过滤并返回预置 appGroups，不执行 sort/created_at/id 排序。
- `FROM app_card_group_mappings m` 遍历 mappings，并使用 `appEntitlements.find(...)` 取一条 entitlement；不能模拟一条 mapping join 多条 entitlement。
- `FROM app_group_sources gs` 返回预置 appGroupNodes 并按 group_id 过滤，不按 SQL name/id 排序。
- `FROM app_admin_catalog_events e` 返回预置 catalogTombstones 并按 admin 过滤，不按 SQL generation/event_id 排序。
- `reads` 记录实际 SQL 字符串，可用于断言 ORDER BY 子句，但现有 mock 结果本身不能验证数据库排序。

所以现有 #286 的 150/150 Worker handler tests 通过，不能说明上述排序补丁已有覆盖；本轮未发现 T1-T4 专项排序测试。后续测试必须拆成：
1. Handler/mock SQL 结构断言：验证每条 V2/legacy 查询包含正确的 ORDER BY 列和先后顺序；
2. SQLite 实际执行排序测试：使用可读的基础表 DDL/fixture执行同一查询，验证同名节点、并列组排序、CARD 一对多 entitlement、FREE、tombstone 及 2001 截断；
3. 真实 D1 验收：另行审批和执行，不能由 SQLite 或 mock 代替。

mock CARD 若要验证 join cardinality，需将 `find()` 改为能返回全部匹配 entitlement 的 fixture 模型，并覆盖多 entitlement 去重；不得仅靠 mock 对 SQL 字符串排序断言声称已执行 SQL。

## 5. 四种排序/哈希层必须分开

1. **Worker SQL/响应顺序：**本批审计对象，影响 groupMap 首次插入顺序、nodes 数组及 2001 截断边界。
2. **APP 动态目录解析/Repository/UI 排序：**DEV-A2 源码未读取，当前未知。
3. **Room 本地展示排序：**原始6.00.50基线 groups/nodes DAO 按 `userOrder`；该证据不代表 DEV-A2。
4. **H1/H2/H3 哈希 canonicalization：**H1 catalog snapshot、H2 applied generation receipt、H3 tombstone event result 是三类独立摘要；数组排序、字段白名单、generation/provenance、Unicode/null/number 编码均未由 DEV-A2 源码冻结。即使 UI 另行按 userOrder 排序，也不能推断 hash 输入数组已排序。

不得把服务端 ORDER BY、APP UI 顺序、Room userOrder 和 hash canonicalization 合并成一个结论。

## 6. 建议修正后的最小候选排序清单

| 查询 | 现有顺序 | 待 schema 确认后的候选追加 |
|---|---|---|
| groupNodeList | `n.name ASC` | `n.id ASC`（需确认唯一稳定） |
| V2 public/assigned | admin、mode priority、sort、created_at | `g.id ASC`（需确认唯一稳定） |
| V2 CARD | admin、sort、created_at、card_id | `g.id ASC, e.id ASC`，追加在 card_id 之后 |
| V2 FREE / expired FREE | sort、created_at | `id ASC`（需确认唯一稳定） |
| V2 tombstones | admin、generation | 候选 DDL 已保证 admin/generation 唯一；event_id 仅防御性冗余 |
| legacy public/assigned | admin、mode priority、sort、created_at | `g.id ASC`（需确认唯一稳定） |
| legacy FREE | admin、sort、created_at | `id ASC`（需确认唯一稳定） |
| legacy CARD | admin、sort、created_at、card_id | `g.id ASC, e.id ASC`，追加在 card_id 之后 |

这是一份待验证清单，不是可直接执行的 SQL patch。未取得 `node_records` / `app_groups` 正式 schema 和 DEV-A2 hash 证据前，不提交业务修改。

## 7. 测试、CI 与安全边界

- 本批重新读取 main/Worker branch HEAD、AGENTS、README、功能基线、开发进度、最新接手卡、工具可靠性总方案、联合实施基线、第688批报告、第689批报告及会话。
- Worker #286 / run `46273082184` 仍为 success，head 与候选分支 HEAD 一致；job `sqlite-only-schema` 所有步骤 success，包含隔离 SQLite schema/CARD/SQL计划、Worker syntax、150/150 handler integration。
- 本批没有运行 Node、SQLite、Android Gradle、Room instrumentation 或新 CI。
- 未连接真实 D1、未执行 DDL/DML、未运行 Worker runtime、未访问 Staging/生产、未部署/merge、未修改 Secrets/bindings。
- 本批只读静态审计；不得把历史 #286 CI 写成本批排序测试通过或真实 D1 验证。

## 8. 下一步

1. 在仓库中寻找 `node_records`、`app_groups`、`app_group_sources` 的正式基础表 DDL/可信 schema manifest；确认 ID 类型、PK/unique、name collation、索引及 group/source 唯一约束。若仓库无证据，明确标记待真实只读 schema intake，不猜。
2. DEV-A2 源码/新 Artifact 可读后，核验动态组/节点 DAO、Repository/UI 顺序与 H1/H2/H3 canonicalization；不重复扫描相同旧路径，不要求用户重复上传。
3. 修正 CARD tie-break 顺序，保留既有 card_id 优先级；评估 tombstone event_id 是否只作为冗余防御键。
4. 取得可信基础 schema 后，编写独立 SQLite 排序测试与 mock SQL dispatch 专测；先在 Worker 候选分支运行完整 integration 和 syntax check。
5. 保持候选分支，不 merge/deploy；真实 D1 与生产操作继续等待用户单独明确授权。


---

## 第691批补充更正｜找回已归档的 Staging 基础表结构证据

第690批“当前可读候选DDL未定义 node_records/app_groups/app_group_sources 基础表”的结论，只描述了当时检查的候选 migration/fixture 范围，**遗漏了仓库中已经存在的用户提供 Staging schema 快照**。该遗漏在第691批发现并更正：

- 证据文件：`docs/backend/StarJump_V2.5_starjump-staging_D1结构基准快照_2026-11-28.md`
- Git blob：`49f6aebccdf65c6222b3de14c4e69eb22e169b4f`
- 用户来源：2026-11-28 用户在 Cloudflare D1 Console 对 `starjump-staging` 执行只读 `sqlite_master` 查询并提供结果。
- 快照明确不是生产数据库结构，也不证明 2026-11-28 之后 Staging 未变化。

快照中的基础表定义证实：
- `node_records.id TEXT PRIMARY KEY`；另有 `UNIQUE(source_id, fingerprint)`。
- `app_groups.id TEXT PRIMARY KEY`；`sort INTEGER`、`created_at TEXT)。
- `app_group_sources(group_id, source_id)` 复合主键。
- `app_entitlements.id TEXT PRIMARY KEY`。
- `subscription_sources.id TEXT PRIMARY KEY)。

相关索引：
- `node_records)：`idx_node_records_source(source_id)`、enabled、protocol、tier；没有看到 name 索引。
- `app_groups)：`ix_app_groups_admin(admin_user_id, sort)`。
- `app_group_sources)：复合主键自动索引。
- 快照 DDL 未为 `node_records.name` 声明显式 COLLATE；本次不额外改变名称 collation，也不添加未经批准的索引。

因此在该历史 Staging 快照及其基础结构未发生变化的前提下，`n.id` 与 `g.id` 可作为稳定唯一排序键；`app_group_sources` 复合主键和 sources/node 主键也支持 group-source-node join 不因重复关联行而放大。CARD entitlement 仍允许同卡同设备多行，不得使用 mock 的单行 find 代替真实 JOIN 测试。

本更正不把历史 Staging 快照升级为当前生产 schema 证明。第691批以该证据构造隔离 SQLite fixture 并运行测试；真实 D1 仍未连接。
