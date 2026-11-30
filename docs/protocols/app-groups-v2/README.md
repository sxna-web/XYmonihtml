# APP Groups V2 协议文档入口

- [P2 H1/H2/H3 摘要与凭证传输协议候选 v0.1](P2-H1-H2-H3-Canonicalization-and-Transport-Candidate-v0.1.md)
- [H1/H2/H3 固定向量目录规范](hash-vectors/README.md)
- [Pending 语义输入向量](hash-vectors/pending/)

当前状态：协议候选待双端源码实现与独立复算；所有向量均为 pending，未生成/声称任何 golden SHA。
- [Canonicalization / Transport 负向拒绝样例](rejection-cases.md)

- [H3清理状态机与Room事务/Outbox候选设计（第744批）](P2-H1-H2-H3-Canonicalization-and-Transport-Candidate-v0.1.md#13-第744批补充h3持久化状态机room事务与ack-outbox候选设计)


## 第752批向量目录调整

- H1/H3 SHA-256哈希向量：`hash-vectors/README.md`，schema仅接受H1/H3。
- H2应用代次回执行为向量：`receipt-vectors/README.md`，不生成独立H2 SHA。
- H3首次缺失精确remote mapping：`blocked_by_mapping_conflict`，不得新生成already_absent成功回执；见`rejection-cases.md`。


## 第754批Schema与H2行为向量更新（2026-11-30）

- H1/H3：hash-vectors/vector.schema.json 已改为严格 H1/H3 input 分支，group/node/evidence 对象关闭额外字段；generation/port限制为非负 JS safe integer；H3 group/node 与 node_id 关系按资源类型校验。
- H2：receipt-vectors/receipt-vector.schema.json 已关闭 input/prior_receipt/expected_behavior/evidence 的额外字段，并增加事务失败无回执无ACK与重启重放行为。
- 新增 pending H2-05（generation regression）、H2-06（Room rollback/no receipt/no ACK）、H2-07（restart replay）。所有行为fixture仍pending，未声称双端验证。
- 本批14项active fixtures通过本地关键schema规则校验；另有5项负面变异样例均被拒绝。该校验器覆盖当前使用的schema关键约束，但不是官方Draft 2020-12完整validator。


## 第755批｜官方Schema验证入口（2026-11-30）

- 新增官方Draft 2020-12验证脚本：`tools/protocol_validation/app_groups_v2/validate_schemas.py`。
- 新增GitHub Actions：`.github/workflows/app-groups-v2-schema-validation.yml`；使用固定版本`jsonschema==4.26.0`，校验两份Schema meta-schema、14个active fixtures及5项负向变异。
- workflow已写入并read-back；实际Actions run结果尚未取得，不能标记官方校验通过。
- Schema结构通过不代表H1跨字段/JCS语义、H2回执状态机、H3真实清理/ACK事务通过；所有双端向量继续pending。


## 第769批H1响应语义与Schema对齐（2026-11-30）

- 修正H1 schema此前遗漏Worker/APP都支持的FREE组mode；增加mode/free一致性与locked=true约束。
- node port收紧为1..65535/null；node.name与APP nullable DTO对齐；node.uri收紧为必需非空无空白字符串；ID格式与APP/Worker边界对齐。
- H1-01..04更新为Worker当前支持的VLESS URI结构；新增pending H1-05覆盖FREE组。
- 官方Schema validator预期覆盖8项H1/H3 + 7项H2（共15项）与11项负向变异。待GitHub Actions实际结果；所有向量仍pending，未产生golden SHA。


## 第769批官方Schema验证结果（2026-11-30）

- Actions Run #15（46449965754）SUCCESS：2份Draft 2020-12 schema meta-check通过；15项active fixtures通过；11项schema负向变异与4项H1语义负向测试通过。
- 这只证明fixture结构/已编码语义约束通过；所有向量继续pending，未生成canonical bytes/SHA，未冻结H1/H2/H3。

- [H1 Canonicalization Profile Candidate v1](H1-CANONICALIZATION-PROFILE-CANDIDATE-v1.md)
- [H1 Canonicalization v1实施契约与双端测试入口候选](H1-CANONICALIZATION-V1-IMPLEMENTATION-CONTRACT-CANDIDATE.md)
