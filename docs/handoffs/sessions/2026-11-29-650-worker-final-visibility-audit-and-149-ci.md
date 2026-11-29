# 2026-11-29｜A+B Worker 目录事件覆盖复核与 149 项 CI

## 本会话目标
继续 StarJump APP 6.00.50 动态分组 A+B V2，核查 Worker49 APP 可见目录 mutation 覆盖、验证逐节点事件与 tombstone 恢复语义，并更新跨会话交接。

## 用户已确认且继续有效的约束
- 废弃旧五个固定槽位与 APK 静态订阅 URL 动态组方案；不得恢复。
- 保留所有历史本地分组、节点、规则；不覆盖、不删除、不自动认领/转换。
- A(APP) 与 B(Worker) 使用同一 admin-scoped generation/tombstone/24h cleanup/ACK 协议。
- 手动节点与非远端来源数据不得被远端清理。
- 不得未经明确授权执行真实 D1 DDL/DML、Cloudflare 修改、Worker/Staging/生产部署或 PR 合并。

## 本会话核查基线
- 仓库：`sxna-web/XYmonihtml`
- 候选分支：`feature/starjump-worker-dynamic-groups-ab`
- 本会话最终候选分支 HEAD：`1482ca85933851589e5ba3ee29156ed851d120e3`（文档记录提交）
- 本轮代码验证 HEAD：`04bac2717f488fafe56823ff3b5bffdf5dc49365`
- Worker.js blob：`ca789998e925a52baa94c73139c510a52136016b`
- Worker handler test blob：`fd0e11af39c8723ed6827eddd3a03ceaa80d0748`
- Worker bulk/selection SQLite test blob：`3c5bc784f433c7e4173548efa579edc56bf4c976`

## 实际核查与结果

### 1. Worker V2 GET / ACK 已实现并路由接入
- GET `/api/app/groups?schema_version=2` 返回管理员隔离 catalogs、generation、snapshot_complete、server_time 和该设备未 ACK 的有效 tombstones。
- POST `/api/app/groups/ack` 已路由接入；按已验证 entitlement token 与该设备既有 FREE grant 推导 admin scope。
- applied_generation 校验不能超过服务端 generation，不能倒退；snapshot_hash 要求 SHA-256。
- tombstone ACK 精确匹配 event_id/admin/generation，要求 server time 到达 delete_after，并要求设备已应用对应 generation；ACK 以 device/event 幂等写入。
- FREE-only 设备可推进自己的目录并 ACK；跨管理员 ACK 被拒绝；提前 ACK、超前 generation 均被拒绝。
- GET tombstone 查询排除被更高 generation 同资源 upsert 取代的历史 tombstone，避免恢复节点后旧删除事件再次误清理。

### 2. APP 可见写路径审计
- app_groups create/update/delete：写入 admin-scoped upsert/tombstone event。
- app_group_sources attach/detach：目标 group 范围内写 node upsert/tombstone；detach 不影响同一 source 的其他 group。
- app_group_members add/remove：写 group refresh event；属于设备级可见性变化，不产生全局 node tombstone。
- CARD mapping replacement：Protocol66 SQL plan/adapter 已加入 catalog events，与 mapping mutation 同 batch。
- subscription source sync：只对新增、恢复、APP 可见字段实际变化节点写 upsert；disableMissing 时为缺失节点写 per-node tombstone；未变化节点不重复推进 generation。
- source disable/re-enable/approval/archive/ownership reassignment/edit：为受影响 group 写 refresh，并在可见性撤销时按 group/node 生成 tombstone；恢复只对 enabled 节点生成 upsert。
- card redemption、已激活 card 手动 disable、entitlement rebind、entitlement expiry/card expiry maintenance：写管理员目录 refresh events；FREE grant 仍按现行规则永久保留。
- stale node 30-day purge：先按来源关联组写 tombstone，再同批删除节点记录。
- manual nodes 存在独立 user_manual_nodes 表，不属于远端 APP group node_records；其增删改/启停不写远端目录事件，也不得被动态组 cleanup 触碰。
- subscription node per-user enabled override 写 node_overrides，是用户级覆盖，不是管理员全局目录变化；不应生成全局 node tombstone。
- admin_app_perms.free_group_enabled 只影响 legacy FREE 入口/新领取显示；当前没有 FREE grant revoke/delete 路由。关闭该开关不会撤销既有永久 grant，也不生成删除事件。若未来产品要求撤销，必须先设计设备级撤销语义。

### 3. 最新 CI 证据
GitHub Actions Run `46223726077`：
https://github.com/sxna-web/XYmonihtml/actions/runs/46223726077

结论 success，步骤全部成功：
- V2 schema SQLite tests：8/8
- Worker bulk/selection SQLite tests：5/5
- Protocol66 CARD SQL plan：11/11
- Protocol66 CARD D1 adapter tests：17/17
- Worker handler integration：108/108
- Worker `node --check`：PASS

合计 **149 项自动化测试/断言通过**。测试环境为 GitHub runner SQLite in-memory、mock-D1 与 Node handler integration；不是真实 Cloudflare D1、真实 Worker runtime、Staging、APP 真机或生产验证。

