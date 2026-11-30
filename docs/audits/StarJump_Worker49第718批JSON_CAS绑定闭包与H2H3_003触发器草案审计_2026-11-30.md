# 星跃 Worker49 第718批｜JSON CAS绑定闭包与H2/H3 migration 003触发器草案审计

- 日期：2026-11-30
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-718
- main 起始 HEAD：`875caef9f9d3f7f904771b026f3148a433af8c93`
- Worker 候选 HEAD：`69e6d87861c065d03075be92b98b7bd32f7e8679`
- compare：diverged；candidate ahead 894 / behind 621；merge base `665c978e4e8d847d6700217175187e3c5a5c7c52`
- 状态：`JSON_CAS_FIXED_BIND_DESIGN / OWNER_TRANSFER_BIDIRECTIONAL_REFRESH_NOT_IMPLEMENTED / H2_H3_003_TRIGGER_DRAFT_ONLY / FOUR_RACE_GUARDS_UNIMPLEMENTED / NO_RUNTIME_TEST / NO_CHERRY_PICK`

## 1. 本批范围与执行边界

重新读取 AGENTS、README、功能基线、工具可靠性总方案、Batch77 D1 harness准入契约、最新接手卡、开发进度、第717批报告/会话；重新读取候选 owner-transfer SQL plan/adapter、APP-GROUP-SYNC-002、Worker.js。main/candidate实时compare如上。

本批只进行源码静态核对、SQL设计和文档归档。未修改 Worker/API/APP/DDL/test/workflow；未执行 SQL/migration；未运行 Node/SQLite/Miniflare/workerd；未连接真实 D1；未访问或修改 Secrets/bindings；未 cherry-pick/merge/部署。

## 2. Owner-transfer JSON CAS：逐占位符与绑定数量

### 2.1 当前源码确认

候选文件：
- `backend/worker/V2.5-DEV-B1-APP-PROTOCOL-66/card-owner-transfer-sql-plan.mjs`
- `backend/worker/V2.5-DEV-B1-APP-PROTOCOL-66/card-owner-transfer-d1-adapter.mjs`

当前首条 assert 固定绑定10个；每条 entitlement展开8个；每条 active mapping展开5个，公式仍为 `10 + 8E + 5M`。当前 adapter 只预读卡密、target admin、entitlements、active mappings；没有读取 old/new admin 的完整 `app_groups` 集合。SQL plan 的 catalog events 只依据 mapping group IDs，且仅在 groupIds 非空时初始化 old admin state。故第717批的双边刷新方案尚未落入候选实现。

### 2.2 建议固定绑定清单

把所有快照序列化为四个独立 JSON 数组，每个数组只绑定一次；另绑定四个快照行数。SQL 使用匿名占位符，绑定顺序固定如下：

| 序号 | 绑定值 | 含义 |
|---:|---|---|
| 1 | cardId | 卡密 ID |
| 2 | oldAdminId | 原管理员 ID |
| 3 | expectedCardStatus | 预期卡密状态 |
| 4 | expectedManualDisabled | 预期手动禁用值 |
| 5 | expectedCardExpiresAt | 预期卡密到期时间 |
| 6 | targetAdminId | 目标管理员 ID |
| 7 | sessionId | 超管 session ID |
| 8 | actorId | 超管 actor ID |
| 9 | entitlementSnapshotJson | entitlement 完整快照 |
| 10 | entitlementCount | entitlement 快照行数 |
| 11 | mappingSnapshotJson | active mapping 完整快照 |
| 12 | mappingCount | active mapping 快照行数 |
| 13 | oldGroupsSnapshotJson | old admin 完整分组快照 |
| 14 | oldGroupCount | old admin 分组数 |
| 15 | newGroupsSnapshotJson | target admin 完整分组快照 |
| 16 | newGroupCount | target admin 分组数 |

