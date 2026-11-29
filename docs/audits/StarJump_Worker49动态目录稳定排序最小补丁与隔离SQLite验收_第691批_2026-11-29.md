# 第691批｜Worker49动态目录稳定排序最小补丁与隔离SQLite验收

- 日期：2026-11-29
- 本批目标：恢复可信 Staging 基础表结构证据；修正 Worker49 动态分组/节点响应的并列排序；增加独立 SQLite 真执行测试与源码排序契约断言。
- main 起始 HEAD：`4cc0e9a66541e9e498873bda96f50e283721d040`
- Worker 候选分支：`feature/starjump-worker-dynamic-groups-ab`
- Worker 候选 HEAD：`45fab8d9034f32651a862c93569e14db6b943c69`
- Worker.js blob：`5d766c2d9c4901aa894839a6645096f1bd6de9b8`
- 新测试 blob：`b2b992706cd3cd867dd6bd2a750ed8322c8bbd91`
- workflow blob：`cc0f4a4e070567d98ffece6570a9ad5bef1524e9`
- CI：Actions run #292 / `46282341528`，head 与候选 HEAD 一致，SUCCESS。
- 本批范围：只修改 Worker 候选分支的排序 SQL、隔离测试和候选 CI workflow；没有修改 main Worker 业务代码，没有部署/merge。

## 1. 找回的基础 schema 证据

第690批曾遗漏仓库已存在的用户 Staging schema 快照，已在第690批报告与会话记录末尾追加更正。证据：
- `docs/backend/StarJump_V2.5_starjump-staging_D1结构基准快照_2026-11-28.md`
- blob `49f6aebccdf65c6222b3de14c4e69eb22e169b4f)
- 2026-11-28 用户在 Cloudflare D1 Console 对 `starjump-staging` 执行只读 sqlite_master 查询并提供结果。

该历史快照证明：
- `node_records.id TEXT PRIMARY KEY)，并有 `UNIQUE(source_id, fingerprint))。
- `app_groups.id TEXT PRIMARY KEY)，`sort INTEGER)、`created_at TEXT)。
- `app_group_sources` 复合主键 `(group_id, source_id))。
- `app_entitlements.id TEXT PRIMARY KEY)。
- `subscription_sources.id TEXT PRIMARY KEY)。

相关索引：
- node_records 有 source_id、enabled、protocol、tier 索引；没有 name 索引。
- app_groups 有 `ix_app_groups_admin(admin_user_id, sort)`。
- app_group_sources 由复合主键提供唯一索引。
- name 列定义没有显式 COLLATE 声明；本批不增加 COLLATE 或索引，不改变原有名称排序语义。

证据边界：这是用户提供的 2026-11-28 Staging 快照，不是生产 schema，也不证明快照日期之后 Staging 未变化。候选 CARD mapping/event 表结构仍以候选 DDL 为准，未声称它们已在 Staging 或生产执行。

## 2. Worker 最小排序补丁

修改文件：`backend/worker/V2.5-DEV-B1-CORE-AUTH-49/Worker.js)。

### 2.1 节点

共享 helper `groupNodeList()`：
- 原：`ORDER BY n.name ASC LIMIT 2001`
- 新：`ORDER BY n.name ASC, n.id ASC LIMIT 2001)

保留 name 第一排序键；只用稳定唯一 ID 打破同名节点并列。2001 哨兵、最多返回 2000 节点、`complete=false` 的行为不变。

### 2.2 Public / assigned 分组

V2 与 legacy 两条独立查询均在原 admin/mode/sort/created_at 顺序之后追加 `g.id ASC)。不改变管理员优先级、public/assigned 模式优先级、sort 或 created_at 语义。

### 2.3 CARD 分组

V2 与 legacy CARD 查询均调整为：

```sql
ORDER BY g.admin_user_id,
         g.sort ASC,
         g.created_at ASC,
         m.card_id ASC,
         g.id ASC,
         e.id ASC
```

关键兼容修正：保留既有 `m.card_id` 的优先级；不把 `g.id` 放到 card_id 前面。之后追加 group ID 和 entitlement ID，使同卡多组、多 entitlement join 行均有稳定次序。候选 mapping DDL 的唯一键为 `(admin_user_id, card_id, group_id)`；Staging 快照中的 entitlement ID 为主键，但没有 card/device 组合唯一约束，因此一张卡在同一设备下可存在多条 entitlement 行，SQL 必须保留全部行，不能用单行 `find()` 模型替代。

### 2.4 FREE 分组

V2 active、V2 expired/FREE-only、legacy 单管理员 grant、legacy 多管理员 grant 四条读取路径均在原 sort/created_at 后追加 `id ASC)。多管理员 legacy 查询保留 admin_user_id 第一排序键。

### 2.5 管理端分组列表

超级管理员按单管理员读取、超级管理员跨管理员列表、VIP 管理员自己的分组列表，均追加 `id ASC) 作为最终稳定键。超级管理员 500 条 LIMIT 的既有上限不变。

### 2.6 Tombstone

