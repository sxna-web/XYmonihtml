# StarJump APP 6.00.50｜动态分组 A+B 联合实施基线

- 文档版本：DYNAMIC-GROUPS-AB-DESIGN-1.0
- 日期：2026-11-29
- 状态：联合设计基线（不是源码实现、CI、D1 迁移或部署证明）
- APP 唯一源码基线：6.00.50 DEV
- 后端参考：PR #2 / `release/v2.5.0-rc1-converge`（Draft、未合并；只能作为候选源码参考）
- 适用范围：APP 动态分组同步（A）+ Worker 生命周期、generation、tombstone、24 小时清理和 ACK（B）

## 0. 本文的最高优先级纠正

用户最新明确要求：**彻底废弃原来的五个固定槽位，不要再采用以前方式。**

因此：
- 不创建、不保留为新方案容器的 `星跃节点 01–05` 固定槽位。
- 不再依赖 APK 内固定订阅 URL、Paste.gg 占位 URL 或旧静态订阅槽位。
- 不使用 `ReferenceSubscription.ensureGroups()` 创建五个槽位。
- 不使用 `RawUpdater` 按 displayName 匹配、替换或删除动态服务端节点。
- 历史本地分组、节点、规则不擅自覆盖或删除；但它们不自动变成新服务端动态组，也不被旧静态订阅机制继续管理。
- APP 动态分组与 Worker 生命周期协议必须作为一套 A+B 合并方案实施，不能各自定义不兼容的身份、版本或删除语义。

## 1. 现有事实与边界

### 已有证据
- APP 6.00.50 DEV 是唯一后续源码基线；6.00.47/6.00.48 只读保留。
- 6.00.50 原始 ZIP 在 main：`app/versions/6.00.50/StarJump-6.00.50-source.zip`，Git blob SHA `176f88023962f27c759157f456cb85e0b295b563`；交付 ZIP SHA-256 `1a031e2dc18115e2448b42873d9ace957dc256a2daeb050468fbb9ec3bcbe018`。
- PR #2 当前仍 Draft/Open/Unmerged。其候选 Worker49 groups API 有多 token、多管理员/卡组聚合基础，但此前审计确认响应尚无完整 generation/tombstone/cleanup ACK。
- APP 端现有本地分组 UI/Room 数据结构存在；旧星跃实现包含五个固定槽位和静态订阅刷新路径。该旧路径不得成为新动态组实现基础。

### 不得混淆
- PR #2 候选代码不是 main 已合并实现。
- SQLite 合成测试不等于 Room instrumentation 或 D1 测试。
- Worker handler mock/离线 CI 不等于真实 Cloudflare Worker/D1。
- 设计文档不等于源码已编码。
- 本文件创建时未执行 APP 编译、真机、Room instrumentation、真实 Worker/D1 或 Staging 测试；未执行 DDL/DML、未部署、未合并 PR。

## 2. A+B 联合架构

### A：APP 动态分组客户端
1. 通过授权 token 列表请求服务端动态组目录；同一用户可有多个管理员/卡密 entitlement。
2. 以服务端稳定 ID 和来源身份建立本地映射，不以组名、节点名、地区文字或排序位置作为身份。
3. 分组及节点在 Room 中按 scope 原子同步；所有写入只触及映射表明确标记为 StarJump 远端托管的记录。
4. 用户手动节点、普通订阅节点和历史本地数据不属于 StarJump 远端映射，任何同步/清理都不得删除或覆盖它们。
5. 网络失败、响应不完整、generation 回退、解析失败或映射冲突时不提交部分结果，继续保留 last-known-good。
6. 只有完整快照校验通过后，才在单个数据库事务内 upsert 新状态、处理 tombstone，并记录已应用 generation。
7. 同步 ACK 只能在本地事务成功提交、校验映射范围和清理结果后发送；ACK 失败可重试，不回滚已提交快照。

