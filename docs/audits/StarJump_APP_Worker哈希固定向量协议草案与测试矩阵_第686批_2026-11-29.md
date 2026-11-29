# 第686批｜APP/Worker哈希固定向量协议草案与测试矩阵（未冻结）

- 日期：2026-11-29
- APP基线：6.00.50 DEV；目标实现 DEV-A2
- Worker候选：`feature/starjump-worker-dynamic-groups-ab`，HEAD `f5bf5c02b71c4dc381e72531da4ec3bf09573b40`
- 状态：**讨论草案 / 未冻结 / 未编码**。本批只形成可执行的互操作验收矩阵，不代表APP实际算法，也不授权单边改Worker。

## 1. 目标与限制

前两批确认：
- DEV-A2实施记录说明存在 snapshot_hash、result_hash、Room事务提交后ACK与延迟墓碑清理；
- 但仓库 DEV-A2 归档目录只有 README，源码 ZIP/PATCH bytes 未能在本轮读取，故实际 Kotlin canonicalization 不可核验；
- Worker ACK只验证64位hex，不重新计算内容摘要；
- Worker稳定JSON helper不等于APP协议算法。

因此本草案只定义“必须区分的业务摘要对象、输入边界问题和固定向量验收行为”，不指定最终JSON字节算法或实际SHA-256期望值。

## 2. 三种摘要语义必须分离

### H1：Catalog Snapshot Content Hash（目录内容摘要）

用途：APP提交某个管理员目录已成功应用的快照证明。

建议对象身份至少包含：
- protocol/domain version；
- admin_user_id；
- 该管理员目录generation；
- 该目录 groups 与节点稳定ID/业务属性；
- CARD/FREE 来源关系（是否纳入待双端确认）。

不得直接hash整个HTTP envelope。特别是 `server_time`、传输层 `ok`、无关管理员目录、临时错误提示不应默认纳入。

待双端确认：
- generation 是否纳入摘要（建议纳入身份上下文，防止同内容不同代次混淆）；
- card_ids/entitlement_ids 是否属于目录内容证明；
- `locked/free/mode` 等权限属性是否纳入；
- URI、server、port、protocol、tier 的精确编码与空值语义；
- `snapshot_complete/nodes_complete` 是否作为前置门禁而非摘要字段（建议先门禁，完整才允许生成H1）。

### H2：Applied Generation Receipt（代次提交回执）

用途：ACK applied_generations，确认 APP 对某 admin generation 的本地事务已成功提交。

它不是另一个未经定义的“目录hash”。建议回执身份绑定：
- device_id（可在请求授权上下文中绑定，不一定进入摘要字节）；
- admin_user_id；
- generation；
- H1 snapshot content hash；
- protocol/domain version。

必须确认：H2究竟复用H1，还是另有域分离摘要。当前Worker只保存APP提交的snapshot_hash，不验证其内容，故命名和服务端字段语义必须避免暗示“服务端已证明内容正确”。

### H3：Tombstone Event Result Hash（墓碑事件结果摘要）

用途：APP在达到服务端 delete_after 且本地清理实际完成后，提交某个event的结果证明。

建议对象身份至少包含：
- domain/version；
- device_id或设备作用域；
- admin_user_id；
- event_id；
- generation；
- resource_type；
- group_id；
- node_id（node事件）；
- 清理结果状态/本地映射处理结果。

不能简单把整个当前目录H1当作H3。H3需证明“指定事件处理结果”，不是“整个目录此刻长什么样”。

待确认：
- 本地清理完成的精确定义；
- 手动节点/共享原始节点/其他管理员映射保留时如何表示；
- event ACK后本地记录是否还保留最小审计映射；
- 相同event重试必须从持久化结果回放同一H3，不得每次重算出漂移摘要。

## 3. 候选规范化约束（仅建议）

以下是双端实现必须明确的规范项，不代表当前算法：

1. 版本化：每个摘要域有固定 protocol version。
2. 域分离：H1/H2/H3使用不同 domain tag，不可把同一规范化字节在不同语义下复用。
3. 字段白名单：逐字段声明类型、是否可缺失、null与空字符串是否等价、是否参与摘要。
4. 对象键顺序：若使用JSON，明确递归对象键排序规则；不能依赖平台默认Map迭代顺序。
5. 数组顺序：业务集合必须使用复合唯一排序键；建议group按admin_user_id+group_id，node按admin_user_id+group_id+node_id，tombstone按admin_user_id+generation+event_id；最终需与APP实际关系模型确认。
6. 字符串：明确UTF-8、Unicode NFC/NFD是否规范化、不可见字符是否保留；不得只对显示名称做不安全trim。
7. 数字：generation/port/timestamp使用整数范围与十进制格式；禁止小数、科学计数法和字符串数字混用。
8. null/缺失：区分字段缺失、null、空数组、空字符串；不允许解析器默认值悄悄改变hash输入。
9. 易变字段：server_time、请求ID、响应状态、分页/传输元数据默认排除。
10. 摘要输出：SHA-256，固定小写64位hex；明确对规范化UTF-8 bytes计算，而不是对平台对象内存或不确定序列化结果计算。

## 4. 固定向量测试矩阵

