# StarJump APP DEV-A2 ↔ Worker49 动态目录 V2 / ACK 协议逐字段核对

- 日期：2026-11-29
- 范围：APP 6.00.50 DEV-A2 设计记录、Worker 候选分支 `feature/starjump-worker-dynamic-groups-ab` 的实际路由与 handler integration tests
- Worker HEAD：`548c250f826c6bf371304a006e1fc87a6ee341af`
- Worker 文件：`backend/worker/V2.5-DEV-B1-CORE-AUTH-49/Worker.js`
- 测试文件：`backend/worker/V2.5-DEV-B1-CORE-AUTH-49/worker-handler.integration.test.mjs`
- 本报告是只读协议审计；未修改 APP/Worker 代码、DDL 或运行环境。

## 1. 先纠正接口判断

仓库中另有早期独立模块 `V2.5-DEV-B1-APP-PROTOCOL-64/app-v2-read-handler.mjs`，其接口是按单个 entitlement ID 分别读取 `groups/nodes/links/status`。但它不是当前 Worker49 主路由的动态目录聚合接口，不能拿它代替当前候选 Worker 路由。

当前 Worker49 主路由明确注册：
- `GET /api/app/groups` → `appGroupsForDevice()`
- 当 query `schema_version=2` 时进入 `appGroupsForDeviceV2()`
- `POST /api/app/groups/ack` → `appGroupsAckForDevice()`
- 旧 `/api/app/nodes` 与 `/api/app/free` 返回 410，不再提供静态订阅回退。

因此，DEV-A2 记录中的 `GET /api/app/groups?schema_version=2` 与当前 Worker49 主路由方向一致。前一轮把 Protocol64 独立模块当作候选主路由的判断需要撤回。

## 2. GET snapshot 请求契约（Worker 当前实现）

请求：
- Method/path：`GET /api/app/groups`
- query：`schema_version=2`、`device_id=<stable device id>`、重复参数 `token=<entitlement token>`（每张设备有效/需清理授权各一枚）
- 最多 100 个去重后的 token。
- 同一设备的全部 entitlement token 必须完整提供；任何 entitlement 缺 token/验证失败，返回 403 `INCOMPLETE_ENTITLEMENT_SET`，不发布部分管理员快照。
- FREE grant 不要求 CARD token，但按既有 device/admin grant 作用域并入目录。

成功响应的核心字段：
```json
{
  "ok": true,
  "data": {
    "schema_version": 2,
    "snapshot_complete": true,
    "server_time": 1795910400,
    "catalogs": [
      {
        "admin_user_id": "admin-id",
        "generation": 12,
        "groups": [
          {
            "id": "server-group-id",
            "admin_user_id": "admin-id",
            "name": "Group",
            "mode": "card",
            "locked": true,
            "free": false,
            "card_ids": ["internal-card-id"],
            "entitlement_ids": ["entitlement-id"],
            "nodes": [],
            "nodes_complete": true
          }
        ]
      }
    ],
    "tombstones": [],
    "active_admin_user_ids": [],
    "expired_admin_user_ids": [],
    "free_admin_user_ids": [],
    "entitlements": [],
    "expired_entitlements": [],
    "card_groups_ready": true
  }
}
```

