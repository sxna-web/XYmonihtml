# 第725批会话记录｜Manifest负面复核与Runtime Evidence设计

- 日期：2026-11-30
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-725
- candidate：feature/starjump-worker-dynamic-groups-ab @ 69e6d87861c065d03075be92b98b7bd32f7e8679
- 归档基于第724批后的main。

## 1. 目标

独立负面复核v0.2 evidence source registry/table closure/unknown传播/SELECT *和动态SQL边界；设计未来只读runtime schema evidence输出记录，不连接D1。

## 2. 发现与修正

- 发现v0.2把6个候选源码source_id过度分配给几乎所有业务表。新建v0.2.1，按SQL表引用子句给出表级source_ids，并声明非逐列AST证明。
- 发现v0.2 node_sync_logs references把sync_tasks.trigger_kind、局部missing_nodes变量及表名清单混入。v0.2.1只保留node_sync_logs INSERT/SELECT四处真实字段位置：Worker.js 1586、7188、7492、7497。
- 保留v0.2原件，不覆盖；新文件为v0.2.1-draft。

## 3. 结构核对

- 6个源码文件直接.prepare()字符串字面量总数434；逐文件404/2/1/7/7/13。
- 四份candidate migrations定义10张表，全部在table_evidence中；无迁移表缺失。
- 所有表级SQL source_ids均在evidence_sources注册表中；无悬空source_id。
- app_groups 12处SELECT *；历史7列不是当前runtime proof。
- 动态SQL/模板SQL和部分未限定表达式覆盖不完整，unknown必须保留。

## 4. 新增Runtime Evidence记录模板

- 路径：tools/database_migrations/candidate_migrations/APP-GROUP-SYNC-runtime-schema-evidence-record-v0.1.json。
- 设计target alias/opaque ref、UTC采集时间、collector provenance、Worker/manifest/migration revisions、sqlite_master/PRAGMA对象清单、规范化快照SHA-256、A/B/C readiness、脱敏与只读安全字段。
- 明确禁止raw database ID/account ID/Secrets/凭证/订阅URL/卡密/用户数据；模板不是实际采集结果。

## 5. 验证和边界

- v0.2.1与runtime evidence record均通过JSON.parse生成前语法检查；创建后将重新读取核验。
- 未运行独立JSON Schema validator/CI、SQL、SQLite、Node、Miniflare或workerd；未连接D1；未读取Secrets/bindings；未改Worker/API/APP/DDL/tests/workflow；未merge/deploy。
- node_sync_logs三列仍BLOCKED_FAIL_CLOSED。

## 6. 下一批

第726批：对v0.2.1与runtime evidence record做第二轮结构负面检查；重点检查target identity防错环境/重放、规范化hash确定性、trigger SQL脱敏、未知对象处理。readiness collector/自动化测试实施前必须获得明确授权。

## 7. 回滚

本批仅文档/JSON草案；保留v0.2历史原件；revert本批提交即可，无数据库回滚事项。