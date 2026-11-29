# 星跃 Worker49 第715批｜APP可见变更同批事件覆盖与H2/H3原子修复提案

- 日期：2026-11-30
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-715
- main核验HEAD：`59edf9ff904322c20b4e53eaa47e8bd2127d2fed`
- 候选分支：`feature/starjump-worker-dynamic-groups-ab`
- 候选HEAD：`69e6d87861c065d03075be92b98b7bd32f7e8679`
- compare：`diverged`；candidate ahead 894 / behind 600；merge base `665c978e4e8d847d6700217175187e3c5a5c7c52`；132项文件差异。
- 状态：`MUTATION_COVERAGE_PARTIAL / OWNER_TRANSFER_GENERATION_GAP / USER_GROUP_RACE_GUARDS_MISSING / H2_H3_REPAIR_DESIGNED_NOT_IMPLEMENTED / NO_CHERRY_PICK`

## 1. 本批审计范围

重新读取main强制项目资料、Batch77 D1准入契约、第714批报告/会话；读取候选Worker.js、APP-GROUP-SYNC-002 migration，以及Protocol66 card-group-admin / owner-transfer handler、service、D1 adapter和SQL plan。通过GitHub compare反向确认候选HEAD。仅静态源码审查，无测试执行。

候选Worker blob：`5d766c2d9c4901aa894839a6645096f1bd6de9b8`。
Protocol66关键blob：
- card-group-admin D1 adapter：`847b442bcd4ee9596de5e65f3f6449dd47120127`
- card-group-admin SQL plan：`6f1a046ffc6fe9995407c3f3a56248e5581dcfd2`
- owner-transfer D1 adapter：`66c28fbb07abf9f9c6867f09e1dfd1719860b870`
- owner-transfer SQL plan：`c44bba356e4f4f41aed4ab167f590b583c33a511`

## 2. APP可见mutation路径覆盖矩阵

| 业务路径 | 候选实现 | 目录事件与业务变更是否同批 | 静态结论 |
|---|---|---|---|
| 超管/用户创建、修改、删除APP分组 | `superAppGroupsRoute` / `userAppGroupsRoute` | create/update/tombstone事件与分组写入同batch/userBatch | 基本覆盖；用户态更新存在竞态guard缺口，见第3节 |
| 超管/用户分组来源attach/detach | `appCatalogGroupSourceEventPlan` | guard、group事件、node upsert/tombstone与关联表变更同batch | 覆盖 |
| 超管成员add/remove、用户成员add | `appCatalogEventStatements` | group upsert事件与成员表写入同batch | 超管路径有group存在assert；用户态member add缺少批内group存在assert，见第3节 |
| 来源启停、编辑、归档、用户删除归档 | `appCatalogSourceEventPlan` | source update、ownership/approval变更及group/node事件同batch | 覆盖主要路径 |
| 来源审核approve/reject、owner assign/unassign | `superRoute` | source approval/ownership变更与事件同batch | 覆盖 |
| 订阅同步提交 | `commitTask` + `appCatalogSourceNodeEventPlan` | node_records upsert/disable、catalog node events、task commit在同一db.batch | 覆盖；只在visibleSyncChange成立时生成事件 |
| stale节点最终物理清理 | `runNodeLifecycle` + `appCatalogNodeEventPlan` | tombstone事件、node_records和node_lifecycle删除在同一db.batch | 覆盖 |
| stale标记/人工restore | `runNodeLifecycle` / `superNodeLifecycleRoute` | 只改node_lifecycle状态，不改APP读取的node_records可见字段 | 当前不需目录事件；需保持此业务边界 |
| 卡密redeem/entitlement创建 | `appRedeemRoute` | 卡密消费、entitlement、FREE grant与admin-wide group refresh同batch | 覆盖 |
| entitlement过期 | `runEntitlementMaintenance` | expiry update与每个admin的group refresh计划加入同一batch | 覆盖 |
| entitlement rebind | `superAppLinksRoute` | device_id更新与admin-wide group refresh同batch | 覆盖 |
| FREE grant首次创建 | `appFreeGrantRoute` | grant insert与admin-wide group refresh同batch | 覆盖 |
| FREE组开关 | `superAppLinksRoute` | admin_app_perms变更与admin-wide group refresh同batch | 覆盖 |
| 已激活卡密disable | `userAppCardsRoute` | 有激活/使用记录时才加入admin-wide group refresh；与卡密禁用同batch | 覆盖已使用卡密；未使用卡密不改变当前设备组可见性 |
| 卡密分组mapping替换 | Protocol66 `buildCardGroupReplaceStatements` | mapping更新、history、受影响group catalog events与audit同D1 batch | 覆盖受影响旧/新group |
| 卡密owner transfer | Protocol66 `buildCardOwnerTransferStatements` | entitlement/card/mapping更新与旧管理员部分group事件同batch | **不完整：新旧管理员generation覆盖有缺口，见第3节** |

