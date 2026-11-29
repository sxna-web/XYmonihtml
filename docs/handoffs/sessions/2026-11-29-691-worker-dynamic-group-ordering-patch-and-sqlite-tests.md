# 第691批会话记录｜Worker49动态目录稳定排序补丁与隔离SQLite验收

- 日期：2026-11-29
- 报告：`docs/audits/StarJump_Worker49动态目录稳定排序最小补丁与隔离SQLite验收_第691批_2026-11-29.md`
- 报告 commit：`a17d46be1fef15c56dd5e2d8dfa9ab56badd63b7`
- main 起始 HEAD：`4cc0e9a66541e9e498873bda96f50e283721d040`
- Worker 候选分支：`feature/starjump-worker-dynamic-groups-ab`
- 最终 Worker HEAD：`45fab8d9034f32651a862c93569e14db6b943c69`
- 最终 CI：run #292 / `46282341528` SUCCESS

## 1. 用户目标与本批决策

用户仅要求继续既定动态分组 A+B 项目。延续第690批，恢复真实 Staging 基础表 schema 证据，补齐 Worker SQL 稳定排序，做隔离 SQLite 测试。没有请求或授权部署、merge、生产 D1 操作。

## 2. 本批实际操作

1. 重新读取 AGENTS、README、功能基线、总进度、最新接手卡、工具可靠性方案、第690批报告/会话，并核对 main 与 Worker 分支 HEAD。
2. 从仓库找回已归档的用户 Staging schema 快照：
   `docs/backend/StarJump_V2.5_starjump-staging_D1结构基准快照_2026-11-28.md`，blob `49f6aebccdf65c6222b3de14c4e69eb22e169b4f`。
3. 发现第690批遗漏该快照，已向第690批报告和会话末尾追加更正：
   - 报告修正 commit `ac982b0b41974b5828754cd65fb80156f0c29a6f`
   - 会话修正 commit `8a0f1817f3d1db8bcd620d3fc90776fa702cedaf)
4. 读取 Worker49 当前 Worker.js、候选 CARD mapping DDL、GROUP-SYNC-002 DDL、CARD fixture、APP/Worker hash 草案与原集成测试。
5. 修改候选 Worker.js：node name/id；V2/legacy public/assigned group id；V2/legacy CARD card_id→group id→entitlement id；FREE各路径 id；管理员分组列表 id。
6. 新增 `tools/database_migrations/tests/test_worker_dynamic_group_ordering.py`，6项隔离 SQLite/源码契约测试。
7. 更新 `.github/workflows/starjump-dynamic-groups-lifecycle-v2.yml`，将新测试纳入候选分支 push workflow。
8. 最终候选 HEAD `45fab8d9034f32651a862c93569e14db6b943c69`，最终 CI #292 SUCCESS。

## 3. Staging schema 证据

用户提供的 2026-11-28 starjump-staging sqlite_master 快照确认：
- node_records.id TEXT PRIMARY KEY，UNIQUE(source_id,fingerprint)；
- app_groups.id TEXT PRIMARY KEY；
- app_group_sources PRIMARY KEY(group_id,source_id)；
- app_entitlements.id TEXT PRIMARY KEY；
- subscription_sources.id TEXT PRIMARY KEY。
node_records.name 没有显式 COLLATE；没有 name index；source_id/enabled/protocol/tier 有索引。app_groups 有 (admin_user_id,sort) 索引。

此快照不是生产结构，也不证明快照之后 Staging 未变化。未要求用户重复执行该查询。

## 4. Worker patch 细节

- groupNodeList: `ORDER BY n.name ASC, n.id ASC LIMIT 2001`。
- V2/legacy public-assigned: 原 admin/mode/sort/created_at 后追加 g.id。
- V2/legacy CARD: `...m.card_id ASC, g.id ASC, e.id ASC`，保留 card_id 原有优先级。
- V2 active/free-only FREE、legacy per-grant/multi-admin FREE：在原 sort/created_at 后追加 id。
- 超管单管理员列表、超管跨管理员500条列表、VIP管理员列表追加 id。
- tombstone 不追加 event_id，因为候选 DDL 的 UNIQUE(admin_user_id,generation) 已保证 admin 内排序键唯一。

## 5. 测试及失败记录

最终 run #292 / `46282341528`：
- Worker syntax PASS；
- handler integration 150/150 PASS；
- 新增 SQLite 6/6 PASS；
- workflow 其他既有隔离 schema、CARD、owner-transfer 测试均通过。

中间失败：
- #288：节点 fixture名称排序预期错误、tombstone INSERT缺少NOT NULL列；
- #289：节点修复后，仅tombstone fixture仍缺列；
- #290：fixture修复后成功；
- #291：管理端列表追加稳定排序后成功；
- #292：最终分支HEAD成功。
失败原因均在新测试夹具，不是D1或Worker runtime；已保留历史运行记录。

## 6. 未执行与安全边界

- 没有连接 Cloudflare D1 或真实生产数据库；
- 没有执行 DDL/DML、迁移、备份恢复；
- 没有运行线上 Worker runtime/API、Staging线上API；
- 没有 Android Gradle/Room instrumentation/APP真机；
- DEV-A2实际源码与H1/H2/H3 canonicalization仍未知；
- 未 merge、未部署、未修改 Secrets/bindings。

## 7. 回滚

仅 Worker 候选分支代码、测试和 workflow 变更。回滚基准为本批前 Worker HEAD `f5bf5c02b71c4dc381e72531da4ec3bf09573b40`；不涉及线上数据。保留所有失败/成功 CI 历史。

## 8. 下一批第一优先事项

1. 读取本会话、第691批报告、第690批更正、最新接手卡与功能基线。
2. 核验 Worker 候选分支最终 HEAD/CI。
3. DEV-A2可读源码若仍无新线索，不重复扫旧路径、不要求用户重复上传；继续审计APP响应数组消费、Room userOrder与H1/H2/H3 canonicalization之间的协议边界。
4. 保持候选分支；未经用户明确授权不merge/deploy、不连接真实D1。
