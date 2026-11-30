# 星跃管理平台 V2.5｜最新 AI 接手卡（2026-11-30）

> 开始工作前先读AGENTS.md、功能基线、工具可靠性总方案、总进度和本卡指向的最近会话记录。

## 当前项目位置

- 仓库：sxna-web/XYmonihtml；归档分支：main。
- Worker候选分支：feature/starjump-worker-dynamic-groups-ab；候选HEAD：69e6d87861c065d03075be92b98b7bd32f7e8679。
- main/candidate仍diverged；禁止整体merge/cherry-pick。

## 最新批次

- 第731批报告：docs/audits/StarJump_Worker49第731批ABC差距矩阵负面复核与Readiness入口映射_2026-11-30.md
- 第731批会话：docs/handoffs/sessions/2026-11-30-731-worker49-matrix-negative-review-readiness-entrypoints.md
- 修订矩阵v0.1.2：tools/database_migrations/candidate_migrations/APP-GROUP-SYNC-readiness-gap-matrix-v0.1.2.json
- Matrix create commit：c307710ab2cb43a2db1140dad1bf9619f6a8b564
- Report create commit：a0af739e53ff1682dd57646bbfba938933704a8b
- Session create commit：96ab5a974f8c9ee04b7f7ef43639c5de3c0b05d3
- Progress update commit：1cb455197b7e23678f5c34859624e165d4dd5a25

## 第731批结论

- A 15张GET V2表依赖名称与Manifest 0.2.4完全一致；002候选4表/4索引/12 triggers仍只是静态DDL证据。
- app_card_group_mappings对A GET V2是条件optional：活跃CARD entitlement下缺表/查询失败会使card_groups_error=true、snapshot_complete=false；客户端必须保留last-known-good。它仍是C及CARD管理/history必需。
- B ACK依赖6张业务表+003 H2/H3 guards；C owner-transfer依赖11张业务表和shared catalog event storage；不应误读为继承完整GET V2 node/source业务表依赖。
- B/C继承关系在Matrix v0.1.2拆为shared_catalog_event_store + route-specific dependencies。
- A gate在appGroupsForDeviceV2入口、首个SELECT前；B gate在appGroupsAckForDevice入口、首个SELECT前；C gate在Worker wrapper调用adapter.transfer前，因为adapter先readRequest后才查表。
- CARD admin/history另有独立入口，当前table-name preflight不等于完整schema readiness。
- APP_HMAC_SECRET/SESSION_PEPPER只登记静态变量名和最低长度，未读取Secrets。
- 未连接D1、未执行SQL/PRAGMA/CI/SQLite/Node/Miniflare/workerd；未修改业务源码/DDL/tests/workflow；未部署/merge。

## 永久安全边界

- Batch77真实D1 default-deny；不连接/读写/迁移真实D1。
- 不读取Secrets/bindings，不部署Worker/APP，不merge/cherry-pick候选分支。
- 未经用户明确授权，不改候选Worker/API/APP/DDL/tests/workflow。
- 不擅自新增node_sync_logs扩列迁移。
- APP版本基线仍为6.00.50 DEV。

## 第732批唯一首要任务

独立反向核对Matrix v0.1.2：
1. 复核B ACK 6张表字段闭包与实际SQL逐项一致。
2. 复核C owner-transfer 11张表字段闭包、shared catalog trigger集合与候选adapter/plan一致。
3. 检查A optional CARD mapping degraded状态传播是否可能被客户端误读为完整快照。
4. 核对exact Worker bundle route inventory与A/B/C/sync-route gate合取，不改源码、不连接D1。
5. node_sync_logs三列继续UNKNOWN，Worker sync-route gate BLOCKED。

## 基础入口

- AGENTS.md
- docs/星跃管理平台V2.5_功能基线与权限验收规范.md
- docs/audits/StarJump_V2.5_工具可靠性项目连续性与总进度控制总方案_V1_2026-11-27.md
- docs/星跃管理平台V2.5_开发进度与测试验收记录.md
- 最近会话：docs/handoffs/sessions/2026-11-30-731-worker49-matrix-negative-review-readiness-entrypoints.md
- 第730批报告：docs/audits/StarJump_Worker49第730批Evidence模板字段一致性与ABC静态差距矩阵审计_2026-11-30.md
- 人工采集模板：docs/backend/StarJump_D1只读SchemaEvidence采集交接模板_v0.1.1_2026-11-30.md
- Manifest：tools/database_migrations/candidate_migrations/APP-GROUP-SYNC-schema-manifest-v0.2.4.json
- Runtime record：tools/database_migrations/candidate_migrations/APP-GROUP-SYNC-runtime-schema-evidence-record-v0.1.2.json