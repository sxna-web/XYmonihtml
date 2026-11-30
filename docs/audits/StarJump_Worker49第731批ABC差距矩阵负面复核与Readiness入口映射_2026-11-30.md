# 第731批｜A/B/C差距矩阵负面复核与Readiness入口映射

- 日期：2026-11-30
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-731
- 仓库：sxna-web/XYmonihtml；归档分支：main
- candidate：feature/starjump-worker-dynamic-groups-ab @ 69e6d87861c065d03075be92b98b7bd32f7e8679
- Matrix v0.1.1 blob：a056fbfdd89b292e0b541a20aaafefa485f71e3f
- Manifest v0.2.4 blob：b8c477088e5494788b39cf5310da8a0d7918b2c6
- Worker49 blob：5d766c2d9c4901aa894839a6645096f1bd6de9b8
- CARD group admin adapter blob：847b442bcd4ee9596de5e65f3f6449dd47120127
- owner-transfer adapter blob：66c28fbb07abf9f9c6867f09e1dfd1719860b870
- 新增矩阵：tools/database_migrations/candidate_migrations/APP-GROUP-SYNC-readiness-gap-matrix-v0.1.2.json；GitHub create commit：c307710ab2cb43a2db1140dad1bf9619f6a8b564
- 本批只做静态源码/文档核查；不连接D1、不执行SQL、不读取Secrets、不改业务源码/DDL/tests/workflow、不部署/合并。

## 1. 总结

v0.1.1的15项A/GET V2业务表依赖名称与Manifest 0.2.4 get_groups_v2依赖闭包完全一致；四张002候选catalog表、4索引、12 triggers与候选DDL契约保持静态定义。未发现A表名清单漏项。

本批发现并修订矩阵表达层面的关键问题：
- v0.1.1的version字段仍为0.1.0-draft，而matrix_version为0.1.1-draft。
- app_card_group_mappings虽正确标记A可选，但没有描述缺表/查询失败时V2 snapshot_complete=false的降级语义，以及它在C/卡密分组管理路径中仍为必需。
- B/C原先inherits=A_catalog_v2过宽。ACK与owner-transfer handler并不查询完整GET V2的group/node/source业务表；二者应继承共享catalog state/events integrity contract，并分别验证自己的业务表依赖。
- owner-transfer adapter在检查required table names之前先读取idempotency request；readiness gate若放在adapter内部、且晚于readRequest，就不能满足零业务读取前置条件。

## 2. 逐项表依赖核对

- A：矩阵15张表名称与Manifest 0.2.4 get_groups_v2 15张表完全匹配。11张基础业务表的列契约与manifest一致；4张candidate 002表由candidate migration列定义补足。所有current runtime status仍UNKNOWN。
- app_card_group_mappings：A标记optional=true正确；candidate migration完整列为id/card_id/admin_user_id/group_id/status/created_at/updated_at/removed_at；GET V2查询依赖card_id/admin_user_id/group_id/status。当前真实D1是否存在及列结构仍未知。
- B：ACK实际业务依赖6张表：app_entitlements、app_free_grants、app_admin_catalog_state、app_admin_catalog_events、app_device_admin_sync_state、app_device_catalog_event_acks；另需003 H2/H3两个冲突guard。它不直接读取app_groups、node_records、subscription_sources、source_approvals或app_card_group_mappings。
- C：owner-transfer manifest闭包11张表：app_cards、app_users、user_sessions、app_entitlements、app_groups、app_card_group_mappings、app_card_group_mapping_history、app_admin_catalog_state、app_admin_catalog_events、app_card_owner_transfer_requests、admin_audit_events。它不直接读取GET V2的node/source tables或device ACK tables。
- A/B/C共享事件核心为app_admin_catalog_state与app_admin_catalog_events；候选002相关generation guard/advance、append-only及state guard trigger必须按各能力合同验证。

## 3. optional app_card_group_mappings语义

静态源码核对Worker.js 6159-6199及6410-6454：
- 表存在且查询成功：cardGroupsReady=true，CARD分组加入结果。
- V2活跃entitlement路径中表缺失、列不兼容或查询异常：cardGroupsError=true；appCatalogV2Response将snapshot_complete置false（6050-6058）。
- 因此它不应阻断非CARD核心目录的schema子能力，但会阻断该次V2完整权威快照；客户端必须保留last-known-good，不能把缺失CARD组当删除。
- 仅FREE/无活跃CARD entitlement的V2响应不执行CARD映射查询，不应因映射表不存在而被错误判定缺失CARD数据。
- legacy响应可以继续返回public/assigned/FREE组；不应据此宣称V2 CARD目录完整。
- 同一表对C owner-transfer、用户卡密分组管理和超级管理员历史接口是必需依赖，不可把A的optional属性全局传播到这些能力。

