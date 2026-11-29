# 第693批｜Worker49 V2响应字段排序与H1/H2/H3输入候选清单

- 日期：2026-11-30
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-693
- 状态：只读字段/排序契约盘点；**候选输入清单，不是双方冻结协议**
- main起始HEAD：`bf41a3fa290e9a4acf8764d6be7fac67758e739d`
- Worker候选HEAD：`45fab8d9034f32651a862c93569e14db6b943c69`
- Worker.js blob：`5d766c2d9c4901aa894839a6645096f1bd6de9b8`
- APP候选分支HEAD：`bcb4a9b42ea59c59e734a20dfb48cca29ec58c89`

## 1. 目标与边界

第692批已经指出Worker多类分组查询汇总后的groups数组没有统一全局排序，且H1/H2/H3实际Kotlin实现仍不可读。本批将Worker V2实际输出字段逐项盘点，建立：
- HTTP响应字段的业务分类；
- 各数组当前实际排序来源；
- H1/H2/H3候选输入字段及明确排除/门禁字段；
- DEV-A2证据边界和下一步解除条件。

本批没有修改业务代码、测试、DDL/DML、Secrets或bindings；未触发CI；未执行真实D1/Worker runtime、Android Gradle/Room/真机、Staging/生产；未merge/deploy。

## 2. DEV-A2源码/归档线索复核

本批起始main HEAD为`bf41a3fa290e9a4acf8764d6be7fac67758e739d`。完整Git tree 474 entries、truncated=false：
- `app/versions/6.00.50/DEV-A2/`仍只有README.md，没有DEV-A2 ZIP/PATCH blob。
- APP候选分支`bcb4a9b42ea59c59e734a20dfb48cca29ec58c89`仍是376 entries的历史完整树，没有Kotlin源码目录。
- 当前会话可见附件为`StarJump-6.00.50-Source-Extracted-ReadOnly.zip`，它是第689批已核验的原始6.00.50基线源码只读工件，不是DEV-A2。
- Actions Run `46250684161` Artifact `15305393954`仍为原始6.00.50基线Source-Extracted-ReadOnly（2,317,256 bytes，digest `40f91b3731832441859f333fda075dac769318c0dba2a2ec7b3adc9be2121347`），不是DEV-A2。
- 第691批Run `46282341528`无Artifact；第693批未发现可替代DEV-A2的新增工件。

本批没有下载/解压DEV-A2、没有复算DEV-A2 SHA-256；没有据此断言用户从未上传，也不要求用户重复上传。

## 3. Worker V2实际响应结构（源码行号）

依据候选Worker.js：
- `groupNodeList()`：5669–5681
- `appCatalogV2Response()`：6005–6058
- `appGroupsForDeviceV2()`：6061–6271
- `appGroupsAckForDevice()`：6480–6610

### 3.1 外层响应与完整性门禁

成功响应形状为`{ok:true,data:{...}}`。data中：
- `schema_version`：固定2，协议版本标识；
- `snapshot_complete`：只有CARD映射无错误且全部group的nodes_complete=true时为true；
- `server_time`：本次响应数据库Unix秒，动态字段；
- `catalogs[]`：管理员独立目录；
- `tombstones[]`：设备当前未ACK的有效删除事件；
- 另合并metadata字段。

失败HTTP响应不是完整空目录。403/503/400等不得被APP转换成成功空快照。

### 3.2 Catalog字段

每个catalog：
- `admin_user_id`
- `generation`
- `groups[]`

`catalogs[]`由去重管理员ID升序生成；generation是每管理员独立目录代次。各catalog的groups通过对聚合groups数组filter得到，因此继承全局groups数组的相对顺序。

### 3.3 Group字段

每个group当前输出：
- `id`
- `admin_user_id`
- `name`
- `mode`
- `locked`
- `free`
- `card_ids[]`
- `entitlement_ids[]`
- `nodes[]`
- `nodes_complete`

身份键为admin_user_id + group.id；不能按name合并。相同管理员多卡共享组只出现一次，来源ID集合追加后排序。跨管理员同名组保持独立。

### 3.4 Node字段

