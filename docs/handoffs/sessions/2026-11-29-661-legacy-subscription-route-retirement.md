# 第661批会话记录｜旧订阅节点读取路由下线与候选 CI 验证

日期：2026-11-29  
仓库：sxna-web/XYmonihtml  
候选分支：`feature/starjump-worker-dynamic-groups-ab`  
关联第660批审计：`docs/backend/StarJump_APP动态分组A+B与旧订阅入口只读审计_第660批_2026-11-29.md`

## 1. 用户确认规则

原五固定槽位及旧五组订阅链接彻底废弃；不提供订阅、刷新、跳转或兼容读取。新星跃统一 APP/协议/入口，但 VIP 管理员数据严格隔离；旧历史数据不得自动迁移认领。

## 2. 本批实施范围

只在候选分支下线旧节点 feed API，不改 main 业务代码，不触碰真实环境。

## 3. 实际代码变更

- Worker：`backend/worker/V2.5-DEV-B1-CORE-AUTH-49/Worker.js`
  - 移除 `appRedeemRoute()` 中旧 `GET /api/app/nodes` 单 entitlement/单 token 节点下发实现。
  - 移除旧 `appFreeGroupRoute()`，该函数原来可按 admin/share code 返回 FREE 节点 feed。
  - dispatcher 对 `/api/app/nodes` 与 `/api/app/free` 统一返回 HTTP 410、`LEGACY_SUBSCRIPTION_DISABLED`；不重定向、不读取节点数据、不提供兼容 feed。
  - 从正常 dispatcher 移除旧 handler 分支。
  - Worker 修改 commit：`c513faef20e75177cb8c589b671ca6be86557d7b`。
- Worker integration tests：`backend/worker/V2.5-DEV-B1-CORE-AUTH-49/worker-handler.integration.test.mjs`
  - 新增两条旧路由拒绝回归：断言 410、错误码、没有 source_ownership/subscription_sources/node_records 读取、没有 D1 batch。
  - 测试 commit / 当前候选 HEAD：`2c22084db5e433c7a0d3015eca3bd66caaf3b370`。
- 保留：`/api/app/groups`、`/api/app/groups/ack`、`/api/app/redeem`、`/api/app/status`、`/api/app/links`（购买/入口链接）、`/api/app/resolve`（分享身份解析）。不将购买链接/身份解析误删为旧节点订阅。

## 4. CI 证据

- Run `46249893677`（#259）completed/success，Worker 业务文件修改后的 workflow 执行通过。
- Run `46249898777`（#260）completed/success，head SHA 与当前候选 HEAD `2c22084db5e433c7a0d3015eca3bd66caaf3b370` 一致。
- Workflow：`.github/workflows/starjump-dynamic-groups-lifecycle-v2.yml`；包含 local-only migration runner safety、V2 SQLite schema、Worker bulk catalog SQL、CARD mapping/admin、owner-transfer SQLite/SQL plan/adapter、Worker syntax 和 Worker handler integration。
- 这是 GitHub Runner SQLite/Node/mock-D1/Worker integration 验证；不是 Cloudflare D1、真实 Worker runtime、Staging/生产或 APP 真机验证。

## 5. 分支与安全边界

- 当前候选分支 HEAD：`2c22084db5e433c7a0d3015eca3bd66caaf3b370`；相对 main ahead 342 / behind 850。禁止整分支合并。
- 未修改 main Worker/APP 业务代码；未修改或删除 APP ZIP；未执行真实 D1 DDL/DML、Secrets/bindings、Worker 部署、Staging/生产、PR merge、APP 构建/签名。
- APP 二进制内的五槽位/旧 URL 是否完全移除仍未核验；本批只完成 Worker 两条旧节点 feed API 下线。

## 6. 下一步唯一优先任务

审计 APP 6.00.50 唯一基线源码与后台 HTML 调用链，定位并清除旧五槽位/旧订阅 URL 的 UI、配置、缓存和 refresh/redirect 逻辑；确认新 APP 只调用统一 groups V2/ACK，并保护手动节点、其他订阅来源及历史本地组。APP 源码核验完成前不得声称全链路旧订阅已删除。

## 7. 回滚

本批变更仅在候选分支。若集成测试发现问题，可按 Worker 文件与测试文件的前一提交回滚；不得因此恢复五固定槽位、旧订阅 URL 或重新开放旧 feed API。真实环境没有变更，无生产回滚操作。


## 补充：后台 HTML / 全仓关键词扫描

- 读取 main `星跃模拟后台 1.4.61.html`，blob SHA `d046f71caa5af96b0c0978013771cb0a8f101739`。未命中 Paste.gg、slot_01、slot1、五固定槽位、/api/app/nodes、/api/app/free、/api/app/groups 等关键字。
- HTML 仍包含通用订阅源管理、URL 输入和订阅转换模拟。这是管理员节点来源/转换业务，不是旧五槽位订阅链接；未擅自删除。
- GitHub main 默认分支代码搜索 Paste.gg、五个固定槽位、static_slot、slot_01 无结果。
- Library 搜索未找到 6.00.50 ZIP 独立副本；GitHub main 有该 ZIP 记录，但本批未读取 ZIP 二进制内部源码。APP 端旧槽位/URL 是否彻底移除仍待核验。
