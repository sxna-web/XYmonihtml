# 2026-12-06｜节点仓库管理改名 与 数据隔离核查

- 分支 `ai/room-apply`；Pages `5b0be244`

## 节点页

- 「节点管理」→「节点仓库管理」（菜单、页面标题、面包屑）。
- 说明改为：仓库汇总每次转换与同步的节点；停更只影响后续转换与下发，已下载节点收不回。
- 页头加「节点分组」快捷按钮，直接跳到分组管理。

## 数据隔离核查（按当前代码）

| 接口 | 隔离方式 | 结论 |
|---|---|---|
| `/api/user/app-cards` 及 :id/disable/enable/delete/devices/unbind | `admin_user_id = ctx.effectiveId` | 隔离 |
| `/api/user/app-users` | `e.admin_user_id = ctx.effectiveId` | 隔离 |
| `/api/user/sources` | 非超管 `JOIN source_ownership so ON so.user_id = ?` | 隔离 |
| `/api/user/nodes` | `buildNodeListQuery(ctx)`，含归属过滤 | 隔离 |
| `/api/user/conv-groups*` | `convGroupOwned` / `admin_user_id` | 隔离 |
| `/api/user/conv-batches*` | `admin_user_id = ctx.effectiveId` | 隔离 |
| `/api/user/conv-shares*` | `admin_user_id = ctx.effectiveId` | 隔离 |
| `/api/user/storage`、`/api/user/stats/series` | 均按 `ctx.effectiveId` 聚合 | 隔离 |
| `/api/convert/links`、`/api/convert/groups` | `owner_key`（会话或 guest_key） | 隔离 |
| `/s/<token>` 公开分享 | 只按 token + 分组 shareable 校验，不含管理员身份 | 设计如此（分享是公开链接） |

- 超管（`role=super_admin`）在订阅源列表可看全部，属于设计内的超管能力；进入某管理员工作空间时按 `effectiveId` 隔离。
- 未发现明显的跨管理员查询；后续新增接口应继续用 `ctx.effectiveId` 而不是前端传入的管理员 ID。

## 待办

- 订阅源自动同步（默认每天 / 手动）。
- 页面切换重复加载的缓存优化。

## 自动同步（同日补充）

- Cron 每天 09:00（北京时间）自动同步订阅源，**每个源最多 24 小时拉一次**：用 `last_attempt_at` 过滤到期源。
- 默认开启；设置 `CRON_SYNC=0` 可关闭自动同步，手动「同步」按钮不受影响。
- 订阅源页说明更新：每天 09:00 自动同步一次，也可手动立即同步。
