# 第677批会话记录｜Worker49 APP 路由错误响应与测试覆盖矩阵审计

- 日期：2026-11-29
- 仓库：`sxna-web/XYmonihtml`
- Worker候选HEAD：`548c250f826c6bf371304a006e1fc87a6ee341af`
- 用户指令：继续推进星跃 APP 动态分组 A+B。

## 目标
检查 Worker49 APP Groups / ACK / Links 路由和错误响应的现有测试覆盖，确认未来 POST Body 迁移的回归测试清单。

## 实际执行
1. 按 AGENTS 读取项目规则、README、功能基线、开发进度、最新接手卡、工具可靠性总方案和第676批报告。
2. 读取 Worker49 `Worker.js` 与 `worker-handler.integration.test.mjs`。
3. 核对测试辅助函数 `call()`：所有非GET/DELETE请求默认添加 application/json，因此现有辅助函数不能覆盖缺失Content-Type场景。
4. 静态盘点 Groups V2、ACK、Links业务测试及 CORS预检测试。
5. 确认现有测试已有 FREE-only、管理员隔离、generation/tombstone、ACK deadline、Links单管理员token隔离等保护；未发现 APP三个路径错误method的405/Allow测试，也未发现其缺失/错误Content-Type专测。
6. 形成新POST迁移后 Router、method、JSON media type、body credentials、授权语义、日志脱敏测试矩阵。

## 产物
- 审计报告：`docs/audits/StarJump_Worker49_APP路由错误响应与测试覆盖矩阵审计_第677批_2026-11-29.md`
- 会话记录：`docs/handoffs/sessions/2026-11-29-677-worker-app-route-error-test-coverage-audit.md`
- 同步更新开发进度与最新AI接手卡。

## 验证状态
- 源码/测试静态读取：完成。
- 本地Node test / syntax：未执行。
- GitHub新CI：未触发；最近可核验Run #284 / 46263415153 SUCCESS，head与当前Worker候选HEAD一致。
- Android Gradle / Room instrumentation / 真机：未执行。
- 真实D1 / Worker runtime / Cloudflare日志 / Staging / 生产：未执行。
- DDL/DML、Secrets/bindings、部署、PR merge：未执行。

## 关键决策
- 新POST groups/links/ACK必须同步改router+Handler+tests。
- 新POST只从body取device_id/token，不得query fallback。
- readJson严格Content-Type只对新POST启用，不能全局收紧。
- ACK过期token tombstone ACK scope、Groups完整token-set、Links至少一个有效token语义必须分别保留。
- 当前不单边改Worker transport，等待DEV-A2源码核验真实DTO。

## 阻塞与风险
- DEV-A2 ZIP/PATCH仍无可读本体证据；不推断用户从未上传，不要求重复上传。
- APP实际DTO、Room原子提交、hash canonicalization、ACK-after-commit未核验。
- 现有测试辅助函数固定添加Content-Type，需新增原生Request入口测试。

## 回滚
仅新增/更新文档；如需回滚可revert本批文档提交，不涉及业务数据和运行环境。

## 下一批优先
继续审计Worker49三个APP Handler的输入校验、query token解析和日志脱敏；保留不单边修改transport的边界。
