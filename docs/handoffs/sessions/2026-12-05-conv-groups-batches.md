# 2026-12-05｜转换分组与批次（后端 + 后台界面）

- 分支 `ai/room-apply`；Worker 与 Pages 已部署；登录态功能未实测

## 1. 后端

- 复用已建表 `admin_node_groups` / `admin_node_group_items` / `conversion_batches`；`admin_node_group_items` 追加 `uri`、`name`（转换导入的节点没有 node_records 行，用 URI 指纹作 node_id）。
- 新接口（需登录）：
  - `GET /api/user/conv-groups`：默认分组 + 自建分组，带真实节点数（默认=全部启用节点）；
  - `POST /api/user/conv-groups`：名称 1–30、最多 30 个、同名 409；
  - `PUT/DELETE /api/user/conv-groups/:id`：默认分组禁删禁改；
  - `GET/POST /api/user/conv-groups/:id/nodes`：默认分组返回全部节点（只读）；自建分组返回/写入条目；
  - `DELETE /api/user/conv-groups/:id/nodes/:key`；
  - `GET /api/user/conv-batches`、`DELETE /api/user/conv-batches/:id`。
- `POST /api/convert` 新增 `group_id`、`note`、`tags`：转换后把节点归档到目标分组（默认分组不写条目）、写入 `conversion_batches`，链接记录 `group_id`/`note`，响应返回 `batch_id`、`conv_group_id`。

## 2. 后台界面

- **节点分组管理**（`v1-groups`，托管模式）：真实分组列表、KPI（分组/全部节点/自建/空分组）、新建、编辑（名称/备注/标签/可分享）、删除（二次确认）；
  - 「查看节点」弹窗：默认分组列出全部节点，可搜索、勾选后「复制选中节点」到自建分组；自建分组可逐个移除。
  - 访客仍是原只读页，不调用登录接口。
- **转换页**：新增「转换到节点分组」下拉（默认分组=全量视图 + 自建分组带节点数）、「批次备注 / 标签」输入；生成时提交 `group_id/note/tags`。
- **存储条**：转换页顶部显示「已用 X MB / 35 MB」，进度条按 80%/100% 变色，超过 30 MB 提示会自动清理。
- 访客不再请求 `/api/user/storage`、`/api/user/conv-groups`，避免 401。

## 3. 验证

- Worker `node --check` PASS；Pages 部署成功。
- 线上游客 Playwright：转换正常、分组下拉与存储条存在、分组页显示访客只读页、修复后无 401 console 报错。
- 未验证（无登录会话）：建组/复制节点/转换归档/批次列表/配额触发。

## 4. 批次页与回收站（同日补充）

- 批次页新增「批次记录」表：批次 ID、分组名、节点数、备注/标签、时间、删除；数据来自 `GET /api/user/conv-batches`。
- 页头新增「回收站」：`GET /api/convert/links?trash=1` 列出已删链接，可「恢复」（`POST /api/convert/links/:id/restore`），7 天后由 Cron 强删。
- 访客访问批次页改为提示注册，不再请求登录接口、无 401。
- Pages 已重新部署；线上游客验证无 console 报错。

## 5. 未完成

- 分享（分组分享链接）未做；
- 非 VIP 条数限制未做；
- 登录态下的批次/回收站/分组功能仍需真实账号验证。
