# 2026-12-05｜概览节点/卡密趋势接真实数据

- 分支 `ai/room-apply`；Worker + Pages 已部署

## 改动

- `GET /api/user/stats/series` 扩展返回：`nodes`（该管理员订阅源每日新增节点）、`cards`（每日生成卡密）、`activations`（每日激活的授权），以及各自总计；仍按 `days` 补零。
- 概览页新增「节点与卡密（近 7 天）」卡片：两个小柱状图（新增节点 / 生成·激活卡密），副标题显示总计；由 `sjApiLoadConvSeries` 与转换图表一起填充。
- 未登录或读取失败时保持原样，不影响页面。

## 验证

- Worker `node --check` PASS；Worker 与 Pages 均部署成功。
- 线上页面包含 `data-ops-nodes` 与新 loader（Chromium 校验 true）。
- 未验证：登录后图表数值（需要真实管理员会话）。

## 统计口径

- 节点：`node_records.created_at`，按 `source_ownership.user_id` 归属；
- 卡密：`app_cards.admin_user_id`；
- 激活：`app_entitlements.admin_user_id` + `created_at`。
