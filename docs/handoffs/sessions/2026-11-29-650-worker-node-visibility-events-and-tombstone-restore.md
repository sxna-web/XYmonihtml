# 会话归档｜StarJump APP 6.00.50 A+B 逐节点事件、来源可见性与 tombstone 恢复语义

- 日期：2026-11-29
- 仓库：`sxna-web/XYmonihtml`
- Worker 候选分支：`feature/starjump-worker-dynamic-groups-ab`
- 最终代码验证 HEAD：`59486a3bedad5df9d56f4f6071e1ed0c676aba4c`
- 本次协议说明补充 blob：`7b3e4f4ae5a103e16d43a5280dd3d03c789c6b12`
- Worker.js blob：`a066096f048cf4c2d933cd1e4650b8d19ce751f1`
- Worker handler integration test blob：`471cd26ff8921db4b7d05159688a7feab7719fb7`
- Worker bulk SQL SQLite test blob：`3d17e838c14f7988afa12794bf434158e24dae38`
- Workflow blob：`21e9637625456ddcf6167ef489cc30a987a29fa6`
- V2 DDL blob：`6fd62f714d28aa867a55d98aa3f44a57b13db23e`
- 最终 clean GitHub Actions Run：`46222099456`，结论 success
- 性质：候选 Worker handler + SQLite / mock-D1 / Node 自动化；不是 Cloudflare 真实 D1、Staging、APP 真机或生产验证。

## 1. 用户确认的不可变规则

- 旧五个固定槽位和 APK 内静态订阅 URL 方案永久废弃，不恢复、不复用。
- APP 历史本地分组、节点、规则完整保留；不得覆盖、删除、清空或自动认领为远端动态组。
- A+B 使用统一 admin-scoped generation、append-only events/tombstones、per-device/admin applied generation、per-device/event ACK 和 24h deadline。
- 远端清理只针对明确标记为 StarJump Remote 的映射资源；手动节点和其他订阅来源不得被清理。
- 不经用户明确授权，不执行真实 D1 DDL/DML、Cloudflare Secrets 修改、Worker 部署、Staging/生产部署或 PR 合并。

## 2. 本会话实际实现

### 2.1 commitTask 逐节点事件

文件：`backend/worker/V2.5-DEV-B1-CORE-AUTH-49/Worker.js`

- 新增 `appCatalogBulkNodeEventStatements()`：每个管理员目录先确保 catalog state，再通过单条有序 INSERT-SELECT + json_each(?) 批量插入 node events。
- generation 使用管理员当前 generation + JSON 数组顺序号，V2 触发器逐行递增；不按每个节点建立独立 D1 statement，降低 batch statement 数量。
- 新增 `appCatalogSourceNodeEventPlan()`：读取受影响 groups、staged node IDs 和缺失节点；带 group/source association JSON snapshot guard。
- commitTask 有 added/updated 时为 staged nodes 追加 node upsert events；仅当 `disableMissing` 为 true 且确有 missing 时才追加 per-node tombstones。
- 节点 upsert/disableMissing、generation events、sync log、audit、task 状态与 stage 清理仍在同一个 D1 batch。
- 对已经有最新 tombstone 的缺失节点不重复生成 tombstone；节点后来重新出现时会写新的 upsert event。

### 2.2 来源可见性变更的逐节点事件

- `appCatalogSourceEventPlan()` 现在根据来源 enabled、approval 状态、归属转移/解除和归档意图，判断来源是否对 APP 可见。
- 来源停用、拒绝审核、归档、解除归属或重新审核待通过时，为关联 group 写 refresh upsert，并为尚未被 tombstone 的关联 node 写 24h tombstones。
- 来源恢复可见时，仅为 `node_records.enabled=1` 的节点写 node upsert；已被 disableMissing 停用的节点不会因来源恢复而被错误复活。
- 事件与 source enable/edit/approval/ownership/archive 业务 mutation 保持同一 D1 batch。

### 2.3 Entitlement / card 可见性 refresh

新增 guarded admin-group refresh plan，并接入：
- 新卡密激活：卡密状态、entitlement、永久 FREE grant、card event 和目录 refresh 在同一批次。
- 已激活卡密手动停用：目录 refresh 与 card manual_disabled 更新在同一批次；未激活卡密停用不产生无意义 APP 目录事件。
- entitlement 换绑设备：目录 refresh 与 device_id 更新、审计在同一批次。
- entitlement 到期维护：先核对候选过期 entitlement 快照，再在同一 D1 batch 更新 expired 状态、写管理员 group refresh events 和执行 purge 状态更新。
- FREE grant 仍按现有正式规则永久保留；卡密到期不自动撤销 FREE grant。当前 Worker 未发现 FREE grant 删除/撤销路由。

