# 第669批｜APP-visible mutation generation/event 原子覆盖矩阵（2026-11-29）

## 本批范围与基线
- 仓库：`sxna-web/XYmonihtml`
- Worker 候选分支：`feature/starjump-worker-dynamic-groups-ab`
- 本批开始/结束代码 HEAD：`548c250f826c6bf371304a006e1fc87a6ee341af`（本批未改 Worker 业务代码）
- 对照 Worker：`backend/worker/V2.5-DEV-B1-CORE-AUTH-49/Worker.js`
- 对照集成测试：`backend/worker/V2.5-DEV-B1-CORE-AUTH-49/worker-handler.integration.test.mjs`
- 本批性质：只读静态审计 + GitHub 分支/归档检索；未执行 D1/Worker/生产写操作。

## APP-visible mutation 覆盖矩阵

| 变更路径 | APP 可见影响 | generation/event 原子性 | 幂等/隔离观察 | 结论 |
|---|---|---|---|---|
| `admin_app_perms.free_group_enabled` | FREE 分组显示/隐藏 | 第667批已修：仅开关实际变化时，权限更新、group-set guard、旧值 CAS、目标管理员 refresh events、审计同一 batch | no-op 不发事件；不删除 grant；不影响 CARD/其他管理员 | 已覆盖 |
| 首次 `app_free_grants` | 设备新增管理员 FREE scope | 第668批已修：grant insert 与目标管理员 refresh events 同一 batch | 已有 grant 幂等返回；并发失败后回读 grant；校验 share code/FREE enabled | 已覆盖 |
| 卡密 redeem / entitlement create | CARD/授权范围开始可见；同时建立 FREE grant | `/api/app/redeem` 的 catalog plan guard、卡密状态断言、card used、entitlement insert、free grant insert、card event、catalog events 同一 batch | 以 card.admin_user_id + device_id 写入；重试同设备同卡返回原 entitlement | 已覆盖；需真实 D1 并发验证 |
| entitlement expiry | 设备不再读取该授权下的 CARD/分组，并需同步 tombstone | `runEntitlementMaintenance` 对每个受影响 admin 生成 plan；过期状态更新与 admin generation events 同一 batch | expiry predicate 绑定 card_id + admin_user_id；候选快照断言防止预读集合漂移 | 已覆盖；真实 D1 原子/并发未验证 |
| entitlement purge（24h 后） | 完成过期授权清理状态 | 以 `status='purged'` 更新授权记录；此前 expiry 已发 generation/tombstone；purge 不物理删除原始节点/分组 | 仅过期 entitlement 状态推进；不触碰 node_records/app_groups | 已覆盖；需验证 APP ACK/purge 全链路 |
| entitlement rebind | 授权从旧设备转移到新设备 | catalog guard、device CAS、entitlement device_id update、refresh events、audit 同一 batch | 定位 entitlement id；事件携带 old/new device 信息；不改变 admin owner | 已覆盖；同设备 no-op 仍可能多发 refresh，非数据正确性阻断项 |
| CARD group mapping replace/remove | 对应卡密可见分组变化 | Protocol66 adapter 将 mapping 变更、受影响 groups catalog events、history 同一 batch | 仅对实际变化 group 发事件；按 admin/card/group 作用域 | 已覆盖（前批代码静态审计）；建议保留 adapter 回归 |
| card owner transfer | 旧管理员 CARD 映射/授权归属变化 | transfer adapter 将 old admin 映射变更、旧管理员事件及 transfer 记录同批；新旧 owner 分别按受影响范围处理 | 不自动把旧管理员 CARD mapping 复制给新管理员；旧 FREE grant 不撤销 | 已覆盖（前批代码静态审计） |
| app_groups create/update/delete | 分组列表/名称/mode/enabled/sort/墓碑变化 | create/update/delete 路径与 catalog event statements 同批 | 删除有 tombstone；含历史 CARD mapping 的组阻止物理删除 | 已覆盖 |
| app_group_members add/remove | 指定设备是否能看到成员分组 | add/remove 与该 admin/group event 同批 | 以 group owner 和 device 约束；成员移除只影响对应设备 | 已覆盖 |
| app_group_sources attach/detach | 分组节点来源变化 | attach/detach 与 source/group catalog plan 同批 | 目标 admin/group/source 范围；只刷新受影响分组 | 已覆盖 |
| subscription source sync upsert/disableMissing | 节点内容、启用状态变化 | `commitTask` 依据 added/updated/missing+disableMissing 生成 source-node plan；node upsert、disableMissing、events、sync log、audit、task commit 同批 | task fence、manifest/hash、integrity guard；疑似订阅骤减不启用 disableMissing | 已覆盖；需验证真实源同步与 D1 |
| node lifecycle stale / restore / purge | 节点可用性/墓碑/删除 | stale 仅写生命周期观察状态；30天 purge 使用 node tombstone plan，events 与 node_records/node_lifecycle 删除同 batch | purge 限定 stale 且超过30天，按 source_id + node_id；不会批量清空原始分组 | 已覆盖；restore 路径需随后续 UI 联调验证 |

