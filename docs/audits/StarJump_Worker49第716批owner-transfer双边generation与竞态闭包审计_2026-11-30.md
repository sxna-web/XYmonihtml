# 星跃 Worker49 第716批｜Owner-transfer 双边 generation 与条件写竞态闭包审计

- 日期：2026-11-30
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-716
- main 起始 HEAD：`855ca174365ba479f8698622402045def557e8ee`
- Worker 候选 HEAD：`69e6d87861c065d03075be92b98b7bd32f7e8679`
- compare：`diverged`；candidate ahead 894 / behind 604；merge base `665c978e4e8d847d6700217175187e3c5a5c7c52`；132 项文件差异。
- 状态：`OWNER_TRANSFER_BIDIRECTIONAL_REFRESH_DESIGNED / CONDITIONAL_WRITE_EVENT_RACES_EXPANDED / H2_H3_ATOMIC_PATCH_SPEC_REFINED / NO_CHERRY_PICK`

## 1. 本批读取与审计范围

按仓库规则读取 AGENTS、README、功能基线、目录归类规范、工具可靠性总方案、Batch77、最新接手卡、开发进度、第715批报告/会话及 APP DEV-A2 同步实施记录。重新查询 main 与候选分支 compare；读取候选 Worker、APP-GROUP-SYNC-002 migration、Protocol66 owner-transfer SQL plan/adapter/spec、card-group-admin SQL plan。

关键文件证据：
- main Worker blob：`a4689380215e95c1c9f605fc974cc553b3e7037f`
- candidate Worker blob：`5d766c2d9c4901aa894839a6645096f1bd6de9b8`
- owner-transfer SQL plan blob：`c44bba356e4f4f41aed4ab167f590b583c33a511`
- owner-transfer D1 adapter blob：`66c28fbb07abf9f9c6867f09e1dfd1719860b870`
- APP-GROUP-SYNC-002 candidate migration blob：`6fd62f714d28aa867a55d98aa3f44a57b13db23e`
- card-group-admin SQL plan blob：`6f1a046ffc6fe9995407c3f3a56248e5581dcfd2`

本批仍为 GitHub 源码/SQL 静态审计与方案设计，不执行测试或 SQL。

## 2. Owner-transfer 双边 generation：现有实现与最小修复形状

### 2.1 当前候选 SQL plan 的精确缺口

`buildCardOwnerTransferStatements` 当前接收旧 owner、目标 owner、entitlement 快照、active mapping 快照及 history/catalog event IDs。其 batch 顺序为：
1. card/target/session/entitlement/mapping 快照 CAS；
2. 插入 owner-transfer 幂等请求并断言唯一插入；
3. 撤销旧 owner 当前 card 的全部 active mappings并核对数量；
4. 为每条 mapping 写旧 owner history；
5. **仅在 groupIds 非空时**初始化旧 owner catalog state，并只对旧 card mapping 涉及的 group 写 upsert event；
6. CAS 更新 card owner；
7. 更新该 card 所有关联 entitlement 的 admin_user_id 并核对数量；
8. 写 audit、读取最终 owner。

当前没有新 owner 的 catalog state/event；旧 owner 没有 mapping 时不写任何 catalog event；旧 owner 有 mapping时也只刷新被映射的 CARD groups。该行为不能覆盖 entitlement 从旧管理员迁到新管理员后两边全部 APP 可见目录的变化。

### 2.2 推荐的最小原子补丁设计（未实施）

保留现有 owner-transfer 单一 batch、mapping/history顺序、card/entitlement CAS、幂等和审计；只扩展 catalog refresh 输入与语句：

**批次外只读预取**
- 读取 oldAdmin 与 targetAdmin 各自完整 `app_groups` 集合（与现有 `appCatalogAdminGroupsEventPlan` 一样，不只筛 CARD；覆盖 public/assigned/free/card 及 enabled/disabled group）。
- 形成排序稳定的 `[{group_id, admin_user_id}]` 两份快照；分别生成唯一 event IDs。
- 继续预取 card、target、全部 entitlement、全部 active mapping；不将预读当作最终授权。

