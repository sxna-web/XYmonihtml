# 星跃 APP 动态分组 A+B 与旧订阅入口只读审计｜第660批

日期：2026-11-29  
仓库：`sxna-web/XYmonihtml`  
审计分支：`feature/starjump-worker-dynamic-groups-ab`  
审计时分支 HEAD：`9967537e94bb1e51e041a66969315222d9312a56`  
Worker 文件：`backend/worker/V2.5-DEV-B1-CORE-AUTH-49/Worker.js`  
Worker blob SHA：`1cb23e7944504cc0c82eb6684150f658a54557c4`  
性质：只读源码审计；没有修改 Worker、APP、SQL 或真实环境。

## 1. 用户最终规则（本审计必须遵守）

- 原五个固定槽位及五组旧订阅链接彻底废弃；不提供订阅、刷新、跳转或兼容读取。
- 新星跃使用一套统一 APP、统一协议、统一服务端入口，支持所有 VIP 管理员。
- 统一公用不等于共享数据；管理员、用户、卡密、授权、分组及节点数据必须严格按管理员身份隔离。
- 旧历史数据不覆盖、不自动转换、不自动认领为新动态组；废弃旧链接不等于清空无关审计历史。

## 2. 本次核对结果

### 2.1 新动态目录入口已存在于候选 Worker

候选 Worker 注册：
- `GET /api/app/groups`
- `POST /api/app/groups/ack`

`appGroupsForDevice()` 的静态实现具备以下关键逻辑：
1. 接收重复 `token=` 参数，去重后最多 100 个。
2. 按 device_id 查询该设备有效 entitlement，并 JOIN 卡密校验同一 admin_user_id、used 状态、未手动停用、未过期。
3. 每个 token 仅验证匹配自己的 entitlement ID + device ID；不能因某个 token 合法而授权同设备其他管理员/卡密。
4. 只从已验证 entitlement 提取 admin_user_ids，再按这些管理员 scope 查询 public/assigned groups。
5. CARD mapping 查询同时约束 mapping、card、entitlement、group 的 admin_user_id 与 card_id 关系；共享组 provenance 记录 card_ids/entitlement_ids。
6. FREE grant 按 device_id + admin_user_id 独立读取；与 CARD 授权分开合并。
7. V2 响应提供 schema_version、snapshot_complete、server_time、catalogs 和 tombstones。
8. ACK 路由重新验证设备 token / FREE grant scope，并检查 event、admin、generation、tombstone deadline 和设备 applied_generation。

初步结论：候选 Worker 的统一动态分组读取入口已具备多管理员聚合和管理员级隔离的主要实现结构；仍需对完整 SQL、所有 mutation event coverage、D1 schema 和实际运行进行独立验收。不能据此宣称已部署或生产可用。

### 2.2 旧节点订阅读取路由仍然可访问（重要发现）

候选 Worker 仍注册 `GET /api/app/nodes`，并在 `appRedeemRoute()` 中保留旧节点下发逻辑：
- 仅选择设备最新一条 active entitlement（`ORDER BY created_at DESC LIMIT 1`）；
- 只接受一个 token；
- 校验该 entitlement token 后，按 entitlement.admin_user_id 查询 source_ownership；
- 直接返回按 subscription source 分组的节点数据。

这与新的多 token / 多管理员 / 动态 groups V2 入口不同，属于旧单授权节点读取路径。它不是五个固定槽位 URL 本身，但仍提供旧式节点读取服务；与用户“不保留旧订阅兼容读取”的最终方向冲突风险高。必须在最终上线实现中下线，不得作为备用或兼容接口继续提供节点数据。

### 2.3 旧 FREE 节点读取路由仍然可访问（需要一并处理）

候选 Worker 仍注册 `GET /api/app/free`，通过 query 的 admin 或 share code 解析管理员后，直接从 source_ownership / subscription_sources / node_records 读取 free tier 节点并返回。
- 新 `/api/app/groups` 已通过设备已有 `app_free_grants` 和管理员 FREE 开关读取 FREE 动态分组。
- 旧 `/api/app/free` 不要求设备卡密 token，返回独立旧节点 feed；不能让它成为旧 FREE 订阅的旁路入口。
- 建议与 `/api/app/nodes` 一并从对外路由下线，并补充拒绝回归测试。

