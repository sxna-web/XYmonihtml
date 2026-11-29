# StarJump V2.5｜APP 动态分组生命周期同步表 DDL 候选与 SQLite 验收记录

- 批次：SJ-WORKER-DYNAMIC-GROUPS-AB-SCHEMA-DEV1
- 日期：2026-11-29
- 候选分支：`feature/starjump-worker-dynamic-groups-ab`
- 候选提交：`06d12d2595744dae02fbdf813292640eae0b10fd`
- CI Run：`46213859240`（success）
- CI URL：https://github.com/sxna-web/XYmonihtml/actions/runs/46213859240
- 状态：**仅候选 DDL + SQLite 结构/约束测试；Worker handler 尚未接入；未在真实 D1 执行。**

## 1. 候选文件

- `tools/database_migrations/migrations/APP-GROUP-SYNC-001.sql`
- `tools/database_migrations/tests/test_app_group_sync_lifecycle_schema.py`
- `.github/workflows/starjump-dynamic-groups-lifecycle-tests.yml`

## 2. 表结构目标

### app_group_sync_state
按 `device_id + admin_user_id` 独立维护：
- 单调 generation；
- acked_generation；
- snapshot_hash；
- last_synced_at / last_ack_at。

同一设备下多个管理员 scope 分开存储，避免多管理员目录版本混合。

### app_group_sync_items
按 `device_id + admin_user_id + resource_key` 保存 group/node 资源状态：
- resource_type（group/node）；
- 精确 group_id / node_id；
- content_hash / generation；
- state（active / pending_delete / acknowledged）；
- tombstone_id、created_at、delete_after、acknowledged_at。

tombstone 使用唯一 ID，待清理项有明确 delete_after；组和节点通过服务端稳定 ID 区分，不使用名称。DDL 不依赖显示名或本地槽位编号。

## 3. CI 与测试

- 首次 CI 发现 ACK 测试未初始化对应 admin sync state 的测试夹具问题；已修复测试夹具。
- 最终 CI Run `46213859240`：success。
- 6 项 SQLite-only 测试通过：
  - 表与索引存在；
  - 同设备多个管理员 scope 独立；
  - 资源身份按 device/admin/server ID 隔离；
  - tombstone 必须有精确资源与 delete_after；
  - ACK 状态可持久化；
  - tombstone ID 唯一。
- CI 只运行本地 SQLite 内存数据库，不访问 Cloudflare、Wrangler、D1、Secrets 或生产。

## 4. 尚未实现

- Worker49 尚未新增 groups lifecycle snapshot decorator；
- 尚未新增 generation 计算/更新、tombstone 创建/重复下发；
- 尚未新增 `POST /api/app/groups/ack` handler；
- 尚未把 tombstone 与现有 groups 查询的管理员/卡密授权边界联动；
- 尚未增加 Worker handler integration tests；
- 尚未核验真实 D1 对 SQL 与并发语义的兼容性。

## 5. 安全与部署边界

- 此 DDL 是候选设计，不是已批准生产迁移。
- 没有对 `starjump-staging` 或任何 D1 执行 DDL/DML。
- 没有部署 Worker、改 Secrets/Cloudflare、合并 PR 或触碰生产。
- 实际 24 小时清理承诺必须区分已收到 tombstone 的设备与从未上线/未收到 tombstone 的离线设备；不能宣称服务端能在设备完全离线时远程删除其本地数据。