## 关键兼容与安全边界
- FREE grant 当前无撤销路由；既有 FREE 授权不随 card expiry 自动撤销。
- assigned member / card mapping / entitlement 导致的设备级可见性变化，由 APP 完整 snapshot diff 处理，不得用全局 node tombstone 删除其他设备数据。
- `snapshot_complete=false` 时 APP 必须保留 last-known-good，不得把查询失败误判为分组删除。
- 单管理员单批超过 10,000 node events 当前 fail-closed；尚未设计有界、可恢复且保持 generation 连续/原子性的分批方案。
- 当前 V2 DDL 仍为候选；真实 D1 未执行。

## 文件与版本状态
- Worker 代码验证版本：`04bac2717f488fafe56823ff3b5bffdf5dc49365`
- 当前分支 HEAD：`1482ca85933851589e5ba3ee29156ed851d120e3`
- 最新 workflow：`46223726077` success
- 本会话记录写入 main，随后应 read-back 核对。

## 未完成事项 / 阻塞
1. APP DEV1 ZIP 本体仍未找到；Library 语义检索本轮未找回。不得根据旧报告重造 ZIP，也不得退回 6.00.47/6.00.48。
2. APP 端 schema v2 parser、Room 原子 snapshot、last-known-good、admin scope snapshot diff、远端映射保护、24h WorkManager cleanup、cleanup ACK-after-commit 未实现。
3. Room instrumentation、Kotlin/Gradle 对该 APP V2 修改的构建、真机安装/升级与手动节点保护未验证。
4. V2 DDL 未在真实 D1 执行；Worker 未部署；Cloudflare 未修改；Staging/生产未验证。
5. PR #2 当前仍 Draft/Open/Unmerged；本次动态分组候选分支也未合并。
6. 签名密钥文件生成此前因文件工具限流而暂停；除非用户重新明确要求，不自动重试生成。

## 回滚与禁止事项
- 本轮仅更新候选分支 Worker/测试/候选文档及 main 记录；不触碰正式 D1。
- 候选代码回滚可通过 GitHub 对应 commit revert；不要重置/覆盖历史 ZIP 或本地数据。
- 未经用户另行明确授权，不执行 DDL/DML、部署、PR merge、Cloudflare secret/binding 修改。

## 下一会话第一优先
1. 获取用户上传/提供的 APP DEV1 ZIP 本体；收到后先核验 SHA-256、目录结构和 Room migration，再开始 APP V2 客户端实现。
2. 在 APP 源码可用前，继续对 Worker 候选边缘路径做独立负面审计，重点核对 source status/approval 竞态、CARD mapping visibility、generation event writer 上限与 retry/idempotency。
3. APP 客户端必须保留历史本地数据，只管理独立映射表明确标记为远端管理的记录；完整 snapshot 成功后才原子提交和推进 applied_generation，物理清理 24h 后才提交 ACK。


## 追加复核：ACK applied_generation 必须 fail-closed（2026-11-29）

在 149 项 CI 后继续检查 ACK 语义，发现原 ACK INSERT 使用 `INSERT OR IGNORE ... SELECT ... WHERE EXISTS(applied_generation >= event_generation)`。如果设备尚未应用该 tombstone generation，SELECT 会插入 0 行，但 Worker 仍可能返回 HTTP 200 和提交数量，形成“成功响应但没有 ACK”的静默无操作。

已修复候选 Worker：
- 在 ACK INSERT 前增加同批 `assertStmt`，强制要求 `app_device_admin_sync_state` 存在且 `applied_generation >= tombstone generation`。
- 若同步进度缺失/不足，整个 D1 batch fail closed，返回 409 `ACK_STATE_CHANGED`，不会写 ACK。
- 新增 handler integration test：`ACK fails closed when device has not applied the tombstone generation`，断言 batch 中存在 applied-generation guard、接口返回 409，且没有执行 ACK INSERT。

随后候选分支又完成 FREE group 唯一性保护：超级管理员和 VIP 管理员创建 FREE group、将普通 group 改为 FREE 时，均在同一写批次检查该管理员尚无其他 FREE group；防止同一 VIP 管理员出现多个 FREE group，符合每管理员唯一 FREE group 的正式规则。

最新候选代码/测试：
- 候选分支 HEAD：`d4c326656d1a0cbf2e75d26a696bb89bcbcf678f`
- Worker.js blob：`f22451abe06482e0ca5303b7cab2e11471fa074d`
- Worker handler test blob：`1145d2abecc78c3e911524b7fbf67a16978ec47a`
- ACK guard/test 先后提交：`f33d5a563424af506e3ec643a253eaa6e655360f`、`93f1b539b4ccf23a632a71e7c5189a6db9323205`
- 最新 clean CI Run：`46224076844` success：SQLite 8/8、Worker bulk/selection 5/5、CARD SQL plan 11/11、CARD adapter 17/17、Worker handler 109/109、Worker syntax PASS，共 **150 项**。
- 仍然只是 GitHub runner SQLite/mock-D1/Node 自动化测试，不是真实 D1/Worker/Staging/APP 真机/生产验证。
