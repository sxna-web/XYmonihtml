# 第665批会话记录｜Worker V2 过期授权清理范围与 CI 修复

日期：2026-11-29
仓库：sxna-web/XYmonihtml
APP 基线：6.00.50 DEV-A2（独立本地源码包，待用户上传 GitHub）
Worker 候选分支：`feature/starjump-worker-dynamic-groups-ab`

## 1. 开始时核查

- 已读取 `AGENTS.md`、工具可靠性总方案、功能基线、最新接手卡、总进度、DEV-A2 报告与第664批会话记录。
- 用户要求：继续此前已建立的 DEV-A2 上传目录流程；用户将自行上传 ZIP 与增量补丁。
- main 中 `app/versions/6.00.50/DEV-A2/README.md` 已存在，目录中目前只有 README，尚无两个二进制文件。
- DEV-A2 本地 ZIP：2,436,928 bytes；SHA-256 `a9ddd6e003005b7a178b90131d2c596ffebab080082518401cbee85cae8cdbff`。
- DEV-A1→DEV-A2 patch：180,549 bytes；SHA-256 `ccb09d7e8e384bb782e5524975f8f21199ecc735075b0d6dd3db2d16c001042b`。
- 本地重新核验 ZIP `unzip -t` PASS；两个文件大小与 SHA-256 与 DEV-A2 README 一致。

## 2. Worker 候选分支续作

在 `feature/starjump-worker-dynamic-groups-ab` 中补充/核对：
- V2 GET 保留设备绑定的过期 entitlement scope，用于完成本地 24 小时清理窗口；不恢复过期 CARD 分组访问。
- 当 entitlement expiry maintenance 尚未追加对应管理员目录 generation event 时，GET fail closed，返回 `ENTITLEMENT_EXPIRY_PENDING`，避免设备观察到未推进代次的部分目录。
- 所有设备绑定 entitlement（包括过期 scope）都必须有匹配 token，缺失或无效时拒绝生成完整快照。
- 过期 token 仅可用于 ACK 已在本地应用的 tombstone；不能据此读取/恢复 CARD 组。
- CARD mapping 读取仍重新核验卡密当前状态，覆盖读取期间被停用的竞态。
- 修复 V2 handler SQL template literal 转义错误；补充/修正相关集成测试 fixture。

## 3. CI 失败与恢复

- Runs #271–#273 因 V2 handler 新增 SQL template literal 被多余反斜杠转义，Worker import 测试报 SyntaxError。
- Run #274 在语法修正后发现一项 CARD disable-race 测试 fixture 未提供新的 entitlement 状态字段，实际得到 503 而测试预期 200；修正 fixture。
- Run #275：run ID `46260798963`，head `e030e797894393c7bf9de73866a57775e40cb1d6`，成功。
- #275 的 job 所有步骤均 success，包括 local-only migration safety、SQLite-only schema、bulk catalog SQL、CARD mapping、CARD owner-transfer、Worker syntax、Worker handler integration。
- Worker handler integration：143/143 PASS；其他 Node/Python test buckets 也全部通过。
- 当前候选分支 HEAD：`c1869365292da4a2cf8b6b176bd24d58bcf9e1e5`。该 HEAD 是空提交；其 Git tree 与 #275 已测 HEAD `e030e797894393c7bf9de73866a57775e40cb1d6` 相同（tree `1bf009c1a2e5ac6d20b6c9a901b8c9cd214dcb1b`），Worker 与集成测试 blob SHA 均一致。因此 #275 测试覆盖当前候选代码树。
- 失败 run 均已被 #275 的同树成功结果 supersede；历史失败仍保留，不删除。

## 4. APP DEV-A2 上传准备

- 归档目录：`app/versions/6.00.50/DEV-A2/`。
- README 已列明文件名、大小、SHA-256 与禁止覆盖 DEV-A1/原始 6.00.50 的规则。
- 当前用户尚未上传 ZIP 与 patch；GitHub 目录仅有 README。
- 本地 ZIP/patch 仍存在当前工作容器；本批未修改 DEV-A2 ZIP 本体。
- 上传后必须分别核对 GitHub blob SHA、文件大小与 SHA-256，再更新归档记录；之后才运行 Android GitHub Actions 构建。

## 5. 状态与边界

- Worker 候选：`TESTED_PASS`（GitHub Actions #275，143 个 handler tests + workflow 全部步骤成功）。
- DEV-A2 APP 源码包：本地包已生成并通过 ZIP/patch 检查；尚未上传 GitHub。
- Android 完整 Gradle 构建、Room 真机迁移、安装与设备验证：未完成。
- 真实 Cloudflare D1、Worker runtime、部署、Secrets/bindings、Staging/生产、PR merge：均未执行。
- 未执行真实 D1 DDL/DML；没有生产环境副作用。

## 6. 下一步

1. 等待用户上传 DEV-A2 ZIP 与 patch 至 `app/versions/6.00.50/DEV-A2/`。
2. 上传后核对大小、SHA-256、GitHub blob SHA；若不匹配，先停止构建并查明原因。
3. 使用归档的 DEV-A2 ZIP 运行 Android GitHub Actions 构建；根据真实日志修复编译问题。
4. 之后安排 Room migration / 真机动态分组测试。Worker 候选分支仍独立，不合并 main、不部署、不迁移真实 D1。

## 7. 回滚

- Worker 代码回滚点：#275 测试通过的 tree `1bf009c1a2e5ac6d20b6c9a901b8c9cd214dcb1b`；若后续发现问题，按提交差异回滚候选分支，不触碰 main/生产。
- APP 源码回滚：DEV-A2 是独立于 DEV-A1 的包；保留 DEV-A1 与原始 6.00.50，任何回退均重新从归档版本派生，不覆盖历史包。
