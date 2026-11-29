# 第685批｜Worker49 V2快照响应字段、排序稳定性与哈希输入边界审计

- 日期：2026-11-29
- Worker候选分支：`feature/starjump-worker-dynamic-groups-ab`
- Worker HEAD：`f5bf5c02b71c4dc381e72531da4ec3bf09573b40`
- 性质：只读静态源码审计；未修改业务代码、测试或 DDL。

## 1. 核心结论

1. Worker V2 返回的是多管理员目录快照，不是可直接整体 hash 的规范化对象。
2. 响应含动态 `server_time`；目录、节点、墓碑的数组排序存在未完全定义的平局场景。
3. Worker 中的 `stableJson()` 只在通用事件/记录序列化路径中出现；没有证据证明它用于 APP catalog snapshot hash 或 tombstone result hash。
4. DEV-A2 ZIP/PATCH 仍未出现在 main 的 DEV-A2 目录树；APP canonicalization 继续不可核验。
5. 因此当前不能给出“APP/Worker 已一致”的 hash 算法，也不能直接对整个 HTTP response 做 SHA-256。

## 2. 本批读取证据

- Worker 候选 HEAD：`f5bf5c02b71c4dc381e72531da4ec3bf09573b40`。
- 候选 Worker.js blob：`8b91ea34c185c80d855fb9670ed21b3e44ef8d2e`。
- 候选 DDL：`tools/database_migrations/candidate_migrations/APP-GROUP-SYNC-002.sql`，blob `6fd62f714d28aa867a55d98aa3f44a57b13db23e`。
- main 的 DEV-A2 目录树仍只有 `app/versions/6.00.50/DEV-A2/README.md`（blob `ff986ab188b8a2ce9fc77e5bca6c90f2ffb48410`），无 ZIP/PATCH。
- 本批 Worker 源码读取范围：`stableJson`、`groupNodeList`、`appCatalogV2Response`、`appGroupsForDeviceV2`、`appGroupsAckForDevice`。

## 3. V2成功快照的外层字段

`appCatalogV2Response()` 返回：

- `schema_version: 2`
- `snapshot_complete`
- `server_time`
- `catalogs[]`
- `tombstones[]`
- 以及目录元数据：`entitled`、`admin_user_id`、`admin_user_ids`、`active_admin_user_ids`、`expired_admin_user_ids`、`free_admin_user_ids`、`entitlements[]`、`expired_entitlements[]`、`card_groups_ready`，必要时 `card_groups_error`。

### 3.1 catalogs

每个管理员目录包含：
- `admin_user_id`
- `generation`
- `groups[]`

每组包含：
- `id`、`admin_user_id`、`name`、`mode`、`locked`、`free`
- `card_ids[]`、`entitlement_ids[]`
- `nodes[]`、`nodes_complete`

节点来自 `groupNodeList()`，字段为 `source_name`、`id`、`name`、`protocol`、`server`、`port`、`uri`、`tier`。

### 3.2 tombstones

字段为：
- `event_id`、`admin_user_id`、`generation`
- `resource_type`、`group_id`、`node_id`
- `created_at`、`delete_after`

只返回当前设备管理员同步状态范围内未 ACK 且未被更高 generation 同资源 upsert supersede 的 tombstone。

## 4. 排序稳定性审计

| 集合 | 当前 Worker 排序 | 未闭合点 |
|---|---|---|
| 管理员目录 ID | 去重后字典序 | 相对明确 |
| public/assigned groups | admin、mode优先级、sort、created_at | 同 sort/created_at 的并列组无最终 group ID tie-break |
| CARD groups查询 | admin、sort、created_at、card_id | 同组多来源/同排序值仍可能存在并列 |
| FREE groups | sort、created_at | 并列时无 group ID tie-break |
| group nodes | `n.name ASC` | 同名节点无 node ID tie-break |
| `card_ids` / `entitlement_ids` | JS `.sort()` | 相对明确 |
| tombstones | admin、generation | 同管理员同代多个 event 无 event_id tie-break |

