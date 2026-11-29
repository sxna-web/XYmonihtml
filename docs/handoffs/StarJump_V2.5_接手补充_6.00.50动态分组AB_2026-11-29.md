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
