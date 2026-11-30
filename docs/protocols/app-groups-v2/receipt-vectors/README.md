# APP Groups V2｜H2 应用代次回执行为向量

状态：行为测试输入模板，不是hash向量，不生成H2独立canonical bytes或SHA-256。

## 目的

H2只记录设备对某管理员某generation已成功应用H1目录快照的回执。逻辑身份为：

- device_id
- admin_user_id
- generation
- snapshot_hash（H1的64位小写SHA-256）

H2不计算第二个摘要。APP仅在完整快照的Room事务成功commit后提交回执；服务端按设备、管理员、代次与H1摘要执行幂等/冲突规则。

## 文件

- receipt-vector.schema.json：H2行为fixture schema。
- pending/H2-01.json：首次接受回执。
- pending/H2-02.json：同值重复提交，幂等no-op。
- pending/H2-03.json：不同设备隔离。
- pending/H2-04.json：同设备/管理员/代次、不同H1摘要冲突，不得覆盖。

## 验证要求

- H2行为向量保持pending，直到APP和Worker真实实现及测试均有独立证据。
- 测试覆盖事务失败不推进、generation单调、重启/响应丢失后重放同一回执、旧客户端能力兼容。
- H2 verified只证明回执行为测试通过，不要求expected_canonical_bytes_hex或expected_sha256。
- H1目录摘要本身仍由H1哈希向量验证；不得把H2行为通过误报为H1/H2/H3整体冻结。

## 安全边界

仅使用合成device/admin ID与合成H1摘要；不得放入真实token、卡密或用户数据。


## 第754批补充（2026-11-30）

- pending/H2-05.json：generation regression，低代不得覆盖高代。
- pending/H2-06.json：Room事务失败/回滚，不持久化回执、不发送ACK。
- pending/H2-07.json：事务提交后响应丢失并重启，重放完全相同的generation/H1摘要。
- Schema已收紧：input、prior_receipt、expected_behavior及evidence均关闭未知字段；成功回执与事务失败场景使用不同的条件约束。
- 三个新fixture均为合成数据，保持pending；没有APP/Worker双端测试证据，不得标记verified。
