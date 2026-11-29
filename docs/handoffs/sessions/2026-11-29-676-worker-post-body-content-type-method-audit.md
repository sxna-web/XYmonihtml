# 第676批会话记录｜Worker49 新 POST Content-Type 与方法错误语义审计

- 日期：2026-11-29
- 仓库：`sxna-web/XYmonihtml`
- Worker 候选 HEAD：`548c250f826c6bf371304a006e1fc87a6ee341af`
- 用户指令：继续推进星跃 APP 动态分组 A+B。

## 本批目标
继续完成不依赖 DEV-A2 本体的 Worker 独立检查，核验 POST Body 迁移中 JSON Content-Type、CORS 与方法错误处理。

## 实际执行
1. 读取 AGENTS、README、功能基线、总进度、最新接手卡、工具可靠性方案、最新第675批记录和 APP/Worker A+B 模块实施文档。
2. 重新读取 Worker49 候选 HEAD 的 Worker.js。
3. 检查 readJson：存在非 JSON Content-Type 会拒绝，但缺失 Content-Type 被接受；32 KiB 流式上限、UTF-8 fatal decode、JSON object 校验仍有效。
4. 检查 CORS：已允许 POST 与 Content-Type，无需为 token body 增加自定义 Header。
5. 检查路由 fallback：APP path + method 不匹配最终进入通用 404；当前未见针对 APP path 的 405/Allow。
6. 形成兼容建议：只给新 POST groups/links/ACK 启用严格 Content-Type 选项；不全局改变 readJson；显式 405/Allow；新 POST 不得 query fallback；旧 GET 在兼容期保持旧解析行为。

## 产物
- 审计报告：`docs/audits/StarJump_Worker49_POSTBodyContentType与APP方法错误语义审计_第676批_2026-11-29.md`
- 会话记录：`docs/handoffs/sessions/2026-11-29-676-worker-post-body-content-type-method-audit.md`
- 同步更新开发进度与最新 AI 接手卡。

## 测试与状态
- 静态源码核对：完成。
- Node integration / Worker syntax / 新 CI：未执行。
- Android Gradle / Room instrumentation / 真机：未执行。
- 真实 D1 / Worker runtime / Cloudflare 日志 / Staging / 生产：未执行。
- DDL/DML、Secrets/bindings、部署、PR merge：未执行。

## 风险与待办
- DEV-A2 ZIP/PATCH 本体仍未取得可读证据；不推断用户从未上传，不要求重复上传。
- APP 实际请求 DTO、方法、日志、Room transaction、hash canonicalization、ACK-after-commit 未核实。
- 本批不单边修改 Worker transport。

## 回滚
仅新增/更新文档；反向 revert 本批文档 commit 即可，不涉及业务数据或运行环境。

## 下一批唯一优先任务
继续从可验证仓库内容核对 DEV-A2 新线索；如仍不可读，检查 Worker49 APP 路由/错误响应测试覆盖矩阵，并保持双端传输协议不实施，直到 APP 本体可核验。
