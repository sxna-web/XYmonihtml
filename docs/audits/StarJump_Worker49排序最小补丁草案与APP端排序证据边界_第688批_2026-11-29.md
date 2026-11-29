# 第688批｜Worker49排序修复最小补丁草案与APP端排序证据边界

- 日期：2026-11-29
- Worker候选分支：`feature/starjump-worker-dynamic-groups-ab`
- Worker HEAD：`f5bf5c02b71c4dc381e72531da4ec3bf09573b40`
- Worker.js blob：`8b91ea34c185c80d855fb9670ed21b3e44ef8d2e`
- integration test blob：`709ca3d316a5de69bc0f19b57cbd78fa205aa7de`
- APP 6.00.50 动态分组分支：`feature/starjump-app-650-dynamic-groups-ab`，HEAD `bcb4a9b42ea59c59e734a20dfb48cca29ec58c89`
- 本批状态：精确补丁草案与证据边界；未改业务代码/测试。

## 1. APP是否会二次排序：本轮可证实范围

检查 APP 分支递归 Git tree（376 entries，truncated=false）：
- 没有 `app/src/` 或 `app/starjump_work/` 源码目录；
- 仅看到版本说明、workflow、审计/设计文档等；
- DEV-A2归档目录仍只有README，不能读取实际 Kotlin DAO/Repository/ViewModel/UI排序实现。

设计文档要求分组以admin_user_id + server_group_id身份隔离，节点以admin_user_id + server_group_id + server_node_id为身份；展示编号不能作为身份。但设计文档不等于真实客户端是否按sort/name/id重新排序的代码证据。

因此结论：**APP二次排序行为未知**。不能声称APP保留服务端顺序，也不能声称APP会自行排序。实施Worker tie-break前应先读取DEV-A2可读源码；若短期不可读，只能将Worker排序修复作为服务端响应确定性改进独立评估，并保留“客户端顺序兼容未验证”风险。

## 2. 最小SQL补丁草案（只增ORDER BY最终键）

不改SELECT字段、JOIN、WHERE、授权scope、LIMIT、响应DTO、generation或D1结构。

| 位置 | 当前排序 | 候选追加 |
|---|---|---|
| `groupNodeList()` Worker.js:5677 | `n.name ASC` | `, n.id ASC` |
| V2 public/assigned :6153-6155 | admin、mode priority、sort、created_at | `, g.id ASC` |
| V2 CARD :6188 | admin、sort、created_at、card_id | `, g.id ASC, m.card_id ASC, e.id ASC`（card_id已存在；保留顺序并追加group ID与entitlement ID） |
| V2 FREE :6205 | sort、created_at | `, id ASC` |
| V2 expired/FREE-only :6245 | sort、created_at | `, id ASC` |
| V2 tombstones :6035 | admin、generation | `, e.event_id ASC` |
| legacy public/assigned :6371-6373 | admin、mode priority、sort、created_at | `, g.id ASC` |
| legacy FREE :6405 | admin、sort、created_at | `, id ASC` |
| legacy CARD :6439 | admin、sort、created_at、card_id | `, g.id ASC, m.card_id ASC, e.id ASC` |

说明：
- 节点建议保留现有 `n.name ASC` 的SQLite默认collation，不额外引入 `COLLATE BINARY`，避免改变既有名称排序规则；只追加 `n.id ASC`。
- CARD query 中 `m.card_id` 已在ORDER BY中；建议将group ID放在card_id前作为不同组稳定键，entitlement ID最后用于同组同卡多条entitlement行的稳定顺序。addGroup仍按group identity聚合，不改变CARD provenance去重与JS sort。
- FREE业务规则每管理员唯一分组，但SQL仍追加ID以防历史/异常数据导致相同排序键并列。
- Tombstone按event_id tie-break，不改变未ACK/supersede过滤和delete_after。

## 3. 回归测试补丁草案