### 2.4 GET V2 tombstone 恢复语义修正

- GET `/api/app/groups?schema_version=2` 的 tombstone 查询现在排除已被更高 generation 的同资源 upsert 取代的旧 tombstone。
- 对 group 资源按 admin/resource/group 判断；对 node 资源再按 node_id 判断。
- 防止节点删除后恢复、但旧 tombstone 尚未 ACK 时，旧删除事件再次下发并误删已恢复节点。
- 同一资源恢复后再次删除仍产生新的 append-only tombstone 历史记录。

### 2.5 Protocol66 CARD mapping

- 复核 Worker49 已导入 Protocol66 card-group handler/service/D1 adapter。
- mapping replace plan 将旧/新 group ID 并集的 upsert events 放入 mapping mutation 的同一 batch；映射集合不变时不推进 generation。
- 仍需真实 D1 schema 与实际 Worker runtime 验证；不能将 SQLite/adapter tests 等同真实 D1 验证。

## 3. 测试证据

GitHub Actions Run：`46222099456`
验证代码 HEAD：`59486a3bedad5df9d56f4f6071e1ed0c676aba4c`
结果：success。

- V2 SQLite schema invariants：8/8。
- Worker bulk event SQL 直接 SQLite 执行：3/3（连续 generation、管理员隔离、恢复后抑制旧 tombstone）。
- Protocol66 CARD SQL plan：11/11。
- Protocol66 CARD D1 adapter：17/17。
- Batch49 Worker handler integration：104/104。
- Worker.js `node --check`：PASS。
- 合计 143 项测试/断言通过。

测试环境：GitHub runner、SQLite in-memory、mock-D1、Node handler tests。不是 Cloudflare D1、真实 Worker runtime、Staging、APP 真机或生产验证。

## 4. 排障历史（保留）

- Worker bulk SQL 的 Python 源码提取测试先后出现正则转义错误、模板字符串结束标记遗漏和尾随逗号未剥离；均已修正，最终 3 项 SQLite 执行测试通过。
- APP redemption integration mock 最初返回 app_groups 的 `id` 而不是 SQL alias `group_id`，导致 catalog event plan 测试失败；已修正 mock alias。
- entitlement event payload 是 D1 bind 参数，不会出现在 SQL 文本中；测试改为检查 bind 参数，最终通过。
- 临时 debug console logging 已移除；最终 clean run 无诊断输出改动。

## 5. 未完成与风险

1. APP 6.00.50 DEV1 ZIP 本体仍未上传到 GitHub；不能从历史报告重造 ZIP。
2. APP 端 V2 parser、Room 原子 snapshot、last-known-good、远端映射隔离、WorkManager 24h cleanup、清理后 ACK-after-commit 尚未实现。
3. APP Room instrumentation、Kotlin 编译、真机安装/升级/节点保护验证未执行。
4. V2 DDL 仍是候选 SQL；没有真实 D1 migration / D1 integration evidence。
5. Worker 未部署；Cloudflare bindings/Secrets 未修改；Staging/生产未验证；PR 未合并。
6. 仍需独立复核所有影响 APP 可见性的边缘 mutation paths，尤其 APP permission/free-group configuration 与任何未来 grant revoke 路径；当前确认 FREE grant 是永久保留规则，未发现 revoke route。
7. 大量 group-node 关联可能使每管理员 JSON event payload 超过候选 helper 的 10,000 event guard；超过上限会 fail-closed，后续需压测和设计分批/限制策略，但不得破坏 generation 连续性或同批原子性。

## 6. 回滚与边界

- 本轮只修改候选分支 Worker/测试/协议文档；没有线上数据变化。
- 回滚仅可在候选分支对本轮提交使用 Git revert，不重写历史。
- 不得将候选 Worker 部署到尚未迁移 V2 schema 的环境；缺表会 fail-closed。
- 没有执行真实 D1 DDL/DML、Cloudflare 修改、Secrets 修改、Worker 部署、PR 合并或生产操作。

## 7. 下一会话第一优先