### B：Worker 生命周期协议
1. 为每个 device + admin scope 维护单调递增 generation；不同管理员互不覆盖版本。
2. 每次影响 APP 目录的分组/节点创建、编辑、改型、授权变化或删除，必须在同一业务写入事务/批次中推进对应 scope generation，并记录可追踪的变更事件。
3. 分组删除或从 APP 对接类型改为其他类型时写入 tombstone；不能只物理删除数据后让 APP 无从得知。
4. Tombstone 明确包含对象类型、稳定 ID、管理员/卡密来源、generation、删除原因、事件时间和清理截止时间。
5. 清理时限遵循用户确认的 24 小时要求：客户端在截止时间前完成清理；可在收到有效 tombstone 后提前清理。离线客户端在下次成功同步时补做清理。
6. APP 提交 ACK，Worker 校验设备、管理员 scope、generation、tombstone ID、ACK 内容与授权范围，并幂等记录。
7. Worker 不能仅因收到任意客户端 ACK 就标记成功；需校验该 ACK 对应当前仍有效的 tombstone/generation，防止旧设备或旧快照误确认。
8. 服务端 tombstone 在清理 ACK 与保留策略满足前不得提前物理清除；具体保留期限必须先审计现有架构并单独确认，本文不擅自设定。

## 3. 稳定身份与去重规则

- 管理员 scope：`admin_user_id`。
- entitlement scope：由服务端 entitlement/card ID 标识；不得用卡密明文。
- 服务端分组主身份：`admin_user_id + server_group_id`；卡密授权关联作为来源/访问范围，不得把不同卡密组误合并。
- FREE 组去重：同一管理员的 FREE 组只展示一次；去重键为管理员身份 + 服务端 FREE 组稳定 ID。多个授权重复带回同一 FREE 组时合并来源关联，不复制显示。
- CARD 组身份：管理员 + card ID + server group ID。不同卡密即使组名相同也必须分开。
- 节点主身份：管理员 + server group ID + server node ID。不能按节点名称或 server/port 文本匹配。
- 本地 ID：独立生成并永久映射到服务端稳定 ID；服务端 ID 变更不得靠名称猜测继承。
- 同一管理员不同卡密的分组不能误合并；不同管理员同名组不能误合并。

## 4. UI 展示规则

- 普通动态分组按服务端目录动态显示，不限制数量。
- 普通分组标题按已确认格式显示“星跃1、星跃2……”（序号仅为显示顺序，不作为身份）。
- FREE 分组显示“星跃免费分组”。
- 管理员来源只显示管理员身份 ID 最后两位数字，不显示“尾号”字样。
- 卡密分组按已确认规则显示来源卡密序号/来源标签；不得显示卡密明文。若服务端尚无稳定序号字段，先补 API 契约，不允许 APP 用本地数组顺序临时编造来源序号。
- 节点显示地区 + 序号；地区/序号是展示字段，不参与身份判定。
- 同名不同管理员/卡密的组必须视觉区分来源，避免用户误以为是同一组。

## 5. 数据模型草案（需与当前 Room / D1 实际结构逐项对照）

### APP Room
建议拆分独立映射实体，不在 ProxyGroup 中塞入多个不相关生命周期字段：
- `starjump_group_map`：local_group_id、admin_user_id、server_group_id、group_mode、card_id(nullable)、display_order、last_seen_generation、managed_by_starjump、created_at、updated_at。
- `starjump_node_map`：local_entity_id、admin_user_id、server_group_id、server_node_id、managed_by_starjump、last_seen_generation、content_hash。
- `starjump_sync_state`：device scope、admin_user_id、applied_generation、snapshot token/hash、last_success_at、last_error_class。
- `starjump_tombstone_state`：tombstone_id、scope、object_type、server IDs、generation、deadline、local_apply_state、acked_at。
- 具体表名、主键、索引和 Room version 必须在读取锁定 ZIP 当前源码、迁移历史和现有表后确定；不得直接假定此前提及的 Room v9 已存在或已通过。

### Worker / D1
需要核对现有表后再确定最终 DDL。逻辑上至少需要：
- scope generation/current revision；
- group/node change event 或 tombstone；
- per-device applied generation / cleanup ACK；
- 幂等键与审计字段；
- 适当索引和唯一约束，确保同一 scope 的 generation 唯一递增。
任何 DDL 仅能作为候选 SQL 提交审查；没有用户明确授权不得执行 Staging/生产 DDL/DML。

## 6. API 契约草案（不是现有 API 已具备的事实）

### 读取
现有候选 `GET /api/app/groups` 仅作为目录读取入口；需扩展/验证：
- 请求：device identity + 重复 token 参数（token 不写日志）。
- 响应：schema_version、scope、generation、snapshot_id/consistency token、entitlements、groups、nodes、tombstones、next_cursor/complete 标记。
- 每个 group/node 必须返回稳定 ID、admin/card provenance、状态和展示元数据。
- 分页必须绑定同一个快照；缺页、快照过期或 complete=false 不得被客户端当作完整目录提交。
- 响应不得返回卡密明文、节点凭据之外不必要的秘密或其他管理员数据。

