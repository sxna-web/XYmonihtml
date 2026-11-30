# 第723批会话记录｜Candidate Worker SQL列引用与历史D1结构差异

- 日期：2026-11-30
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-723
- main起始HEAD：9ea74ba865f99639053b963ecfe4e5f167149afd
- candidate HEAD：69e6d87861c065d03075be92b98b7bd32f7e8679
- compare：diverged；ahead894/behind658；merge base 665c978e4e8d847d6700217175187e3c5a5c7c52

## 1. 本批目标
执行第722批指定的只读任务：静态提取candidate Worker SQL列引用，并与历史Staging schema快照、旧Worker静态字段清单、candidate migrations逐表比较；明确历史快照之后新增/变更/未知列。

## 2. 实际读取
- AGENTS.md、最新AI接手卡、功能基线、开发进度、工具可靠性总方案。
- 第722批审计报告与独立会话记录。
- candidate Worker.js、worker-auth-adapter、Protocol66 card-group adapter/SQL plan、owner-transfer adapter/SQL plan。
- 2026-11-28用户提供的starjump-staging sqlite_master历史快照。
- 旧Worker静态字段清单JSON。
- candidate APP-GROUP-SYNC-001/002、CARD-GROUP-MAPPING-001、CARD-OWNER-TRANSFER-001四份迁移。

## 3. 实际操作与结果
- 对6个含SQL的候选实现文件扫描直接 .prepare() SQL字面量，共434条；提取表引用、别名限定列、INSERT/UPDATE列清单、SELECT *位置。
- 识别8张被当前候选实现引用的candidate-only表；均可在对应候选迁移找到定义，未发现静态列引用超出迁移DDL。
- APP-GROUP-SYNC-001创建的app_group_sync_state/app_group_sync_items未发现当前候选Worker SQL直接引用。
- app_groups的SELECT *共识别12处；历史快照已给出7列完整定义。
- 历史基础表显式列引用核对中，唯一明确差异为node_sync_logs的trigger_kind、duration_ms、missing_nodes：历史快照没有这3列，candidate Worker在写入与读取路径使用。
- CORE-AUTH-48旧Worker曾尝试ALTER这3列，但catch忽略错误；CORE-AUTH-49 candidate不含这些ALTER。candidate schema-status对WORKER_REFERENCED_TABLES仅查表名，APP_SCHEMA_DIAGNOSTIC_TABLES不包含node_sync_logs，不能证明列兼容。
- 未发现APP-GROUP-SYNC-003；B H2/H3继续blocked。

## 4. CI证据
- Worker Auth49 Run 46295899846 / Job 141449684564：SUCCESS。
- Worker handler integration 157/157；adapter mock 15/15；SQLite ACK compatibility 5/5；Worker与adapter syntax PASS。
- 该CI仅证明GitHub Runner Node/mock/隔离SQLite测试，不证明真实D1/Worker runtime/Staging/生产。

## 5. 结论与决策
- node_sync_logs标记 HISTORICAL_SCHEMA_DIFF / CURRENT_SCHEMA_UNKNOWN / BLOCKED。
- 不把旧版try/catch ALTER尝试当作成功迁移；不以表存在替代列存在。
- 不擅自创建node_sync_logs扩列迁移，不连接真实D1，不执行SQL/DDL，不读取Secrets/bindings。
- candidate分支与main diverged，不整体merge/cherry-pick。
- 本批仅文档归档，无业务源码、DDL、tests、workflow改动。

## 6. 未完成与风险
- 当前真实D1是否已有这3列仍未知；2026-11-28历史快照不能代表当前运行时。
- 434条直接SQL字面量扫描不是完整SQL AST解析；动态拼接SQL与部分未限定列表达式仍需独立复核。
- manifest v0.1尚未加入基础表source evidence metadata。
- B H2/H3缺003；C owner-transfer readiness/双边完整snapshot等阻断沿用前批结论。

## 7. 下一批第一优先
设计manifest evidence metadata v0.2草案，按历史快照、旧Worker字段提示、candidate migration、candidate SQL引用、未知证据分层；明确node_sync_logs三列差异和schema-status表名检查边界。保持只读，不连接D1、不执行SQL/DDL、不改Worker/tests/workflow。任何候选实现仍需用户明确授权。

## 8. 回滚
本批仅新增审计/会话/进度/接手文档；revert本批文档提交即可，无数据库回滚事项。