### 2.4 其他 APP 路由需要准确区分，不应误删

- `GET /api/app/links`：返回 VIP 管理员配置的购买/入口链接（app_links），不是节点订阅 feed；本次不将它归类为旧五槽位订阅接口。
- `GET /api/app/resolve`：根据分享编号解析管理员身份与 FREE 开关信息；本身不返回节点数据。是否保留取决于新 APP 的身份绑定/分享码流程，不应仅因名称含 resolve 就盲目删除。
- `POST /api/app/redeem` 与 `GET /api/app/status`：卡密激活与状态查询，不属于五槽位订阅读取，不在本次下线范围。

### 2.5 Worker 静态源码字符串扫描

在该 Worker.js 文件内未找到以下旧固定槽位/旧订阅 URL 关键字：
- `Paste.gg`
- `subscription_url`
- `subscribe_url`
- `static_slot`
- `slot_01`
- `slot1`
- `fixed slot`
- `legacy subscription`

该结果仅覆盖本次读取的候选 Worker.js，不代表全仓库或 APP 二进制源码不存在旧 URL/槽位引用。

## 3. 当前证据边界

- 候选分支 HEAD 为 `9967537e94bb1e51e041a66969315222d9312a56`；相对 main：ahead 848、behind 338，严重分叉，禁止整分支合并。
- 对该 HEAD 调用 commit workflow runs 未返回关联 Actions runs；因此不能将旧 Run #256（`46246190133`）视为当前 HEAD 的 CI 证明。
- Run #256 的 job `141293764604` 已复核为 completed/success，步骤包含 SQLite schema、Worker bulk SQL、CARD mapping、CARD adapter/service、owner-transfer tests、Worker syntax 和 Worker integration；它只代表当时对应提交的 GitHub Runner 自动化结果。
- 本次未检查 APP ZIP 二进制内部代码；未确认 APP 端旧五槽位/订阅 URL 是否已移除。
- V2 候选迁移仍在 `candidate_migrations`，不在 active migrations；未执行真实 D1 DDL/DML。
- 未执行 Cloudflare Worker runtime、Staging/生产、Secrets/bindings、部署、PR merge、APP Room/真机或 APK 构建签名。

## 4. 下一步最小实施方案（候选分支，不触碰真实环境）

1. 在 Worker 候选分支将 `GET /api/app/nodes` 和 `GET /api/app/free` 从对外 dispatcher 移除；即使内部函数暂时留存，也不得有可达路由。对旧请求明确返回 404/410，不转发、不重定向、不兼容读取。
2. 增加 Worker integration tests：两个旧路由均不可再返回节点、订阅 URL 或 FREE feed；无 token/旧 token/分享码均不能绕过。
3. 对 `/api/app/groups?schema_version=2` 和 ACK 保留统一新入口，补齐多管理员、跨管理员 token 交叉、FREE 独立、CARD mapping 共享组、generation/tombstone 和 snapshot_complete fail-closed 测试。
4. 对全仓 APP 源码 ZIP、HTML 后台、Worker 路由及测试做旧槽位/订阅 URL 清单扫描；APP ZIP 必须以 6.00.50 为唯一基线，不能退回 47/48。
5. 下线旧 API 前先确认是否有新 APP 版本唯一调用路径；不得删除 `/api/app/links`、`/api/app/resolve`、redeem/status 等无关能力。
6. 保留旧历史审计数据；不自动迁移旧本地分组、节点或规则到新动态目录。
7. 通过候选 CI 后，另行完成 schema gap / migration / rollback 审查；真实 D1、Worker 部署、Staging/生产仍需单独明确授权。

## 5. 回滚边界

