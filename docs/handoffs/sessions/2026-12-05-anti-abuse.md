# 2026-12-05｜防换浏览器绕过：注册与访客额度按 IP

- 分支 `ai/room-apply`；Worker 已部署

## 1. 问题

访客额度原本按浏览器里的 `guest_key` 统计，清缓存/换浏览器就能拿到新的 500 KB；注册也没有任何频率限制，可以反复开小号领体验 VIP。

## 2. 改动

### 注册按 IP 限流
- 新表 `register_ip_log(ip_hash, user_id, created_at)` + 索引。
- `/api/auth/register`：同一 IP 24 小时内最多 `REGISTER_IP_DAILY_LIMIT`（默认 3）次，超出返回 429 `REGISTER_IP_LIMITED`；注册成功写一条记录（与用户写入同一批次）。
- IP 只存 `sha256(ip|SESSION_PEPPER)`，不存明文。

### 访客额度按 IP
- 新增 `guestStorageBytesByIp(ipHash)` / `pruneGuestStorageByIp`：统计**同 IP 下所有访客链接**（不分浏览器），超过 500 KB 先删最旧 20 条再继续。
- 转换创建时访客配额改用 IP 维度；`guest_key` 仍用于链接归属。
- 单 IP 每小时转换次数限制沿用原 `CONVERT_RATE_LIMIT`。

## 3. 验证

- Worker `node --check` PASS；部署成功。
- 线上游客转换仍 201、页面正常。
- 未测试：注册第 4 次被拒（会真实建号，未执行）；换浏览器后访客额度仍受限（需两个浏览器环境）。

## 4. 局限与建议

- 换 IP（流量/代理）仍可绕过；彻底方案需要邮箱验证 + 设备指纹/验证码，或注册需邀请码。
- 注册目前仍是用户名+密码，建议后续加邮箱验证（`app_user_emails` 已有表）再发体验 VIP。
- 体验 VIP 的发放也应叠加 IP/设备维度，避免同一人用多账号领多次。