### T1 节点同名排序
- fixture: 同一group下节点name均为`Tokyo`，ID分别`node-b`、`node-a`；反转mock返回顺序。
- 断言：SQL含`ORDER BY n.name ASC, n.id ASC LIMIT 2001`；真实SQL执行时响应节点ID为node-a、node-b。
- 另建2001条同名节点，断言前2000条按ID确定，`nodes_complete=false`，第2001条不返回。
- 注意：只对SQL字符串断言 + 固定mock数组不等于SQLite执行排序；建议增加使用同一Worker查询函数的SQLite兼容集成测试，或至少在CI的SQLite harness执行相同SQL。

### T2 V2 groups稳定排序
- public/assigned fixture：同admin、同mode、同sort、同created_at，group ID g-b/g-a；SQL执行后g-a在前。
- CARD fixture：两个group同sort/created_at、相同card_id，group ID排序；同组多card与多entitlement确保只产生一个group对象，card_ids/entitlement_ids仍去重并字典序排列。
- FREE与expired/FREE-only fixture：同sort/created_at时以ID稳定排序；不得改变FREE开关与grant scope。

### T3 tombstone稳定排序
- 同一admin、同generation多个event_id，SQL执行后event_id升序。
- 同时保留过滤测试：已ACK事件不出现；被更高generation同资源upsert supersede的旧tombstone不出现；不同admin事件隔离。

### T4 legacy路径
- legacy public/assigned、FREE、CARD各自验证最终ID排序键。
- 旧GET响应字段和授权范围不变；不把V2 tombstone字段带入legacy DTO。

### mockDb调整要点
- 当前mockDb的all()需对以上SQL新增明确的query dispatch；不能让这些查询落入通用空结果。
- 对SQL tie-break断言，优先检查标准化后的ORDER BY片段，避免脆弱的空格匹配。
- 若用mock按SQL排序，mock排序算法本身只能验证Handler组装逻辑；不能证明SQLite排序行为。SQLite执行层测试必须单独标注。

## 4. 风险与兼容

- 预期只改变当前排序列完全并列时的相对顺序；不会改变组/节点集合。
- 对2001节点截断，排序稳定键可能改变此前未定义的边界成员；这正是确定性修复，但APP last-known-good同步及hash逻辑需要在DEV-A2源码核验后确认。
- APP UI可能自行按sort/name/本地序号排序；当前没有Kotlin源代码可读证据。
- 若快照hash依赖原始响应数组顺序，服务端排序变化可能导致hash变化；canonicalization未冻结。
- 因此当前阶段不直接提交Worker业务补丁。下一步取得DEV-A2源码后，核实客户端解析、排序、hash、Room upsert与UI查询排序，再决定是否将Worker tie-break并入同一兼容批次。

## 5. 回滚与安全边界

- 仅涉及SELECT ORDER BY时，回滚只需恢复原ORDER BY与撤销对应测试；无DDL/DML数据回滚。
- 不改变admin scope、FREE/CARD entitlement、过期grant、ACK scope、tombstone supersede、共享原始node记录。
- 不部署、不merge，不连接生产D1。

## 6. 本批验证边界

- 已读取：AGENTS、README、功能基线、开发进度、最新接手卡、工具可靠性方案、第687批审计、APP A+B联合设计、6.00.50源码静态审计、APP版本报告、DEV-A2 README。
- 已核对：Worker候选分支HEAD和Worker.js/test blob；APP分支HEAD及完整Git tree（376 entries、未截断）。
- 静态确认：APP分支当前没有app/src或app/starjump_work源码目录；DEV-A2 Kotlin排序源码仍不可读。
- 未运行Node integration/node --check/CI、SQLite执行测试、Android Gradle/Room/真机、真实D1/Worker runtime/Staging/生产。
- 未修改业务代码/测试/DDL/DML/Secrets/bindings；未部署/merge。

## 7. 下一步

优先核验是否有DEV-A2源码新路径或可读取的源码工件。若仍无源码，不要求用户重复上传已提供材料；可把本报告的SQL/test改动作为候选分支待执行补丁。实际实施前先冻结APP端排序/hash行为，并在候选分支做最小改动、完整integration、node --check与SQLite排序测试，PR保持draft等待复核。
