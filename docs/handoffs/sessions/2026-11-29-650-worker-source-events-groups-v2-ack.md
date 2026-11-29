# 会话归档｜StarJump APP 6.00.50 A+B 来源事件、GET V2 与 ACK 接线

- 日期：2026-11-29
- 仓库：`sxna-web/XYmonihtml`
- 候选分支：`feature/starjump-worker-dynamic-groups-ab`
- 当前候选分支 HEAD（本会话最后文档提交）：`007d68a23dc41ae012f22ac42ef1efd5c5f2fab8`
- 本轮最终代码验证 HEAD：`ecf812851357f8fd1da22fee6c158caffb225158`
- Worker.js blob：`3048cd84e7841fc32603847545eb1bc68d7fba7c`
- Worker handler tests blob：`a9b751d47071f0ed0fd85bfd2a2cf91ccfecf53d`
- Clean GitHub Actions Run：`46219341575`
- 性质：候选 Worker handler + SQLite/mock-D1 自动化；非真实 Cloudflare D1/Staging/生产验证。

## 1. 用户要求与不可变边界

- 旧五个固定槽位与 APK 内静态订阅 URL 方法已废弃，不得恢复。
- APP 历史本地分组、节点、规则完整保留；不得覆盖、删除、清空或自动认领为远端动态组。
- A+B 共用 admin-scoped generation、append-only events/tombstones、per-device ACK、24h deadline。
- 任何删除只能针对映射表明确属于 StarJump Remote 的资源；手动节点/其他订阅来源不触碰。
- 未经用户明确授权，不执行真实 D1 DDL/DML、Cloudflare Secrets 修改、Worker 部署、Staging/生产部署或 PR 合并。

## 2. 本轮实际实现

### 2.1 subscription source visibility events

Worker 文件：`backend/worker/V2.5-DEV-B1-CORE-AUTH-49/Worker.js`

新增 `appCatalogSourceEventPlan()`：
- 查询通过 `app_group_sources` 关联的 APP groups，并按管理员分组。
- 通过 JSON snapshot CAS guard 确保同批 mutation 时关联组集合未被并发改变。
- 对受影响组追加 group upsert refresh events。
- 事件与业务修改放在同一 D1 batch。

已接入：
- VIP 用户来源 enable/disable。
- VIP 用户来源编辑（名称、tier、priority、URL、remark；URL 变化会同时进入待审核/停用状态）。
- VIP 用户删除来源（仅停用、解除归属、保留历史节点）。
- 超级管理员来源 approve/reject。
- 超级管理员来源 assign/reassign/unassign。
- 旧超级管理员 sources endpoint 的 enable/update/archive。
- 来源创建时若尚未关联 APP group，不产生目录事件；之后 attach group 会生成事件。

### 2.2 node sync / lifecycle

- `commitTask()`：同步提交有 added/updated/missing 变化时，在节点 upsert/disableMissing 同一 D1 batch 追加受影响 group refresh events。
- 新增 `appCatalogNodeEventStatements()` / `appCatalogNodeEventPlan()`。
- `runNodeLifecycle()`：stale 超过 30 天并物理清理节点时，先在同一 D1 batch 写入每个关联 group/node 的 tombstone，再删除 node_records 和 node_lifecycle。
- **明确未闭环**：commitTask 目前是 group refresh event，不是每个同步 node 的独立 upsert/tombstone；disableMissing 的逐节点 tombstone 仍待实现。不能将节点事件覆盖标记为完整。

### 2.3 GET groups schema_version=2

- 保留旧 GET 默认响应；只有显式 `schema_version=2` 才返回 V2。
- 响应包含 server_time、每管理员独立 catalogs/generation/groups，以及该设备已有 sync state 下尚未 ACK 的 tombstones。
- 管理员范围由验证通过的 entitlement tokens 与设备 FREE grants 推导。
- V2 GET 在目录读取前后和 tombstone 查询后复核 generation；变化时最多重试 2 次，仍不稳定返回 503。
- 首次读取时为授权管理员初始化 generation=0 state；旧目录可作为 generation=0 初始快照，后续事件从 generation=1 开始。
- 不存在设备/管理员 sync state 时不重放历史 tombstones，符合新设备初始快照语义。

### 2.4 POST groups ACK