说明：
- `catalogs[]` 才是每个管理员独立的 generation 权威范围；不要用顶层兼容字段 `admin_user_id` 代替多管理员目录。
- 每个管理员目录的 `groups[]` 可以合法为空；完整空目录与请求失败不同。
- `groups[]` 中按 `admin_user_id + group.id` 合并同一管理员多卡共同授权的同一个 CARD 组，`card_ids/entitlement_ids` 保留来源集合；不同管理员同名组仍分开。
- 节点稳定 ID 是服务端 node row ID；名称/协议/服务器/端口/URI 是属性，不得按显示名称匹配。
- 每组 `nodes_complete` 必须为 true，整个 `snapshot_complete` 才可能为 true。节点查询使用 2001 条哨兵，最多返回 2000 条；超限时标记不完整。
- CARD mapping 表缺失/查询失败时，Worker 设置 `card_groups_error=true`、`snapshot_complete=false`；APP 必须保留 last-known-good，不能把缺失 CARD 组当删除。
- 快照前后读取管理员 generation；若目录期间变化，重试有限次数，仍不稳定返回 503 `APP_CATALOG_SNAPSHOT_UNSTABLE`。
- expiry maintenance 尚未推进 generation 时返回 503 `ENTITLEMENT_EXPIRY_PENDING`。
- 部分授权 token 缺失/无效返回 403 `INCOMPLETE_ENTITLEMENT_SET`。
- 若设备既无 entitlement 也无 FREE grant，当前 Worker 返回 403 `ENTITLEMENT_EXPIRED`，不是空的 200 快照。APP 的本地默认空分组必须覆盖首次无授权/无服务端分组场景；不能把该 403 解释为完整空目录。

## 3. Tombstone 契约

Worker 返回的 tombstone 字段：
- `event_id`
- `admin_user_id`
- `generation`
- `resource_type`（group / node）
- `group_id`
- `node_id`（node 事件使用）
- `created_at`
- `delete_after`（服务端 Unix 秒）

服务端仅返回该设备管理员同步状态范围内、尚未 ACK、且没有被更高 generation 同资源 upsert 取代的 tombstone。APP 必须按 `admin_user_id + resource_type + group_id + node_id` 处理；不得跨管理员或按名称清理。

删除等待期由服务端 `delete_after` 决定。APP 不得自行提前清理，也不得在期限到达前提交 event ACK。分组删除不删除共享原始 node_records；APP 只清理本地 mapping 明确拥有的远端记录。

## 4. ACK 请求契约（Worker 当前实现）

请求：
- Method/path：`POST /api/app/groups/ack?device_id=...`
- query：重复 `token=<entitlement token>`，包括已过期/已 purge entitlement 的设备绑定 token（仅用于原有目录 scope 的 ACK，不恢复节点读取权限）。
- JSON body：
```json
{
  "schema_version": 2,
  "applied_generations": [
    {
      "admin_user_id": "admin-id",
      "generation": 12,
      "snapshot_hash": "<64 lowercase hex SHA-256>"
    }
  ],
  "acks": [
    {
      "event_id": "tombstone-event-id",
      "generation": 13,
      "result_hash": "<64 lowercase hex SHA-256>"
    }
  ]
}
```
- `applied_generations` 与 `acks` 每次各自最多 100 条；APP 应分批。
- `applied_generations` 只能提交设备授权范围内的管理员，generation 不得超过服务端当前 generation，且不能倒退。
- `acks` 只能针对设备授权范围内真实存在的 tombstone event，event_id 与 generation 必须精确匹配。
- tombstone 的 `delete_after` 尚未到达时返回 409 `ACK_BEFORE_DELETE_DEADLINE`。
- 只有设备已提交至少该事件 generation 的 `applied_generations` 后，才允许 ACK tombstone。
- applied state 与 event ACK 写入同一 D1 batch；失败返回 409 `ACK_STATE_CHANGED`，不得把未确认事件标记成功。
- event ACK 使用 `INSERT OR IGNORE` 幂等记录。

## 5. 与 DEV-A2 记录的对照

