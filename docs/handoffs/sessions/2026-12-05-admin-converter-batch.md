# 2026-12-05｜后台转换批次：单链接自适应、VIP 正则、只解析、结果节点、线上版本配置

- 分支 `ai/room-apply`，提交见 git log（本批未部署）
- 状态：**代码完成，等 Cloudflare 登录后部署 Worker + Pages**

## 1. 用户要求

1. 后台「更新 APP 配置 → 下载地址」改成 `xingyue-latest.apk` 直链，APP 分享/更新都指向最新包；
2. 「只解析节点」不可用；
3. 生成订阅前可选「全局去掉匹配节点（正则）」，可多条，VIP 管理员专属；
4. 多选转换类型（V2Ray + 小火箭等）只生成**一个**订阅链接，所有客户端通用；非 VIP 只能单选，并在类型处提示「注册 VIP 管理员开启多选转换类型」；
5. 结果页显示本次全部节点（多行可复制）；
6. 转换成功后默认分组可点进去查看；
7. 帮助中心「超管理员」字眼改掉。

## 2. 已改代码

### Worker（`backend/worker/live/starjump-api-staging-2026-12-03-purchase.js`）
- `/c/<id>`：无 `?t=` 时按 User-Agent 选格式（Clash/Mihomo、sing-box、Surge、Surfboard、Loon、QX、V2Ray/小火箭），显式 `?t=` 仍优先；**一个链接所有客户端可用**。
- `POST /api/convert` 新增 `exclude_regex`（换行或 `|` 分隔，VIP 才生效，非 VIP 忽略）；非法正则返回 `INVALID_REGEX`；过滤后为空返回 `REGEX_EMPTY_RESULT`。
- `POST /api/convert` 新增 `parse_only: true`：只解析节点、不建链接不写库。
- 生成响应新增 `links.auto`（通用链接）、`nodes[]`（name/uri，最多 500）、`stats.regex_removed`。

### 后台（`admin/index.html`）
- 结果页：通用链接置顶 + 折叠的分格式链接；本次节点数据多行框 + 「复制所有节点」；分组名可点进「节点分组管理」。
- 转换类型：非 VIP 勾一个后自动取消其它；类型处提示「注册 VIP 管理员开启多选转换类型」。
- 「全局去掉匹配节点（正则）」：VIP 可用，支持多行/`|`，非 VIP 禁用并提示。
- 「只解析节点」：托管模式下真的调用 Worker `parse_only` 并展示可复制节点，不再跑本地占位解析。
- 「更新 APP 配置」页新增超管专用「线上版本」面板：GET/POST/DELETE `/api/super/releases`，可直接把下载地址发布成线上版本（APP 更新与分享都读这里）。
- 帮助中心「超管理员」改为「超管」。

## 3. 校验

- Worker `node --check` PASS。
- 后台内联脚本 `vm.Script` 解析 PASS（单 script 全量）。
- 未部署；已在本地 http + 接口拦截下用 Playwright 验证：VIP 多选（9 个框）、非 VIP 单选且提示、正则框 VIP 可用/非 VIP 禁用、结果页「通用订阅链接 + 节点多行框 + 复制所有节点 + 分组入口」、只解析节点返回 2 条节点、无 console/pageerror。
- 期间修复一处 `nodeText` 变量遮蔽导致的「Cannot access before initialization」（提交 `fix(admin)`）。

## 4. 部署待办（登录后）

1. 建 `wrangler.toml`（name=starjump-api-staging、main=该 JS、D1 binding DB）；
2. `wrangler deploy`；
3. `wrangler pages deploy admin --project-name <项目>`；
4. 线上验证：`/api/app/version` 返回新 release；`/c/<id>` 不同 UA 返回不同格式；`parse_only`；正则（VIP 账号）。
5. 在后台「线上版本」发布：`https://raw.githubusercontent.com/sxna-web/XYmonihtml/artifacts/starjump-693/xingyue-latest.apk`，version_name=6.00.97，version_code=700。
