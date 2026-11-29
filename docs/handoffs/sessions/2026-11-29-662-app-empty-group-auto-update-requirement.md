# 第662批会话记录｜APP 默认空分组与动态分组自动更新规则补充

日期：2026-11-29
仓库：sxna-web/XYmonihtml
APP 唯一开发基线：6.00.50 DEV

## 1. 用户本轮要求

用户明确补充并重申：
- 星跃 APP 内尚未有动态节点分组时，默认显示一个空分组。
- 当有节点分组时，APP 自动更新分组并显示节点。
- 用户强调这是以前已提出的要求，不能在后续补丁中遗漏。

## 2. 历史规则与冲突纠正

- 既有上下文确认动态组必须按用户身份、卡密、管理员 scope 隔离；节点自动更新；手动节点保留并置顶；失败保留最后有效数据；generation/tombstone/24h cleanup/ACK 与历史同步记录不可丢失。
- 既有 DEV1 静态补丁记录第4项曾写“移除空组强制显示逻辑”。该条与用户本轮重申冲突，已明确标记为被最新要求覆盖，不能继续作为产品规则。
- 原始 6.00.50 ZIP 的 GroupFragment 当前会过滤部分空组；ConfigurationFragment 有默认 ungrouped group 的处理；但原始源码仍含旧 ReferenceSubscription 五槽位与静态 URL，不能直接沿用。
- DEV1 动态分组源码 ZIP 本体未上传 GitHub，当前会话没有该 ZIP；本批不能声称已在 DEV1 源码中修复。

## 3. 新冻结的实现规则

详细规范：docs/app/versions/6.00.50/APP_动态分组空状态与自动节点更新规则_2026-11-29.md

1. 没有可用远端动态分组时显示一个默认空分组；不是五个固定槽位，不绑定 URL/token/admin/card，也不进入远端 mapping/generation/tombstone/ACK。
2. 完整有效快照出现动态组后自动展示所有远端组及节点；远端组即使零节点也显示为空组。
3. 完整有效快照明确返回零个动态组时显示默认空分组。
4. 网络失败、解析失败、授权错误、generation 回退、snapshot_complete=false 不得被当作“零组”；保留 last-known-good，无历史有效快照时保留默认空分组。
5. 完整快照在 Room 单事务原子写入后再通知 GroupManager/GroupFragment 刷新 UI；事务成功后才 ACK。
6. 多管理员/多卡密动态组严格隔离；手动节点、其他订阅来源和历史本地数据不被覆盖或清除。
7. 增加 12 项验收用例，覆盖空状态、首次成功、远端空组、零组快照、错误响应、generation 回退、事务失败、ACK 重试、tombstone 和授权到期。

## 4. 本批 GitHub 文档更新

- 新建正式规则文件：docs/app/versions/6.00.50/APP_动态分组空状态与自动节点更新规则_2026-11-29.md，commit 0478c3baa608a1f2e857a57c0daad383912bcfcc。
- DEV1 补丁报告追加默认空分组纠正：commit e984212afe293def58b0333e4394c38dbf03d4fb。
- A+B 联合实施基线追加第15节：commit cca92785c832dd6e53f7ee50449010d02da4c0e0。
- 6.00.50 源码 README 更正原始 ZIP 已上传，并明确 ZIP 仍是不可覆盖的旧实现基线：commit 5a950765df043374f19b873e6e2a43ab44ab0a9d。
- 本批从原始 6.00.50 源码只读导出 artifact 恢复了源码目录，用于核对 GroupFragment、GroupManager、ProxyGroup、ConfigurationFragment、AutoNodeStartup；没有修改原始 ZIP。
- DEV1 ZIP 本体未上传 GitHub；本批未把原始 6.00.50 ZIP 冒充 DEV1。

## 5. 测试与环境边界

- 本批只做原始源码只读检查和需求文档更新，没有 Kotlin 代码修改。
- 没有运行 Kotlin/Gradle 编译、Room instrumentation、APP 真机测试。
- 没有修改 Worker/D1/Secrets/Cloudflare；没有 DDL/DML、部署或 PR merge。
- 原始 ZIP 内的五槽位逻辑仍在原始历史包内，这是基线存档，不代表新 DEV 可继续使用。

## 6. 下一步唯一优先任务

基于不可覆盖的 6.00.50 原始 ZIP 建立新的独立 DEV 源码副本（新批次版本），重建/应用动态分组 A+B 补丁时必须：
- 删除五固定槽位与旧订阅 URL/refresh 路径；
- 实现本批冻结的默认空分组与动态组自动显示；
- 实现 groups V2 完整快照解析、Room 原子同步、per-admin generation/tombstone、24h cleanup 与 ACK-after-commit；
- 保留手动节点置顶、其他订阅来源、历史本地组/节点/规则；
- 补齐 Kotlin/Room/worker mock tests，再做 CI 与真机分层验收。
不得仅通过隐藏 UI 或仅恢复空组显示就宣称 APP 动态同步已完成。

## 7. 回滚与授权边界

本批只更新文档，原始 ZIP 与业务代码未修改。后续 DEV 源码必须独立生成，原始 6.00.50 ZIP 永久只读。真实 D1、Worker 部署、Secrets/bindings、Staging/生产与 PR merge 均需单独明确授权。