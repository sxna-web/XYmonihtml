# 星跃管理平台 V2.5｜最新 AI 接手卡（2026-11-30）

> 本文件为最新接手入口。开始工作前先读AGENTS.md、功能基线、工具可靠性总方案、总进度和本卡指向的最近会话记录。

## 当前项目位置

- 仓库：sxna-web/XYmonihtml；归档分支：main。
- Worker候选分支：feature/starjump-worker-dynamic-groups-ab；候选HEAD：69e6d87861c065d03075be92b98b7bd32f7e8679。
- main/candidate仍diverged；禁止整体merge/cherry-pick。

## 最新批次

- 第730批报告：docs/audits/StarJump_Worker49第730批Evidence模板字段一致性与ABC静态差距矩阵审计_2026-11-30.md
- 第730批会话：docs/handoffs/sessions/2026-11-30-730-worker49-evidence-template-and-static-gap-matrix.md
- 人工采集模板v0.1.1：docs/backend/StarJump_D1只读SchemaEvidence采集交接模板_v0.1.1_2026-11-30.md
- A/B/C静态差距矩阵v0.1.1：tools/database_migrations/candidate_migrations/APP-GROUP-SYNC-readiness-gap-matrix-v0.1.1.json
- Manifest v0.2.4：tools/database_migrations/candidate_migrations/APP-GROUP-SYNC-schema-manifest-v0.2.4.json
- Runtime record v0.1.2：tools/database_migrations/candidate_migrations/APP-GROUP-SYNC-runtime-schema-evidence-record-v0.1.2.json
- 报告创建commit：b18991dfc5098ee152fc7c7d0ef46ae95d819067
- 会话创建commit：f91077c21dce622922d55f26705faa28bbe9fab7

## 第730批结论

- Capture template v0.1.1与Runtime record v0.1.2字段已对齐。
- A/B/C静态矩阵覆盖15项GET V2基础依赖和A/B/C/Worker sync-route/overall deploy gates。
- 矩阵v0.1曾把create commit SHA误作blob SHA；保留原件，v0.1.1已修正精确blob SHA。
- A readiness未实现；B缺003/H2/H3；C缺完整双边snapshot CAS/固定16 binds/双边事件。
- node_sync_logs三列当前真实数据库状态UNKNOWN，Worker sync-route gate BLOCKED。
- 未连接D1、未执行SQL、未读取Secrets、未创建密钥、未改业务代码/DDL/tests/workflow。

## 永久安全边界

- Batch77真实D1 default-deny；不连接/读写/迁移真实D1。
- 不读取Secrets/bindings，不部署Worker/APP，不merge/cherry-pick候选分支。
- 未经用户明确授权，不改候选Worker/API/APP/DDL/tests/workflow。
- 不擅自新增node_sync_logs扩列迁移。
- APP版本基线仍为6.00.50 DEV。

## 第731批唯一首要任务

独立负面复核A/B/C静态差距矩阵：
1. 逐条核对表、列、索引、FK、trigger和外部依赖。
2. 检查optional app_card_group_mappings fallback是否会造成能力状态误报。
3. 将readiness gate实施前置条件映射到候选Worker具体入口，但不改源码。
4. 保持Batch77 default-deny，不连接D1、不创建密钥、不部署。

## 基础入口

- AGENTS.md
- docs/星跃管理平台V2.5_功能基线与权限验收规范.md
- docs/audits/StarJump_V2.5_工具可靠性项目连续性与总进度控制总方案_V1_2026-11-27.md
- docs/星跃管理平台V2.5_开发进度与测试验收记录.md
- 最近会话：docs/handoffs/sessions/2026-11-30-730-worker49-evidence-template-and-static-gap-matrix.md
- 第729批报告：docs/audits/StarJump_Worker49第729批EvidenceContract跨文档一致性与采集交接模板审计_2026-11-30.md