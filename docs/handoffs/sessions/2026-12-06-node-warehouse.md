# 2026-12-06｜节点仓库与按批次添加

- 分支 `ai/room-apply`；Worker `af154b4e`；Pages 已部署

## 改名与语义

- 默认分组（`is_default=1`）改名为「我的节点仓库」：
  - D1 已执行 `UPDATE admin_node_groups SET name='我的节点仓库' WHERE is_default=1`；
  - 新建管理员时也使用该名字；
  - 后台文案统一为「节点仓库」：分组页标题/KPI、转换页下拉「节点仓库（全部节点，自动保存）」、节点储存弹窗 `节点仓库 ✅`。
- 每次转换仍自动把节点写入仓库（`转换导入` 源），也可在转换时另选/勾选其它分组。

## 按批次添加节点

- 新表 `conversion_batch_nodes(batch_id, node_id)`；转换归档时把每个节点记到对应批次。
- 新接口 `GET /api/user/conv-batches/:id/nodes`：返回该批次节点（id/name/协议/uri）。
- 分组页「查看节点」弹窗（自建分组）新增「按批次添加」：
  - 列出有节点的批次（备注、节点数、日期、标签），可多选；
  - 逐个批次拉取节点并写入目标分组；
  - 完成后刷新分组列表。

## 分组重名

- 创建分组时已有服务端校验：同管理员同名返回 409 `GROUP_NAME_EXISTS`，前端 toast 提示；本次未改动。

## 验证

- `node --check` PASS；Worker/Pages 部署成功；
- 部署预览页确认包含「节点仓库」与 `data-cg-batchadd`；
- 未验证（需登录）：按批次添加、转换自动归档到仓库的批次关联。