每个node当前查询输出：
- `source_name`
- `id`
- `name`
- `protocol`
- `server`
- `port`
- `uri`
- `tier`

稳定身份为服务端node row id；显示名称和连接属性不能作为身份。查询按`name ASC, id ASC LIMIT 2001`，只返回前2000条；若读到第2001条，nodes_complete=false。节点不完整时整个snapshot_complete不能通过。

### 3.5 Tombstone字段

当前查询输出：
- `event_id`
- `admin_user_id`
- `generation`
- `resource_type`
- `group_id`
- `node_id`
- `created_at`
- `delete_after`

事件身份必须精确匹配event_id + admin scope + generation及资源定位字段。delete_after为服务端Unix时间边界；期限未到不得清理/ACK。墓碑不等同于H1目录内容。

### 3.6 Metadata字段

V2 metadata还可能包含：
- `entitled`
- `admin_user_id`（兼容性首个管理员值，不是多管理员权威目录）
- `admin_user_ids[]`
- `active_admin_user_ids[]`
- `expired_admin_user_ids[]`
- `free_admin_user_ids[]`
- `entitlements[]`
- `expired_entitlements[]`
- `card_groups_ready`
- 可选`card_groups_error`

这些字段多数用于授权、状态、诊断或就绪状态；不能默认并入H1。若未来需要证明授权来源，则必须显式纳入字段白名单及版本，而不是把整个metadata对象直接序列化。

## 4. 数组排序当前实际行为

| 数组 | 当前实际顺序 | 完整性/缺口 |
|---|---|---|
| catalogs | admin_user_id字符串升序 | 明确稳定 |
| catalogs[].groups | 聚合groups数组按admin过滤，保留聚合数组相对顺序 | 没有独立catalog comparator |
| public/assigned group来源 | admin、mode priority(public先于assigned)、sort、created_at、group.id | SQL内部稳定 |
| CARD group来源 | admin、sort、created_at、card_id、group.id、entitlement.id | SQL内部稳定；同组join多entitlement后由Map聚合 |
| FREE group来源 | 每个已排序admin依次查询；组内sort、created_at、id | 单管理员内稳定；多类汇总顺序依赖查询执行次序 |
| groupMap最终groups | 首次遇到该(admin,group)时插入Map，最终按Map insertion order输出 | 跨public/assigned/CARD/FREE没有统一全局排序 |
| group.card_ids | 字符串升序 | 明确稳定 |
| group.entitlement_ids | 字符串升序 | 明确稳定 |
| group.nodes | name ASC、node id ASC，最多2000 | 明确稳定；2001哨兵使超限不完整 |
| tombstones | admin_user_id、generation | 候选DDL UNIQUE(admin_user_id,generation)保证唯一 |
| active/expired/free admin IDs | 去重后字符串升序 | 明确稳定 |
| entitlements / expired_entitlements | entitlement基础查询created_at DESC后map | 没有ID tie-break；created_at并列时顺序不稳定 |

注意：第691批SQL稳定排序修复只保证上述各SQL内部的平局顺序，不会自动把不同查询结果合并为统一全局排序。任何新增全局排序都属于响应契约变化，需先确认APP是否依赖当前顺序或hash原始数组顺序。

## 5. H1/H2/H3候选输入账本（不冻结）

### 5.1 H1：管理员目录内容摘要

建议只对单个catalog作用域定义H1，不对整个HTTP data求hash。

候选业务字段（需APP源码与双方评审确认）：
- 作用域/代次：protocol domain version、admin_user_id、generation；
- groups集合：group.id、admin_user_id、name、mode、locked、free；
- 来源证明：card_ids、entitlement_ids（是否纳入仍待确认）；
- nodes集合：node.id、source_name、name、protocol、server、port、uri、tier。

前置门禁而非默认hash字段：
- snapshot_complete必须true；
- 对应group的nodes_complete必须全部true；
- card_groups_error不得为true；
- HTTP状态必须是成功的V2完整响应。

默认排除、除非协议明确另行定义：
- 外层`ok`、HTTP状态/错误文案；
- `server_time`；
- 无关管理员catalog；
- tombstones[]（由H3处理）；
- entitlement元数据/过期清单/readiness metadata；
- 请求ID、传输/分页/日志信息。