## 3. 本批发现的明确缺口

### 3.1 卡密所有权转移没有刷新新管理员目录，旧管理员也只刷新已映射分组

Protocol66 owner-transfer SQL plan当前行为：
- 删除旧管理员下该卡密的active mappings；
- 对旧管理员的`groupIds`逐个插入group upsert事件；
- 更新`app_cards.admin_user_id`和关联`app_entitlements.admin_user_id`到新管理员；
- 没有为新管理员生成任何catalog generation/event；
- 旧管理员事件范围仅限该卡密此前存在的mapped group IDs；当卡密无mapping时，旧管理员也不会获得任何catalog event。

影响：
- entitlement从旧admin迁到新admin会改变APP设备的授权管理员scope；
- 新admin已有public/free等分组时，设备可能获得新可见目录，但新admin generation未推进；
- 旧admin的public组可见范围可能因entitlement移走而改变，但若无card mapping或只刷新被映射group，旧admin其他组不会触发刷新。
- 因此不能把owner transfer当前实现认定为完整的generation覆盖。

建议修复方向（未实施）：owner transfer batch中同时加入旧admin和新admin的admin-wide group refresh计划；两边均需对group集合做CAS guard，并将旧admin、新admin的generation/event statements与card、entitlement、mapping、history更新放进同一原子batch。若目标admin没有group，至少保证状态初始化/授权scope变化的协议语义明确；不要仅复制旧admin的mapped group event。

### 3.2 用户态分组更新和成员新增缺少批内group存在保护

候选`userAppGroupsRoute`：
- PUT分组：先在batch外`own(id)`读取分组；batch内执行带admin条件的UPDATE，但没有先执行`assertStmt(EXISTS app_groups...)`。随后无条件追加group upsert event。若并发删除先提交，UPDATE可能影响0行，但事件仍可能插入，造成已删除group被upsert事件重新发布。响应即使最后返回409，也不能撤销已经提交的event。
- POST成员新增：先在batch外读取`own(id)`；batch内成员INSERT使用`INSERT OR IGNORE ... SELECT ... WHERE EXISTS`，但没有批内assert；catalog group upsert仍无条件执行。并发删除导致成员INSERT 0行时，仍可能追加陈旧group upsert事件。

建议修复方向（未实施）：
- 在用户态PUT的batch首部加入`assertStmt(db, "EXISTS (SELECT 1 FROM app_groups WHERE id = ? AND admin_user_id = ?)", [id, ctx.effectiveId])`，并将assert失败映射为409。
- 在用户态member POST的batch首部加入同样的group/admin存在assert；必要时把成员插入结果校验纳入同batch后续assert，避免无实际变更却推进generation。
- 审查其他“batch外读 + batch内条件写 + 无条件事件”的路径，统一要求事件发出前的业务写前置条件在同batch内可证明。

## 4. H2同generation snapshot_hash冲突：原子修复提案

现状：`app_device_admin_sync_state` UPSERT允许`excluded.applied_generation >= existing.applied_generation`，同generation不同snapshot_hash可以覆盖旧值。

建议语义：
1. 不存在旧行：允许插入。
2. incoming generation > stored generation：允许推进generation并写入新hash。
3. generation相同且hash相同：允许幂等重放，只更新last_seen；不改变首次应用记录的hash。
4. generation相同但hash不同：拒绝，返回稳定冲突码`APP_SNAPSHOT_HASH_CONFLICT`（HTTP 409）。
5. incoming generation < stored generation：拒绝回退，保留既有冲突码或统一为`APP_SYNC_STATE_CONFLICT`。

原子SQL形状（伪SQL，尚未针对D1验证）：
```sql
-- 在同一个D1 batch内，先做冲突assert，再做UPSERT
SELECT CASE WHEN NOT EXISTS (
  SELECT 1 FROM app_device_admin_sync_state
   WHERE device_id = ? AND admin_user_id = ?
     AND applied_generation = ? AND snapshot_hash <> ?
) THEN 1 ELSE json_extract('APP_SNAPSHOT_HASH_CONFLICT', '$') END;

INSERT INTO app_device_admin_sync_state (...)
VALUES (...)
ON CONFLICT(device_id, admin_user_id) DO UPDATE SET
  applied_generation = excluded.applied_generation,
  snapshot_hash = excluded.snapshot_hash,
  last_applied_at = CASE
    WHEN excluded.applied_generation > app_device_admin_sync_state.applied_generation
    THEN unixepoch() ELSE app_device_admin_sync_state.last_applied_at END,
  last_seen_at = unixepoch()
WHERE excluded.applied_generation > app_device_admin_sync_state.applied_generation
   OR (excluded.applied_generation = app_device_admin_sync_state.applied_generation
       AND excluded.snapshot_hash = app_device_admin_sync_state.snapshot_hash);
```
同时保留旧generation回退assert及server current_generation上界assert。冲突assert必须与UPSERT处于同一batch；不能只做Worker先读后写。