每个向量应由APP与Worker独立实现，并共同核对：
- 业务输入对象；
- 规范化前字段；
- 规范化后UTF-8 bytes（hex）；
- domain/version；
- SHA-256期望值；
- APP输出；
- Worker测试工具输出。

本批不伪造规范化bytes或hash值；待双端字段与序列化算法冻结后再生成黄金文件。

| ID | 场景 | 必须验证的性质 |
|---|---|---|
| V01 | 完整空目录 | 与无授权403区分；完整空组集合可稳定生成H1 |
| V02 | FREE-only管理员目录 | 目录范围只含该管理员；无CARD token仍可构造H1 |
| V03 | 单CARD授权 | card/entitlement来源是否纳入H1按冻结白名单 |
| V04 | 同管理员多卡共同授权同一组 | group只出现一次；来源集合稳定排序 |
| V05 | 跨管理员同名组 | 两个admin作用域绝不合并 |
| V06 | 节点同名不同node_id | 两节点都保留，按稳定ID打破平局 |
| V07 | group同sort/created_at | 通过group_id tie-break后顺序稳定 |
| V08 | tombstone同管理员同generation多event | 通过event_id稳定排序 |
| V09 | 改变HTTP server_time | H1不因server_time变化而漂移 |
| V10 | 改变JSON对象键输入顺序 | canonical bytes/hash相同 |
| V11 | 改变集合输入顺序 | 业务集合排序后canonical bytes/hash相同 |
| V12 | generation仅变化 | H1是否变化必须与最终协议决定一致；不得无意发生 |
| V13 | URI null/缺失/空字符串 | 按明确规则区分或归一 |
| V14 | Unicode NFC与NFD | 按明确规则稳定，不得平台差异 |
| V15 | emoji/中文/拉丁混合名称 | UTF-8处理稳定 |
| V16 | 2000节点边界与nodes_complete=false | 不完整目录不得生成可提交H1 |
| V17 | CARD mapping error / snapshot_complete=false | 不得把不完整目录当成有效H1 |
| V18 | H3首次清理完成 | H3绑定精确event与admin scope |
| V19 | H3相同event重放 | 进程重启/网络重试后hash完全一致 |
| V20 | H3同event不同hash | 冲突策略必须确定；不得静默把不同结果解释为同一成功 |
| V21 | 墓碑期限未到 | APP不执行清理、不生成ACK |
| V22 | 手动节点与共享原始节点 | 清理远端mapping不误删本地手动/共享数据 |
| V23 | 多管理员混合ACK批次 | 每个event hash和scope独立；一个失败不部分确认 |
| V24 | 100/101 ACK边界 | 100接受、101拒绝；分批结果可安全重试 |

## 5. Worker当前实现对应的待改进点（不在本批实施）

1. group查询排序需追加稳定ID tie-break；node排序需追加node_id；tombstone排序需追加event_id。
2. CARD/FREE/public groups各SQL排序需要逐条检查并形成统一稳定排序契约。
3. Worker ACK目前只校验hash格式，不证明摘要对应内容。
4. event ACK使用INSERT OR IGNORE；相同hash重放与不同hash重放当前不可区分，成功ack_count只是请求条目数。
5. 如协议最终要求异hash409，必须使用D1 batch内原子断言“无旧ACK或旧hash相同”，并有相同/冲突/并发测试；不能只做batch前SELECT。
6. 任何Worker排序改动都需保留旧GET兼容与现有授权边界，并运行完整integration与syntax CI；不得部署/merge。

## 6. 双端评审冻结清单

在写入任何业务实现前，APP与Worker双方必须共同确认：
- H1/H2/H3的准确名称、业务语义和字段白名单；
- generation、card_ids、entitlement_ids、locked/free/mode是否纳入H1；
- tombstone是否独立H3，H3清理结果的精确定义；
- JSON或其他canonical byte格式、对象键/数组排序、Unicode/数字/null规则；
- 域分离前缀与算法版本；
- 固定向量黄金文件及SHA-256期望值；
- ACK重复相同hash、重复不同hash、部分批次失败、响应丢失恢复的服务端行为；
- APP只有在Room事务提交后才发H2；只有实际清理完成后才发H3；超时/5xx保留pending；
- 服务端响应缺少逐event回执时，APP如何安全确认批次，不将计数误读为数据库新增行数。

## 7. 本批验证边界

- 已执行：读取当前main协作规则、功能基线、总进度、最新接手卡、可靠性方案、第685批会话记录/报告、DEV-A2实施记录、APP↔Worker V2/ACK逐字段审计；重新核对main与Worker候选分支HEAD；静态核对DEV-A2目录说明。
- 未执行：DEV-A2 ZIP/PATCH下载/解压/哈希复算；APP Kotlin源码审计；Node integration/node --check/新CI；Android Gradle/Room instrumentation/真机；真实D1/Worker runtime/Cloudflare日志/Staging/生产。
- 未修改：APP/Worker业务代码、测试、DDL/DML、Secrets/bindings。
- 未部署、未merge。
- 回滚：本批仅新增文档，可revert文档提交，不影响业务数据。

## 8. 下一步

优先从用户已上传的 DEV-A2 材料/可读源码中取得实际hash实现；若归档目录仍只有README，不反复要求用户重新上传，也不猜测其本地材料状态。可先以本草案作为双端评审清单，待源码到位后填入真实canonical bytes与黄金hash向量，再决定Worker最小修复。