## 静态审计发现与边界
1. 本轮未发现需要立即改动的 APP-visible generation/event 漏洞；第667/668批两处 FREE generation 缺口已由候选分支修复。
2. `runEntitlementMaintenance` 的过期状态更新和每个管理员 generation events 在同一 D1 batch；purged 状态更新发生在 expiry event 之后，不物理删除节点或分组。不能将 SQLite/mock-D1 测试等同真实 D1 事务验证。
3. `commitTask` 对新增/更新/启用缺失节点的目录刷新在同一 batch；disableMissing 仅在配置开启且未触发 suspiciousShrink 时执行。
4. `node.lifecycle` stale 是观察标记；超过30天 purge 才写 tombstone 并删除对应 node_records。未发现删除整个管理员分组或跨管理员清理的 SQL。
5. rebind 若目标 device_id 与原值相同，可能仍触发一次 refresh event；这是可优化的无效刷新，不构成跨管理员或数据丢失风险，本批不扩大修改范围。
6. 上述结论属于静态代码审计。没有真实 D1 schema snapshot/远端环境，未声称验证数据库触发器、事务隔离或并发竞态。

## DEV-A2 上传归档检索
- 通过 GitHub branches API 检索当前 8 个分支，并逐一读取每个 branch commit 的 recursive tree。
- 只在 main 找到 DEV-A2 归档目录 README 与 DEV-A1 文件；没有在任何分支树中找到目标 DEV-A2 ZIP/PATCH。
- main 当前相关文件：
  - `app/versions/6.00.50/DEV-A2/README.md`
  - `app/versions/6.00.50/DEV-A1/StarJump-6.00.50-DynamicGroups-AB-DEV-A1-source.zip`
  - `app/versions/6.00.50/DEV-A1/StarJump-6.00.50-DynamicGroups-AB-DEV-A1.patch`
- DEV-A2 目标 ZIP/PATCH 尚未能在 Git tree 中核实存在；本批没有要求用户重复上传，也没有覆盖或删除任何文件。后续如用户确认已上传，应按文件名/提交记录定位并校验 SHA，而不是预设其未上传。
- 预期 DEV-A2 ZIP SHA-256：`5c3decb10525091c634d3fc6a6c677c708e4c7e34f8e1e674ce97cbb78735d13`；PATCH SHA-256：`eb8f95a1919c1815347ae808d207153a5a37800635bd7466f51686801a185868`。

## 验证与操作边界
- 候选分支最新验证仍为 Actions #284 / run `46263415153` SUCCESS：Worker integration 146/146，Worker syntax PASS；隔离测试组合计 293 项自动化测试通过。
- 本批没有新代码提交，因此没有新增 Actions run。
- 未执行真实 D1、Cloudflare Worker runtime、APP 真机、Staging/生产联调。
- 未执行 DDL/DML、部署、Secrets/bindings 修改、PR 创建或 merge。
- Worker 候选分支仍未合并 main。

## 下一步
1. 继续检查 APP 侧 DEV-A2 与 Worker V2 的协议一致性（generation/event/tombstone/ACK/empty default group），但先解决归档文件可读取性；不重复让用户上传已能在仓库定位的文件。
2. 对 rebind same-device no-op 可考虑小范围减少无效 generation，需先补测试并确认不会改变现有幂等响应。
3. 继续保持 Worker 候选分支独立；真实 D1/Worker/APP 验收前不合并、不部署。
