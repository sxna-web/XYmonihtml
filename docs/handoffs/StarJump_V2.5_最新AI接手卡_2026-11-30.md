# 星跃管理平台 V2.5｜最新 AI 接手卡（2026-11-30）

> 本文件为最新接手入口。开始工作前先读AGENTS.md、功能基线、工具可靠性总方案、总进度和本卡指向的最近会话记录。

## 当前项目位置

- 仓库：sxna-web/XYmonihtml；归档分支：main。
- Worker候选分支：feature/starjump-worker-dynamic-groups-ab；候选HEAD：69e6d87861c065d03075be92b98b7bd32f7e8679。
- main/candidate仍diverged；禁止整体merge/cherry-pick。

## 最新批次

- 第729批报告：docs/audits/StarJump_Worker49第729批EvidenceContract跨文档一致性与采集交接模板审计_2026-11-30.md
- 第729批会话：docs/handoffs/sessions/2026-11-30-729-worker49-evidence-contract-cross-doc-review.md
- 人工只读Schema Evidence采集模板：docs/backend/StarJump_D1只读SchemaEvidence采集交接模板_v0.1_2026-11-30.md
- Manifest v0.2.4：tools/database_migrations/candidate_migrations/APP-GROUP-SYNC-schema-manifest-v0.2.4.json
- Runtime Evidence record v0.1.2：tools/database_migrations/candidate_migrations/APP-GROUP-SYNC-runtime-schema-evidence-record-v0.1.2.json
- 报告创建commit：bb60421c599cef028441deafa803380309bdec57
- 会话创建commit：e0e3345a2715448eaa268de55d5088c6d7f04586

## 第729批结论

- 跨文档一致性通过：manifest v0.2.4精确pin runtime record v0.1.2；AGENTS/README均指向本接手卡。
- A/B/C gate与Worker overall deploy gate分离；node_sync_logs只阻断sync-route兼容及包含这些routes的Worker bundle，不自动阻断A/B/C catalog readiness。
- 新增人工schema-only只读证据采集交接模板；不构成连接D1授权。手工证据默认UNATTESTED。
- trust root/key registry仍未配置；未创建密钥；未连接D1；未读取Secrets。
- node_sync_logs三列当前真实数据库状态UNKNOWN，Worker sync-route gate BLOCKED。

## 永久安全边界

- Batch77真实D1 default-deny；不连接/读写/迁移真实D1。
- 不读取Secrets/bindings，不部署Worker/APP，不merge/cherry-pick候选分支。
- 未经用户明确授权，不改候选Worker/API/APP/DDL/tests/workflow。
- 不擅自新增node_sync_logs扩列迁移。
- APP版本基线仍为6.00.50 DEV。

## 第730批唯一首要任务

最终一致性与静态差距矩阵：
1. 核对Manifest 0.2.4、Runtime record 0.1.2、人工采集模板字段名/必填条件。
2. 建立A/B/C schema readiness静态差距矩阵，不实施代码。
3. 复核node_sync_logs与Worker整体部署门禁的适用路由。
4. 保持Batch77 default-deny，不连接D1、不创建密钥、不部署。

## 基础入口

- AGENTS.md
- docs/星跃管理平台V2.5_功能基线与权限验收规范.md
- docs/audits/StarJump_V2.5_工具可靠性项目连续性与总进度控制总方案_V1_2026-11-27.md
- docs/星跃管理平台V2.5_开发进度与测试验收记录.md
- 最近会话：docs/handoffs/sessions/2026-11-30-729-worker49-evidence-contract-cross-doc-review.md
- 第728批报告：docs/audits/StarJump_Worker49第728批Manifest版本链签名闭包与Readiness真值表复核_2026-11-30.md