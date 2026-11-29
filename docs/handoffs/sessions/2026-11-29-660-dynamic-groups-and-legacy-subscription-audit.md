# 第660批会话记录｜动态分组 A+B 与旧订阅入口只读审计

日期：2026-11-29  
仓库：sxna-web/XYmonihtml  
用户指令：继续  
审计报告：`docs/backend/StarJump_APP动态分组A+B与旧订阅入口只读审计_第660批_2026-11-29.md`

## 1. 恢复资料

本批重新读取：
- `AGENTS.md`
- `docs/handoffs/StarJump_V2.5_最新AI接手卡_2026-11-29.md`
- `docs/星跃管理平台V2.5_开发进度与测试验收记录.md`
- `docs/audits/StarJump_V2.5_工具可靠性项目连续性与总进度控制总方案_V1_2026-11-27.md`
- `docs/handoffs/sessions/2026-11-29-659-five-slot-retirement-correction.md`
- `docs/backend/StarJump_CARD分组与owner-transfer_D1_schema-gap_依赖顺序_回滚方案_2026-11-29.md`
- 候选 A+B V2 协议与 Worker49 候选源码。

## 2. 用户规则重申

原五固定槽位、旧五组订阅链接彻底废弃；新星跃共用统一 APP/协议/服务端入口，但 VIP 管理员数据严格隔离；旧本地历史数据不自动转换或认领；不得恢复旧订阅兼容路径。

## 3. 实际操作与结果

- 只读比较 main 与候选分支：候选 `feature/starjump-worker-dynamic-groups-ab` HEAD `9967537e94bb1e51e041a66969315222d9312a56`；ahead 848 / behind 338。
- 读取候选 Worker49：`backend/worker/V2.5-DEV-B1-CORE-AUTH-49/Worker.js`，blob SHA `1cb23e7944504cc0c82eb6684150f658a54557c4`。
- 确认新动态 `GET /api/app/groups`、`POST /api/app/groups/ack` 路由及多 token / 多管理员 scope / FREE grant / CARD mapping / generation / tombstone / ACK 的主要代码路径。
- 发现旧 `GET /api/app/nodes` 仍可达，使用最新单 entitlement + 单 token 直接返回来源节点。
- 发现旧 `GET /api/app/free` 仍可达，通过 admin/share code 返回 FREE 节点 feed。
- `/api/app/links` 是购买/入口链接，`/api/app/resolve` 是分享编号身份解析；本批未将其误判为节点订阅 API。
- Worker 文件内未命中 Paste.gg、subscription_url、subscribe_url、static_slot、slot_01、slot1 等旧固定 URL/槽位关键词；此扫描不覆盖 APP ZIP/全仓。
- 核验 Run #256 job `141293764604` completed/success；该 run 不能证明当前 HEAD `9967537e` 已有 CI，因为当前 HEAD 的 fetch_commit_workflow_runs 返回空。
- 创建本批只读审计报告，未修改任何 Worker/APP/SQL 代码。

## 4. 测试与环境

- 本批未执行新的自动化测试。
- Run #256 为历史 GitHub Runner SQLite/Node/mock-D1/Worker integration 自动化结果，不是真实 D1、Cloudflare Worker runtime、APP Room/真机或生产验证。
- 未执行真实 D1 DDL/DML、Secrets/bindings、Worker 部署、Staging/生产、PR merge、APP 构建或签名。

## 5. 当前发现与风险

- 新动态分组入口具备统一入口与管理员 scope 隔离的主要实现，但需补全覆盖并取得当前 HEAD CI。
- 旧 /api/app/nodes 和 /api/app/free 仍提供节点 feed；应按用户最终决定下线，不能作为旧订阅兼容/备用入口。
- APP ZIP 二进制尚未在本批读取；不能声称 APP 端旧五槽位/订阅 URL 已清除。
- 候选分支与 main 严重分叉，禁止整体合并。

## 6. 下一步唯一优先任务

在候选分支实施旧节点订阅读取路由下线：先核对测试调用方和 APP 6.00.50 调用路径，再移除 `/api/app/nodes`、`/api/app/free` 的 dispatcher 可达性并增加 404/410 与跨管理员拒绝测试；保留新 `/api/app/groups` + ACK、redeem/status、purchase links 和必要的分享身份解析。完成后运行当前 HEAD CI，独立复核后再归档。

## 7. 回滚与授权边界

- 本批无代码变更，无回滚操作。
- 只允许候选分支受控修改；不合并整个候选分支。
- 不执行真实 D1、Cloudflare Secrets/bindings、Worker 部署、Staging/生产或 PR merge，除非用户另行明确授权。
