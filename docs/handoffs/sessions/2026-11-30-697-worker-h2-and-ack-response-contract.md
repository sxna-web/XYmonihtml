# 第697批会话记录｜Worker49 H2同代摘要与ACK逐事件响应契约

- 日期：2026-11-30
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-697
- 对应报告：`docs/audits/StarJump_Worker49_H2同代快照摘要与ACK逐事件响应契约审计_第697批_2026-11-30.md`
- main起始HEAD：`26866782df7dd45008a2c3fffa953d1b90fed3b7`
- Worker候选起始HEAD：`5e46f294fa07752633159dfe267a80562484a923`
- Worker候选最终HEAD：`537a2fa4108f815b9b654bf776d010b085b34edf`
- APP候选HEAD：`bcb4a9b42ea59c59e734a20dfb48cca29ec58c89`（未修改）

## 1. 读取与核对

- 读取AGENTS、README、功能基线、总进度、可靠性方案、最新AI接手卡、第696批报告/会话。
- 核对main与Worker/APP候选分支HEAD。
- 读取Worker49 `appGroupsAckForDevice()`、integration mock、V2统一API协议和`APP-GROUP-SYNC-002.sql`候选DDL。
- 本轮没有新的DEV-A2二进制/源码线索；不重复旧搜索、不要求用户重传。

## 2. 实际源码结论

- H2 applied-generation upsert的冲突条件是同(device,admin)下excluded generation >= existing generation；因此同generation允许snapshot_hash覆盖，更高generation可推进，较低generation由batch assertion阻止。
- 该行为是否构成协议缺陷需结合H1/H2摘要输入及APP稳定重试语义判断；尚未冻结，不改变handler。
- ACK请求内重复event_id返回400 DUPLICATE_ACK_EVENT。
- ACK写入INSERT OR IGNORE，按device/event唯一键；异hash重放保留首次hash但当前仍可能成功。
- 成功响应仅device_id/applied_admin_count/ack_count；ack_count=请求acks数组长度，没有逐event结果/inserted/conflict receipt。
- 应用代次与event ACK同一db.batch；当前mock仅有限模拟原子回滚。

## 3. 实际修改

仅修改候选分支：
`backend/worker/V2.5-DEV-B1-CORE-AUTH-49/worker-handler.integration.test.mjs`

- 新增deviceAdminSyncState Map模拟H2 upsert。
- 新增同generation异snapshot_hash覆盖测试。
- 新增请求内重复event_id拒绝测试。
- 新增ACK response仅聚合字段、无逐event receipt测试。
- 保留第696批三项ACK hash-aware测试。
- 无Worker.js/APP/DDL/API/Secrets/D1修改。

## 4. CI、失败和修复

第一次提交HEAD `ee26351abfa1906b92d2b27af5c657fc2da73399`：
- Worker run `46289021854`失败：156项中155通过，1项测试断言错误。
- 原因：重复event输入返回400及错误码均正确，但mock还记录非ACK batch，故断言整个db.batches为空过宽。
- 修复：只断言没有包含ACK INSERT的batch。

最终HEAD `537a2fa4108f815b9b654bf776d010b085b34edf`：
- Worker Auth49 Run `46289101899` / Job `141428370763` SUCCESS。
- Worker syntax PASS；adapter syntax PASS；adapter tests 15/15；handler integration 156/156 PASS，0 fail、0 skipped。
- Lifecycle V2 workflow Run `46289101910` / Job `141428370528` SUCCESS。
- 两个run均与最终候选HEAD匹配。

## 5. 边界与下一步

- 测试是GitHub Actions Node/mock与隔离SQLite workflow，不是实际D1/Worker runtime/APP/Room/真机验证。
- 无真实D1 DDL/DML、无部署、无merge、无Secrets/bindings改动。
- 下一批：形成H1/H2/H3跨端冻结的最小证据清单和ACK逐事件回执向后兼容提案；DEV-A2源码无新证据前不实施异hash409或同代异hash409。
- 回滚：revert本批测试两个commit或恢复起始HEAD；无线上数据影响。
- 用户无需操作，无需重新上传。