1. 重新读取 AGENTS、最新接手卡、本会话记录、总进度、V2 协议和候选 Worker 最新 HEAD。
2. 对照所有 APP 可见 mutation routes 做最后一轮独立覆盖审计；验证 source/card/entitlement/group/member/CARD mapping/node lifecycle 是否都有正确事件语义。
3. 取得 APP DEV1 ZIP 本体后，开始 APP V2 parser + Room 原子同步 + 远端映射保护 + WorkManager deadline cleanup + ACK-after-commit。
4. 完成 APP/Worker 候选端到端后，才准备真实 D1/Staging 验证方案；执行真实 D1/部署仍须用户另行明确授权。


## 8. 续批补充：group source attach/detach 逐节点事件

- 候选代码 HEAD：`b6d3839698a1c62bc0187282c348fd25a13291ba`。
- Worker.js blob：`61f9d5f67e0286587381137b13c5f90f26318938`。
- Worker integration test blob：`a187bf5ba0d69fff669cbd5b068914295b48949a`。
- 最新 clean CI Run：`46222520668` success；SQLite schema 8/8、bulk SQL SQLite 3/3、CARD SQL plan 11/11、CARD adapter 17/17、Worker handler 106/106、Worker syntax PASS，共 **145 项通过**。
- 新增 `appCatalogGroupSourceEventPlan()` 并接入 super/VIP group source attach/detach：
  - attach：只为目标 group 中当前 enabled 且 source enabled/approved 的节点写 node upsert。
  - detach：只为目标 group 的关联节点写 node tombstone，其他 group 使用同一 source 的节点不受影响。
  - 同一 source-group 关联的重复 attach/detach 不产生多余 generation event。
  - group refresh event、node events 与 app_group_sources mutation 在同一 D1 batch。
- 新增两项 Worker handler integration tests，验证 attach upsert 和 detach group-scoped tombstone。
- 候选协议文档补充 blob：`d12880ca941c2914babd7d4c4dfa0cb2553bb6c6`。
- 以上仍是 GitHub runner SQLite/mock-D1/Node 自动化验证；真实 D1、APP 真机、Staging、生产未验证。


## 9. 续批补充：设备级 snapshot diff 与完整性标记

- 最新候选代码验证 HEAD：`8a8c76bf65fdb7b308ef7377ed0c5876d565811b`。
- Worker.js blob：`bd555094669880dd9b8769f05f90300d22d54713`。
- Worker handler integration test blob：`fd9655bc7f68809c33cde5f9ddb619ee1ee01c00`。
- 最新 clean CI Run：`46222693351` success；SQLite schema 8/8、bulk SQL SQLite 3/3、CARD SQL plan 11/11、CARD adapter 17/17、Worker handler 106/106、Worker syntax PASS，共 **145 项**。
- GET V2 response 新增 `snapshot_complete`：若 `card_groups_error=true` 则 false，否则 true；APP 必须以此作为是否允许对比 last-known-good 的完整性门槛。
- 设备级权限变化（assigned member/card mapping/entitlement）不能产生全局 node tombstone，否则会误删其他设备仍可见的节点。Worker 通过 admin group refresh upsert 触发设备刷新；APP 需按 admin scope 对比完整 snapshot，将本设备快照中消失的远端映射标记为本地待清理 tombstone，deadline 使用响应 `server_time + 86400`。若 snapshot 不完整或 card group query error，保留 last-known-good；手动节点、其他订阅来源、历史本地组不得参与差异。
- 候选协议文档最新 blob：`c7c59fde2f9ffe1a70796c1204ca0a3749646b29`。
- APP 端 snapshot diff/本地 tombstone/WorkManager cleanup 仍未实现；本批只是协议和 Worker response 支撑。


## 10. 续批补充：卡密自身到期/禁用导致的 entitlement 可见性

