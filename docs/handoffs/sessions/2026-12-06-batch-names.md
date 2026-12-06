# 2026-12-06｜转换批次：命名、改名、备注、生成时间

- 分支 `ai/room-apply`；Worker `9a84e8ee`；Pages 已部署

## 改动

- DDL：`conversion_batches.name TEXT`。
- 每次转换自动生成批次并命名：
  - 转换页可填「批次名称」（可选，`batch_name`）；
  - 未填时默认 `<文件名> · MM-DD HH:mm`（UTC 生成时间）；
  - 批次本身记录 `created_at` 生成时间。
- 接口：
  - `PUT /api/user/conv-batches/:id`：改名（`name`）与备注（`note`），校验归属；
  - `GET /api/user/conv-batches` 返回 `name`。
- 批次页：
  - 表头改为「批次名称 / 分组 / 节点 / 备注标签 / 生成时间 / 操作」；
  - 每行显示名称 + 批次 ID；「改名/备注」弹窗保存后刷新；
  - 删除逻辑不变。

## 验证

- `node --check` PASS；Worker/Pages 部署成功；
- 部署预览页确认包含「批次名称」输入、`data-cb-edit`、生成时间列；
- 未验证（需登录）：真实转换生成名称、改名保存。

## 说明

- 目前批次名称未参与搜索过滤；如需按名称筛选可后续加。