## 4. B/C继承关系修正

v0.1.1将B/C都写成inherits=A_catalog_v2，容易造成错误的全GET业务依赖传播。实际handler静态SQL显示：
- B POST /api/app/groups/ack只使用6张ACK依赖表和verifyEntToken；不需要GET V2的groups/nodes/sources/card mapping查询表。
- C POST /api/super/app-cards/:cardId/transfer-owner使用11张owner-transfer表及共享catalog state/events；不需要GET V2 node/source/ACK表。
- v0.1.2将共享catalog event store抽象为app_admin_catalog_state + app_admin_catalog_events及其核心generation/append-only triggers；A/B/C按各自路由依赖闭包组合。
- 如果产品设计另有“部署/启用B或C必须先完整启用A GET route”的强制业务政策，应单独明确为产品依赖，不应伪装成SQL表依赖。

## 5. Readiness gate准确入口

| 能力 | HTTP入口 | 函数 | gate必须早于 |
|---|---|---|---|
| A | GET /api/app/groups?schema_version=2 | appGroupsForDeviceV2 | Worker.js:6069首个业务SELECT；并早于6123首次state INSERT |
| B | POST /api/app/groups/ack | appGroupsAckForDevice | Worker.js:6495首个entitlement SELECT；并早于6517首次state INSERT |
| C | POST /api/super/app-cards/:cardId/transfer-owner | superAppCardOwnerTransferRoute -> adapter.transfer | Worker.js:4445调用adapter；adapter 66-70先readRequest，73-89才查表名 |
| CARD admin | GET/PUT /api/user/app-cards/:cardId/groups | userAppCardGroupsRoute | Worker.js:4378表名检查之前 |
| CARD history | GET /api/super/app-cards/:cardId/groups/history | superAppCardGroupHistoryRoute | Worker.js:4480表名检查之前 |

补充：/api/app/groups wrapper在Worker.js:6273-6279仅当schema_version=2时dispatch到V2 handler；legacy请求不得被V2 gate误伤。readiness必须是纯只读schema gate，不能调用readAppCatalogGenerations，也不能自动修复/初始化。

## 6. 外部依赖

GET V2和ACK通过verifyEntToken -> entToken进行HMAC验证；静态源码使用env.APP_HMAC_SECRET，缺省回退env.SESSION_PEPPER，最小长度32（Worker.js:4853-4869）。这是外部运行配置，不是数据库schema；本批没有读取任何Secret值。

## 7. 其他门禁

- node_sync_logs.trigger_kind/duration_ms/missing_nodes仍属于Worker sync-route compatibility gate，不属于GET V2 catalog A/B/C依赖。
- Worker overall deploy必须按确切bundle内routes求gate合取，并额外具备独立部署授权与健康检查证据。
- CARD group admin/history路径自己的3表检查仍只是table-name preflight，不证明columns/indexes/FKs/triggers。
- /api/super/schema-status的APP_SCHEMA_DIAGNOSTIC_TABLES只是诊断观察列表，不能作为能力readiness gate或列结构证明。

## 8. 测试与验证

- 读取并解析Matrix v0.1.1、Manifest 0.2.4；确认A 15张依赖表名称集合完全一致。
- 对Worker49、CARD group admin adapter、owner-transfer adapter进行只读源码定位，记录当前blob SHA与路由/函数行号。
- 新矩阵v0.1.2写入前通过JSON.parse语法解析；不是JSON Schema验证。
- 未运行Node/SQLite/Miniflare/workerd/CI；未执行SQL/PRAGMA；未连接Staging/Production D1；未读取Secrets/bindings；未创建密钥；未修改Worker/API/APP/DDL/tests/workflow；未merge/cherry-pick/deploy。
- 当前真实D1 schema仍UNKNOWN；A/B/C readiness未实现/未证明；Worker sync-route仍BLOCKED。

## 9. 下一批

第732批建议：对v0.1.2做独立反向核对，重点审查B/C路由依赖是否完整、shared catalog trigger集合是否准确、A optional mapping degraded状态传播是否存在误报；同时将route gate映射到精确bundle route inventory，但不修改源码。Batch77 default-deny持续。

## 10. 回滚

本批只新增v0.1.2矩阵、审计报告、会话/进度/接手文档。保留v0.1.1原件；回滚仅需revert本批文档提交，无数据库回滚事项。