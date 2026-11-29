# 接手补充｜6.00.50 动态分组 A+B 联合方案

- 日期：2026-11-29
- 状态：最新任务补充；与主接手卡并行阅读，不替代 AGENTS、功能基线、总进度和工具可靠性方案。
- 本补充的用途：防止下一会话误用五槽旧方案或把未核实 DEV1 说成已完成。

## 下一会话强制读取顺序
1. 根目录 `AGENTS.md`。
2. `docs/handoffs/StarJump_V2.5_最新AI接手卡_2026-11-29.md`。
3. 本文件。
4. 本批会话记录：`docs/handoffs/sessions/2026-11-29-650-dynamic-groups-ab-baseline-recovery.md`。
5. 联合设计：`docs/app/versions/6.00.50/StarJump_APP_6.00.50_DynamicGroups_AB_联合实施基线_2026-11-29.md`。
6. 功能基线、总进度最新段、工具可靠性总方案。
7. 重新核对 main、PR #2、6.00.50 ZIP blob SHA 和 Worker49 当前 head；不能沿用本补充中的旧 SHA 当作当前事实。

## 不可更改的用户决策
- 不采用原来五个固定槽位。
- 不采用 APK 固定订阅 URL / Paste.gg 静态订阅机制。
- 不按 displayName 匹配更新或删除服务端动态节点。
- 历史本地组、节点、规则不覆盖、不擅自删除；不自动认领为新远端动态组。
- A（APP 动态目录/原子同步）与 B（Worker generation/tombstone/24h cleanup/ACK）必须共享同一套稳定 ID、scope、generation 和 ACK 契约。
- 多管理员隔离；同管理员 FREE 组只展示一次；卡密组按管理员+卡密+服务端组 ID 独立；同名不同来源不得合并。
- 手动节点与其他订阅来源始终受保护。
- 同步失败保持 last-known-good；不提交不完整快照。
- 不允许未授权的 D1 DDL/DML、Staging/生产部署、Secrets/bindings 修改或 PR 合并。

## 本轮真实状态
- GitHub 当前 main 的旧接手卡仍是 APP diagnostics 接手卡；本轮未改写主接手卡或 AGENTS。
- PR #2 仍 Draft/Open/Unmerged；PR 描述确认多卡密动态组与 24 小时 tombstone/ACK 仍未完成。
- 未找到上一回复提到的 DynamicGroups AB DEV1 分支、源码 ZIP、18/18 测试或 Worker 生命周期 CI 的可核验证据；不得继续引用。
- 本轮只建立联合设计/历史记录/接手补充文档；没有 Kotlin/Worker 实现，没有测试运行，没有 D1/设备/Cloudflare/生产验证。
- 6.00.50 唯一 APP 基线不变，47/48 只读历史档案。

## 下一批唯一优先任务
重新取得并校验 `app/versions/6.00.50/StarJump-6.00.50-source.zip`，核对 SHA-256 后解包；并只读检查 PR #2 当前 Worker49 的 groups/links 代码、D1 表和变更写入路径。先冻结 API schema、scope-generation、tombstone 和 ACK 的端到端契约及回滚测试，再开始 A+B 实现。不能先写 APP 或 Worker 单边代码。


## 读取状态纠正补充

本补充创建后再次核对发现，仓库已有先前的主设计与 DEV1/Worker B 报告；首次搜索没有命中是搜索词不准确，不能据此判断文件不存在。准确记录如下：
- 主设计：`docs/app/versions/6.00.50/APP_动态分组与服务端生命周期A+B联合实施设计_V1_2026-11-29.md`（blob `ceaa941287906d663757df3d2878c01720edc1d4`）。本文件仅补充，不取代它。
- APP DEV1 报告：`docs/app/versions/6.00.50/APP_动态分组A+B_DEV1_源码补丁与静态验收记录_2026-11-29.md`（blob `ea40937c0682a52cf68b5419cc52defef48f6deb`）。本地 ZIP 尚未上传 GitHub；18/18 为报告记录，本会话未重跑。
- Worker B DDL 报告：`docs/backend/StarJump_V2.5_APP动态分组生命周期同步表DDL候选与SQLite验收记录_2026-11-29.md`（blob `3e7bc2fe791ef6305f2eb46b08a234f1339a5229`）。候选分支存在，CI Run `46213859240` / job `141193335550` 为 SQLite-only success。
- Worker handler generation/tombstone/ACK 仍未实现；真实 D1 未执行；未部署。

下一会话必须先读上述主设计、DEV1 报告、DDL 报告和本会话记录，并核对候选分支当前 head；不能只看本补充文件或旧摘要。


## Worker B DDL 最新复核

- 最新静态复核报告：`docs/backend/StarJump_V2.5_APP动态分组生命周期DDL_A+B一致性静态复核_2026-11-29.md`。
- 当前候选 DDL 把 catalog generation 与 device ACK generation 混在 device/admin 行；tombstone device fan-out、24h deadline、逐事件 ACK 和历史事件保留语义未完整证明。
- 下一步不得直接编写/接线 Worker handler；先修正 B 端数据模型：管理员级 catalog generation、设备级 applied state、append-only tombstone/event、逐设备事件 ACK，并补离线设备/新设备/24h/重复删除测试。
