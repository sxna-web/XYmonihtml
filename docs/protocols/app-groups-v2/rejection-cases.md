# P2 Canonicalization / Transport 拒绝样例（语义验收）

这些样例是负向测试要求，不是 hash fixture；拒绝输入不得生成 canonical bytes、H1/H2/H3 hash、Room 快照或 ACK。

## Canonicalization / Parser

1. `generation=1.5`、`generation="1"`、超出 JavaScript safe integer：拒绝。
2. `port=0`、`port=65536`、`port=443.0`、`port="443"`：拒绝。
3. group/node ID 不符合 `[A-Za-z0-9_-]{1,80}`：拒绝。
4. 同一管理员重复 group ID、同一 group 重复 node ID、重复 event ID：拒绝。
5. group.admin_user_id 与 catalog.admin_user_id 不一致：拒绝。
6. node tombstone 缺 node_id、group tombstone 携带非 null node_id：拒绝。
7. 可选字段若为 number/object/array：拒绝；仅 string/null/缺失允许。
8. 未配对 UTF-16 surrogate：拒绝；不得让 TextEncoder 静默替换为 U+FFFD。
9. snapshot_complete=false、card_groups_error=true 或任一 nodes_complete=false：不生成 H1，不修改 last-known-good，不推进 H2。
10. tombstone delete_after 尚未到达：不清理、不生成 H3、不 ACK。
11. cleanup 事务失败或结果不确定：不创建 outbox hash，不 ACK。

## Token transport

1. 新 body 路由缺 transport_version、transport_version 非 1、Content-Type 非 application/json：拒绝。
2. 新 body 路由同时携带 query token/device_id 与 body credentials：400 `CREDENTIAL_TRANSPORT_CONFLICT`，不得任选一方继续。
3. 新 body 路由缺 device_id、tokens 不是数组、tokens 为空、超过 100、含空项/重复项/前后空白/超过 200 字符：拒绝。
4. 新 body 路由发现 query token：不得 fallback 读取 query。
5. Groups V2 缺少任何一项设备 entitlement token：403，不得返回部分目录或成功空目录。
6. Links 只有部分 token：继续遵循既有 partial-token 授权，只返回匹配管理员的 links；不得读取其他管理员。
7. ACK 使用过期 entitlement token 时只允许按既有 tombstone ACK scope 校验；不得因此恢复 CARD groups/links 读取权限。
8. FREE-only ACK scope 由服务端 FREE grant 推导；不得强制要求 CARD token。
9. 请求 body 超限：413；不得记录 body/token。
10. 旧 query 兼容入口不得接受 body token fallback；新 body 路由不得接受 query fallback。


## H3 精确映射缺失与旧 already_absent 候选退役（第752批）

1. 首次处理 tombstone 时，若精确 remote mapping 缺失，不得仅凭“映射不存在”推断资源已被远端清理；标记 `blocked_by_mapping_conflict`，保留本地对象与所有映射，不生成H3 result_hash、不ACK。
2. 不得通过名称、URI、服务器地址、相似配置或组内位置寻找替代映射。
3. 若同一 event 已存在terminal outcome/outbox，必须原样重放已持久化的canonical bytes/hash；不得重新计算 `already_absent`。
4. 原 H3-02 与 H3-05 的 `already_absent` hash fixture 已退役，不再进入H3哈希向量；这类情形只作为阻塞/拒绝行为测试。
5. 同一 event identity 若已持久化终态凭证，而重试请求试图提交不同 outcome/hash，服务端必须报告冲突，不得静默按成功处理。
