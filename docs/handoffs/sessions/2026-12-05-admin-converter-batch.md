# 2026-12-05｜后台转换批次：单链接自适应、VIP 正则、只解析、结果节点、线上版本配置

- 分支 `ai/room-apply`，提交见 git log（本批未部署）
- 状态：**已部署 Worker + Pages（2026-12-05 06:20 前后）**，线上验证通过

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

## 4. 部署与线上验证（已完成）

- 通过 Cloudflare OAuth 登录（wrangler 3.114），新建 `wrangler.toml`：`name=starjump-api-staging`、`main=backend/worker/live/...purchase.js`、`compatibility_date=2026-11-22`、`DB=starjump-staging`、原 6 个明文变量；密钥 `ADMIN_TOKEN/RESEND_API_KEY/SESSION_PEPPER` 部署后仍在（已核对 bindings 10 项）。
- `wrangler deploy` 成功，Current Version `30e25bda-…`。
- `wrangler pages deploy /tmp/pages-deploy --project-name starjump-admin --branch main` 成功（只传 index.html，51MB 的 dl/ 旧 APK 未上传）。
- 线上验证：
  - `POST /api/convert {parse_only:true}` → 200，返回 nodes；
  - 生成 `targets=[clash,v2ray]` → `links` 含 `auto`；`/c/<id>` Clash UA 返回 YAML、Shadowrocket UA 返回 Base64；
  - 游客请求 3 种格式 → 服务端只保留 1 种（`clash` + `auto`）；
  - `admin.xingchi.work` 已含「通用订阅链接」「线上版本（APP 实际读取）」「注册 VIP 管理员开启多选转换类型」等新代码；
  - Playwright 线上游客转换：结果卡片/通用链接/节点框/复制全部均出现，无 console 错误。
- 线上版本：D1 `releases` 原为空；已插入 `rel_6_00_97`（version_code=625、version_name=6.00.97、url=`https://raw.githubusercontent.com/sxna-web/XYmonihtml/artifacts/starjump-693/xingyue-latest.apk`、force=0、active=1）。`/api/app/version` 现返回该 URL（current=625 时 update=false，620 时 update=true）。
- 待验证：VIP 账号的正则过滤与多选（需要真实 VIP 会话）。
