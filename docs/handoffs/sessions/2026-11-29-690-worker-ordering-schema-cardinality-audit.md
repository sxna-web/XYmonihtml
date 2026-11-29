# 第690批会话记录｜Worker49排序补丁数据库结构与查询联接审计

- 日期：2026-11-29
- 对应报告：`docs/audits/StarJump_Worker49排序补丁数据库结构与查询联接审计_第690批_2026-11-29.md`
- 报告提交：`91811088b6840e4c119f876cb1969eb7515e110d`
- main 起始 HEAD：`e689a1a07248cbe357535e01f77a4c6ec2667a31`
- Worker 候选 HEAD：`f5bf5c02b71c4dc381e72531da4ec3bf09573b40`
- APP 动态分组分支 HEAD：`bcb4a9b42ea59c59e734a20dfb48cca29ec58c89`

## 1. 本批目标

继续第688/689批工作，静态核对 Worker49 排序 tie-break 草案涉及的数据库字段类型、主键/索引、查询别名、join cardinality、响应组装顺序、mockDb SQL dispatch 与现有测试覆盖；检查 H1/H2/H3 数组顺序边界。遵守不连接真实 D1、不部署、不 merge 的约束。

## 2. 本批实际读取与操作

成功读取：
- 根目录 `AGENTS.md`、`README.md`；
- `docs/星跃管理平台V2.5_功能基线与权限验收规范.md`；
- `docs/星跃管理平台V2.5_开发进度与测试验收记录.md`；
- `docs/handoffs/StarJump_V2.5_最新AI接手卡_2026-11-29.md`；
- 工具可靠性总方案；
- 第688批排序草案报告；
- 第689批基线工件与 Worker CI 报告、会话；
- APP A+B 联合实施基线；
- Worker49 当前 Worker.js、integration test；
- Worker 候选分支的 APP-GROUP-SYNC-001/002 与 APP-CARD-GROUP-MAPPING-001 候选 SQL、CARD schema fixture。

GitHub 当前核验：
- main 起始 HEAD 为 `e689a1a07248cbe357535e01f77a4c6ec2667a31)；
- Worker 候选 HEAD 为 `f5bf5c02b71c4dc381e72531da4ec3bf09573b40)；
- APP 分支 HEAD 为 `bcb4a9b42ea59c59e734a20dfb48cca29ec58c89)；
- Worker.js blob `8b91ea34c185c80d855fb9670ed21b3e44ef8d2e`；
- integration test blob `709ca3d316a5de69bc0f19b57cbd78fa205aa7de`。

## 3. 关键发现与决策

1. V2 候选 DDL event_id 为 TEXT PRIMARY KEY，且 UNIQUE(admin_user_id,generation)；因此 candidate schema 下 tombstone 的 admin/generation 已经唯一，event_id tie-break 是冗余防御键。
2. APP-GROUP-SYNC-002 不定义 node_records/app_groups 基础表；当前仓库本轮读取到的候选 DDL无法证明 n.id/g.id 类型、主键/唯一性、name collation 或索引。不能臆测。
3. CARD mapping 候选表 id 为 TEXT PK，UNIQUE(admin_user_id,card_id,group_id)，并有 admin/card/status 与 group/status 索引。隔离 fixture 中 app_entitlements.id 为 TEXT PK、card_id/admin 有索引，但 fixture 不是正式 D1 schema；同卡同设备多 entitlement 仍可能产生多行 join。
4. Worker CARD 查询以 admin_user_id + group.id 聚合；card_ids/entitlement_ids 去重后 JS sort。第688批候选将 g.id 放到已有 m.card_id 前面，会改变原 card_id 优先级。修正建议：保留 m.card_id 原位，之后追加 g.id、e.id。
5. groupNodeList 是 V2/legacy 共用 helper；public/assigned、CARD、FREE 查询在 V2/legacy 有独立 SQL；tombstone 在 V2 response helper。
6. mockDb 的 app_groups/node/group_sources/tombstone dispatch 均返回预置数组、不执行 ORDER BY；CARD mock 使用 find() 只取一个 entitlement，不能模拟一对多 join。150项 CI不含本轮排序专项测试。
7. 分离 Worker SQL/响应顺序、APP DEV-A2 Repository/UI排序、Room userOrder、H1/H2/H3 hash canonicalization；四者不能互相推断。

## 4. 本批未执行事项

- 未运行 Node integration tests、node --check、新 GitHub Actions；
- 未运行 SQLite 查询排序测试；
- 未执行 Android Gradle、Room instrumentation、APP 真机；
- 未连接真实 D1，未执行 SQL/DDL/DML；
- 未运行线上 Worker runtime、Staging 或生产；
- 未修改 Worker/APP业务代码、测试、DDL、Secrets/bindings；
- 未部署、未 merge。

历史 Worker CI #286 / run `46273082184` 已重新读取，仍 success；150/150 handler integration 及 workflow 所列隔离 SQLite/schema 步骤成功。该历史 CI 不代表本批排序专测，也不代表真实 D1。

## 5. 未完成事项与风险

- node_records/app_groups/app_group_sources 正式基础 schema 与索引仍未找到可读证据；
- DEV-A2 实际源码仍未读取，动态分组本地排序与 hash canonicalization 未知；
- 需将 CARD 排序顺序修正后的草案与双端 hash/显示兼容性一起复核；
- 需要真实 SQLite SQL 执行测试和专用 mock SQL dispatch tests；
- 不能把 candidate DDL 当作真实 D1 当前 schema。

## 6. 回滚与安全

本批仅新增审计/会话文档，无业务代码、数据库或部署变更，无需数据回滚。文档如需修正，使用后续提交补充，不覆盖历史记录。任何未来排序 patch 仅限 Worker 候选分支，保留原分支/commit；未经用户单独明确授权不 merge/deploy、不执行真实 D1 DDL/DML。

## 7. 下一批第一优先事项

1. 找到 node_records、app_groups、app_group_sources 正式基础表 DDL/可信 schema manifest；确认主键、唯一约束、类型、collation、索引。
2. 若出现 DEV-A2 可读源码/Artifact，核验 Room/Repository/UI 排序和 H1/H2/H3 hash canonicalization；不重复搜索无新线索的旧位置，不要求用户重复上传。
3. 将 CARD ORDER BY 修正为保留原 m.card_id 优先级，再追加 g.id、e.id；重新评估 tombstone event_id 的冗余性。
4. schema 证据到位后，编写 SQLite 真执行排序测试和 mock SQL dispatch 专测；保持候选分支，运行全套 Worker tests/syntax。
5. 不连接真实 D1、不部署、不 merge，除非另获明确授权。


## 第691批补记更正

第690批会话记录中“本轮未找到 node_records/app_groups/app_group_sources 基础表定义”遗漏了仓库已归档的 Staging 快照。第691批从以下用户历史材料找回并核对：
`docs/backend/StarJump_V2.5_starjump-staging_D1结构基准快照_2026-11-28.md`（blob `49f6aebccdf65c6222b3de14c4e69eb22e169b4f`）。
该用户提供的 2026-11-28 starjump-staging sqlite_master 快照证明 node_records.id、app_groups.id、app_entitlements.id 均为 TEXT PRIMARY KEY，app_group_sources 为 (group_id,source_id) 复合主键。它不是生产 schema，也不证明快照日期后的 Staging 结构未变化。详见第691批报告及第690批报告末尾更正。