## 5. H3同device/event异result_hash冲突：原子修复提案

现状：`INSERT OR IGNORE`使同一`(device_id,event_id)`已存在但admin/generation/result_hash不同的记录静默忽略，Worker可能仍返回成功。

建议语义：
- 同device/event且admin、generation、result_hash全部相同：幂等重放成功；
- 同device/event但任一字段不同：HTTP 409，code `ACK_RESULT_HASH_CONFLICT`；
- 首次ACK：插入成功；
- 事件不存在、不是tombstone、设备未应用generation、delete_after未到：保持现有拒绝语义；
- ACK必须与设备、admin、event generation复合身份一致。

同一D1 batch中，先追加冲突assert：
```sql
SELECT CASE WHEN NOT EXISTS (
  SELECT 1 FROM app_device_catalog_event_acks
   WHERE device_id = ? AND event_id = ?
     AND (admin_user_id <> ? OR generation <> ? OR result_hash <> ?)
) THEN 1 ELSE json_extract('ACK_RESULT_HASH_CONFLICT', '$') END;
```
再执行精确幂等写入：
```sql
INSERT INTO app_device_catalog_event_acks
  (device_id,event_id,admin_user_id,generation,acked_at,result_hash)
SELECT ?,?,?,?,?,?
WHERE EXISTS (... applied generation guard ...)
ON CONFLICT(device_id,event_id) DO NOTHING;
```
不要用宽泛`INSERT OR IGNORE`吞掉其他约束错误。冲突assert、事件/期限/已应用generation断言、insert必须同batch。D1批次并发序列化语义仍需在受控测试环境验证。

### ACK计数语义

当前`ack_count`直接返回请求数组长度。修复后建议：
- `ack_count`：本次batch实际新插入行数（按每条ACK INSERT的`meta.changes`汇总）；
- `ack_replayed_count`：本次请求中内容完全相同、未新增的幂等重放数；
- `ack_requested_count`：请求条目数。
若D1 adapter无法稳定提供逐语句changes，应返回`ack_accepted_count`并明确定义，不能把请求条数冒充新增数。

## 6. 必需回归矩阵

### Mutation / generation原子性
- 每条分组、source、node、card mapping、owner transfer、entitlement、FREE grant变更路径，断言业务写和事件在同一batch。
- 注入event写失败，确认业务数据回滚；注入业务写前置assert失败，确认无事件写入。
- owner transfer分别覆盖旧/新管理员有组、无组、旧card有mapping/无mapping、多设备entitlement。
- 用户态group PUT / member POST与并发group delete交错，确保不产生孤儿upsert event。

### H2
- 首次写入；更高generation推进；同generation同hash重放；同generation异hash拒绝且旧行不变；低generation回退拒绝；同一设备不同admin隔离；两个请求竞争相同generation不同hash。

### H3
- 首次ACK；同hash完全重放；异hash冲突409；同event跨设备；admin/generation错配；非tombstone；期限未到；设备applied generation不足；批内多条ACK有一条失败时全部回滚；两个请求同时提交相同event不同hash。

Node内置SQLite只能验证SQL兼容和单连接串行语义，不能证明真实D1并发。Miniflare/workerd只有在OS级禁网环境具备后才允许启动；真实D1严格按Batch77另行授权。

## 7. 本批结论与边界

- 大部分APP可见写路径已将业务mutation与目录事件放进同一D1 batch；但覆盖不是完整。
- 明确发现owner transfer新旧管理员generation刷新不完整；用户态分组PUT与member add存在批内group存在assert缺口。
- H2/H3已形成可实施前的原子SQL语义提案，尚未修改Worker或SQL。
- Protocol66 card-group mapping replace已有受影响组事件同batch机制；owner transfer是该模块的主要覆盖缺口。
- 仍不能整体移植候选Worker或候选分支。ACK、GET V2、mutation producers继续拆分审查。

本批仅GitHub只读静态源码审查和SQL方案设计。未修改业务源码/API/DDL/test/workflow；未cherry-pick/merge；未连接真实D1、未执行SQL；未运行Node/SQLite测试、未运行Miniflare/workerd；未读取/修改Secrets或bindings；未部署。Batch77 default-deny继续有效。

## 8. 下一批优先顺序

1. 继续追踪owner transfer的目标admin可见性语义、card mapping变化和授权scope切换，形成旧/新admin双边generation刷新最小SQL计划。
2. 复核所有“batch外预读、batch内条件写、无条件event”的竞态路径，给出逐函数补丁清单。
3. 将H2/H3提案转为独立SQL/Worker变更草案与测试fixture设计，先在SQLite层做可复现兼容验证；不接触真实D1。
4. 汇总ACK、GET V2、event producers三个移植单元的main最小改动文件清单，仍不cherry-pick/merge。