此外：
- `server_time` 每次请求动态变化，不应在没有明确业务理由时纳入目录内容摘要。
- `entitlements[].expires_at`、状态及授权元数据可能随生命周期变化；是否参与 snapshot hash 必须明确。
- `tombstones` 是待执行清理事件，不等同于当前目录资源列表；是否纳入 snapshot hash、是否另有 event result hash，必须分别定义。
- `card_groups_ready`、`card_groups_error`、`snapshot_complete` 是完整性/可用性元数据，是否参与 hash 应在协议中冻结。
- 不能仅靠“当前SQL看起来有 ORDER BY”就认定 canonical order 已成立。

## 5. stableJson() 的真实用途边界

Worker 的 `stableJson(value)` 实现：
- primitive：`JSON.stringify(value ?? null)`
- array：保持原数组顺序，递归序列化
- object：对 `Object.keys(value)` 字典序排序后递归序列化

它在当前 Worker 源码中用于通用事件/记录稳定序列化路径（例如相关记录 payload）；本次没有发现它被 `appCatalogV2Response` 或 `appGroupsAckForDevice` 调用，也没有发现 Worker 对 snapshot_hash/result_hash 计算 SHA-256。

因此：
- 不能把 Worker 内存在 stableJson() 当成 APP hash 算法证据；
- stableJson() 只解决对象键排序，不解决数组业务排序、字段白名单、动态字段排除、Unicode规范化、域分离和摘要对象定义；
- Worker ACK 目前只验证传入摘要为 64 位 hex，再写入数据库。

## 6. 双端固定向量的候选覆盖范围（不代表算法已冻结）

后续算法冻结前至少应建立以下成对输入：
1. 同一目录只改变 JSON object key 输入顺序，规范化摘要应保持不变。
2. 同一目录只改变 group/node 查询返回顺序，若业务语义相同，摘要应保持不变。
3. 同名节点不同 node ID，必须保持两个不同节点且排序稳定。
4. 同一管理员同 sort/created_at 的多个 group，最终排序必须稳定。
5. 同管理员多卡映射同一 CARD group，group 只出现一次，card_ids/entitlement_ids 排序稳定。
6. 跨管理员同名 group，不得合并。
7. `server_time` 改变但目录内容不变，目录内容摘要是否保持不变须由规范明确（建议排除）。
8. generation 改变但内容相同，是否改变 snapshot hash 须由规范明确（建议把 generation 纳入快照身份/提交上下文，不能隐式省略）。
9. tombstone 数组顺序变化、同代多个 tombstone、event_id变化。
10. Unicode NFC/NFD、emoji、空字符串、null、缺失字段、数字边界、URI大小写/转义。
11. 完整空目录、FREE-only、过期 entitlement 清理窗口、CARD mapping表不可用和 nodes_complete=false。
12. 相同 event 重放、APP重启后重放、同 event 不同 result hash。

每个向量应同时记录：输入业务对象、规范化字节（hex/base64）、算法版本、SHA-256输出；APP与Worker独立实现后逐字节比对。

## 7. 建议与决策边界

- 建议 hash 输入使用显式版本化的字段白名单 projection，而非整个 HTTP response。
- 建议 snapshot hash 与 event result hash 使用不同 domain/version 前缀。
- 建议 SQL数组排序为稳定复合键：group 至少追加 group_id；node 至少追加 node_id；tombstone 至少追加 event_id。此为后续候选修复建议，尚未修改 Worker SQL。
- `server_time`、HTTP envelope、传输顺序和非内容性提示字段不宜默认为目录内容摘要的一部分。
- generation 是否参与摘要、entitlement/card provenance 是否参与摘要、墓碑是否独立摘要，必须由 APP/Worker 双端协议共同确认。
- 在 DEV-A2 实际 Kotlin 实现可读前，不冻结 canonicalization，不实施异 hash 409，不改 ACK DTO/路由。

## 8. 测试与安全边界

- 本批完成 GitHub 候选 Worker 静态源码与 main DEV-A2 目录树核对。
- 未执行 Node integration、node --check、新 CI、APP Gradle/Room/真机、真实 D1/Worker runtime、Staging/生产。
- 未修改 Worker/APP业务代码、测试、DDL/DML、Secrets/bindings；未部署、未 merge。
- 未下载 DEV-A2 ZIP/PATCH bytes、未解压、未复算 SHA-256。
- **下一步：**优先取得可读 DEV-A2 Kotlin 源码；随后冻结 hash projection、数组排序与固定向量。若仍无法读取，继续保持源码证据阻塞，不从实施报告推断算法。
