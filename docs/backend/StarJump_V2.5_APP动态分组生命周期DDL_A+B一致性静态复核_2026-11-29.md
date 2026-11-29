# Worker B 动态分组生命周期候选 DDL 静态设计复核

- 日期：2026-11-29
- 复核对象：分支 `feature/starjump-worker-dynamic-groups-ab`
- 候选 DDL：`tools/database_migrations/migrations/APP-GROUP-SYNC-001.sql`
- DDL blob：`5d3e810e6710d5a29999b04919782c3cc329286c`
- 测试 blob：`b2298df569bb98fc499684e39b2434c0cb013c53`
- CI：Run `46213859240` / job `141193335550` success（SQLite-only）
- 结论：**DDL 候选可作为早期结构试验，但尚不满足完整 A+B generation/tombstone/24h/ACK 协议；不能直接接入 Worker handler 或执行 D1。**

## 1. 已核对结构

`app_group_sync_state`：
- 主键 `(device_id, admin_user_id)`
- `generation`、`acked_generation`、`snapshot_hash`、同步/ACK 时间
- 约束 `acked_generation <= generation`

`app_group_sync_items`：
- 主键 `(device_id, admin_user_id, resource_key)`
- resource_type group/node、group_id、node_id、content_hash、generation
- active / pending_delete / acknowledged
- tombstone_id、delete_after、acknowledged_at
- tombstone_id 部分唯一索引及 pending/group/state 辅助索引

CI 仅用内存 SQLite 执行该 SQL 和 6 项结构/约束测试；没有真实 D1 访问。

## 2. 与 A+B 主设计的差距

### P1：目录 generation 与设备 ACK generation 混在同一状态行
主设计要求每个管理员目录 scope 有单调递增 catalog generation；设备对该 generation 的应用/确认是独立维度。当前主键是 device + admin，generation 与 acked_generation 同行，容易把“目录版本”误实现为“每台设备各自版本”。

建议拆分：
- admin-scoped catalog state：`admin_user_id -> current_generation`；
- device/admin applied state：`device_id + admin_user_id -> applied_generation / acked_generation`。
具体表名、迁移和唯一键须经 Worker 全部写路径复核后再定。

### P1：按设备存 tombstone，无法天然保证离线设备/新设备后续取到删除事件
当前 items 主键包含 device_id，意味着 tombstone 是设备级记录。若某设备在删除时未被登记/未生成对应 item，之后再上线可能没有该 tombstone；如果 Worker 要为所有已知设备 fan-out，必须定义设备登记、设备退役、分页与补偿任务，当前 DDL/测试没有覆盖。

建议把 tombstone 作为 admin-scoped 目录事件持久化；设备 ACK 单独关联到 tombstone，或明确并测试设备 fan-out 的完整生命周期。不能在没有设备清单与补偿逻辑时宣称所有设备都具备 24 小时清理保证。

### P1：24 小时截止时间未被结构/测试约束
当前 SQL 只要求 pending_delete 有非空 delete_after，没有约束或 handler 测试证明 delete_after 不晚于服务端 tombstone created_at + 24h。SQLite 测试仅验证字段存在，不验证 24h 边界、时区、时钟漂移或后台补偿。

### P1：acked_generation 不能证明所有 tombstone 已逐项 ACK
`acked_generation <= generation` 只能限制数字范围，不能证明该 generation 内所有 tombstone 已被某个设备实际应用。需要 ACK 按 tombstone ID 幂等确认，并校验 ACK generation 与 tombstone scope/设备授权；不能只更新一个 generation 数字就将整个目录标为已清理。

### P2：resource_key / resource identity 缺少规范化约束
SQL 将 resource_key 作为自由文本主键；没有约束它与 resource_type/group_id/node_id 的编码一致性，也没有保证 node 所属 group 的映射完整。身份规则必须在 Worker handler 层严格规范化并增加拒绝路径测试，不能使用 displayName 或数组序号。

### P2：历史事件与恢复语义不足
当前同一 device/admin/resource_key 只有一行，更新资源状态可能覆盖旧 generation 状态。若该表兼作事件历史，将无法保留同一资源的多次删除/恢复/再次删除序列。应区分当前 materialized state 与 append-only change/tombstone event，或明确证明旧 tombstone 在 ACK/保留期限前不会被覆盖。

## 3. 建议的安全目标模型

1. `admin_catalog_state(admin_user_id, current_generation, updated_at)`：每个管理员目录全局单调递增。
2. `device_admin_sync_state(device_id, admin_user_id, applied_generation, acked_generation, snapshot_id/hash, timestamps)`：每台设备独立记录应用进度。
3. `admin_catalog_events(admin_user_id, generation, event_id, resource_type, stable IDs, operation, created_at, delete_after, payload/hash)`：append-only 目录事件与 tombstone。
4. `device_event_ack(device_id, admin_user_id, event_id, generation, acked_at, result_hash)`：每台设备逐事件 ACK，幂等唯一键。
5. 对离线设备明确：服务器只能保证 tombstone 持久保存并在设备下次同步时返回；从未收到事件且完全离线的设备不可能被服务器远程强制删除本地数据。用户要求的 24 小时必须区分“已收到 tombstone 的设备按期本地清理”与“离线设备上线后立即补清理”，不得虚报全设备远程清除。

以上是逻辑目标，不是已批准 DDL；必须先与现有 Worker/D1 写路径、设备生命周期、审计和定时任务做完整兼容审查。

## 4. 必须补充的测试

- 两个设备读取同一 admin generation，彼此 ACK 不互相覆盖。
- 管理员 generation 递增与 device applied/ACK 分离。
- tombstone 对已登记、删除时离线、删除后新设备均可正确下发。
- 24h deadline 精确边界；服务端时间唯一权威。
- ACK 逐 tombstone 校验、重复 ACK 幂等、越权 ACK 拒绝、未来 generation/未知事件拒绝。
- 同一资源恢复后再次删除，历史 tombstone 不被覆盖。
- 分页快照期间发生写入，不能把混合版本当作完整快照。
- 设备退役/重新绑定/多管理员隔离。
- Worker handler integration + mock D1；真实 D1/Staging 需单独授权与验证。

## 5. 本批边界

本复核仅基于候选 SQL、SQLite 测试文件、A+B 主设计和 CI job 摘要。没有修改候选分支文件，没有执行 D1 DDL/DML，没有访问 Cloudflare、没有部署或合并。当前 DDL 应保持候选/隔离状态，先修正数据模型与测试，再编写 Worker handler。
