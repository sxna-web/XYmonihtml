# 星跃管理平台 V2.5｜最新 AI 接手卡（2026-11-30）

> 本文件为最新接手入口。开始工作前仍须先读AGENTS.md、功能基线、工具可靠性总方案、总进度与本卡指向的最近会话记录。

## 当前项目位置

- 仓库：sxna-web/XYmonihtml；归档分支：main。
- Worker候选分支：feature/starjump-worker-dynamic-groups-ab；候选HEAD：69e6d87861c065d03075be92b98b7bd32f7e8679。
- main/candidate仍diverged；禁止整体merge/cherry-pick。

## 最新批次

- 第725批报告：docs/audits/StarJump_Worker49第725批Manifest证据来源负面复核与RuntimeEvidence记录设计_2026-11-30.md
- 第725批会话：docs/handoffs/sessions/2026-11-30-725-worker49-manifest-negative-review-runtime-evidence.md
- 修正版Manifest：https://github.com/sxna-web/XYmonihtml/blob/main/tools/database_migrations/candidate_migrations/APP-GROUP-SYNC-schema-manifest-v0.2.1.json
- Runtime Evidence记录模板：tools/database_migrations/candidate_migrations/APP-GROUP-SYNC-runtime-schema-evidence-record-v0.1.json
- 第725批报告创建commit：22001369d6c7d86d50a27a2b5f11b926fb28828d
- 第725批会话创建commit：a6a665b71664bf10bb5728a26b19bf1460ed489d

## 第725批结论

- v0.2原件保留；v0.2.1修正表级source_ids过宽和node_sync_logs错误行引用。
- 六个候选源码文件直接.prepare() SQL字面量合计434；四份候选迁移10张表全部进入table_evidence，source_id闭包无悬空引用。
- node_sync_logs真实字段引用只记录Worker.js 1586、7188、7492、7497行；trigger_kind/duration_ms/missing_nodes仍历史缺失、当前runtime unknown，BLOCKED_FAIL_CLOSED。
- 新增runtime schema evidence记录模板，定义opaque target ref、只读采集、schema对象清单、snapshot hash、A/B/C readiness和脱敏边界；不是实际采集结果。
- 未连接D1、未执行SQL/SQLite/Node/Miniflare/workerd、未读取Secrets/bindings、未修改业务代码/DDL/tests/workflow、未部署/merge。

## 永久安全边界

- Batch77真实D1 default-deny；不得连接、读写或执行迁移，除非用户另行明确授权。
- 不读取Secrets/bindings；不部署Worker/APP；不merge/cherry-pick候选分支。
- 不得把SQLite/mock/CI或候选DDL宣称为真实D1/生产验证。
- 未经用户明确授权，不改候选Worker、API、APP、DDL、tests或workflow。
- 不擅自新增node_sync_logs扩列迁移。
- APP版本基线仍为6.00.50 DEV；6.00.47/6.00.48只读历史。

## 第726批唯一首要任务

对v0.2.1和Runtime Evidence record做第二轮结构负面检查：
1. target identity防错环境/重放与opaque ref稳定性。
2. normalized snapshot canonicalization/hash确定性。
3. trigger SQL定义的敏感值脱敏与可验证性。
4. 未知对象、部分采集和collector错误的fail-closed传播。
5. node_sync_logs继续BLOCKED_FAIL_CLOSED。
任何readiness collector、自动化测试、业务源码或DDL实施需用户明确授权。

## 基础入口

- AGENTS.md
- docs/星跃管理平台V2.5_功能基线与权限验收规范.md
- docs/audits/StarJump_V2.5_工具可靠性项目连续性与总进度控制总方案_V1_2026-11-27.md
- docs/星跃管理平台V2.5_开发进度与测试验收记录.md
- 最近会话：docs/handoffs/sessions/2026-11-30-725-worker49-manifest-negative-review-runtime-evidence.md
- 第724批报告：docs/audits/StarJump_Worker49第724批SchemaManifest_v0.2证据等级与数据库可信度审计_2026-11-30.md
- 第724批会话：docs/handoffs/sessions/2026-11-30-724-worker49-schema-manifest-evidence-provenance.md