- 最新候选代码验证 HEAD：`dd878150e66570bed90682accd8de113bb91cff2`。
- Worker.js blob：`153aeaeea83f37cdfb58767ba57e0f5730ae096d`。
- Worker handler test blob：`fd0e11af39c8723ed6827eddd3a03ceaa80d0748`。
- Worker bulk SQL SQLite test blob：`35fc24241f613a89e117d8a89fca92ce9bad4cab`。
- 最新 clean CI Run：`46223417470` success；SQLite schema 8/8、Worker bulk/expiry SQL SQLite 4/4、CARD SQL plan 11/11、CARD adapter 17/17、Worker handler 108/108、Worker syntax PASS，共 **148 项**。
- `runEntitlementMaintenance()` 的统一 expiry predicate 现在同时检查：entitlement expires_at、card status 是否为 used、card manual_disabled、card expires_at。这样卡密自身先到期或被手动禁用时，不会留下仍被数据库标记 active 但 APP 已不可见的 entitlement。
- expiry 状态更新、管理员目录 refresh events、purge 状态维护在同一个 D1 batch；卡密过期/禁用不会自动撤销永久 FREE grant。
- 新增 Python SQLite 测试直接执行 Worker expiry predicate，覆盖卡密过期、手动禁用、entitlement 到期、有效卡密四种情况；新增 Worker scheduled maintenance integration test 检查 expiry mutation 与 catalog refresh 同批。
- 候选协议文档最新补充 blob：`2d1112986d15034ac254076e451d95b936db40ab`。
- 以上仍是 GitHub runner SQLite/mock-D1/Node 自动化，不代表真实 D1/Worker/Staging/APP/生产验证。

## 11. 续批补充：定时维护隔离与最终 clean CI

- 最终候选代码 HEAD：dd878150e66570bed90682accd8de113bb91cff2（feature/starjump-worker-dynamic-groups-ab）。
- Worker.js blob：153aeaeea83f37cdfb58767ba57e0f5730ae096d；Worker integration tests blob：fd0e11af39c8723ed6827eddd3a03ceaa80d0748；Worker bulk/expiry SQLite test blob：35fc24241f613a89e117d8a89fca92ce9bad4cab。
- 最终 clean CI Run：46223417470，success。SQLite V2 schema 8/8；Worker bulk event/expiry SQL 4/4；CARD SQL plan 11/11；CARD adapter 17/17；Worker handler integration 108/108；Worker node --check PASS。合计 148 项自动化测试/断言通过。
- 定时任务中 VIP card maintenance、node lifecycle、entitlement maintenance 分别通过 Promise.resolve().then(...) 隔离，避免某个维护函数同步抛错导致后续维护被跳过。
- entitlement expiry candidate 查询使用 bind().all()；expired UPDATE 使用 bind() 后加入同一 D1 batch，确保 mock-D1 可正确检查批次 SQL。测试也补齐了 expiredEntitlements fixture 和真实 SQL 前缀断言。
- 排障记录：曾出现 mock 缺失 expiredEntitlements 参数、误将 unbound D1 statement 的 SQL 记录为空、source re-enable fixture 未反映源行状态等问题；均已修复，最终 108/108 Worker handler tests 全通过。
- 最终 CI 只证明 GitHub runner 的 SQLite in-memory / mock-D1 / Node integration；不是 Cloudflare 真实 D1、真实 Worker runtime、Staging、APP 真机或生产验证。
- 生产边界未变：V2 DDL 未在真实 D1 执行；Worker 未部署；Cloudflare 未修改；PR #2 未合并；没有执行任何生产数据操作。

## 12. 当前下一步

1. 以当前候选 Worker HEAD 重新盘点全部 APP-visible mutation paths，重点核对管理员权限配置、FREE/CARD 分组授权变化、节点启停/审批、未来 grant revoke 等边缘写路径。
2. 明确区分 admin-wide catalog refresh 与 device-scoped snapshot diff：卡密/成员/entitlement 权限变化不能误发全局 node tombstone；APP 必须在 snapshot_complete=true 时按 device_id + admin_user_id 做完整快照差异。
3. 获取用户手中的 APP DEV1 ZIP 本体并核对 SHA；没有 ZIP 本体不得从报告重建，不得回退到 6.00.47/6.00.48。
4. 取得 DEV1 后才开始 APP V2 parser、Room 原子 snapshot、last-known-good、远端映射保护、WorkManager 24h cleanup 与 ACK-after-commit；随后补 Room instrumentation/Kotlin build/真机验证。
5. 真实 D1 migration、Staging/生产部署、Cloudflare Secrets 修改、PR merge 均必须另获用户明确授权。

## 11. 边缘权限开关审计：free_group_enabled

- 已检查 Worker49 中 `admin_app_perms.free_group_enabled` 的所有引用。
- 当前代码该开关控制 legacy `/api/app/free-group` 获取与 `/api/app/resolve` 返回的可用状态；动态 `/api/app/groups` 按设备已存在的 `app_free_grants` 返回管理员 FREE group。
- 当前没有 `app_free_grants` 撤销/删除路由；关闭 free_group_enabled 不会删除已有 grant，也不会撤销已有 APP 设备的永久 FREE 授权。因此该开关变更本身不应生成对已有设备的全局删除 tombstone。
- 这是对当前 Worker 代码行为的记录；若产品规则要求关闭开关同时撤销既有 FREE grant，必须先由用户明确确认，再设计设备级撤销语义，不能直接写全局 tombstone。


