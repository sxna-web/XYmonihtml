# 第684批｜APP 动态目录哈希规范与 DEV-A2 源码证据边界审计

- 日期：2026-11-29
- 范围：StarJump APP 6.00.50 DEV-A2、Worker49 ACK Handler、A+B V2 候选 DDL
- 性质：只读静态审计；未修改 APP/Worker 业务代码、DDL 或测试。

## 1. 本批结论

截至本批核验，**snapshot_hash 与 result_hash 的实际 canonicalization 均未被源码证据证明**。DEV-A2 实施记录只说明 APP 有快照哈希并在 Room 事务提交后发送 generation ACK、墓碑清理后发送 event ACK；没有给出可复核的 Kotlin 实现、序列化字段、排序规则、编码规则或固定向量。

仓库 main 的 `app/versions/6.00.50/DEV-A2/` 目录目前只有 README（Git tree 元数据）；DEV-A2 ZIP/PATCH 本体不在该目录可读内容中。README 中登记的大小/SHA-256 是待归档文件的预期身份，不是本次已读取 ZIP bytes 后复算的结果。不能据此声称用户从未上传，也不要求用户重复上传。

## 2. 本轮实际读取证据

1. main HEAD：`17259601124f0aec39c39394fa4d7b1297c07413`。
2. Worker 候选分支 `feature/starjump-worker-dynamic-groups-ab` HEAD：`f5bf5c02b71c4dc381e72531da4ec3bf09573b40`。
3. DEV-A2 README：`app/versions/6.00.50/DEV-A2/README.md`，blob `ff986ab188b8a2ce9fc77e5bca6c90f2ffb48410`。
4. DEV-A2 实施记录：`docs/app/versions/6.00.50/APP_动态分组A+B_DEV-A2_APP动态同步主链路实施记录_2026-11-29.md`，blob `131ec920c7fd8dd626f36c04663fdb26bce068a9`。
5. APP↔Worker V2/ACK 逐字段审计：`docs/audits/StarJump_APP_DEV-A2与Worker49动态目录V2及ACK协议逐字段核对_2026-11-29.md`，blob `815c0afd297106f568493c5654dd4ee34203aab7`。
6. Worker49 ACK Handler：`backend/worker/V2.5-DEV-B1-CORE-AUTH-49/Worker.js`，候选分支读取。
7. 候选 DDL：`tools/database_migrations/candidate_migrations/APP-GROUP-SYNC-002.sql`，blob `6fd62f714d28aa867a55d98aa3f44a57b13db23e`。

## 3. Worker 与 DDL 已知行为

### 3.1 snapshot_hash

Worker 在 ACK Handler 中把 `snapshot_hash` 规范化为最多 64 字符的小写字符串，并检查 `^[a-f0-9]{64}$`。它不根据目录内容重新计算 SHA-256，也没有校验客户端 canonical JSON。

写入表 `app_device_admin_sync_state`，唯一键为 `(device_id, admin_user_id)`；同管理员 generation 不倒退时更新 generation 与 snapshot_hash。该字段在服务端目前是客户端提交的摘要记录，不是服务端验证过的内容摘要。

### 3.2 result_hash

Worker 对 `result_hash` 同样只做 64 位小写十六进制格式校验，不重新计算清理结果。ACK 表 `app_device_catalog_event_acks` 主键为 `(device_id,event_id)`，另存 admin、generation、acked_at、result_hash。Handler 使用 `INSERT OR IGNORE`，没有读取已存在记录的 result_hash，也没有在 batch 内校验同一 event 的旧 hash 与本次 hash 相等。

因此当前行为为：
- 首次 hash A：写入 A；
- 相同 hash A 重放：忽略冲突，保留 A，按请求数组长度返回成功计数；
- 不同 hash B 重放：同样忽略冲突，保留 A，仍按请求数组长度返回成功计数。

`ack_count` 是本次请求的 `acks.length`，不是新增行数，也不是逐 event 的 hash 接受回执。

### 3.3 ACK 的其他边界

- `applied_generations` 与 `acks` 分别最多 100 条。
- generation 与 event scope、tombstone、deadline、已应用 generation 仍需通过 Handler 校验。
- applied state 与 event ACK statements 在同一 `db.batch` 中执行；断言失败返回 409 `ACK_STATE_CHANGED`。
- 已过期/已 purge entitlement token 仅可用于原设备墓碑 ACK scope；FREE grant 也可形成独立管理员 ACK scope；不能把 ACK scope扩展为 Groups/Links读取权限。
- 这些是 Worker 源码与候选 DDL静态核对，不等于真实 Cloudflare D1 runtime 事务验证。