新增 `POST /api/app/groups/ack`：
- 支持重复 token entitlement 校验和 FREE-only grant scope。
- 请求体包含 `applied_generations[]`（admin_user_id/generation/snapshot_hash）和 `acks[]`（event_id/generation/result_hash）。
- admin scope 由 Worker 验证结果推导；请求体不能扩权。
- 校验 applied generation 不超过 server generation、设备进度不回退。
- 校验 event 精确匹配 tombstone/admin/generation，且 Worker server time 到达 delete_after。
- 同批更新 device/admin sync state 和 ACK；ACK 使用 INSERT OR IGNORE 幂等。
- FREE-only grant 可以 ACK 自己管理员 scope；跨管理员拒绝。

协议文档已更新：
`docs/backend/StarJump_APP动态分组A+B统一API与生命周期协议_V2_2026-11-29.md`
最新 blob：`ea4d384d4ec8e6499325f50978d0c8703d52f20b`。

## 3. 最终 clean CI 证据

Run：`46219341575`
URL：https://github.com/sxna-web/XYmonihtml/actions/runs/46219341575
验证代码 HEAD：`ecf812851357f8fd1da22fee6c158caffb225158`
结论：success。

- SQLite V2 schema tests：8/8 PASS。
- Protocol66 CARD SQL plan：11/11 PASS。
- Protocol66 CARD D1 adapter：17/17 PASS。
- Batch49 Worker handler integration：104/104 PASS。
- `node --check backend/worker/V2.5-DEV-B1-CORE-AUTH-49/Worker.js`：PASS。
- 总计 140 项测试/断言通过。
- 此 clean run 已移除临时 debug stack 日志和 `DIAGNOSTICS=1` 测试设置。
- 环境为 GitHub runner SQLite/mock-D1/Node handler integration；不代表 Cloudflare 真实 D1、真实 Worker runtime、Staging、APP 真机或生产验证。

本轮排障失败历史保留：
- GET V2 首次测试漏设 GET method；修正后发现 mock 缺少 catalog state/tombstone query responses。
- mock server clock 曾错误使用未定义变量，已修正。
- ACK handler 曾意外嵌套在 groups 函数内，已移到顶层。
- GET/ACK server clock 查询曾漏掉 `.bind()`，已修正。
- 所有临时 debug 输出和测试 DIAGNOSTICS 标记已移除；最终以 Run 46219341575 clean pass 为准。

## 4. 未完成与风险

1. commitTask 尚未对每个新增/更新节点发独立 node upsert event。
2. commitTask disableMissing 尚未对每个失活节点发独立 node tombstone；当前仅 group refresh。
3. entitlement expire/purge、card manual disable/revoke、FREE grant changes 尚未统一接入 generation events。
4. Protocol66 CARD mapping adapter 仍是候选隔离模块，尚未导入 Batch49 Worker 路由；只在隔离 adapter plan 中写事件。
5. GET V2/ACK Worker handler 尚未做真实 D1 integration；DDL 仅 SQLite candidate。
6. APP 6.00.50 DEV1 ZIP 本体仍待上传/取得；APP 端 V2 parser、Room atomic snapshot、last-known-good、WorkManager deadline cleanup、ACK-after-commit 均未实现。
7. Room instrumentation、真实设备测试、Cloudflare D1/Staging/生产验证均未执行。

## 5. 数据库、部署与 PR 状态

- 候选 DDL：`tools/database_migrations/migrations/APP-GROUP-SYNC-002.sql`，未执行到任何真实 D1。
- 未修改 Cloudflare Secrets/环境变量/绑定。
- 未部署 Worker、Staging 或生产。
- 未执行 D1 DDL/DML。
- 未合并 PR。
- Worker routes 依赖 V2 tables；未迁移前若在真实环境启用，会因缺表而 fail-closed，不得提前部署。

## 6. 回滚

- 本轮仅修改候选分支源码和文档，没有线上状态变化。
- 如需回退，针对本轮候选提交使用 Git revert；不得删除/重写历史提交。
- 保留 V2 DDL 与协议文档为候选版本，main 仅记录进度，不合并候选 Worker。

## 7. 下一会话第一优先任务

1. 为 commitTask 的 source sync 设计并实现受控批量 node upsert/tombstone generation 事件，保证同一 D1 batch、generation 连续性、最大批次大小和事件历史；不得用 group refresh 冒充逐节点 tombstone。
2. 将 entitlement/card/free grant 可见性变化纳入事件范围。
3. 为 GET V2 多管理员 entitlement path、generation retry、ACK 重放/缺少 applied state 补测试。
4. 取得 APP DEV1 ZIP 后再做 APP Room/API 端接线。
5. 继续更新主进度、接手卡与独立会话归档。
