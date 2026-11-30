# 星跃管理平台 V2.5｜最新 AI 接手卡（2026-11-30）

> 本文件为最新接手入口。开始工作前仍须先读根目录AGENTS.md、功能基线、工具可靠性总方案、总进度与本卡指向的最近会话记录。

## 当前项目位置

- 仓库：sxna-web/XYmonihtml
- 当前归档分支：main
- 本批起始main HEAD：b5f2c389ea6cabf164687624fe9626afcbfa6139
- Worker候选分支：feature/starjump-worker-dynamic-groups-ab
- 当前候选HEAD：69e6d87861c065d03075be92b98b7bd32f7e8679
- main/candidate compare：diverged；candidate ahead 894 / behind 662；merge base 665c978e4e8d847d6700217175187e3c5a5c7c52。禁止整体merge。

## 最新批次

- 第724批报告：docs/audits/StarJump_Worker49第724批SchemaManifest_v0.2证据等级与数据库可信度审计_2026-11-30.md
- 第724批会话：docs/handoffs/sessions/2026-11-30-724-worker49-schema-manifest-evidence-provenance.md
- Candidate-only manifest v0.2：tools/database_migrations/candidate_migrations/APP-GROUP-SYNC-schema-manifest-v0.2.json
- Manifest v0.2创建commit：cd5d9e4d3fa65d06ddd280ab6825cee02a27e86b
- 第724批报告创建commit：3be0b3b4a854f1803a02e3e488dae7f5bfab883f
- 第724批会话创建commit：2235a90045cb9de34c3370464ae8e41e49db7540

## 第724批结论

- v0.2增加evidence_model、evidence_sources、table_evidence、candidate_source_inventory、capability_evidence、readiness_evidence_contract和known_schema_conflicts。
- 证据严格区分用户提供历史Staging快照、旧Worker字段提示、candidate migration DDL、candidate Worker SQL引用、当前目标库只读runtime introspection、未知证据。
- 历史快照不是当前schema；旧ALTER目标不是迁移成功证据；candidate DDL不是已部署；candidate SQL引用不是当前线上Worker。
- node_sync_logs的trigger_kind/duration_ms/missing_nodes：历史快照缺失、旧字段表仅为ALTER提示、candidate Worker需要、当前真实数据库状态UNKNOWN，保持BLOCKED_FAIL_CLOSED。
- schema-status表名检查不足以证明列/索引/FK/trigger正确。
- JSON在写入前已用JSON.parse语法解析；没有独立JSON Schema validator/CI，也没有SQL/SQLite/Node/Miniflare/workerd/D1运行。

## A/B/C状态

- A：候选002四表/索引/12 triggers结构有静态定义；当前目标库schema未知，readiness gate未实现。
- B：APP-GROUP-SYNC-003缺失，H2/H3冲突guard缺失，BLOCKED。
- C：owner-transfer完整old/new snapshot CAS、固定16 JSON binds、双边同batch generation events未完成，BLOCKED。

## 永久安全边界

- Batch77真实D1 default-deny；不得连接、读写或执行迁移，除非用户另行明确授权。
- 不读取Secrets/bindings；不部署Worker/APP；不merge/cherry-pick候选分支。
- 不得把SQLite/mock/CI或候选DDL宣称为真实D1/生产验证。
- 未经用户明确授权，不改候选Worker、API、APP、DDL、tests或workflow。
- 不擅自新增node_sync_logs扩列迁移。
- APP版本基线仍为6.00.50 DEV；6.00.47/6.00.48只读历史。

## 第725批唯一首要任务

独立负面复核manifest v0.2：
1. 检查每个source_id能否追溯到精确blob SHA/ref/环境/时间/局限。
2. 核对candidate migration对象与table_evidence闭包，防止把候选DDL写成已部署。
3. 检查历史快照缺表、旧Worker提示、SELECT *、动态SQL、字段别名及unknown传播。
4. 设计runtime evidence只读采集输出schema和脱敏target identity字段；只设计，不连接D1。
5. node_sync_logs继续BLOCKED_FAIL_CLOSED。
- 任何readiness代码、候选测试、DDL或业务源码实施仍需用户明确授权。

## 基础入口

- AGENTS.md
- docs/星跃管理平台V2.5_功能基线与权限验收规范.md
- docs/audits/StarJump_V2.5_工具可靠性项目连续性与总进度控制总方案_V1_2026-11-27.md
- docs/星跃管理平台V2.5_开发进度与测试验收记录.md
- 最近会话记录：docs/handoffs/sessions/2026-11-30-724-worker49-schema-manifest-evidence-provenance.md
- 第723批报告：docs/audits/StarJump_Worker49第723批CandidateWorkerSQL列引用与历史D1结构差异审计_2026-11-30.md
- 第723批会话：docs/handoffs/sessions/2026-11-30-723-worker49-sql-column-reference-and-schema-diff.md