### ACK
建议独立 ACK 入口（最终路径待 Worker 路由规范核查）：
- 请求包含 device scope、admin scope、applied generation、snapshot_id、tombstone IDs、清理结果摘要和幂等 request ID。
- 服务端逐项校验 ACK 对应的授权、generation、tombstone 与设备。
- 重放相同 ACK 返回幂等结果；跨设备、跨管理员、未来 generation、未知 tombstone、缺少本地清理证明的 ACK 必须拒绝。
- ACK 不能代替 APP 的本地事务；必须先提交本地事务，再发送 ACK。

## 7. 24 小时清理状态机

`ACTIVE → TOMBSTONED → CLIENT_APPLIED → ACKED → RETENTION_ELIGIBLE → PURGED`

- `TOMBSTONED`：服务端记录删除/改型事件，生成不可复用 tombstone ID 和 deadline。
- `CLIENT_APPLIED`：APP 已在本地事务中删除该远端托管对象及其映射节点，且确认未触及手动/其他来源数据。
- `ACKED`：Worker 验证并持久化 ACK。
- `PURGED`：达到经批准的保留条件后才物理清理服务端 tombstone。
- 对仍未上线或离线的客户端，服务端不能假称已收到 ACK；应保留待处理状态并在其下一次同步时返回。
- 24 小时截止时间是清理完成约束，不是允许 APP 在收到任意不完整响应时清空本地数据的理由。
- 若 APP 在 deadline 前一直离线，下一次联网应先获取 tombstone 并执行清理；服务端需保留证据区分“按期已确认”与“离线后补清理”，不得伪造 ACK 时间。

## 8. 同步事务与数据保护规则

- 全量快照按管理员 scope 独立验证；不得让管理员 A 的 generation 覆盖管理员 B。
- 先解析、校验、去重、验证 entitlement 和 generation，再启动 Room transaction。
- 单事务完成：远端托管 group/node upsert、该 scope 中本次快照缺失对象的受控删除、tombstone 应用、applied_generation 和 snapshot metadata 更新。
- 删除必须同时满足：映射表存在、scope 完全匹配、managed_by_starjump=true、server identity 精确匹配。
- 禁止通过组名、节点名、地区、端口或列表位置推断归属。
- 手动节点即使与远端节点同名/同地址也必须独立保留。
- 任意异常回滚整个 scope 事务，last-known-good 不变。
- 多管理员同步可按 scope 分事务，但 UI 不应在半完成状态显示新 generation；应记录每个 scope 的独立成功状态。

## 9. 分阶段实施顺序（A+B 同步推进）

1. 锁定 APP 6.00.50 ZIP，重新解包并读取实际 Kotlin/Room/Gradle/测试源码；记录 SHA。
2. 只读核对 PR #2 Worker49 的 groups 响应、D1 表、写入路由、Cron、授权与审计路径；确认 generation/tombstone/ACK 现状。
3. 完成 API JSON schema、状态机、Room/D1 映射和失败语义测试夹具。
4. A1：APP API model/parser + 多 token groups 读取 + 稳定 ID 映射测试；先不删除旧数据。
5. B1：Worker generation/tombstone/ACK handler + owner/device/admin/card scope fencing + 幂等和竞态测试；DDL 仅提交候选，不执行。
6. A2：Room 原子快照同步、last-known-good、手动节点保护、UI 来源展示。
7. A3/B2：ACK 联调、24 小时截止时间和离线补清理测试。
8. Android Room instrumentation、Worker handler integration、SQLite 独立验证、真实 Staging（须授权）分开验收。
9. 完成回滚点、版本记录、候选 PR 与完整测试矩阵；生产部署另行审批。

## 10. 必须覆盖的测试