**固定总数：16个 bound parameters**，与 E、M、G_old、G_new 的数量无关。SQL必须使用D1支持的编号占位符 `?1` 至 `?16`；重复引用同一编号（例如cardId始终引用`?1`）只绑定一次。若继续使用匿名`?`，重复字段会增加绑定数量，便不再是本表的16项契约。不要把count插值到SQL文本中。

### 2.3 四种 JSON 快照字段白名单

- entitlement：`id, admin_user_id, device_id, starts_at, expires_at, purge_at, status`。nullable 时间字段统一序列化为显式 JSON null；不能让 undefined 字段在 JSON.stringify 时被省略。
- mapping：`id, card_id, admin_user_id, group_id, status, group_admin_user_id, mode`。只纳入 active mapping；LEFT JOIN 查得 group 缺失或归属/模式不符时，adapter 必须拒绝构建计划。
- old/new groups：`group_id, admin_user_id`。按 group_id 排序，包含该管理员全部 mode、enabled/disabled 分组，不得只选 CARD 或当前映射组。
- 每类数组在 JS 层验证数组形状、ID合法性、唯一性、预期 owner、排序稳定性及快照长度。空数组必须序列化为 `[]`，不可用 null 代替。

### 2.4 CAS SQL 的集合等价证明条件

每类快照均须同时具备：

1. 数据库当前集合 COUNT 等于绑定的 snapshot count；
2. 对数据库当前集合做 anti-join，任何一行都必须能在对应 `json_each(?)` 中按主键及全部白名单字段匹配；
3. JSON 输入在进入 SQL 前拒绝重复主键、缺字段、错误类型和非法 owner；
4. 快照本身的行数等于 count；不得只校验数据库行都在 JSON 中而忽略 JSON 重复项。

Entitlement 比较使用 nullable 字段的 SQL `IS` 语义（如 `e.starts_at IS json_extract(j.value,'$.starts_at')`），并比较 device/status/owner。Mapping 必须 JOIN/LEFT JOIN 验证 group owner 与 mode，不能只比较 mapping 自身字段。Group 快照按 `group_id + admin_user_id` 比较。编号绑定映射固定为：`?1 cardId`、`?2 oldAdminId`、`?3 status`、`?4 manualDisabled`、`?5 expiresAt`、`?6 targetAdminId`、`?7 sessionId`、`?8 actorId`、`?9 entitlementJson`、`?10 entitlementCount`、`?11 mappingJson`、`?12 mappingCount`、`?13 oldGroupsJson`、`?14 oldGroupCount`、`?15 newGroupsJson`、`?16 newGroupCount`。cardId、oldAdminId等在SQL中重复使用时，必须重复引用相同编号，不增加bind值。

建议 SQL 结构（仅设计示意，不是已执行 migration）：

```sql
-- entitlement：count + anti-join
(SELECT COUNT(*) FROM app_entitlements e WHERE e.card_id = ?1)
  = ?10
AND NOT EXISTS (
  SELECT 1 FROM app_entitlements e
   WHERE e.card_id = ?1
     AND NOT EXISTS (
       SELECT 1 FROM json_each(?9) j
        WHERE json_extract(j.value,'$.id') = e.id
          AND json_extract(j.value,'$.admin_user_id') = e.admin_user_id
          AND json_extract(j.value,'$.device_id') IS e.device_id
          AND json_extract(j.value,'$.starts_at') IS e.starts_at
          AND json_extract(j.value,'$.expires_at') IS e.expires_at
          AND json_extract(j.value,'$.purge_at') IS e.purge_at
          AND json_extract(j.value,'$.status') = e.status
     )
)
```

正式实现应使用本节绑定表定义的固定编号/顺序，并避免重复展开每行参数。其余 mapping/oldGroups/newGroups 使用同一 count + anti-join 结构，比较各自全部白名单字段。

### 2.5 大小与类型边界

Cloudflare D1 当前文档限制每条 SQL 最多100个 bound parameters；单个 string/BLOB/row 最大2,000,000 bytes；单条 SQL 最大100,000 bytes。JSON快照必须按 UTF-8 **字节数**计算，而非 JS 字符数；超过2,000,000 bytes时在调用 batch 前失败关闭。建议保留安全余量，不要把2MB边界当作可稳定运行目标。每条快照分别受字符串上限约束；还要检查完整 batch 30秒请求时限及 Worker CPU/内存。

