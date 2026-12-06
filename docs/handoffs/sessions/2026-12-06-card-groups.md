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

## 第二批（APP 下发，已上线）

- `groupNodeList()` 在原有 `app_group_sources` 节点之外，合并 `app_group_node_items` 的 URI：
  - 用 `parseNodeFull` 解析出协议/服务器/端口；
  - 节点 id 用 `gi-<sha256(uri) 前16位>`，`source_name` 标为「星跃分组」；
  - 按 URI 去重，上限 2000。
- 因此卡密 → `app_card_group_mappings` → `app_groups` → 分组的节点会随目录下发，APP 显示该卡密关联的分组。
- 「按卡密查分组」结果新增批次号与星跃分组名称。

## 未验证 / 注意

- 需要真机验证：生成一张绑定分组的卡密 → APP 激活 → 分组与节点是否出现。
- 旧卡密（6 张）没有 `app_card_group_mappings`，不会显示新分组；需要重新生成或补绑。
- APP 端分组命名（星跃1..n）沿用原有逻辑，待真机确认顺序。
- `app_groups` 以分组名去重（同名星跃分组会复用），改名不会自动同步。

## 第三批：分组作为节点池（实时生效）

- 用户确认：分组是节点池，补选后的分组可被后续卡密反复选中，选择不消耗。
- DDL：`app_groups.conv_group_id`，把 APP 分组映射回星跃分组。
- `groupNodeList()` 优先实时读取 `admin_node_group_items`（通过 `conv_group_id`），不再依赖生成时的快照：
  - 之后往分组里加/删节点，所有已绑定该分组的卡密在下次拉目录时同步变化；
  - 无映射的旧分组仍回退 `app_group_node_items`。
- 回填了一次性 SQL：按管理员+同名把已有 `app_groups` 指向 `admin_node_groups`。
- 注意：分组改名不会自动同步 APP 分组名（按名匹配创建）；重名会复用同一个 APP 分组。
