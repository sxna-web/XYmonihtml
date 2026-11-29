# 第715批会话记录｜APP可见变更同批事件覆盖与H2/H3原子修复提案

- 日期：2026-11-30
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-715
- main核验HEAD：`59edf9ff904322c20b4e53eaa47e8bd2127d2fed`
- 候选HEAD：`69e6d87861c065d03075be92b98b7bd32f7e8679`
- compare：diverged，candidate ahead 894 / behind 600，merge base `665c978e4e8d847d6700217175187e3c5a5c7c52`，132项文件差异。
- 报告：`docs/audits/StarJump_Worker49第715批APP可见变更同批事件覆盖与H2H3原子修复提案_2026-11-30.md`
- 报告commit：`ad31ac09e41efbcc3e05073dff96fdd266de4c94`

## 1. 本批实际工作

重新读取main强制项目资料、Batch77准入契约、第714批报告/会话；读取候选Worker.js、APP-GROUP-SYNC-002 DDL及Protocol66 card-group-admin/owner-transfer六个模块。核查分组、source、node、card mapping、owner transfer、entitlement、FREE grant的事件生成与batch组合。

## 2. 已确认的同批覆盖

- 分组CRUD、来源attach/detach、超管成员add/remove、用户成员add均在业务batch中写目录事件。
- source启停/编辑/归档、approval、owner assign/unassign通过`appCatalogSourceEventPlan`，业务变更和group/node事件同批。
- sync commit通过`appCatalogSourceNodeEventPlan`，node upsert/disable、事件、sync task commit同一batch。
- stale节点最终purge通过`appCatalogNodeEventPlan`，tombstone和node delete同批；单纯lifecycle state变化不改变APP可见node记录。
- redeem、entitlement expiry/rebind、FREE grant首次创建、free_group_enabled变更均加入admin-wide group refresh同批。
- 已使用/激活卡密disable会生成admin-wide refresh；未使用卡密禁用不改变现存设备的组可见性。
- Protocol66 card-group mapping replace SQL plan把mapping、history、受影响group events放在同一D1 batch。

## 3. 新发现的覆盖/竞态缺口

1. Protocol66 owner transfer SQL plan仅为旧管理员当前card mapping涉及的group插入事件；不刷新新管理员全部目录，也不保证旧管理员public/free等其他group刷新。若无mapping，旧admin也没有catalog event。由于entitlements的admin_user_id被迁移，这会造成新旧管理员设备可见目录scope变化但generation未完整推进。
2. 用户态`userAppGroupsRoute` PUT group先batch外读取，再batch内条件UPDATE，缺少批内group/admin存在assert，却无条件追加group upsert event。并发删除可能导致UPDATE 0行但事件提交。
3. 用户态member POST使用INSERT...SELECT WHERE EXISTS，但没有批内group/admin存在assert，事件无条件追加；并发删除可能发布孤儿upsert事件。
4. 超管对应成员路径已有group存在assert；用户态group delete已有ownershipGuard；用户态source attach/detach已有catalogPlan.guard。

## 4. H2/H3原子语义方案

- H2：同generation同hash幂等；同generation异hash 409；更高generation推进；低generation拒绝。将hash冲突assert和UPSERT放入同一D1 batch；UPSERT仅允许generation严格递增，或同代相同hash重放。
- H3：同device/event的admin、generation、result_hash全部一致才幂等；任一字段不同返回`ACK_RESULT_HASH_CONFLICT` 409。用显式冲突assert + 精确`ON CONFLICT(device_id,event_id) DO NOTHING`，替代宽泛`INSERT OR IGNORE`。
- ack_count建议按D1每条INSERT的`meta.changes`汇总实际新增数，并单列replay/requested数量。
- SQL仅为设计草案，没有执行、没有证明D1并发行为。

## 5. 结果/测试/安全边界

- 本批GitHub只读静态审查和修复方案设计。
- 未运行Node/SQLite、Miniflare/workerd或真实D1测试。
- 未执行migration/SQL；未连接真实D1；未访问/修改Secrets/bindings。
- 未修改业务源码、API、DDL、test、workflow；未cherry-pick/merge；未部署。
- 候选Actions历史177/177不属于本批新测试，仍不能当作D1并发证据。
- Batch77 default-deny继续有效；生产Worker的DB binding友好名starjump-staging不能作为disposable隔离证明。

## 6. 决策与下一批

状态：`MUTATION_COVERAGE_PARTIAL / OWNER_TRANSFER_GENERATION_GAP / USER_GROUP_RACE_GUARDS_MISSING / H2_H3_REPAIR_DESIGNED_NOT_IMPLEMENTED / NO_CHERRY_PICK`。

下一批优先：设计owner transfer旧/新admin双边generation刷新；复核所有batch外预读与batch内条件写的event竞态；把H2/H3方案转成独立Worker/SQL草案与SQLite可复现测试fixture；形成ACK、GET V2、event producers面向main的最小文件/函数补丁清单。