**同一 D1 batch 首部 CAS**
- 保留 card、target、session、entitlement、mapping 全量快照断言。
- 对 oldAdmin 和 targetAdmin 分别断言：当前 group 数量等于快照数量，且不存在快照之外或 owner 不匹配的 group；防止预读后新增/删除/归属变化。
- 两边 CAS 任一失败，整个 transfer batch 回滚，不写 owner、mapping、history、catalog、audit 或幂等成功记录。

**同一 batch 内的目录状态/事件**
- 无论管理员是否有 group，都先分别执行 `INSERT app_admin_catalog_state ... ON CONFLICT DO NOTHING`，确保两个管理员的 generation 状态行存在。
- 对 oldAdmin 快照内每个 group 写一条 admin-scoped group upsert event，payload 至少标明 `reason=card_owner_transferred`、card ID、`visibility_scope_changed=true`、old/new owner；不得写 card code/token。
- 对 targetAdmin 快照内每个 group同样写一条 new-owner scoped upsert event，明确这是 entitlement scope 新增导致的全目录刷新，而不是只写新 owner 的 CARD mappings。
- 两组 event 都必须在同一 batch 中，和 card/entitlement owner 更新原子提交；generation 由既有触发器逐条推进，不能在 batch 外单独 bump。
- group 集合为空时只初始化 state，不虚构 group event；此时 generation 不推进是合理的，但需验证 APP 对“scope 变化但目录为空”的处理。

**事件插入实现选择**
- 最易审计的形状是复用现有 admin-wide refresh 语义：group snapshot CAS + 每组 upsert event。
- 不能把两组 refresh 拆成两个独立 batch，否则会出现 owner 已迁移但只有一侧 generation 已更新的窗口。
- 当前 helper 为每个 group 生成独立 statement；owner transfer 还需确认 D1 batch statement 数量上限和候选管理员最大 group 数。若要改成 set-based bulk insert，必须额外证明有序多行 INSERT 与 generation trigger 的顺序兼容；在此之前不得猜测限制或直接采用 bulk 方案。
- target admin 无 group、old admin 无 group、old/new 任一方有大量 group，均需单独覆盖。

### 2.3 APP 客户端协议边界

DEV-A2 实施记录说明：V2 使用每管理员独立 catalog，合并设备 FREE 授权；只接受完整快照；Room 在单事务内提交分组/节点/代次/墓碑；成功提交完整快照后 ACK。故 owner transfer 需测试：
- 旧 owner scope 仍存在（例如保留的 old-admin FREE grant）时，旧 owner 全目录刷新后，旧 entitlement 不再提供的 public/assigned/CARD 可见项能否在完整快照差异中移除；
- 旧 owner scope 已消失时，APP 是否正确清理该管理员远端记录，而不误删手动节点/其他管理员数据；
- 新 owner scope 出现时，目标管理员的 public/free/assigned 目录是否在新 generation 下完整返回；
- FREE grant 按既定规则保留旧 admin，不迁移、不为新 admin 自动创建；不能把 CARD entitlement owner transfer 等同于 FREE grant transfer。

双边 generation 是服务端必要条件，但不单独证明 APP 端 scope 移除、Room 差异清理及 token continuity 已通过真实设备验证。

## 3. 继续扫描发现的条件写与无条件事件竞态

除第715批两个缺口外，本批新增以下需补强路径：

