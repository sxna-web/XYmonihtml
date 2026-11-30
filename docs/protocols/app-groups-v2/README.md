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