不追加 `event_id`。候选 `APP-GROUP-SYNC-002.sql` 已定义 `UNIQUE(admin_user_id, generation)` 与 `event_id TEXT PRIMARY KEY)，因此每个管理员内 admin/generation 已经唯一；event_id 再追加只属冗余防御。该判断仅对候选 DDL成立，未声称真实 Staging/生产已应用此表约束。

## 3. 新增隔离 SQLite 测试

新增：
`tools/database_migrations/tests/test_worker_dynamic_group_ordering.py)

测试使用从 2026-11-28 Staging 快照抄录的基础表定义，并将候选 CARD mapping/event 结构作为隔离 fixture。测试同时读取 Worker.js，断言源代码确实包含约定 ORDER BY，避免测试 SQL 与 Worker 源码悄然脱节。

6项测试：
1. `test_staging_primary_keys_and_group_source_cardinality)：验证 node_records/app_groups/entitlements 主键及 group-source 复合主键。
2. `test_node_name_tie_break_and_2001_sentinel)：验证同名节点按 ID 稳定排序，2001行只返回2000并标记不完整。
3. `test_public_assigned_group_ties_are_broken_by_group_id)：验证并列 sort/created_at 下 group ID 最终排序。
4. `test_card_join_preserves_card_priority_and_all_entitlements)：验证 card_id 优先级未被 group ID 抢前，且同卡多 entitlement JOIN 行全部保留。
5. `test_free_group_queries_add_id_after_existing_sort_keys)：验证 FREE 及管理端查询最终追加 ID。
6. `test_tombstone_admin_generation_is_already_unique)：验证候选 event DDL 的 admin/generation 唯一约束。

workflow 更新：
`.github/workflows/starjump-dynamic-groups-lifecycle-v2.yml`
新增测试路径触发与独立 SQLite 测试步骤。该测试只使用本地内存 SQLite，不连接 Cloudflare D1。

## 4. CI 与修复过程

最终 CI：
- run #292 / `46282341528`
- head `45fab8d9034f32651a862c93569e14db6b943c69)
- workflow `StarJump Dynamic Groups Lifecycle Schema V2`
- job `sqlite-only-schema` SUCCESS。
- Worker syntax 检查 PASS。
- Worker handler integration：150/150 PASS。
- 新增动态排序 SQLite：6/6 PASS。
- 同一 workflow 中原有迁移runner、APP group sync schema、bulk event、CARD mapping、CARD owner-transfer 等隔离测试全部通过。

中间失败如实记录：
- run #288 / `46282152236`：新增排序测试首次执行时，节点 fixture 的名称前缀使测试预期顺序错误；tombstone 测试 INSERT 缺少候选 DDL 的 NOT NULL 字段。
- run #289 / `46282181008`：节点 fixture 已修正，剩余 tombstone fixture 缺字段问题。
- 修复 fixture 后 run #290 / `46282230964` SUCCESS。
- 随后追加管理端列表 tie-break 与对应断言，run #291 / `46282330000` SUCCESS。
- 最终测试代码提交后 run #292 / `46282341528` SUCCESS，覆盖最终候选 HEAD。

失败均为新测试 fixture 自身问题，不是 Worker 运行时或 D1 失败；没有隐藏或覆盖失败记录。

## 5. 影响与回滚

- 修改仅在 Worker 候选分支，不在 main。
- 只改变相同原排序键完全并列时的最终顺序；不改权限、过滤条件、返回字段、token、generation、ACK、数据写入或数据删除。
- CARD 继续保留 card_id 优先级。
- 2001 哨兵与不完整快照门禁保持不变。
- 无数据库迁移、无 DDL/DML、无新增索引。
- 回滚：将 Worker 候选分支回退至本批前 HEAD `f5bf5c02b71c4dc381e72531da4ec3bf09573b40`，并回退本批新增测试/workflow commit；不涉及线上数据回滚。历史提交保留，不强推覆盖。

## 6. 验证边界与未完成事项

已完成：
- 静态读取 Worker 查询与历史 Staging schema；
- 本地/CI 隔离 SQLite 实际排序执行；
- Worker syntax 与 150 项 handler integration；
- 6项新增排序测试；
- 最终 CI head 与 Worker 候选 HEAD 一致。

未完成/未执行：
- 未连接当前 starjump-staging 重新读取快照日期之后的 schema；
- 未连接真实生产 D1；
- 未运行真实 Cloudflare Worker runtime 或线上 API；
- 未执行 Android Gradle、Room instrumentation、APP 真机；
- DEV-A2 Kotlin/Room/Repository/UI 实际源码及 H1/H2/H3 canonicalization 仍未取得可读证据；本批没有冻结 hash 协议。
- 未 merge、未部署、未更改 Secrets/bindings。

## 7. 下一步

1. 保持候选分支，不 merge/deploy。
2. 在获得 DEV-A2 可读源码后，核验 APP 是否对响应数组再次排序、Room userOrder、H1/H2/H3 canonicalization；不要把四种顺序混为一谈。
3. 如需确认当前 Staging 与 2026-11-28 快照之间是否发生结构变化，先使用现有快照作为基线，仅在确有必要时申请一次最小只读 schema refresh；不得要求用户重复执行已经归档的旧查询。
4. 在 APP 双端兼容复核完成前，不把 Worker 候选排序变更合并到 main 或部署。