## 12. 候选协议文档最终归档指针

- 候选分支最新 HEAD：`5dca8a1a5b2e825d36b4ea825950b1354590c18a`（仅在代码验证 HEAD `dd878150e66570bed90682accd8de113bb91cff2` 后追加协议/实施记录文档，不改变已验证 Worker 代码）。
- 候选协议文档最新 blob：`2419686f0b84b6eedc5939a3e2346fa4ddcc2a01`。
- Worker.js blob 仍为：`153aeaeea83f37cdfb58767ba57e0f5730ae096d`。
- 代码测试证据仍为 Run `46223417470` success（148 项）。


## 13. 最终候选协议文档指针

- 候选分支最新 HEAD：`ab9ec4bb43033e62e32874ebea953e615f695929`（仅协议文档补充，未改变已验证代码）。
- 协议文档最新 blob：`ca338693f39223ce5b6e50665870284ca4a83eae`。
- 已复核并记录 `free_group_enabled` 只影响 legacy free-group 获取/resolve，既有 FREE grant 永久保留，当前无 revoke/delete route。
- Worker 代码验证 HEAD 仍为 `dd878150e66570bed90682accd8de113bb91cff2`，Run `46223417470` success（148 项）。

## 12. 续批补充：commitTask 仅为实际变化节点写 upsert

- 候选分支代码 HEAD：04bac2717f488fafe56823ff3b5bffdf5dc49365；Worker.js blob：ca789998e925a52baa94c73139c510a52136016b。
- 原 commitTask 事件选择查询在任一节点有变化时会为该 source 的全部 staged nodes 写 upsert，可能造成未变化节点重复推进 generation 和放大事件批次。
- 已改为在提交前按 fingerprint LEFT JOIN 当前 node_records，只选择新节点、当前 disabled 节点、或 source_name/name/protocol/server/port/uri/tier 等 APP 可见字段实际变化的节点；last_seen 单独刷新不产生目录 upsert。
- 新增 SQLite 实际执行 Worker staged-node selection SQL 测试：unchanged node 不入选，changed/new node 精确入选。Worker bulk SQL SQLite 测试现为 5/5。
- 最新 CI Run：46223726077，HEAD 04bac2717f488fafe56823ff3b5bffdf5dc49365，success：SQLite schema 8/8、Worker bulk/selection SQL 5/5、CARD SQL plan 11/11、CARD adapter 17/17、Worker handler 108/108、Worker syntax PASS，共 **149 项**。
- 该优化只减少无变化事件，不改变 generation/tombstone 协议、远端资源身份、历史本地数据保护或 24h cleanup 语义。
- 当前仍未执行真实 D1/Worker/Staging/生产验证；APP DEV1 ZIP 与 APP V2 客户端闭环仍缺；PR #2 未合并。
## 14. 续批补充：每个 VIP 管理员唯一 FREE APP 分组

- 审计发现 Worker49 的 super/VIP app group create 和 mode update 原先只校验 mode 枚举，没有在应用层强制每个管理员只能有一个 mode='free' group；这与已确认业务规则不一致。
- 新增 appFreeGroupAlreadyExists() 预检查及 appFreeGroupUniquenessGuard() 原子断言，接入超管/VIP create 和非 FREE -> FREE mode transition。断言与业务写入在同一 D1 batch，阻止并发创建第二个 FREE group。
- 既有 FREE group 改名/属性更新不要求第二个槽位；从 FREE 改为其他 mode 不受限制。
- 没有删除/合并/覆盖任何历史 FREE group。若真实 D1 存在重复 FREE groups，需先只读审计并由用户确认数据处置；本批只阻止新增重复。
- 已复核：卡密激活时 INSERT OR IGNORE app_free_grants(device_id,admin_user_id)，每设备/管理员只建一条永久 grant；当前无 grant revoke/delete route。free_group_enabled 只控制 legacy free-group endpoint / resolve 提示，不撤销动态 groups 的既有 FREE grant。
- 最新候选代码 HEAD：55fe3425f21bf291af0a6b71f7511dcaefbb6d1a；Worker.js blob：9544c25781302e7102846f2aa58013b14543a08c；Worker integration test blob：8b3dd61ff2d6bf5594a2091f4ad9ddc84efe43d8。
- 最新 clean CI Run：46224288328 success：SQLite schema 8/8、Worker bulk/selection SQL 5/5、CARD SQL plan 11/11、CARD adapter 17/17、Worker handler 115/115、Worker syntax PASS，共 **156 项**。
- 以上仍为 GitHub runner SQLite/mock-D1/Node 自动化；未执行真实 D1/Worker/Staging/生产操作，APP DEV1 ZIP 和 APP V2 客户端闭环仍缺。
## 15. 续批补充：永久 FREE grant 不依赖未核实 unique index

