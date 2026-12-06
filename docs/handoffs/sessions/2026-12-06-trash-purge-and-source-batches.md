# 2026-12-06｜链接彻底删除 + 订阅源批次联动

- 分支 `ai/room-apply`；Worker `2c8b4e24`；Pages `d58a2ad7`

## 回收站

- 转换链接支持「彻底删除」：`DELETE /api/convert/links/:id/purge`（仅本人、必须先删除到回收站），并清理孤立 payload。
- 回收站页面现在两类条目都有 恢复 / 彻底删除。

## 订阅源 ↔ 批次

- DDL：`conversion_batches.source_ids`，转换时记录来源订阅 ID。
- 订阅源列表新增「批次」操作：弹窗显示该源产生的批次（名称、ID、节点数、时间）。
- 批次页原有的「来源订阅」列继续按 URL 展示。

## 验证

- Worker/Pages 部署成功；页面确认 `sjSourceBatches` 与 `data-tl-purge` 存在、无脚本报错。
- 未验证（需登录）：链接彻底删除、按源查批次。
