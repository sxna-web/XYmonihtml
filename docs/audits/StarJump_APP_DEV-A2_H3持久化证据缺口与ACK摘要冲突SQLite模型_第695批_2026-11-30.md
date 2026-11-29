# 第695批｜APP DEV-A2 H3持久化证据缺口与ACK摘要冲突SQLite模型

- 日期：2026-11-30
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-695
- 性质：DEV-A2归档证据复核 + 临时内存SQLite语义模型；不改业务代码/测试/DDL
- main起始HEAD：`fec5fd58cb9503bb00da83c8a13423bb49662195`
- Worker候选HEAD：`45fab8d9034f32651a862c93569e14db6b943c69`
- APP候选HEAD：`bcb4a9b42ea59c59e734a20dfb48cca29ec58c89`
- DEV-A2实施记录blob：`131ec920c7fd8dd626f36c04663fdb26bce068a9`
- DEV-A2 README blob：`ff986ab188b8a2ce9fc77e5bca6c90f2ffb48410`
- Worker.js blob：`5d766c2d9c4901aa894839a6645096f1bd6de9b8`

## 1. 本批结论

**APP DEV-A2 文档证明了“墓碑清理后可重试ACK”，但没有证明H3 result_hash本身被持久化，也没有说明进程重启后如何保证相同event复用同一个result_hash。**

这不是证明APP一定没有持久化hash；而是当前可读证据不足，不能据此启用Worker异hash409。

DEV-A2 ZIP/PATCH本体仍不可读：main的DEV-A2目录仅README；APP候选分支树376 entries，无Kotlin源码。README列出的大小/SHA为预期归档信息，不是ZIP/PATCH本体已在GitHub可读的证据。未重复扫描旧分支/旧PR/Library，也未要求用户重新上传。

## 2. DEV-A2文档实际能证明什么

读取：
- `docs/app/versions/6.00.50/APP_动态分组A+B_DEV-A2_APP动态同步主链路实施记录_2026-11-29.md`
- `docs/handoffs/sessions/2026-11-29-664-app-dev-a2-dynamic-sync.md`
- `app/versions/6.00.50/DEV-A2/README.md`

文档明确记载：
1. Room v10增加管理员作用域远端分组、远端节点、管理员同步代次、待清理墓碑映射表；v9→v10为增量迁移。
2. 分组、节点、代次、墓碑在同一个Room transaction原子提交；完整快照成功提交后才发送generation ACK。
3. WorkManager执行延迟墓碑清理；清理后ACK可重试；本地ACK只在服务端确认后标记。
4. ACK最多100条分批；每批服务端成功后才标记本地ACK。
5. 过期授权scope只用于24小时清理和已应用墓碑ACK，不恢复CARD节点读取权限。

文档没有给出：
- H3 canonical input/bytes及canonicalization version；
- result_hash写入哪个Room entity/table/column；
- 清理结果状态如何持久化（已删除/原本不存在/被新generation替代/被保留）；
- APP重启后pending ACK从哪里恢复、是否复用同一result_hash；
- 同一event重试时是否可能因本地状态变化重新计算不同摘要；
- ACK响应中如何将event逐条标记成功，或如何处理整批失败后部分已存在的旧ACK。

所以只能确认“有墓碑映射、清理后重试ACK的设计陈述”，不能确认“稳定H3摘要跨重启持久化”。

## 3. DEV-A2源码可读性边界

- main tree的`app/versions/6.00.50/DEV-A2/`只有README.md。
- APP候选branch `bcb4a9b42ea59c59e734a20dfb48cca29ec58c89`递归tree 376 entries、truncated=false；未见Kotlin/Java源码、DEV-A2 ZIP/PATCH文件。
- APP候选分支现存内容不能提供DEV-A2 H3实现证据。
- 不将原始6.00.50基线或DEV-A1源码外推为DEV-A2。
- 未下载/解压/复算DEV-A2 ZIP/PATCH；没有新Artifact线索，不重复旧路径搜索。

## 4. Worker当前实现复核

候选Worker `appGroupsAckForDevice()`：
- 对event逐条查询事件身份、授权scope、tombstone类型、generation、delete_after。
- 在一个`db.batch(statements)`中放入applied-generation状态断言/UPSERT、event deadline断言、设备applied_generation断言和ACK INSERT。
- ACK写入为`INSERT OR IGNORE`，唯一键候选DDL为`(device_id,event_id)`。
- 既有ACK的result_hash没有在handler中读取/比较。
- 同event不同result_hash重放会忽略新INSERT，保留首个hash，最终仍返回成功。
- 返回`ack_count: acks.length`，不是新增行数/逐event回执。
- 现有integration mock只维护device/event Set key，不保留result_hash。

## 5. 临时SQLite模型（本地内存、合成表）

使用Python sqlite3在内存中建立最小events/sync_state/acks三表，模拟候选主键(device_id,event_id)、复合事件身份引用和INSERT OR IGNORE。另模拟“同batch先做摘要冲突断言，再插入新event”的候选事务语义。

