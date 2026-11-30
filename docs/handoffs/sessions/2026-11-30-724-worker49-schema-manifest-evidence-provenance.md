# 第724批会话记录｜Schema Manifest v0.2证据等级与数据库可信度

- 日期：2026-11-30
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-724
- main起始HEAD：b5f2c389ea6cabf164687624fe9626afcbfa6139
- candidate：feature/starjump-worker-dynamic-groups-ab @ 69e6d87861c065d03075be92b98b7bd32f7e8679
- compare：diverged；ahead894/behind662；merge base 665c978e4e8d847d6700217175187e3c5a5c7c52

## 1. 目标

按第723批接手卡设计manifest evidence metadata v0.2：区分历史用户提供快照、旧Worker字段提示、candidate migration、candidate SQL引用、当前目标库runtime evidence及未知证据；明确node_sync_logs三列差异和table-name-only schema-status边界。

## 2. 实际读取

- AGENTS.md、README.md、功能基线、工具可靠性总方案、总进度、最新接手卡。
- 第723批审计报告与独立会话记录。
- v0.1 manifest、历史Staging sqlite_master快照、旧Worker静态字段清单。
- Candidate Worker49、worker-auth-adapter、Protocol66 card-group/owner-transfer adapters与SQL plans。
- Candidate SYNC-001/002、CARD-GROUP-MAPPING-001、CARD-OWNER-TRANSFER-001 migrations。
- main/candidate refs与compare；候选分支未发生变化，main起始HEAD为b5f2c389ea6cabf164687624fe9626afcbfa6139。

## 3. 本批产出

- 新增candidate-only manifest v0.2草案：tools/database_migrations/candidate_migrations/APP-GROUP-SYNC-schema-manifest-v0.2.json
- 新增第724批审计报告：docs/audits/StarJump_Worker49第724批SchemaManifest_v0.2证据等级与数据库可信度审计_2026-11-30.md
- 新增本会话记录：docs/handoffs/sessions/2026-11-30-724-worker49-schema-manifest-evidence-provenance.md
- v0.2新增evidence_model、evidence_sources、table_evidence、candidate_source_inventory、capability_evidence、readiness_evidence_contract、known_schema_conflicts。
- 记录历史快照/旧字段提示/candidate DDL/candidate SQL/runtime unknown等来源等级、blob SHA、ref、环境、时间、范围与局限。
- node_sync_logs历史缺trigger_kind/duration_ms/missing_nodes；旧字段表只作ALTER目标提示；candidate Worker需要三列；当前运行时状态UNKNOWN，fail closed。

## 4. 重要分层

- 历史schema snapshot不等于当前Staging或生产schema。
- Legacy static field hint不等于完整CREATE TABLE或成功迁移证据。
- Candidate migration DDL不等于已应用D1迁移。
- Candidate SQL reference不等于已部署Worker。
- 只有明确目标环境的新鲜只读runtime schema introspection才可能证明当前schema。
- 表名存在检查不能证明列、类型、默认值、PK/unique/FK、索引和trigger语义。

## 5. 测试/验证

- 生成的v0.2 JSON在写入前通过JSON.parse语法解析。
- 没有运行独立JSON Schema validator或CI；没有执行SQL/SQLite/Node/Miniflare/workerd；没有连接D1。
- 没有修改Worker/API/APP/DDL/tests/workflow；没有访问Secrets/bindings；没有merge/cherry-pick/deploy。

## 6. 阻塞与未完成

- node_sync_logs当前真实D1列状态未知，保持BLOCKED_FAIL_CLOSED。
- A readiness未实现；B因003缺失/H2/H3 guards缺失继续blocked；C因owner-transfer snapshot/binds/bidirectional events不完整继续blocked。
- 动态SQL/部分未限定列引用静态扫描不完整。
- app_groups 12处SELECT *要求未来取得目标环境完整row shape。
- Batch77真实D1 default-deny持续。

## 7. 下一批第一优先

第725批独立负面复核v0.2 source registry、table evidence闭包、unknown传播、SELECT *和动态SQL边界；定义runtime evidence只读采集数据结构但不连接D1。node_sync_logs保持阻断。候选代码/测试/DDL实施需用户明确授权。

## 8. 回滚

本批只新增文档与candidate manifest；revert对应Git提交即可，无数据库回滚事项。