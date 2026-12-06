# 2026-12-06｜账号升级中心与超管购买链接（已上线）

- 分支 `ai/room-apply`；Worker 版本 `0e56b834`；Pages 已部署

## 改动

- Worker：新增 `purchase_links`（存 `app_settings`，JSON 数组，最多 10 条）。
  - `GET /api/purchase-links`（公开）：返回启用的链接；
  - `GET/PUT /api/super/purchase-links`：超管读取/保存，写审计。
- 后台：
  - 「我的」页「VIP 服务」卡替换为「账号升级中心」：按钮「升级 VIP 会员」→ 弹窗列出购买链接（新窗口打开）+ 「激活 VIP」；
  - 总后台新增「购买链接（第三方发卡平台）」卡：名称/链接/启用，增删行并保存；
  - 未配置时弹窗提示联系管理员，不阻塞激活。
- 压缩 VIP 到期横幅并只保留「详情 / 续期」；非超管不再显示超管卡片（上一批）。

## 验证

- `GET /api/purchase-links` 返回 200 `{ok:true,data:[]}`；
- 后台页面包含 `openUpgradeCenter`、`sjApiLoadPurchaseLinks`；
- 登录态保存链接、用户端弹窗未实测（需要账号与配置数据）。

## 使用

1. 超管登录 → 总后台 → 购买链接 → 添加发卡平台地址 → 保存。
2. 普通用户登录 → 我的 → 账号升级中心 → 升级 VIP 会员 → 选平台购买 → 回来点激活 VIP。