官方资料：
- https://developers.cloudflare.com/d1/platform/limits/
- https://developers.cloudflare.com/d1/worker-api/prepared-statements/

### 2.6 双边 owner-transfer 实际实施缺口

adapter 下一版需在 batch 外额外读取：
- `SELECT id AS group_id, admin_user_id FROM app_groups WHERE admin_user_id=? ORDER BY id`（old admin）
- 同样查询 target admin。

两边快照进入首条 CAS；同一 batch 内：
1. 初始化 old admin state；
2. 初始化 target admin state；
3. old admin groups 按 group_id 各自一条 event INSERT；
4. target admin groups按 group_id各自一条 event INSERT；
5. 后续 card/entitlement owner CAS、audit、final SELECT。

即使某边 group 数为0，也必须初始化 state，但不能伪造 event。每个 group 独立 INSERT，保持 generation trigger 顺序；不使用无 ORDER BY 保证的 bulk INSERT。payload只放非敏感原因和scope变化信息，不放卡密code、entitlement token。预估 batch statements `13 + M + G_old + G_new`，仍需在实现时用显式 index map 计算与验证，不把该估算写成固定上限。

## 3. APP-GROUP-SYNC-003：H2/H3 trigger草案（未创建、未执行）

保留 `APP-GROUP-SYNC-002.sql` 不变。建议新候选 migration 003 只增加以下两个触发器，并纳入 schema readiness 检查。它们是设计草案，尚未验证 SQLite/D1 触发器与 UPSERT/冲突处理的实际运行时组合。

### 3.1 H2 同代 snapshot hash 冲突

```sql
CREATE TRIGGER trg_app_device_sync_snapshot_hash_conflict
BEFORE UPDATE OF applied_generation, snapshot_hash
ON app_device_admin_sync_state
WHEN NEW.applied_generation = OLD.applied_generation
 AND NEW.snapshot_hash IS NOT OLD.snapshot_hash
BEGIN
  SELECT RAISE(ABORT, 'APP_SNAPSHOT_HASH_CONFLICT');
END;
```

Worker UPSERT继续允许 `excluded.applied_generation >= stored.applied_generation`，确保同代异hash进入 UPDATE trigger 并抛出专用marker；不能把 WHERE 改成“同代只允许同hash”，否则可能变成0 changes静默无操作。

UPSERT的时间字段应改为：
- 新行：last_applied_at / last_seen_at均初始化；
- generation严格推进：更新snapshot_hash、last_applied_at、last_seen_at；
- 同generation同hash：只更新last_seen_at，保留原last_applied_at；
- 低generation：由同batch现有状态assert拒绝，不能回退。

### 3.2 H3 同 device/event ACK 冲突

```sql
CREATE TRIGGER trg_app_device_event_ack_hash_conflict
BEFORE INSERT ON app_device_catalog_event_acks
WHEN EXISTS (
  SELECT 1
    FROM app_device_catalog_event_acks old
   WHERE old.device_id = NEW.device_id
     AND old.event_id = NEW.event_id
     AND (
       old.admin_user_id IS NOT NEW.admin_user_id
       OR old.generation IS NOT NEW.generation
       OR old.result_hash IS NOT NEW.result_hash
     )
)
BEGIN
  SELECT RAISE(ABORT, 'ACK_RESULT_HASH_CONFLICT');
END;
```

Worker改为精确冲突目标：
`ON CONFLICT(device_id,event_id) DO NOTHING`，不再使用宽泛 `INSERT OR IGNORE`。完全一致重放保留首次 acked_at/result_hash；admin、generation或result_hash任一不同都必须冲突。现有 ACK tombstone/deadline/device applied-generation 约束继续保留。

### 3.3 触发器顺序与错误传播风险

