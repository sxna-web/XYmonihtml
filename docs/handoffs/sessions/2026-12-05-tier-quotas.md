# 2026-12-05｜分级额度：VIP / 注册 / 访客

- 分支 `ai/room-apply`；Worker + Pages 已部署；登录态额度未实测

## 1. 规则（用户确认）

| 等级 | 额度 | 节点上限 | 超额处理 |
|---|---|---|---|
| 访客 | 500 KB | — | 删除最旧的访客转换链接 |
| 注册用户（非 VIP） | 1 MB | 500 | 先删最旧节点数据，再删最旧转换链接 |
| VIP 管理员 | 30 MB 提醒 / 35 MB 清理 | 不限 | 删最久未使用的转换数据（保留 5 MB 余量） |

订阅条数不再限制，全部由额度约束；额度达到 80% 提醒，建议升级。

## 2. 实现

- `adminQuotaTier(db, adminId)`：按 VIP 状态返回 `{tier, warn, clean, maxNodes}`。
- `refreshAdminStorage` 现在把**节点 URI 字节数**也算进占用（此前只算转换 payload）。
- `enforceAdminQuota(db, adminId)`：非 VIP 超过 500 节点先删最旧节点，再按额度清理链接；写 `warned_at/cleaned_at`。
- 访客：`guestStorageBytes(ownerKey)` + `pruneGuestStorage` 在生成前裁剪；额度 500 KB。
- 转换创建前调用对应逻辑；响应 `storage` 带 `tier/limit_bytes`。
- Cron 每日对所有有数据的管理员执行 `enforceAdminQuota`。
- `/api/user/storage` 返回 `tier/max_nodes/node_count`，后台存储条按等级显示（注册用户显示 1 MB / 500 节点 + 升级链接）。

## 3. 验证

- Worker `node --check` PASS；两次部署成功；Pages 部署成功。
- 线上游客转换 201 正常、页面无报错（额度逻辑未阻断正常小数据）。
- 未验证：登录用户超额删节点、1 MB 清理、VIP 30/35 MB 触发（需真实账号与数据）。

## 4. 已知限制

- 单次订阅同步仍可能一次性写入超过 500 个节点，配额在下一次转换或每日 Cron 时才裁剪；如需同步时就限制，要在 `commitTask` 里加裁剪。
- 访客额度按 owner_key 统计，不含节点（访客没有节点）。