| 项目 | DEV-A2 记录 | Worker49 当前实现 | 结论 |
|---|---|---|---|
| 聚合入口 | GET groups schema v2，携带设备全部有效 token | 相同路径/版本；重复 token query 参数 | 路径匹配；凭证传递方式需安全评估 |
| 多管理员 | 每管理员独立 catalog/generation | catalogs[] 按 admin 分开 | 匹配 |
| 多卡密 | 所有 entitlement 一起提交；CARD 来源集合 | 完整 token 集校验；card_ids/entitlement_ids 合并 | 匹配 |
| FREE | 既有 FREE grant 并入目录 | FREE grant 独立查询，开关关闭只隐藏 | 匹配 |
| 空目录 | 完整零组显示默认本地空分组 | 有 scope 时可返回空 catalogs/groups；完全无授权时返回 403 | APP 需区分“零组成功”和“无授权错误” |
| 不完整快照 | 不提交，保留 last-known-good | snapshot_complete=false / 503 / 403 | 匹配 |
| tombstone | 精确 scope、服务端期限、24h 清理 | event_id/admin/generation/resource/group/node/delete_after | 匹配，需逐字段解析 |
| applied generation | Room commit 后发送 | 要求 admin/generation/snapshot_hash | APP hash 算法必须与双方冻结一致 |
| event ACK | 清理完成后分批发送 | event_id/generation/result_hash，且 deadline 到达 | APP 需在清理实际完成后发送 |
| 旧订阅 | 不恢复 | /api/app/nodes 与 /api/app/free 返回 410 | 匹配 |

## 6. 安全与集成阻塞项

**B1｜Entitlement bearer token 放在 URL query（需在 APP 真实接入前解决或正式接受风险）**
- 当前 GET snapshot 与 POST ACK 都从 URL 的重复 `token` 参数读取 entitlement bearer token。
- 这不是卡密原文，但仍是可用于授权的 bearer credential。URL 可能被边缘访问日志、诊断日志或错误跟踪系统记录；即使使用 HTTPS，也不能消除 URL 日志暴露风险。
- Worker handler 当前没有从专用 Authorization/header 或 POST body 读取 token 集合的路径。
- 建议新协议支持将 token 集合放入请求头或 POST JSON body，并避免记录凭证；GET query 仅保留向后兼容窗口，待 APP 新版切换后再按批准流程停用。
- 本批未修改接口，避免 APP 源码 ZIP/DEV-A2 本体缺失时只改服务端造成新旧客户端断链。该项需在下一轮 A+B 集成实施前明确处理。

**B2｜snapshot_hash / result_hash 的规范尚需 APP 实际源码核验**
- Worker 只验证 64 位 SHA-256 hex 格式，并保存结果，不重新计算客户端快照内容。
- DEV-A2 报告说明有 snapshot hash 与 ACK-after-commit，但仓库尚无 DEV-A2 ZIP/PATCH 本体可复核具体 canonical serialization、字段排序、空值/Unicode/数字编码及 result hash 定义。
- 在 DEV-A2 文件归档可读之前，不能宣称 hash 互操作已验证。需在协议文档冻结 canonical JSON/hash 算法并添加 APP/Worker 同向固定向量测试。

**B3｜设备完全没有授权时的空态处理**
- Worker 返回 403 `ENTITLEMENT_EXPIRED`，不返回 `snapshot_complete=true` 的空 catalogs。
- APP 必须先展示本地默认空分组；403 只更新授权提示/状态，不能清空远端 last-known-good 或误认为目录被完整删除。
- 有 FREE grant 的 FREE-only 设备则应得到成功的管理员 catalog（即使组数组为空）。

## 7. 本轮结论与状态

- Worker49 当前实际主路由与 DEV-A2 所记聚合入口一致；Protocol64 的单 entitlement handler 是独立旧模块，不是本候选主路由。
- generation、snapshot completeness、tombstone、applied generation 与 ACK 字段基本对齐。
- 仍未核验 DEV-A2 真实源码中的 token transport、snapshot_hash/result_hash canonicalization 和空态错误分支。
- 本报告为静态源码与集成测试审计；没有完整 Android Gradle/Kotlin 构建、Room 真机、真实 D1、Worker runtime、Staging/生产或 APP↔Worker 真端到端验证。
- 未修改 DDL、Secrets/bindings、部署环境或 PR；未执行 D1 DDL/DML。
- 下一步：先解决 DEV-A2 ZIP/PATCH 本体可读性，再冻结 token 安全传输与 hash canonicalization，随后才进行 APP/Worker 双端固定向量测试。