- 002已有 ACK BEFORE INSERT 校验trigger；003新增trigger与其同属 BEFORE INSERT。不能依赖多个trigger的执行先后。冲突测试必须保证原ACK校验条件本身有效，隔离测试专门观察冲突marker。
- SQLite UPSERT路径是否在唯一键冲突转入DO NOTHING前触发 BEFORE INSERT、RAISE marker是否能被 D1 包装成可稳定识别的错误文本，均列为待实测项；不能凭SQL阅读宣布已验证。
- H2现有 applied-generation guard/no-rollback triggers也会与新trigger共存；不能依赖trigger执行顺序。
- Worker catch仅精确识别 `APP_SNAPSHOT_HASH_CONFLICT` / `ACK_RESULT_HASH_CONFLICT` 并映射409；未识别错误继续通用失败，不能把任意约束错误映射成hash冲突。
- 新trigger缺失时 schema readiness 必须拒绝启用对应语义；不可在旧002 schema上静默降级。

## 4. ACK结果索引与旧字段兼容

候选 Worker 当前仍为 H2 UPSERT覆盖同代hash、H3 `INSERT OR IGNORE`，最终 `ack_count` 返回请求数组长度。APP DTO与DEV-A2 canonicalizer源码证据不足，因此：
- 暂保留 `ack_count` 原语义；
- 新字段建议为 `ack_requested_count`、`ack_inserted_count`、`ack_replayed_count`；
- 构建 batch 时记录每个ACK INSERT的statement index；batch成功后验证对应 `meta.changes` 只能为0或1；
- changes求和为inserted，requested-inserted为replayed；
- 缺失results、meta或changes时返回未确认错误，不能猜测成功/重放；
- ACK异hash409仍须等待APP跨进程重启同event result_hash稳定性证据，不能单边启用。

## 5. 四个竞态路径：补丁边界再收敛

候选 Worker.js静态复核确认以下缺口仍在，均未修复：

### 5.1 userAppGroupsRoute PUT

- 当前batch外读完整group；batch内UPDATE只按id/admin，之后无条件发upsert event。
- free模式转换时guard被插入statements数组开头，后续却用 `updated[0]` 读取UPDATE结果，可能读到guard而不是UPDATE。新增statement后必须用显式 `updateIndex`。
- 最小修复：group全字段CAS（id/admin/name/mode/enabled/sort/created_at）；card→非card时在同batch重验无active mapping；UPDATE WHERE重复旧值条件；紧接changes=1 assert；之后event/audit。mode/free唯一性guard也需保持同batch。

### 5.2 member POST

- 当前 `INSERT OR IGNORE ... SELECT ... WHERE EXISTS(group)` 后无条件写event与audit；并发删除可使INSERT为0行仍写事件，重复POST也会重复推进generation。
- 先核实 `app_group_members` 实际唯一键，再把冲突目标收窄；批内assert group/admin存在；显式识别inserted/replayed。
- 若通过 `changes()` 条件化事件，必须先初始化catalog state，再执行member INSERT，紧接着执行条件event INSERT；不得在两者之间插入会覆盖 `changes()` 的state初始化/assert语句。audit是否写入也必须与实际insert结果一致。
- 若采用可持久化receipt或其他方案，必须保证并发删除时整批回滚，不生成孤儿event。

### 5.3 source attach POST

- 当前ownership在batch外验证，批内INSERT含 `source_ownership EXISTS`，但ownership消失时INSERT可0行，后续group/node events仍可能写入。
- catalogPlan guard只检查group及association快照，不检查source ownership。
- 最小修复：同batch显式assert `source_ownership(source_id,user_id)`；保留group/admin与association快照guard；INSERT使用已核实的精确冲突目标；立即验证写入结果，再允许event/node event/audit。并发撤销ownership必须使整批失败。

### 5.4 activated-card disable

