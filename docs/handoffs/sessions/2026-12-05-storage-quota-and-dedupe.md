# 2026-12-05｜存储配额、回收站与内容寻址（第一批上线）

- 分支 `ai/room-apply`；Worker 已部署；**后台 UI 还没改，本轮只做后端与 DDL**

## 1. DDL（用户已授权）

先备份：`wrangler d1 export starjump-staging --remote --output=/tmp/starjump-staging-backup-20261205.sql`（567 KB）。
新建：`convert_payloads`、`trash_items`、`admin_storage_usage`、`source_snapshots`、`admin_node_groups`、`admin_node_group_items`、`conversion_batches`。
`convert_links` 新增：`payload_hash`、`size_bytes`、`deleted_at`、`group_id`、`note`。
执行成功（61 张表，库 1.36 MB）。

## 2. Worker 改动

- **内容寻址**：生成时用 `sha256(targets + filename + userinfo + formats)` 作为 key，payload 存 `convert_payloads` 只存一份；相同内容再次转换（登录用户，且未 `force_new`）直接复用原链接并返回 `reused:true`。
- **配额**：`STORAGE_WARN_BYTES=30MB`、`STORAGE_CLEAN_BYTES=35MB`、`STORAGE_CLEAN_TARGET_BYTES=5MB`；创建前超过 35 MB 自动按「最久未访问」硬删到释放 5 MB，并清孤立 payload；30 MB 起响应带 `storage.warn`。
- **存储统计**：`refreshAdminStorage()` 汇总该管理员去重后的 payload 大小 + 老链接 payload；写 `admin_storage_usage`。
- **回收站**：`POST /api/convert/links/:id/delete` 软删（`deleted_at`）、`/restore` 恢复；列表 `GET /api/convert/links` 默认排除已删，`?trash=1` 看回收站。
- **7 天强删**：Cron 里删除 `deleted_at <= now-7d` 的链接并清孤立 payload。
- **接口**：`GET /api/user/storage` 返回 `used_bytes/warn/limit/warned_at/cleaned_at`。
- 修复：`/c/<id>` 真正读取 `convert_payloads`（此前补丁打在重复的旧处理器上，导致新链接 500；已在主处理器修好并验证）。

## 3. 验证

- `node --check` PASS；Worker 多次部署成功。
- 线上：`/c/648997940bd2`（带与不带 `?t=`）均 200 返回内容；`/api/user/storage` 未登录 401。
- D1：1 条 hashed 链接、1 条 payload（证明共享），老链接仍为 legacy payload。
- 未验证（需要登录会话）：登录用户重复转换的 `reused` 行为、30/35 MB 触发与自动清理、删除/恢复接口。

## 4. 还没做

- 后台 UI：配额进度条、「可能不再使用」标记、回收站页面、删除确认。
- 分组/批次（表已建好）：默认分组、复制节点到分组、转换目标分组、备注标签、分享。
- 非 VIP 的条数限制。

## 5. 回滚

备份文件 `/tmp/starjump-staging-backup-20261205.sql`；新增表可 DROP，新增列保留不影响旧代码（旧版 Worker 不读它们）。