generation是否进入H1、来源IDs是否参与、空/null/缺失、字符串Unicode、port数字编码均待双端冻结。上面只是候选字段清单，不代表当前APP已这样计算。

### 5.2 H2：Applied Generation Receipt

当前Worker接受的记录字段：
- admin_user_id
- generation
- snapshot_hash（64位小写hex）

device_id由请求作用域绑定；token负责授权范围。H2业务语义是APP在Room事务提交后确认某管理员generation已应用。必须确认H2是复用H1还是使用独立domain/version；不能把Worker保存客户端提交的snapshot_hash描述成Worker已验真内容。

### 5.3 H3：Tombstone Event Result

当前Worker接受的记录字段：
- event_id
- generation
- result_hash（64位小写hex）

事件的admin scope由服务端event行解析；device scope由请求绑定。H3候选内容必须绑定精确event及本地清理结果。需要进一步定义：
- group事件和node事件的本地完成条件；
- 手动节点、共享原始节点、其他来源/管理员映射保留时的结果表达；
- 已清理/本地不存在/被新generation upsert取代等结果状态；
- 相同event重启/重试必须回放同一持久化hash；
- 相同event不同hash的冲突规则。

不能将H1快照摘要直接代替H3事件结果摘要。

## 6. 固定向量矩阵补充建议

继续沿用第686批V01–V24，不伪造golden bytes或SHA值。建议在原矩阵上增加/细化：
- V25：public/assigned/CARD/FREE分组跨查询类别顺序变化，确认H1 canonicalizer是否按业务键归一；
- V26：entitlements.created_at并列且输入行顺序反转，确认元数据是否被排除或追加ID tie-break；
- V27：同一管理员多个catalog与无关管理员目录增删，单管理员H1不得串扰；
- V28：card_ids/entitlement_ids来源集合输入顺序变化，canonical output/hash是否稳定；
- V29：tombstone数组变化但catalog内容不变，H1不应意外变化、H3应只绑定目标event；
- V30：catalog generation变化但groups内容不变，验证generation是否纳入H1；
- V31：同一event在APP重启后从持久化pending结果重试，H3保持逐字节一致；
- V32：同一event的不同result_hash重放，服务端策略必须有明确逐事件结果，不能只用批次ack_count推断每条已新增。

## 7. 当前Worker ACK回执语义限制

Worker对snapshot_hash/result_hash只做64位小写hex校验，不重新计算。event写入使用INSERT OR IGNORE；响应`ack_count`返回本次请求acks数组长度，不代表新增ACK行数，也不能区分同hash重放与异hash冲突。任何异hash409/逐事件回执改造都必须先核对APP重试持久化实现与旧客户端兼容，不在本批实施。

## 8. 测试与验收状态

本批仅做源码字段/SQL顺序静态盘点。没有运行测试或CI。最近可核验的候选Worker测试仍是第691批Actions #292 / Run `46282341528` SUCCESS：Worker syntax PASS、handler integration 150/150、SQLite排序6/6；它不验证本批字段契约文档，也不验证APP/Kotlin、真实D1或Worker runtime。

## 9. 回滚与安全边界

本批只新增/更新文档。若文档有误，revert本批文档提交即可；没有业务数据副作用。未执行真实D1/Worker runtime、未修改Secrets/bindings、未部署、未merge。

## 10. 下一批唯一首要任务

取得DEV-A2可读源码的新证据后，核对：
1. V2 response DTO字段与nullability；
2. H1/H2/H3实际canonicalizer及domain/version；
3. Room实体/DAO query和UI排序；
4. Room事务提交与applied_generations ACK时序；
5. tombstone pending/result hash持久化与重试；
6. 同event异hash的APP重试成因。

若DEV-A2仍不可读，不要求用户重复上传；只在出现新的文件/Artifact/commit线索时继续核验。继续维护本清单与V01–V32输入矩阵，不单边冻结算法或修改业务排序。保持Worker候选分支，不merge/deploy，不连接真实D1。