- 当前预读仅 `id,status,activated_at,used_at`；batch UPDATE无card全字段CAS与changes assert，之后无条件event/audit。
- 预读并CAS `status, activated_at, used_at, manual_disabled, expires_at, admin_user_id`；若已disabled，按明确幂等no-op处理，不重复generation/audit。
- 未disabled时，UPDATE后立即changes=1 assert，再写admin group events/audit；已激活/使用卡片的group snapshot guard必须与更新同batch。卡密owner转移/删除并发时不得向旧owner发event。

## 6. SQLite fixture设计（本批未运行）

当前执行环境不具备OS级网络隔离工具，`unshare -n`失败且无Docker/Podman/bubblewrap/firejail等可用隔离。因此不启动Miniflare/workerd；只记录隔离SQLite fixture矩阵：

- H2：首次insert；generation递增；同代同hash replay（last_seen变化、last_applied不变）；同代异hash抛精确marker；低代拒绝；跨admin/device隔离；并发异hash最终仅一个hash被接受。
- H3：首次ACK；同key同admin/generation/hash replay不覆盖首次时间；同key异hash冲突；admin mismatch冲突；generation mismatch冲突；跨device独立；非tombstone/未到deadline/applied不足仍拒绝；一条ACK冲突导致整批其他ACK/H2均回滚。
- Trigger：002原校验trigger与003冲突trigger同时存在；分别验证trigger缺失时readiness拒绝；检查ON CONFLICT DO NOTHING是否触发BEFORE INSERT；核对RAISE marker的实际error.message。
- JSON CAS：E=0/11/12/1000、M=0/1/18/100；old/new groups均空/单边/双边、多mode、enabled/disabled；null字段、重复ID、字段缺失、错误类型、JSON UTF-8 bytes超限、DB集合并发增删/字段变更。
- 四竞态：group PUT vs delete/mode change/mapping insert；member POST vs delete/重复POST；source attach vs ownership revoke/重复attach；card disable vs owner transfer/delete/重复disable。
- SQLite单连接fixture只证明SQLite SQL/trigger语义，不证明D1并发、D1错误包装或真实Worker行为。

## 7. main最小移植单元与阻断

| 移植单元 | 依赖/边界 | 当前结论 |
|---|---|---|
| ACK handler | 设备entitlement token/FREE grant授权、002表、精确结果契约 | 函数级可与Protocol66管理模块解耦；H2/H3保护未完成 |
| GET groups V2 | 设备授权、groups/nodes/entitlements/FREE grants、CARD mapping表及关联数据模型 | 不能称为无Protocol66数据依赖 |
| Event producers | groups/sources/cards/redeem/entitlement maintenance/links/FREE grant等业务写路径 | 必须逐路径同batch提取，不能只复制GET/ACK |
| Owner-transfer | Protocol66 card owner/mapping/history/request表、双边完整groups snapshot、002 state/events | 当前candidate plan不完整且bind超限；单独补丁前不得移植 |
| Migration 003 | 002四表及现有触发器 | 仅草案，未创建/执行 |

main/candidate compare为diverged，候选ahead894/behind621。Worker.js有大规模差异与Protocol66 imports，禁止整体覆盖、merge或cherry-pick；必须先形成main基线上的独立最小diff并独立复核。

## 8. 本批结论、未完成事项与下一步

已完成：
- 固定bind设计及16项绑定顺序；
- 四种JSON快照字段白名单与count+anti-join集合等价条件；
- H2/H3 migration 003 trigger草案；
- 四个竞态路径的实现边界与现有数组索引问题；
- SQLite fixture矩阵与main最小移植单元分层。

未完成：
- 没有把JSON CAS、双边owner refresh、H2/H3 trigger或四竞态修复写入候选业务源码；
- 没有创建003 SQL文件；
- 没有执行测试/SQL/真实D1；
- DEV-A2跨重启result_hash稳定性仍未证明。

下一批优先：先独立复核JSON CAS SQL草案的占位符/NULL/JSON类型与D1字节限制；再形成不依赖APP猜测的schema readiness契约；之后才考虑在候选隔离分支编写最小实现及测试。真实D1仍按Batch77 default-deny；不得部署或合并。