| 路径 | batch 外预读 | batch 内业务写 | 事件语句 | 风险/建议 |
|---|---|---|---|---|
| userAppGroupsRoute PUT | `own(id)` 读取 group | 带 id/admin 条件 UPDATE | 无条件 group upsert | 已确认：并发删除后 UPDATE 0 行仍可能发事件。首条加入 group+admin assert，并对预读关键字段做 CAS；写入失败必须使 batch 回滚。 |
| userAppGroupsRoute member POST | `own(id)` 读取 group | INSERT...SELECT...WHERE EXISTS | 无条件 group upsert | 已确认：并发删除后 INSERT 0 行仍可能发事件。首条加入 group+admin assert；对成员是否已存在建立快照/CAS，避免重复 add 无实际变化却推进 generation。 |
| userAppGroupsRoute source POST | 先读 group、source ownership | INSERT...SELECT 同时要求 group 与 source_ownership | catalogPlan.guard 只校验 group 和 app_group_sources 关系快照；事件仍按预读 attached 状态生成 | **新增缺口：**若 source ownership 在预读后被撤销，INSERT 可变为 0 行但 event 仍写入。应把 source_ownership 当前存在条件加入同批 assert/CAS，并校验业务写成功后才允许事件。 |
| userAppCardsRoute card disable（已激活/已使用卡） | 先读 card 状态，再预读 admin 全部 groups | UPDATE 仅按 card id + admin id 条件写 | catalogPlan.statements 无条件追加 | **新增缺口：**缺少 card 状态/激活字段的批内快照断言和 UPDATE 实际变化断言；若 card 在预读后被转移/移除，可能 UPDATE 0 行仍推进旧 admin generation并返回成功。增加 card CAS（owner/status/activated_at/used_at/manual_disabled）及 changes 断言。 |

### 3.1 已复核为有保护的路径

- `appCatalogAdminGroupsEventPlan` 自身会对管理员完整 group 集合做 count + exact membership CAS；redeem、expiry、rebind、FREE grant、FREE 开关等路径复用该 guard。
- entitlement expiry maintenance 会对待过期 entitlement 的完整 `id + admin_user_id` 集合做同批 snapshot CAS，再执行 expiry update 和每个 admin 的目录 refresh；本批未发现与上述相同的缺失 guard。
- user source attach/detach 的 catalog plan 会校验 group 归属及关联表当前状态；但 user source attach 仍需补 source_ownership guard，不能把已有 guard 扩大解释为已覆盖 source ownership。
- super member add/remove 有 group 存在 assert；user group delete 有 ownershipGuard；card-group mapping replace 在 SQL plan 中校验 card、mapping 集合、目标 group 和权限 scope。
- stale lifecycle-only 状态变化未改变 APP 查询的 node_records 可见字段，仍不因状态标记本身强行发目录事件。

## 4. H2/H3 原子修复细化（未实施）

### H2：设备管理员快照代次

候选 ACK handler 当前：
- batch 外读取 server catalog generation；
- batch 内断言 incoming generation 不超过 server generation、且不低于已存 applied_generation；
- UPSERT 使用 `excluded.applied_generation >= stored.applied_generation`，同代异 hash 仍会覆盖。

目标语义：
1. 无旧行：允许首次写入；
2. incoming generation 更高：允许推进；
3. 同 generation + 同 snapshot_hash：幂等重放，只更新 last_seen，不改变已确认 hash；
4. 同 generation + 不同 snapshot_hash：409 `APP_SNAPSHOT_HASH_CONFLICT`；
5. incoming generation 更低：拒绝回退。

实现形状：每个 applied admin progress 先在同一 batch 放置冲突 assertion（同 device/admin/generation 已存在但 hash 不同即失败），再执行 UPSERT；UPSERT 只允许更高 generation 或同代同 hash。保留 server current_generation 上界和禁止回退断言。不能只依赖 batch 外 SELECT。

### H3：设备 tombstone ACK

当前 ACK INSERT 使用 `INSERT OR IGNORE`，同 device/event 已存在但 admin、generation 或 result_hash 不同会被静默忽略。

目标语义：
- 同 device/event 且 admin、generation、result_hash 全相同：幂等 replay；
- 任一字段不同：409 `ACK_RESULT_HASH_CONFLICT`；
- 首次提交：新增一行；
- event 必须仍为对应 tombstone、generation 精确、delete_after 已到、设备 applied_generation 已覆盖。

实现形状：同一 batch 先做显式冲突 assertion，再用精确 `ON CONFLICT(device_id,event_id) DO NOTHING` 插入；不要用宽泛 `INSERT OR IGNORE` 吞掉其他约束错误。保留 event/期限/applied-generation 断言。对每条 ACK insert 记录其 batch result index，提交后按对应 `meta.changes` 汇总新增数；另返回 requested/replayed 数，不能把请求数组长度标成实际新增数。

