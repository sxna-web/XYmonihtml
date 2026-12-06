# 2026-12-06｜卡密 ↔ 星跃分组（第一批：绑定与展示）

- 分支 `ai/room-apply`；Worker `67152247`；Pages 已部署

## 已完成

- DDL：`app_cards.batch_id`、`app_group_node_items(group_id, uri, name)`、索引 `index_app_cards_batch`。
- 生成卡密 `POST /api/user/app-cards` 支持 `group_ids[]`：
  - 校验分组属于当前管理员且非默认分组；
  - 为每个星跃分组惰性创建对应 `app_groups`（mode=`card`）并同步 `admin_node_group_items` 的 URI 到 `app_group_node_items`；
  - 写 `app_card_group_mappings`，卡密写入统一 `batch_id`；
  - 响应返回 `batch_id`、`groups`。
- 列表 `GET /api/user/app-cards` 返回 `batch_id` 与 `groups[]`；按卡密查询返回 `star_groups`。
- 后台：
  - 批量生成弹窗改为自定义：数量、天数、**星跃分组多选**；
  - 卡密表新增「分组」列；
  - 卡密详情显示批次号与所属分组。

## 验证

- `node --check` PASS；Worker/Pages 部署成功；
- D1 确认 `batch_id` 列与 `app_group_node_items` 表存在；
- 线上页面包含分组选择与批次字段。
- 未验证：真实生成带分组卡密（需登录）、APP 端按分组显示。

## 未完成（第二批）

- **APP 下发**：`appCatalogV2Response` 目前仍按 `app_group_sources`（订阅源级）取节点，新 `app_group_node_items` 尚未并入；需要在目录构建里 UNION 这部分 URI 并解析为节点。
- 卡密详情「按卡密查分组」仍走旧 app_groups 结构，需展示星跃分组。
- 同一卡密绑定多分组时 APP 端命名（星跃1..n）规则待联调。