- 多管理员、多卡密同名组隔离。
- 同管理员 FREE 组多 token 重复返回时只显示一次。
- 不同卡密组不合并。
- 同名节点不导致误匹配或误删除。
- 手动节点、普通订阅组、历史本地组完整保留。
- 快照缺页/解析失败/网络中断/哈希不符/generation 回退时不写入。
- 同一 generation 重复请求幂等；较旧 generation 不覆盖较新 generation。
- 两个管理员并发同步互不影响。
- 分组删除与改型都生成 tombstone。
- ACK 重放幂等；跨设备/跨管理员/未知 tombstone/未来 generation ACK 拒绝。
- 24 小时边界、时区、时钟漂移和离线恢复。
- 事务中途失败时本地旧数据完整保留。
- tombstone 在 ACK/保留条件未满足前不得被清理任务提前删除。
- Room 升级保留旧表/旧节点/规则数据。
- Worker 授权、限流、审计和租户隔离拒绝路径。

## 11. 数据库/API/部署审批边界

- 本文只是设计基线；不授权执行任何 D1 DDL/DML。
- 不授权 Staging/生产 Worker 部署、Secrets/bindings 修改或 PR 合并。
- 所有 schema 变更先输出差异、兼容性、回滚与验证计划，再单独请求审批。
- 未完成 A+B 端到端测试前，APP 动态同步保持 fail-closed；不得以旧固定槽或静态 URL 作为 fallback。

## 12. 文档状态记录

- 2026-11-29：用户确认 A+B 合并推进，并再次纠正五槽方案必须彻底废弃。
- 2026-11-29：重新读取 GitHub main，发现此前会话回复中提到的 DEV1 源码包、18/18 测试和 Worker 生命周期 CI 未在当前仓库找到可核验证据；本批不继承这些结论。
- 2026-11-29：本文建立为 A+B 联合实施基线；尚未实施代码。


## 13. 后续读取纠正（2026-11-29）

本补充文档创建后继续读取总进度文件，发现此前已有更早的 A+B 联合设计及 DEV1/Worker B 候选记录。为避免重复设计和错误否定既有工作：
- 既有主设计 `docs/app/versions/6.00.50/APP_动态分组与服务端生命周期A+B联合实施设计_V1_2026-11-29.md` 是早于本文的原始联合设计；本文只作补充，不取代该主设计。
- APP DEV1 源码补丁报告确实存在：`docs/app/versions/6.00.50/APP_动态分组A+B_DEV1_源码补丁与静态验收记录_2026-11-29.md`。其报告记录本地 DEV1 ZIP 2,389,676 bytes、SHA-256 `e486a034ff8b618302b361d81595249e61b4cdd662a8a500d1626afbad81d32c`，但 ZIP 尚未上传 GitHub；本次没有拿到 ZIP 字节并独立重跑其 18/18 测试。
- Worker B 候选报告确实存在：`docs/backend/StarJump_V2.5_APP动态分组生命周期同步表DDL候选与SQLite验收记录_2026-11-29.md`。分支 `feature/starjump-worker-dynamic-groups-ab` 的候选 DDL / SQLite 测试 / workflow 已读取；Run `46213859240` 的 job `141193335550` 为 success。它仅证明 SQLite-only DDL 约束测试通过，不代表 Worker handler 或真实 D1 已完成。
- 本文中“当前 GitHub 未找到 DEV1 证据”的早先表述应以本节更正：首次搜索 query 不准确，后续通过总进度文件中的确切路径成功读取报告。
- 本文仍是联合实施基线补充，所有 schema/API 字段最终需与既有主设计、DEV1 实际源码和 Worker 候选源码逐项核对；不得把本文草案直接当作已实施代码。


## 15. 用户补充冻结｜默认空分组与动态分组自动显示（2026-11-29）

新增正式要求及验收细则见：docs/app/versions/6.00.50/APP_动态分组空状态与自动节点更新规则_2026-11-29.md。

要点：没有任何可用远端动态分组时，APP 必须显示一个默认空分组；有效完整快照出现远端组后自动展示该组及节点；远端组存在但节点数为零时仍显示空组；完整有效快照明确为零组时显示默认空分组。网络失败、不完整快照、generation 回退或权限错误不得伪装成零组，必须保留 last-known-good；从未同步成功则保留默认空分组。默认空分组是 APP 本地空状态容器，不是旧五槽位、不绑定订阅 URL/token/管理员/卡密，不进入远端 mapping 或 tombstone。

该要求纠正 DEV1 报告中“移除空组强制显示逻辑”的描述：该描述已被用户最新要求覆盖，后续代码必须实现默认空状态，不得恢复旧五槽位。UI 更新必须发生在 Room 完整快照原子提交之后，ACK 只能在事务提交后发送。