**客户端前置阻断：**DEV-A2 的完整快照 hash 机制有文档记录，但本批没有取得 ACK result_hash 跨 APP 进程重启、重试及 Room transaction 的稳定性证据。异 hash 409 的服务端实现必须等客户端 canonical result_hash 契约被独立确认，否则可能把合法重试误判冲突。

## 5. SQLite 回归 fixture 设计（仅设计）

### Owner transfer
- old/new 两边 group 集合：均为空、仅 old 有组、仅 new 有组、两边均有组；
- 每边混合 public/assigned/free/card、enabled/disabled；
- old card 无 mapping、有一条 mapping、多条 mapping；同 group 下保留其他 card mapping；
- 0/1/多 entitlement；FREE grant 前后集合完全一致；
- 在预读后注入 old/new group insert/delete、mapping变化、entitlement变化、session撤销，确认 CAS 失败且所有表无部分写入；
- 验证两个 admin state row 均初始化；有组的一侧每组 event 一条、generation 连续推进；无组一侧不伪造 event；
- 验证旧 history/mapping owner、card/entitlement 新 owner、audit、幂等结果及 APP scope差异。

### Conditional mutation/event
- group PUT 与 group DELETE 交错；
- member POST 与 group DELETE 交错；
- member 已存在时重复 POST 不应产生无意义 generation；
- source ownership revoke 与 source attach 交错；
- activated card disable 与 owner transfer/删除交错；
- 任一 assert/event/audit失败时，确认业务 mutation 和 catalog events 整批回滚。

### H2/H3
- H2首次/高代推进/同代同 hash replay/同代异 hash 409/低代拒绝/多管理员隔离/同代并发异 hash；
- H3首次 ACK/同 hash replay/异 hash 409/admin mismatch/generation mismatch/跨设备/非 tombstone/期限未到/applied generation不足/批内一条失败全部回滚/同 event 并发不同 hash。

**测试限制：**Node 内置 SQLite fixture 只能验证 SQL 兼容和单连接串行执行；不得把 Promise.all 的 SQLite 结果称为真实 D1 并发证明。Miniflare/workerd 仍须先具备 OS 级禁网隔离环境。Batch77 真实 D1 继续 default-deny。

## 6. main 最小移植边界与风险

- main HEAD 当前 Worker blob 与候选不同；main 尚无候选 A+B catalog/ACK 及 Protocol66 owner-transfer 路由完整实现。
- owner-transfer 双边 refresh 只属于候选分支功能补强设计，不能直接复制候选 Worker.js。
- ACK handler 函数依赖可独立于 Protocol66 card-group-admin/owner-transfer；GET V2 CARD 可见性仍依赖 card mapping/entitlement/group 数据模型。
- event producers 是独立移植单元；本批发现的 PUT/member/source attach/card disable 四类 guard 需要先修复并覆盖测试，才能纳入最小变更包。
- 当前候选 branch compare 132 项差异，ahead 894 / behind 604；禁止整体 merge。

## 7. 本批状态与安全边界

- 只完成 GitHub 只读源码/DDL/协议文档审计和补丁设计。
- 未修改业务 Worker/API/APP/DDL/test/workflow；未执行 SQL/migration；未运行 Node/SQLite/Miniflare/workerd。
- 未连接 Cloudflare/真实 D1；未访问或修改 Secrets/bindings；未部署、未 cherry-pick、未 merge。
- Batch77 default-deny 持续有效；Cloudflare production 页面中的 `starjump-staging` 友好名不是 disposable 环境证明。

## 8. 第717批优先任务

1. 把 owner-transfer 双边 refresh 设计落实为精确 SQL statement 序列草案（含两边 group snapshot CAS、state 初始化、event ID 映射、generation trigger 顺序、batch size 约束），仍不修改源码。
2. 对四个新增竞态路径分别写可定位的最小补丁 diff 设计：user group PUT、member POST、source attach、activated card disable。
3. 将 H2/H3 方案细化为可供独立实施 AI 使用的完整 statement/result-index/error-mapping 契约，并核对 DEV-A2 result_hash 稳定性证据来源。
4. 只有在审查出可运行且不越过环境门禁的离线 fixture 后，才讨论是否获准运行 SQLite；Miniflare仍等待 OS级禁网环境。
