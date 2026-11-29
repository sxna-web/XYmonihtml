# 第675批会话记录｜Worker49 POST Body 路由分发缺口审计

- 日期：2026-11-29
- 仓库：`sxna-web/XYmonihtml`
- main 开始 HEAD：`66ad27510cb1ddf8904935b68c1f55263f34b554`
- Worker 候选 HEAD：`548c250f826c6bf371304a006e1fc87a6ee341af`
- 用户指令：继续推进星跃 APP 动态分组 A+B。

## 本批目标
在不读取 DEV-A2 本体、不单边改 Worker transport 的前提下，检查第672批 POST Body 可行性评估是否遗漏路由层约束。

## 实际执行
1. 重新读取 AGENTS、README、功能基线、总进度、最新接手卡、工具可靠性总方案及第672–674批资料。
2. 核对 main 与全部分支当前 refs；main HEAD 为 `66ad27510cb1ddf8904935b68c1f55263f34b554`，Worker 候选 HEAD 为 `548c250f826c6bf371304a006e1fc87a6ee341af`。
3. 读取 Worker49 `Worker.js` 与 `worker-handler.integration.test.mjs`，静态检查请求 router 与三个 APP Handler。
4. 确认 router 当前仅注册 GET groups、POST ACK、GET links；groups/links Handler 仍从 query 读取 device_id/token，ACK 仅把 ACK payload 放在 body。
5. 新发现：未来 POST groups / POST links 必须同步增加 router method 分支；只修改 Handler 不会让请求进入 Handler。ACK 需要把身份字段和 ACK payload 合并到 body。
6. 分别记录 Groups 完整 token-set、ACK 过期墓碑 scope、Links 至少一个有效 token 的授权差异，不允许迁移时混同。

## 产物
- 审计报告：`docs/audits/StarJump_Worker49_APPPOSTBody路由分发与Handler接线缺口审计_第675批_2026-11-29.md`
- 会话记录：`docs/handoffs/sessions/2026-11-29-675-worker-post-body-router-gap-audit.md`
- 同步更新：`docs/星跃管理平台V2.5_开发进度与测试验收记录.md`
- 同步更新：`docs/handoffs/StarJump_V2.5_最新AI接手卡_2026-11-29.md`

## 测试与状态
- 静态源码核对：完成；仅证明当前 router method 与 Handler query 读取位置。
- Worker integration / syntax / 新 CI：未执行。
- Android Gradle / Kotlin / Room instrumentation / 真机：未执行。
- 真实 D1 / Worker runtime / Cloudflare 日志 / Staging / 生产：未执行。
- DDL/DML、Secrets/bindings、部署、PR merge：均未执行。

## 风险与待办
- DEV-A2 ZIP/PATCH 当前尚未在 main 目标目录取得可读本体；不推断用户从未上传，不要求重复上传。
- 未核实 APP 实际网络 DTO、请求方法、token URL 构造、hash canonicalization、Room commit-before-ACK。
- FREE-only 是否显示 Links 仍为产品待确认项；本批不扩大授权。
- 不修改 Worker transport，直到 APP 本体可读并完成双端协议冻结。

## 回滚
本批仅新增/更新文档，无业务代码变更；如文档需撤销，可按本批文档 commit 反向 revert，不涉及 Worker/APP/D1。

## 下一批唯一优先任务
取得 DEV-A2 可读源码后，先核验 ZIP/PATCH 大小、Git blob、SHA-256，再检查 APP Groups/ACK/Links 调用和 Room 同步闭环；然后冻结双端 POST Body 与旧 GET 兼容期。
