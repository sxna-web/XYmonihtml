# 会话记录｜动态分组 A+B Worker 生命周期 DDL 候选

- 日期：2026-11-29
- 批次：SJ-WORKER-DYNAMIC-GROUPS-AB-SCHEMA-DEV1
- 代码分支：`feature/starjump-worker-dynamic-groups-ab`
- 候选提交：`06d12d2595744dae02fbdf813292640eae0b10fd`

## 本轮实际完成
- 新增候选 DDL `tools/database_migrations/migrations/APP-GROUP-SYNC-001.sql`。
- 新增 SQLite-only 测试 `tools/database_migrations/tests/test_app_group_sync_lifecycle_schema.py`。
- 新增隔离 workflow `.github/workflows/starjump-dynamic-groups-lifecycle-tests.yml`。
- 设计两张表：per-device/per-admin generation/ACK state；per-resource group/node identity/content hash/tombstone/delete_after/ACK state。
- CI Run `46213859240` success，6 项测试通过。首次失败仅因测试夹具没有创建 admin-a sync state，已修正夹具并重跑通过。

## 未完成
- Worker49 runtime 尚未接入 generation/tombstone 生成与重复下发；
- `POST /api/app/groups/ack` route 尚未实现；
- Worker handler integration tests 尚未增加；
- APP snapshot parser/原子同步/WorkManager 24h cleanup 尚未完成；
- 真实 D1 compatibility 尚未核验。

## 环境边界
- DDL 仅在 GitHub CI 的本地 SQLite memory database 验证。
- 未执行 D1 DDL/DML，未访问 Staging/生产，未部署，未修改 Secrets/Cloudflare，未合并 PR。
