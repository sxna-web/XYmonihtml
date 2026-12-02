# 购卡入口：Worker 接口与候选 DDL（2026-12-03）

> 状态：候选设计 + 候选 SQL。**未部署、未在真实 D1 执行、未改线上 Worker。**
> 目标：App 按卡密身份自动显示对应 VIP 管理员的购卡入口；未激活显示超管配置的公共链接；超管可查看和管理所有管理员的入口。

## 1. 数据（候选 DDL，隔离环境验证用）

```sql
CREATE TABLE IF NOT EXISTS app_purchase_entries (
  admin_user_id TEXT PRIMARY KEY,
  url           TEXT NOT NULL,
  enabled       INTEGER NOT NULL DEFAULT 1,
  updated_at    TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_by    TEXT
);

-- 公共链接（超管可改），键值表按现有 settings 表结构落地
-- key = 'public_purchase_url'，默认 https://www.baidu.com/
```

约束：`url` 必须以 `http://` 或 `https://` 开头、长度 ≤ 500；只允许一个入口/管理员。

## 2. App 接口（公开只读，限流）

`POST /api/app/purchase`

请求体（沿用 transport_version=1，凭证不进 URL）：

```json
{ "transport_version": 1, "device_id": "…", "tokens": ["…"] }
```

逻辑：

1. `device_id` 校验（`^[A-Za-z0-9_-]{8,80}$`）。
2. 取任一有效且未过期 entitlement → `admin_user_id`；令牌校验沿用 `verifyEntToken`。
3. 查询 `app_purchase_entries(admin_user_id)`：
   - 命中且 `enabled=1`，且该管理员会员状态未超过「到期 + 3 天宽限」→ `{ok:true,data:{url,source:"admin"}}`；
   - 否则/未命中 → `{ok:true,data:{url:<public_purchase_url>,source:"public"}}`。
4. 无有效令牌/未激活 → 直接返回公共链接（不报错，App 不需要分支）。
5. 响应不含管理员 ID、卡密或其他管理员信息。

## 3. 超管接口（需本人 super_admin 会话，禁止 legacy/acting-as）

- `GET /api/super/purchase-entries?limit&offset`：全部管理员入口（含未配置者，标记 `configured=false`）。
- `PUT /api/super/purchase-entries/:admin_user_id`：`{url, enabled}`，写审计（旧值/新值）。
- `PUT /api/super/purchase-settings`：`{public_purchase_url}`，写审计。
- VIP 管理员接口：`PUT /api/user/purchase-entry`，只能写自己的 `admin_user_id`，受超管总开关/条数限制约束。

## 4. App 侧（已完成，6.00.93）

- `StarJumpApi.purchaseUrl()`：POST 上述请求体，取 `data.url`。
- `StarJumpPurchase`：启动时刷新并缓存 `purchase_url`；失败保留缓存或公共百度链接。
- 未激活时显示公共链接；激活后自动换成所属管理员的链接，用户无需输入编号。

## 5. 部署前必须

1. 真实 D1 迁移另行审批；候选 DDL 不得直接执行到 staging/生产。
2. 先在隔离 SQLite/Miniflare 跑接口测试（命中/未命中/停用/过期宽限/无令牌/超管越权）。
3. 部署后核对 `/api/app/purchase` 对未激活设备返回公共链接、对已激活设备返回管理员链接。
4. 后台（星跃管理平台）管理员编辑页保存时调用 `PUT /api/user/purchase-entry`；超管页调用超管接口。