<PRIVATE_MODEL_RESULTS>
- T1：首次写入 + 同hash重放，最终1条ACK且hash不变：PASS。
- T2：当前INSERT OR IGNORE下异hash重放静默忽略，首次hash保留：PASS（复现缺口）。
- T3：候选hash一致性门禁下，同hash重放幂等成功：PASS。
- T4：候选hash冲突与新event混合在同一事务时，冲突使整批回滚，新event没有残留：PASS。
- 合计：4/4模型断言通过。
</PRIVATE_MODEL_RESULTS>

边界：
- 这是本地临时Python内存SQLite合成模型，不是仓库自动化测试，不是完整候选migration运行，不是D1 batch/Cloudflare Worker runtime验证。
- T3/T4仅证明候选语义模型可表达目标约束，不证明实际D1并发/事务/约束错误映射。
- 未新增/提交测试代码，未修改Worker mock。

## 6. 下一步推荐设计（未实施）

### 6.1 APP端H3最小持久化契约

建议APP在Room中为每个精确event保存不可变ACK任务记录，至少包含：
- device scope（若本地设备标识已绑定，可由父表引用）；
- admin_user_id；
- event_id；
- generation；
- resource_type/group_id/node_id；
- delete_after；
- cleanup_outcome枚举及必要的稳定结果细节；
- canonicalization_version；
- result_hash；
- pending/sent/confirmed状态；
- created_at/last_attempt_at/attempt_count/last_error。

要求：
1. 清理结果与H3 hash在同一个Room transaction中固定。
2. WorkManager只读取持久化的hash，不在重试时重新构造可变输入。
3. 网络失败/进程终止/服务端超时均保留同一event/hash待重试。
4. 只有服务端明确确认该event（或明确的整批确认契约）后才标记confirmed。
5. 同event同hash重试不改变本地记录；若清理结果确实需要纠正，应创建明确的新协议事件/版本，而不是悄悄改写已发出的hash。
6. ACK batch失败后所有未获确认event继续pending；已存在服务端ACK的事件必须能以相同hash重放。
7. 不将原始手动节点或共享node_records误计为已删除结果。

这是一份待APP源码验证的设计清单，不是已确认Room schema。

### 6.2 Worker端候选改动门槛

在APP持久化实现可读且兼容策略确认后，才考虑：
- 同一batch内增加已有ACK身份/hash一致性断言；
- 相同hash允许幂等重放；
- 异hash返回明确冲突码并回滚整批；
- 保留ACK append-only，不更新旧hash；
- 明确ack_count只代表请求数，或设计逐event结果回执。

不能只在batch前SELECT已有ACK再判断，因为并发请求存在TOCTOU竞态；冲突门禁必须位于同一原子写入边界。具体SQL须在D1兼容测试与Worker异常映射评审后再写。

### 6.3 H2独立处理

同generation的snapshot_hash覆盖问题仍独立挂账。不得把H2同代异hash规则与H3 event hash冲突混为一项修复。

## 7. 测试矩阵补充

在第694批A1–A14基础上，建议增加：
- H3-15：Room提交清理结果和hash后，模拟进程崩溃，再恢复pending ACK，hash字节完全一致。
- H3-16：清理任务重复执行，outcome不变，hash不变。
- H3-17：清理后本地资源已被更高generation upsert替代，按明确outcome生成稳定摘要，不误删新资源。
- H3-18：多个管理员相同group/node名称但不同ID，结果摘要不串scope。
- H3-19：一个ACK batch包含旧的confirmed event和新的pending event；服务端整批失败后，APP状态不提前确认。
- H3-20：Worker已写入ACK但HTTP响应丢失；APP用同hash重放，服务端确认已存在记录。
- H3-21：设备更换/数据库恢复/备份回滚后，pending event与设备scope的恢复规则明确；不允许将其他设备ACK误重放到当前设备。
- H3-22：canonicalization version升级时旧pending event仍按原版本hash重试，不被新版本算法重算。

## 8. 本批验证范围

- DEV-A2实施文档/README/会话记录：已读取。
- APP分支与main DEV-A2目录：已核验当前树元数据。
- Worker ACK源码：已复核。
- 本地内存SQLite模型：4/4断言通过。
- 未运行仓库Node/SQLite测试或GitHub Actions；未运行Android Gradle/Room instrumentation/真机。
- 未连接真实D1/Worker runtime/Staging/生产；未修改业务代码、测试、DDL/DML、Secrets/bindings；未merge/deploy。

## 9. 下一批优先事项

1. 不重复扫描已确认无变化的DEV-A2路径；若出现新Artifact/上传文件线索，再核验文件本体。
2. 若无新源码，继续完善H3 Room持久化字段/状态机与H3-15..22测试规格，并单独维护H2问题。
3. 可先设计一个纯离线、可运行的hash-aware mock test patch，但提交到Worker候选分支前先保证mock能保存hash、模拟唯一键冲突和batch atomic rollback；不改变实际handler语义。
4. 只有APP端持久化兼容证明成立后，才提Worker异hash冲突实现。
5. 保持候选分支，不merge/deploy，不操作真实D1。

## 10. 回滚

本批仅新增/更新文档。内存模型未落库；无业务数据影响。若文档错误，revert本批文档提交即可。