- 卡密激活写入 FREE grant 的 SQL 从 INSERT OR IGNORE 改为 INSERT INTO app_free_grants(device_id,admin_user_id) SELECT ?,? WHERE NOT EXISTS(SELECT 1 ... WHERE device_id=? AND admin_user_id=?)。
- 该写入仍与卡密更新、entitlement、激活事件、目录 refresh 位于同一 D1 batch；按 device_id + admin_user_id 幂等，重复激活不同卡密不会重复插入同一管理员 FREE grant，不同管理员/不同设备互不混淆。
- 新增 SQLite 实际执行 SQL 测试，特意创建不带 unique index 的 app_free_grants 表，重复执行同一 device/admin 插入仍只产生一条 grant；不同 device 保留各自 grant。该验证不替代真实 D1 schema inspection，但消除了代码对唯一索引存在与否的完全依赖。
- 最新候选 Worker 代码 HEAD：3a72a3cf9ebc32d053eaad7794fa6c845829cec8；Worker.js blob：6bf20fe48ab1cb650ada270b156571a1bb895da1；Worker handler test blob：432445cb8bee38a105c4fa52621b846c7bb48432；SQLite test blob：a09373e545ae7b573490c9c36423a2531673d194。
- 最新 CI Run：46224548244 success：SQLite schema 8/8、Worker bulk/selection/FREE-grant SQL 6/6、CARD SQL plan 11/11、CARD adapter 17/17、Worker handler 115/115、Worker syntax PASS，共 **157 项**。
- 该验证仍仅为 GitHub runner SQLite/mock-D1/Node 自动化；未读取真实 D1 schema 或数据，未执行真实 D1 migration/DDL/DML。
## 16. 续批补充：FREE grant 幂等与旧五槽建议纠正

- 卡密激活写入 app_free_grants 已改为 INSERT ... SELECT ... WHERE NOT EXISTS，按 device_id + admin_user_id 幂等；SQLite 测试刻意不建 unique index，重复执行仍只产生一条 grant。候选 Worker 代码 HEAD：3a72a3cf9ebc32d053eaad7794fa6c845829cec8；Worker.js blob：6bf20fe48ab1cb650ada270b156571a1bb895da1。
- 最新 clean CI Run：46224548244 success：SQLite schema 8/8、Worker bulk/selection/FREE-grant SQL 6/6、CARD SQL plan 11/11、CARD adapter 17/17、Worker handler 115/115、Worker syntax PASS，共 157 项。
- 已修正兼容性审计报告中旧的“五槽兼容入口”建议：用户最新决定是旧五槽与 APK 静态订阅 URL/Paste.gg 机制彻底废弃，不恢复、不复用、不作为 fallback。历史本地组/节点/规则只保留原数据，不自动认领为动态远端组。
- APP DEV1 报告确认文件名 StarJump-6.00.50-DynamicGroups-AB-DEV1-source.zip、2,389,676 bytes、SHA-256 e486a034ff8b618302b361d81595249e61b4cdd662a8a500d1626afbad81d32c；报告称仅在此前工作容器生成、尚未上传 GitHub。本轮 Library 精确搜索和 GitHub tree 均未找到 ZIP 本体；只找到原始 6.00.50 source ZIP，不可拿它替代 DEV1。
- 因缺少 DEV1 ZIP 字节，不能独立复核 SHA/ZIP、读取 Room v9 实际源码或开始 APP parser/Room/WorkManager 实施；不得从报告或原始 ZIP 重造 DEV1。下一步需用户上传上述 DEV1 ZIP 到当前对话。
- 真实 D1 schema/数据仍未读取；未执行真实 D1 migration/DDL/DML、Worker deployment、Cloudflare/Secrets 修改、Staging/生产操作；PR #2 仍 Draft/Open/Unmerged。