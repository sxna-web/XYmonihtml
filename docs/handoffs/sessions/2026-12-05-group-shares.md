# 2026-12-05｜可分享分组与分享链接管理

- 分支 `ai/room-apply`；Worker + Pages 已部署；登录态功能未实测

## 1. DDL

```sql
CREATE TABLE conv_group_shares (
  id TEXT PRIMARY KEY, group_id TEXT NOT NULL, admin_user_id TEXT NOT NULL,
  token TEXT NOT NULL UNIQUE, note TEXT DEFAULT '', enabled INTEGER NOT NULL DEFAULT 1,
  hits INTEGER NOT NULL DEFAULT 0, created_at TEXT DEFAULT CURRENT_TIMESTAMP, last_used_at TEXT);
-- 两个索引：admin_user_id + created_at、group_id
```

## 2. Worker

- `GET/POST /api/user/conv-groups/:id/shares`：列出/创建分享；默认分组禁止分享；非 `shareable` 分组拒绝创建。
- `DELETE /api/user/conv-groups/:id/shares/:sid`：撤销（`enabled=0`），立即失效。
- 公开 `GET /s/<token>`：按分组当前节点动态生成订阅（UA 自适应 clash / v2ray base64 / sing-box / 节点列表），命中计数与最近使用时间；分组被设为不可分享或撤销后返回 403/410。
- 分享是**动态视图**：分组里增删节点，已分享的链接下次拉取即更新。

## 3. 后台

- 分组列表每行（非默认）新增「分享」按钮：弹窗列出已有链接（URL、访问次数、最近使用、复制、撤销），可新建并自动复制。
- 仍受分组「允许分享」开关控制；默认分组不显示分享入口。

## 4. 验证

- Worker `node --check` PASS；两次部署成功；Pages 部署成功。
- 线上 `GET /s/notexist123` 返回 410「分享链接已失效」（路由存在、校验正常）。
- 未验证：真实分组创建分享、拉取订阅内容、撤销后失效、访问计数。

## 5. 未完成

- 非 VIP 条数限制（500 节点 / 2 订阅源 / 300 链接）；
- 登录态联调（分组、批次、回收站、分享、配额）。
