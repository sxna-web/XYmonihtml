# 第754批｜严格Schema与H2回执行为向量扩展审计

- 日期：2026-11-30
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-754
- 状态：SCHEMA_CANDIDATE_UPDATED / FIXTURE_STATIC_CHECK_PASS / P2_BLOCKED / NO_APP_WORKER_CODE_CHANGE
- 归档分支：main
- 起始main HEAD：f7bbf855b9464d92007bef93e2309afa2b670aa3

## 1. 本批范围
按第753批建议，收紧H1/H3 hash vector schema、收紧H2 receipt behavior schema，并补充H2代次回退、Room事务失败、进程重启重放三个行为场景。仅修改协议文档/schema/fixtures，不修改APP/Worker业务代码、API、DDL、Room migration、workflow或Secrets。

## 2. 文件变更
1. 更新 `docs/protocols/app-groups-v2/hash-vectors/vector.schema.json`
   - H1/H3 input使用独立封闭结构。
   - group/node/evidence对象关闭额外字段。
   - H1 generation、node port、H3 generation限制为非负JS safe integer。
   - H3 group tombstone要求node_id=null；node tombstone要求有效node_id。
   - blob SHA：`7fadbe16579370847e2ae68b45851a138b8894fe`。
2. 更新 `docs/protocols/app-groups-v2/receipt-vectors/receipt-vector.schema.json`
   - input、prior_receipt、expected_behavior、evidence均关闭额外字段。
   - 加入事务失败不写回执/不ACK与重启后重放行为的条件结构。
   - blob SHA：`58b8f378a519dea79671a5c8491c8ee32eed58fb`。
3. 新增pending H2 fixtures：
   - H2-05 generation regression：`bf373d9f2401fdec73ec966b17bc18a6cefcd254`
   - H2-06 Room rollback/no receipt/no ACK：`e77c0e40d6552d398380f8fef44fb854af368f57`
   - H2-07 restart replay：`6a80711b841902952b6ee00b4a3dcb3ad30f71c3`
4. 更新 `receipt-vectors/README.md`、协议README与P2候选协议文档，明确新向量和验证边界。

## 3. 测试与验证
- 两份schema均可解析为JSON。
- H1-01..04、H3-01/03/04、H2-01..07，共14/14 active fixtures通过本批自编关键schema规则检查。
- 5项负面变异检查全部被拒绝：H1 input未知字段、H3 group/node_id错配、H2 prior_receipt未知字段、H2 rollback却ACK、H2向量ID前缀错误。
- 本批校验器覆盖schema中实际使用的关键关键字与本地引用（$ref、oneOf、allOf、if/then、not、anyOf、contains、required、additionalProperties、type、enum、const、pattern、min/max、uniqueItems等）。
- **未运行官方JSON Schema Draft 2020-12 validator或meta-schema check**；不得称为官方规范完整验证。
- H1/H3中顶层与嵌套admin_user_id相等、canonical排序、JCS/UTF-8、原始JSON数字词法等跨字段/语义规则仍需APP/Worker实现测试证明，JSON Schema本身不能证明这些语义。

## 4. 未完成与风险
- 14项fixture全部仍为 `pending_cross_implementation`；没有任何APP/Worker双端verified证据。
- H2-06/07只是行为输入/预期定义，不代表Room事务和WorkManager重放已经实现。
- H2服务端同代异hash覆盖、H3 event异hash冲突保护与旧客户端能力协商仍有第753批阻塞。
- APP整数词法、Chain raw BLOB strict scan、跨进程SelectionCoordinator、Room canonical bytes outbox未解决。
- P2仍BLOCKED / NOT FROZEN；H3清理继续禁止实施。

## 5. 回滚
本批仅修改协议文档与新增pending fixture。若发现schema规则与正式协议冲突，可按本报告所列文件逐个恢复到本批前blob版本；不涉及数据库或运行时数据回滚。

## 6. 安全边界
未连接真实D1；未执行SQL/PRAGMA/DDL/DML；未读取Secrets/bindings；未运行Worker runtime/真实APP；未部署、未merge、未cherry-pick；未覆盖原始ZIP或DEV-A1归档。
