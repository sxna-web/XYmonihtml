# 第731批会话记录｜A/B/C矩阵负面复核与Readiness入口映射

- 日期：2026-11-30
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-731
- candidate：feature/starjump-worker-dynamic-groups-ab @ 69e6d87861c065d03075be92b98b7bd32f7e8679
- Matrix v0.1.1 blob：a056fbfdd89b292e0b541a20aaafefa485f71e3f
- Manifest v0.2.4 blob：b8c477088e5494788b39cf5310da8a0d7918b2c6
- Worker49 blob：5d766c2d9c4901aa894839a6645096f1bd6de9b8
- CARD group admin adapter blob：847b442bcd4ee9596de5e65f3f6449dd47120127
- owner-transfer adapter blob：66c28fbb07abf9f9c6867f09e1dfd1719860b870
- Matrix v0.1.2 create commit：c307710ab2cb43a2db1140dad1bf9619f6a8b564
- Report create commit：a0af739e53ff1682dd57646bbfba938933704a8b

## 1. 目标

按第730批接手卡，独立负面复核A/B/C静态差距矩阵；核对表/列/索引/FK/trigger和外部依赖；检查optional app_card_group_mappings fallback；将readiness gate映射到Worker实际入口；不改业务源码。

## 2. 实际读取

- AGENTS.md、最新接手卡、功能基线、工具可靠性总方案、总进度。
- 第730批报告和会话。
- Manifest 0.2.4、Runtime record 0.1.2、人工采集模板v0.1.1、Matrix v0.1.1。
- Candidate Worker49、CARD group admin adapter、owner-transfer adapter；候选HEAD与文件blob SHA登记于本记录和矩阵v0.1.2。

## 3. 复核结果

- A 15张表依赖名称与Manifest get_groups_v2闭包完全一致。
- 002候选4表/4索引/12 triggers继续只是candidate DDL静态证据，当前runtime UNKNOWN。
- app_card_group_mappings对A GET V2是条件optional；活跃CARD entitlement下缺表/查询失败会令card_groups_error=true与snapshot_complete=false，客户端必须保留last-known-good；对C和CARD管理/history仍必需。
- B ACK实际依赖6张表+003 H2/H3 guards；C owner-transfer依赖11张表和shared catalog event storage；不应误读为继承完整GET V2 node/source业务表依赖。
- B/C继承关系在Matrix v0.1.2拆为shared_catalog_event_store + route-specific dependencies。
- owner-transfer adapter先readRequest再做表名检查，C readiness应放在Worker wrapper调用adapter之前。
- readiness gate入口及行号已写入矩阵v0.1.2。
- APP_HMAC_SECRET/SESSION_PEPPER只登记变量名与最低长度，未读取secret值。

## 4. 产出

- 新增矩阵：tools/database_migrations/candidate_migrations/APP-GROUP-SYNC-readiness-gap-matrix-v0.1.2.json
- 新增报告：docs/audits/StarJump_Worker49第731批ABC差距矩阵负面复核与Readiness入口映射_2026-11-30.md
- 本会话记录：docs/handoffs/sessions/2026-11-30-731-worker49-matrix-negative-review-readiness-entrypoints.md

## 5. 验证与边界

- Matrix v0.1.1和Manifest 0.2.4均可JSON解析；A依赖名称集合相等。
- v0.1.2生成前JSON.parse PASS。
- 未运行JSON Schema validator、Node/SQLite/Miniflare/workerd/CI；未执行SQL/PRAGMA；未连接D1；未读取Secrets/bindings；未创建密钥；未改业务源码/DDL/tests/workflow；未部署/merge。

## 6. 未完成/风险

- A/B/C真实目标schema仍UNKNOWN；readiness gate尚未实现。
- B 003/H2/H3缺失；C完整old/new snapshot CAS、固定16 JSON binds、双边事件仍缺。
- node_sync_logs三列当前真实状态UNKNOWN，Worker sync-route gate BLOCKED。
- 本批route映射基于候选Worker静态文件，不代表部署版本。

## 7. 下一批

第732批独立反向核对v0.1.2 B/C依赖、shared trigger闭包与exact Worker bundle route inventory；保持只读。

## 8. 回滚

仅新增candidate matrix和文档；保留v0.1.1；revert本批Git提交即可，无数据库回滚。