- 本批只读，无代码回滚事项。
- 后续旧 API 下线若需回滚，只能通过受控候选代码回滚；不得恢复五固定槽位或旧订阅 URL。若确认旧 API 是安全/数据隔离风险，不应以兼容为由重新开放。
- 不删除旧历史数据、审计表或 append-only 事件。


## 6. 第661批候选实施与 CI 结果（2026-11-29）

- 候选分支已下线旧节点 feed：`GET /api/app/nodes` 与 `GET /api/app/free` 现在由 Worker 统一返回 HTTP 410、错误码 `LEGACY_SUBSCRIPTION_DISABLED`；不读取节点表、不返回订阅内容、不重定向。
- 删除 Worker 内部旧 `/api/app/nodes` 单 entitlement/单 token 节点下发逻辑，以及旧 `appFreeGroupRoute()` FREE 节点 feed 函数；从 dispatcher 移除两条旧路由的业务 handler 分支。
- 保留新 `GET /api/app/groups`、`POST /api/app/groups/ack`；保留 `/api/app/redeem`、`/api/app/status`、购买/入口 `/api/app/links` 和分享身份解析 `/api/app/resolve`，避免误删非旧节点订阅能力。
- Worker commit：`c513faef20e75177cb8c589b671ca6be86557d7b`；测试 commit / 当前候选 HEAD：`2c22084db5e433c7a0d3015eca3bd66caaf3b370`。
- 新增 Worker integration test：旧 `/nodes` 与 `/free` 请求均返回 410，错误码固定，且不执行 source_ownership / subscription_sources / node_records 读取，也不提交 D1 batch。
- CI Run `46249893677`（#259）和 `46249898777`（#260）均 completed/success。对应 workflow `starjump-dynamic-groups-lifecycle-v2.yml` 包含 local migration runner safety、V2 SQLite schema、Worker bulk catalog SQL、CARD mapping/admin、owner-transfer SQLite/SQL plan/adapter、Worker syntax check、Worker handler integration test。#260 对应当前候选 HEAD `2c22084...`，为本次下线路由与新增测试的最终 clean run。
- 本次只在候选分支修改 Worker 与集成测试；未触碰 main 业务代码、APP ZIP、D1、Secrets/bindings、Worker 部署或 PR merge。CI 仍只是 GitHub Runner SQLite/Node/mock-D1/Worker integration，不是真实 D1 或 Cloudflare Worker runtime 验证。
- 当前候选分支相对 main：ahead 342 / behind 850，严重分叉，禁止整分支合并。


## 7. 第661批后台 HTML 与 main 全仓关键词补充扫描

- 只读读取 main 的 `星跃模拟后台 1.4.61.html`（blob `d046f71caa5af96b0c0978013771cb0a8f101739`，899,551 chars）。未发现 `Paste.gg`、`slot_01`、`slot1`、`五个固定`、`五个分组`、`固定槽位`、`subscription_url`、`/api/app/nodes`、`/api/app/free`、`/api/app/groups` 等字符串。
- 该 HTML 仍有后台“订阅源管理”、转换工具的通用订阅 URL 输入/同步模拟和订阅转换输出文案。这些是管理员订阅源/节点导入与转换业务，不等于旧五个固定槽位订阅链接；本批不擅自删除，以免破坏管理员节点来源管理和转换功能。
- GitHub main 默认分支代码搜索 `Paste.gg`、`五个固定槽位`、`static_slot`、`slot_01` 均无结果。搜索仅覆盖 GitHub 默认分支索引，不等于候选分支或二进制 APP ZIP 全量扫描。
- Library 搜索未找到 `StarJump-6.00.50-source.zip` 的独立副本；该 ZIP 记录在 GitHub main 的二进制路径，但当前文本接口不能直接检查 ZIP 内部源码。本批未声称 APP 端旧槽位已清除。
- 下一步仍需以 6.00.50 唯一 APP 基线取得/检查 ZIP 本体，扫描 APP UI、固定组映射、旧 URL、refresh/redirect、缓存和数据库 migration；不得改回 47/48。
