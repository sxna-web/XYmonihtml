# 第725批｜Manifest证据来源负面复核与Runtime Evidence记录设计

- 日期：2026-11-30
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-725
- main起始HEAD：以本批开始时GitHub main实际HEAD为准；本批基于第724批归档后的main。
- candidate分支：feature/starjump-worker-dynamic-groups-ab @ 69e6d87861c065d03075be92b98b7bd32f7e8679
- 本批范围：独立复核v0.2元数据，保留v0.2原件并新增v0.2.1修正版；设计未来只读schema evidence记录模板；不连接D1。

## 1. 负面复核结论

发现并修正两项证据归属问题：

1. v0.2对大多数表把6个候选源码文件全部列为source_ids，过度扩大了表级来源范围。v0.2.1改为按每个文件中的SQL表引用子句（FROM/JOIN/UPDATE/INTO/DELETE FROM）精确归属，并明确这仍只是表级来源，不是逐列SQL AST证明。
2. v0.2的node_sync_logs引用行号按trigger_kind/duration_ms/missing_nodes等token全局匹配，错误纳入sync_tasks.trigger_kind、局部missing_nodes变量和表名清单。v0.2.1只保留Worker.js第1586、7188、7492、7497行的node_sync_logs INSERT/SELECT字段位置。

原v0.2文件保持不变；新增v0.2.1草案作为修正版本，不覆盖历史文件。

## 2. v0.2.1闭包检查

- 6个候选实现文件的直接.prepare()字符串字面量逐文件计数：Worker.js 404、worker-auth-adapter 2、card-group-admin adapter 1、card-group-admin SQL plan 7、card-owner-transfer adapter 7、card-owner-transfer SQL plan 13，总计434。
- 四份candidate migration共定义10张表：SYNC-001两张、SYNC-002四张、CARD mapping三张、CARD owner-transfer一张。
- 10张candidate migration表全部在table_evidence中；无migration表缺失。
- 所有table_evidence中候选SQL source_ids均可在evidence_sources注册表找到；无悬空source_id。
- 8张当前候选Worker直接引用的candidate-only表均有对应候选migration DDL。
- SYNC-001的app_group_sync_state与app_group_sync_items在本轮直接Worker SQL扫描中未发现引用；保留其历史候选定义，不据此删除。

## 3. 未解决的证据边界

- 表级source attribution不等于逐列AST归属；动态SQL、模板拼接、部分无别名表达式仍可能漏检。
- app_groups存在12处SELECT *。历史快照给出的7列只证明历史快照结构，当前目标库行结构仍UNKNOWN。
- 历史快照未包含的表/字段，不能因candidate DDL或旧Worker提示而推断已存在。
- candidate migration定义不能提升current_runtime_schema_status；所有表仍需当前目标库只读证据。
- node_sync_logs三列继续BLOCKED_FAIL_CLOSED；当前真实D1状态未知。

## 4. Runtime Schema Evidence Record设计

新增设计模板：tools/database_migrations/candidate_migrations/APP-GROUP-SYNC-runtime-schema-evidence-record-v0.1.json。

模板字段覆盖：
- target identity：provider、environment、operator-assigned database alias、稳定opaque target ref、非敏感binding alias；禁止写入raw database ID、account ID、凭证或Secrets。
- capture provenance：UTC时间、collector版本、非敏感工具身份、read-only执行确认、mutating statement count、是否访问Secrets/部署。
- source revision：Worker branch/commit、manifest path/blob SHA、migration revision集合。
- introspection：sqlite_master、PRAGMA table_info/index_list/index_info/foreign_key_list；完整记录tables、columns、indexes、foreign keys、triggers。
- normalized snapshot：稳定规范化规则、SHA-256、字节数、对象数量。
- A/B/C readiness：逐项状态、缺失对象、冲突和证据引用；未知保持UNKNOWN。
- redaction与safety：禁止数据库原始ID、账号ID、凭证、订阅URL、卡密和用户数据；禁止DDL/DML/state initialization/deploy。

该模板只是未来证据记录格式设计，不是已采集schema快照，也没有连接D1。

## 5. 测试和执行边界

- v0.2.1 JSON生成前通过JSON.parse；创建后重新读取并解析。
- runtime evidence record JSON创建后重新读取并解析；没有独立JSON Schema validator/CI。
- 未执行SQL/SQLite/Node/Miniflare/workerd；未连接任何D1；未读取Secrets/bindings；未修改Worker/API/APP/DDL/tests/workflow；未部署/merge/cherry-pick。

## 6. 下一批

第726批建议：对v0.2.1与runtime evidence record做第二轮结构负面检查；检查target identity防重放/错环境绑定、规范化hash确定性、trigger SQL脱敏边界、未知对象处理；继续保留node_sync_logs阻断。若要实现readiness collector或自动化测试，必须先取得用户明确授权。

## 7. 回滚

本批只新增v0.2.1、runtime evidence record设计、报告/会话/进度/接手文档。保留v0.2原件；可revert本批文档提交，无数据库回滚事项。