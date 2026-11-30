# APP Groups V2｜H1/H2/H3 双端固定向量目录规范

状态：规范模板，摘要算法与字段尚未冻结。此目录不包含猜测的golden hash。

## 目录约定

- `vector.schema.json`：每个固定向量的JSON Schema（Draft 2020-12）。
- 后续按摘要类型拆分：`H1/`、`H2/`、`H3/`；每个测试场景一个独立JSON文件。
- APP与Worker必须读取同一份语义输入fixture，但各自独立执行canonicalizer；不能让一端直接复用另一端输出的hash作为验证。
- 只有双端逐字节输出完全一致，且测试证据可追溯到真实源码提交，才可把fixture状态标记为`verified`。

## fixture字段

- `vector_id`：稳定唯一编号，前缀必须与`hash_kind`一致。
- `hash_kind`：H1目录内容、H2设备代次回执或H3墓碑清理结果。
- `status`：初始为`pending_cross_implementation`；双端验证完成后才可改为`verified`。
- `canonicalization_version`：未冻结时必须为`null`；不得预先编造v1或其他版本号。
- `input`：原始语义输入，保留JSON类型。禁止在fixture里提前排序、归一化或过滤，除非协议规范明确要求输入层这样做。
- `expected_canonical_bytes_hex`：只有双端验证后才填写；表示canonicalizer实际输出的原始字节，不是JSON字符串的二次编码。
- `expected_sha256`：只有双端验证后才填写；必须对`expected_canonical_bytes_hex`解码后的原始字节计算。
- `evidence`：verified必须至少有APP与Worker两条独立证据，分别记录commit、源码、测试和验证时间。

## 固定向量最小覆盖

### H1
1. 同一目录重复计算。
2. group/node输入顺序变化。
3. null、缺字段、空字符串、默认值。
4. Unicode组合字符与规范化边界。
5. 数字与数字字符串、整数边界。
6. URI大小写、百分号编码、空格。
7. server_time/request_id变化不影响摘要（仅在最终白名单确认排除后）。
8. 其他管理员目录变化不影响当前管理员摘要。
9. 当前管理员可见目录字段变化应按协议改变摘要。

### H2
1. 同设备/管理员/代次同摘要重试。
2. 同代不同摘要。
3. 更高代推进、低代回退。
4. Room事务失败、HTTP响应丢失、进程重启。
5. 两个管理员同代隔离、多个设备隔离。

### H3
1. tombstone精确删除。
2. 资源已不存在。
3. 更高代已恢复同资源。
4. 同名不同ID、多管理员同名资源。
5. 24小时截止前后。
6. cleanup与hash持久化事务失败。
7. WorkManager重复执行与进程重启。
8. canonicalizer升级后旧pending事件重放。
9. 服务端已写入但响应丢失后的同hash重放。
10. 100项分批与部分批次恢复。

## 验证门槛

- H1/H2/H3分别定义domain separation、字段白名单、排序键、UTF-8/Unicode、null/缺失、数字、URI与字节编码。
- 双端使用相同输入fixture，分别输出canonical bytes；先比较字节，再比较SHA-256。
- 任何一端源码路径、commit或测试缺失，fixture不得标记verified。
- 文档样例、mock、SQLite-only或手工计算只能作为辅助证据，不能替代APP真实实现与Worker实现的双端测试。
- 不得把服务端对64位hex格式的校验描述为服务端重新计算并验证了摘要内容。
- 不得因向量规范存在就推断DEV-A2已经实现hash持久化；APP-E07/E08仍需真实源码证据。

## 安全边界

本目录不存放真实授权token、卡密、订阅URL、私钥或生产用户数据。fixture只使用合成、无秘密的最小输入。


## 第741批补充

P2 候选协议文档：`../P2-H1-H2-H3-Canonicalization-and-Transport-Candidate-v0.1.md`

Pending 语义输入向量：
- `pending/H1-01.json` 至 `pending/H1-04.json`
- `pending/H2-01.json` 至 `pending/H2-04.json`
- `pending/H3-01.json` 至 `pending/H3-05.json`

负向拒绝样例：`../rejection-cases.md`

这些 fixture 当前全部为 `pending_cross_implementation` 且 `canonicalization_version=null`；没有 expected canonical bytes/SHA，也没有 APP/Worker 双端证据。不得将 pending 文件称为 golden vector 或 verified。
