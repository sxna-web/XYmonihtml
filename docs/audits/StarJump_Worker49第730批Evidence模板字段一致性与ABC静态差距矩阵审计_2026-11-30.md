# 第730批｜Evidence模板字段一致性与A/B/C静态差距矩阵审计

- 日期：2026-11-30
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-730
- candidate：feature/starjump-worker-dynamic-groups-ab @ 69e6d87861c065d03075be92b98b7bd32f7e8679
- 本批范围：核对Manifest 0.2.4、Runtime record 0.1.2和人工采集模板字段；建立A/B/C/Worker静态差距矩阵；不连接D1。

## 1. 字段一致性

- 新增人工采集模板v0.1.1，明确target fingerprint算法、expected/observed binding alias、challenge/nonce/expiry/ledger、trust root/key registry、collector signature、RFC8785 JCS、分离schema/evidence hashes、原始SQL摘要与redaction语义、query completeness与unknown状态。
- 模板与Runtime record 0.1.2字段一致；手工证据默认UNATTESTED，不得直接解除readiness阻断。
- 新增A/B/C静态差距矩阵v0.1；独立复核发现模板source reference误用了create commit SHA，已保留原件并新增v0.1.1修正为精确Git blob SHA。
- v0.1.1矩阵source refs精确固定Manifest 0.2.4、Runtime record 0.1.2、模板v0.1.1和Candidate Worker49源码blob。

## 2. 静态差距矩阵结论

- A_catalog_v2：15项GET V2基础依赖表；candidate 002四表/4索引/12 triggers静态定义存在；当前目标schema未知；readiness gate未在readAppCatalogGenerations状态初始化前实现；app_groups 12处SELECT *的当前行结构未知。
- B_device_ack_h2_h3：继承A；003缺失，H2同代snapshot hash冲突guard/H3 result hash冲突guard缺失；APP result_hash跨进程稳定性未证明。
- C_card_owner_transfer：继承A；adapter只查表名；old/new完整group snapshot CAS、固定16 JSON binds、双边同batch generation events和readiness gate均未完成。
- Worker sync-route compatibility：node_sync_logs历史快照缺trigger_kind/duration_ms/missing_nodes；当前runtime unknown，独立BLOCKED。
- Worker overall deploy：按bundle包含route gates求合取；A/B/C及sync-route readiness均未完成，不可标记deploy-ready。

## 3. 证据来源与版本

- Manifest：tools/database_migrations/candidate_migrations/APP-GROUP-SYNC-schema-manifest-v0.2.4.json；blob b8c477088e5494788b39cf5310da8a0d7918b2c6
- Runtime record：tools/database_migrations/candidate_migrations/APP-GROUP-SYNC-runtime-schema-evidence-record-v0.1.2.json；blob ddadc88fee6601427eb6753f4f0baaf0a920abe5
- Capture template：docs/backend/StarJump_D1只读SchemaEvidence采集交接模板_v0.1.1_2026-11-30.md；blob afe6a1cf5ec0bdc3b119d4a72c0826246c03c0d7
- Static gap matrix：tools/database_migrations/candidate_migrations/APP-GROUP-SYNC-readiness-gap-matrix-v0.1.1.json；blob a056fbfdd89b292e0b541a20aaafefa485f71e3f

## 4. 验证与边界

- Matrix JSON read-back解析和source blob SHA闭包核对通过。
- 本批没有独立JSON Schema validator/CI；没有执行SQL/PRAGMA/SQLite/Node/Miniflare/workerd；未连接D1。
- 未读取Secrets/bindings；未创建密钥；未修改Worker/API/APP/DDL/tests/workflow；未部署/merge。
- node_sync_logs三列当前真实数据库状态UNKNOWN，Worker sync-route gate保持BLOCKED。

## 5. 下一批

第731批建议：独立负面复核A/B/C静态差距矩阵，逐条核对表、列、索引、FK、trigger和外部依赖；检查optional app_card_group_mappings fallback是否造成能力状态误报；将readiness gate实施前置条件映射到候选Worker具体入口但不改源码；保持Batch77 default-deny。

## 6. 回滚

本批只新增模板/矩阵/报告/会话/进度/接手文档；保留矩阵v0.1原件，可revert本批提交，无数据库回滚事项。