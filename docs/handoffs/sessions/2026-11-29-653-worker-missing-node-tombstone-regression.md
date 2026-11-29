# 2026-11-29｜第653批 Worker 缺失节点 tombstone 选择逻辑补强与 CI 核验

- 项目：星跃管理平台 V2.5 / StarJump APP 6.00.50 Dynamic Groups A+B
- 仓库：`sxna-web/XYmonihtml`
- 候选分支：`feature/starjump-worker-dynamic-groups-ab`
- 本批目标：在 APP 源码 ZIP 暂不可用的情况下，继续 Worker B 端离线验证，补足 source sync `disableMissing` 路径的 tombstone 选择回归。

## 1. 开始前恢复与核对

已重新读取/核对：
- 根目录 `AGENTS.md`、`README.md`；
- V2.5 功能基线；
- 工具可靠性与项目连续性总方案；
- 最新 AI 接手卡及 A+B 补充；
- 开发进度与测试验收记录；
- 第652批独立会话 `2026-11-29-652-free-card-read-path-isolation.md`；
- A+B V2 API/生命周期协议、Worker 候选 DDL 实施记录、6.00.50 A+B 主设计；
- 候选分支 Worker49、DDL V2、现有 SQLite/Node 测试和 workflow。

本批开始时 GitHub refs：
- main：`93085a20c55daa3b3990423b8ae89c2df843b111`；
- 候选分支：`1cd27010fec1871a851f0b1d1df9f2aafa92f927`；
- Worker49 功能代码验证基线：`dfe65887378e777049a3e040caa41530211703ad`。

## 2. 本批实施内容

### 2.1 只读审计发现

读取 Worker49 的 `appCatalogSourceNodeEventPlan()` 与 `commitTask()`：
- `disableMissing=true` 时，source sync 会查找 stage 中缺失、且在对应 admin/group 目录中尚未被最新 tombstone 覆盖的节点；
- 事件按 `admin_user_id + group_id + node_id` 范围检查，防止一个管理员或一个 group 的 tombstone 错误影响其他 scope；
- 同资源较新的 upsert 会使旧 tombstone 不再被当作当前删除状态；
- 业务节点 upsert/disableMissing 更新、目录事件和同步日志在同一 D1 batch 中提交。

此前测试已覆盖 staged-node 变化筛选、bulk generation、GET tombstone supersession，但没有直接执行 source sync 的 missing-node tombstone 查询本体。

### 2.2 新增回归测试

修改文件：
- `tools/database_migrations/tests/test_app_group_sync_worker_bulk_events.py`

新增测试：
- `test_worker_missing_source_sync_tombstone_query_is_group_and_admin_scoped_and_restore_aware`

测试从 Worker49 源码提取真实 missing-node SQL，并在隔离 SQLite 中执行，覆盖：
1. stage 中仍存在的节点不被选为 missing；
2. 最新事件为 tombstone 的节点不重复生成 tombstone；
3. 旧 tombstone 后有更高 generation upsert 的节点可再次被选择，证明恢复后可重新进入后续删除生命周期；
4. 同一节点在另一个 group 的 tombstone 不会压制当前 group 的事件；
5. 另一管理员的 tombstone 不会跨管理员影响当前管理员的事件判断。

没有修改 Worker49 业务代码、DDL、APP ZIP 或生产文件。

## 3. 排障与测试证据

新增测试经历两次测试夹具修正，失败均发生在新测试代码，不是 Worker 业务逻辑：
- Commit `29194a85f911be643fbe2b65e2fa6a6435aeb05f` / Run `46233289106`：测试误用了另一个测试类的 `catalog()` fixture，报 AttributeError；修正为直接插入 admin-b catalog state。
- Commit `f59ae545095d4017bb3575f8829aebe5df306dfd` / Run `46233323794`：断言错误地期待另一 group 的 tombstone 会影响当前 group；实际 SQL 正确保持 group 隔离。修正测试预期并改用无序集合断言。
- 最终测试提交：`9c7be559d4a563ca2f4d1aceb90bad4cb3247709`。
- 最终 GitHub Actions Run：`46233355715`，结论 **SUCCESS**，head SHA 与最终测试提交一致。
- 通过项目：
  - V2 SQLite schema：8/8；
  - Worker bulk catalog event SQL：7/7；
  - CARD mapping/admin SQLite：28/28；
  - CARD SQL plan：12/12；
  - CARD D1 adapter：21/21；
  - CARD service/handler：28/28；
  - Worker handler integration：126/126；
  - Worker `node --check`：PASS。
- 合计：**230 项自动化测试通过**。

验证范围仅为 GitHub runner 上 SQLite / Node / mock-D1 / 静态源码提取测试；不代表 Cloudflare D1 或真实 Worker runtime 验收。

## 4. 当前真实状态与未完成项

- 候选分支当前 HEAD：`9c7be559d4a563ca2f4d1aceb90bad4cb3247709`；本批只有测试文件变更，Worker49 业务代码仍为已验证基线 `dfe65887378e777049a3e040caa41530211703ad`。
- main 归档 commit：以本会话记录后续 read-back 的 GitHub commit 为准。
- APP 6.00.50 DEV1 ZIP 本体本批仍未取得；用户明确表示手上没有，故本批没有再次要求上传，也没有用 47/48 替代。
- APP V2 parser、Room atomic snapshot、last-known-good、WorkManager 24h cleanup、ACK-after-commit、真机验收仍未完成。
- 超级管理员完整卡密 owner-transfer 原子 service/API 仍未实现。
- A+B V2 DDL 仅候选 SQLite 测试；没有真实 D1 schema migration。
- 未执行真实 D1 DDL/DML、Cloudflare Secrets/bindings 修改、Worker 部署、Staging/生产、PR merge 或 APK 构建/签名。

## 5. 回滚与下一步

- 本批仅新增测试，可通过 revert 候选分支 commit `9c7be559d4a563ca2f4d1aceb90bad4cb3247709` 回滚；不影响 Worker 业务代码或数据库。
- 下一批优先：继续核对 Worker49 所有 APP 可见性 mutation path 与 V2 group/node tombstone 语义，特别是 group delete 的本地级联清理契约，以及超管卡密 owner-transfer 原子流程的现有 schema/trigger/service 缺口；先补测试和影响分析，再实施最小候选改动。
- APP 源码 ZIP 可用之前，继续只做可独立验证的 Worker/协议/SQLite 工作；不得把 APP 端工作标成完成。