## 4. DEV-A2 报告能证明与不能证明的内容

实施记录描述：
- Room v10 增加管理员作用域远端组/节点、同步代次、待清理墓碑映射；
- 完整快照在 Room transaction 内原子提交；
- transaction 成功后发送 generation ACK；
- WorkManager 执行延迟墓碑清理，清理后 ACK 可重试；
- ACK 最多 100 条分批，服务端成功后才标记本地 ACK。

但上述均是实施记录中的实现声明。没有 DEV-A2 ZIP/PATCH 本体，不能核实：
- Retrofit/OkHttp DTO 与实际 URL/query/body；
- canonical JSON 或其他规范化字节生成方法；
- snapshot_hash 是否包含 admin ID、generation、groups/nodes、entitlement/card provenance、空数组/空值；
- 分组/节点数组排序规则，字段排序规则，重复项处理；
- UTF-8、Unicode NFC/NFD、转义、数字/布尔/null 编码；
- 是否排除 server_time、展示名称、URI 等易变字段；
- result_hash 表示“本地清理后结果”“事件应用结果”还是其他对象；
- 相同 event 在重试、进程重启、数据库回读后是否生成稳定的 result_hash；
- 本地 ACK 标记是否严格等待 HTTP 成功且校验响应身份/计数。

## 5. 双端冻结前必须完成的规范

不建议仅凭现有报告直接指定算法。双端协议至少要冻结以下项目，并用 APP/Worker 同一组固定向量验证：

1. **摘要对象定义**：snapshot 与 event result 分别描述什么业务事实；不得将二者混为同一 hash。
2. **规范化算法版本**：明确版本号、UTF-8 字节规则、JSON/二进制序列化规则、字段顺序、数组排序键、null/缺失/空值语义、数字格式和 Unicode 处理。
3. **字段白名单**：明确参与摘要的稳定身份与业务字段；明确排除时间戳、展示字段或服务端易变字段的理由。
4. **域分离**：snapshot 与 event result 使用不同固定 domain/version 前缀，避免同一字节串在不同语义下复用。
5. **重试稳定性**：同一设备、管理员、generation 或 event 的相同已提交结果，在进程重启/Room 读取/网络重试后必须得到相同摘要。
6. **固定向量**：空目录、FREE-only、跨管理员同名组、同管理员多卡聚合、节点顺序变化、Unicode 名称、空 URI/null、最大节点数、tombstone 清理前后、重复重放等；记录 canonical bytes 与 SHA-256 期望值。
7. **ACK 冲突语义**：相同 event+相同 hash 幂等成功；同 event+不同 hash 是否返回 409，须先由双端确认。若采用 409，Worker 必须在 D1 batch 中以断言实现“无旧 ACK 或旧 hash 相同”，不能只靠前置 SELECT，且不得覆盖首次 ACK 历史。
8. **响应确认语义**：现有计数只是请求条目数。APP 不应把计数当作逐 event 成功证明；在没有逐项回执前，批次成功只能按已冻结的整体响应契约确认，异常/超时保留 pending 并安全重试。

## 6. 风险与下一步

- 高风险：APP hash 算法未核实，若先实施异 hash 409，可能把客户端因序列化不稳定产生的合法重试误判为冲突。
- 高风险：Worker 仅校验 hash 格式，不证明其对应任何实际快照/清理结果。
- 中风险：当前 ACK 成功计数不能区分同 hash 幂等、异 hash 被忽略或新增写入。
- 当前最短路径：取得 DEV-A2 本体的可读证据后，定位 hash 生成与 ACK 调用点；如二进制仍不可读取，先要求实现方提供相关 Kotlin 源文件/patch 作为可核验材料，不重复要求用户上传已存在的历史版本。
- 之后建立协议固定向量，先做 APP 与 Worker 双端测试，再决定异 hash 冲突码与批次确认语义。

## 7. 本批验证与安全边界

- 已执行：GitHub main/候选分支 HEAD 与树核对；读取 DEV-A2 README、实施记录、逐字段审计、Worker ACK Handler、候选 DDL；对 hash 相关字段与 SQL 进行静态核对。
- 未执行：ZIP bytes 下载/解压/重算 SHA-256；APP Kotlin 源码审计；Android Gradle；Room instrumentation；Node integration / node --check / 新 CI；真实 D1、Cloudflare Worker runtime、Staging、生产或真机测试。
- 未修改业务代码、测试代码、DDL/DML、Secrets/bindings；未部署、未合并 PR。
- 回滚：本批仅新增审计与交接文档；若文档有误，按 Git commit revert 文档提交即可，不触及业务数据。
