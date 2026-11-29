# 星跃 Worker49 第714批｜ACK/H2函数级依赖闭包与四表DDL静态审计

- 日期：2026-11-30
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-714
- main核验HEAD：`2c8735f42e400d246ed80147fc10f0bf94d4b1f4`
- 候选分支：`feature/starjump-worker-dynamic-groups-ab`
- 候选HEAD：`69e6d87861c065d03075be92b98b7bd32f7e8679`
- compare：`diverged`；candidate ahead 894 / behind 596；merge base `665c978e4e8d847d6700217175187e3c5a5c7c52`；132项文件差异。
- 状态：`ACK_HANDLER_DECOUPLED_FROM_PROTOCOL66 / V2_READ_DEPENDENCIES_PARTIAL / H2_H3_GUARDS_MISSING / DDL_STATIC_REVIEW_ONLY / NO_CHERRY_PICK`

## 1. 本批读取与证据

重新读取main的AGENTS、README、最新接手卡、功能基线、开发进度、工具可靠性总方案、Batch77 D1准入契约，以及第713批报告/会话。随后重新读取main与候选Worker.js、候选APP-GROUP-SYNC-002.sql，并反向compare确认候选HEAD。

- main Worker blob：`a4689380215e95c1c9f605fc974cc553b3e7037f`，267,812字符。
- 候选 Worker blob：`5d766c2d9c4901aa894839a6645096f1bd6de9b8`，373,806字符。
- 候选 migration blob：`6fd62f714d28aa867a55d98aa3f44a57b13db23e`，190行。
- 候选分支与main仍大幅分叉，禁止整体merge。

## 2. ACK POST处理器的最小静态依赖

候选 `appGroupsAckForDevice`（约6,980字符）直接调用的本地函数仅包括：
- `s`、`fail`、`readJson`、`verifyEntToken`、`validId`、`readAppCatalogGenerations`、`assertStmt`、`json`。
- 其中 `readAppCatalogGenerations` 依赖 `validId` 和D1 prepare/batch接口；通用响应/输入/授权工具均属于Worker基础设施。
- ACK处理器本身没有调用Protocol66的card-group-admin handler/service/D1 adapter/owner-transfer adapter，也不需要那两个Protocol66 SQL plan。
- 候选Worker顶部的4个Protocol66 imports是整份候选Worker的模块加载依赖，不是ACK处理器的函数级依赖。若把ACK逻辑作为独立小补丁提取到main，可不引入这4个import，也不复制6个Protocol66文件。

ACK处理器还依赖既有数据表：`app_entitlements`、`app_free_grants`，以及A+B候选表中的`app_admin_catalog_state`、`app_admin_catalog_events`、`app_device_admin_sync_state`、`app_device_catalog_event_acks`。身份范围来自设备历史entitlement token验证与该设备FREE grant记录；不是Protocol66管理路由授权。

## 3. GET V2不是同样窄的依赖闭包

候选 `GET /api/app/groups?schema_version=2` 入口仍复用 `appGroupsForDevice`，再转入 `appGroupsForDeviceV2`（约10,010字符）。其关键依赖包括：
- `readAppCatalogGenerations`、`appCatalogV2Response`；
- `verifyEntToken`、`groupNodeList`及既有授权/节点查询；
- APP entitlements/cards/free-grants、app_groups、app_group_members、admin_app_perms等既有表。
- V2分支还会探测并读取 `app_card_group_mappings`，并关联 `app_cards`、`app_entitlements`、`app_groups`。映射表不存在或查询失败时标记`card_groups_error`，最终`snapshot_complete=false`；因此ACK处理器虽不依赖Protocol66代码，但完整CARD分组可见性仍有映射表/数据模型依赖，不能误称整个A+B链路完全独立于Protocol66数据模型。

`appCatalogV2Response`负责generation稳定性重读、设备未ACK tombstone列表和snapshot_complete；该函数与GET V2一起移植，不能只移植ACK POST而声称APP已具备V2目录同步。

## 4. main Worker最小路由插入点

main目前已有：
- `GET /api/app/groups`，直接调用旧版`appGroupsForDevice`；
- 路由位于Worker顶层APP设备接口区，在`/api/app/free`之前；
- 该路由位于通用`isUserApi`会话/后台scope鉴权分支之前，采用设备ID + entitlement token / FREE grant的APP设备授权模型。

候选ACK路由是相邻的：
`POST /api/app/groups/ack` → `appGroupsAckForDevice(req, env, url)`。
最小提案应在main现有GET groups路由之后增加同级POST分支，不应把ACK误放进后台用户session路由，也不能绕过ACK函数内的设备授权范围验证。此处只是静态插入点，不代表已修改。

## 5. A+B事件生产函数闭包与跨业务写路径

候选Worker的事件写入不是单独ACK模块，而是嵌入现有业务mutation的同一D1 batch：
- `appCatalogEventStatements`：group upsert/tombstone；
- `appCatalogNodeEventStatements`、`appCatalogBulkNodeEventStatements`：node级事件；
- `appCatalogAdminGroupsEventPlan`：按admin刷新组目录并带CAS guard；
- `appCatalogGroupSourceEventPlan`：单个group source attach/detach及node可见性事件；
- `appCatalogSourceEventPlan`：source关联组集合与node可见性事件；
- 另有`appCatalogNodeEventPlan`、`appCatalogSourceNodeEventPlan`。

静态调用点分布在`superAppGroupsRoute`、`userAppGroupsRoute`、`userSourcesRoute`、`superRoute`、`legacyAdminRoute`、`userAppCardsRoute`、`appRedeemRoute`、`runEntitlementMaintenance`、`superAppLinksRoute`、`appFreeGrantRoute`。因此只增加GET V2/ACK而不把所有APP可见数据变更路径的generation event与业务mutation同batch接线，会产生目录generation漏增、APP快照与业务数据不一致的风险。仍须按每个写路径逐项审计覆盖，不得把函数存在等同于全覆盖。

## 6. H2 / H3仍未解决的明确问题

### H2：同代snapshot_hash覆盖

ACK处理器对`app_device_admin_sync_state`执行UPSERT：
`WHERE excluded.applied_generation >= app_device_admin_sync_state.applied_generation`。
同代时条件成立，因而不同`snapshot_hash`可覆盖首次值。建议的安全语义：
- 新generation严格大于旧generation时允许推进并替换hash；
- 同generation且hash完全相同时允许幂等重放，但不改变首次记录；
- 同generation而hash不同必须返回明确冲突，不能覆盖。

需要在同一batch中增加可验证的CAS/assert guard，处理预读与写入间竞态；不能只在Worker内做无原子性的先读后写。

### H3：同device/event不同result_hash未拒绝

ACK写入使用`INSERT OR IGNORE`，主键为`(device_id,event_id)`。若同一设备同一event再次提交不同`result_hash`，唯一冲突会被忽略，当前逻辑仍可能返回成功；没有查询已存ACK并比较admin/generation/result_hash，也没有Worker正式`ACK_RESULT_HASH_CONFLICT` guard。故当前语义不是“同hash幂等、异hash409”，而是“主键冲突忽略”。必须先明确原子冲突实现及返回码，再设计测试。候选SQLite fixture注入的hash guard不能证明Worker已实现H3。

此外，响应的`ack_count`直接返回请求数组长度，不是本次实际新增ACK行数；同hash重放时该计数语义需明确，避免误导客户端。

## 7. APP-GROUP-SYNC-002 四表DDL静态审查

候选DDL创建4张表、4个索引、12个触发器：
1. `app_admin_catalog_state`：admin维度generation状态；
2. `app_admin_catalog_events`：append-only group/node事件；
3. `app_device_admin_sync_state`：device/admin applied generation与snapshot hash；
4. `app_device_catalog_event_acks`：device/event ACK及复合外键。

正向结构：
- 主键/唯一约束包含admin generation唯一性、event ID与admin/generation复合唯一键；
- event外键回指admin state；device sync state按admin关联state；ACK复合外键确保event/admin/generation一致；
- CHECK覆盖generation正数、event kind/resource type枚举、group/node字段形状、tombstone期限=created_at+86400；
- generation BEFORE guard + AFTER advance trigger实现逐条递增；
- event/ACK update/delete被禁止，state generation只能单步前进，device applied generation不能回退；
- ACK trigger检查目标必须为tombstone、设备已应用对应generation且到达delete_after。

待修/待证：
- DDL未对`result_hash`施加64位小写SHA-256 CHECK；Worker层虽检查格式，但数据库约束没有兜底。
- `payload_json`允许NULL，而当前Worker写入JSON文本；需决定是否改为NOT NULL并增加JSON有效性约束（D1/SQLite兼容性另测）。
- generation bulk insert依赖`json_each`、`ORDER BY items.ord`以及逐行trigger推进generation；静态上设计意图清楚，但本批没有在SQLite/D1运行时验证多行INSERT与trigger的实际执行顺序。
- `CREATE TABLE/INDEX/TRIGGER IF NOT EXISTS`不会校验已存在对象结构是否与候选定义一致；不能把重复执行成功当作schema兼容证明。
- `app_admin_catalog_state`与既有admin身份表之间没有显式外键；需要确认这是有意避免身份表耦合，还是遗漏完整性约束。
- DDL自身没有解决H2同代hash覆盖或H3 ACK hash冲突；后两者主要发生在Worker UPSERT/INSERT语义。

本批只审阅文本，不执行migration，不声称SQLite或D1兼容测试通过。

## 8. 最小移植边界与测试设计

可分成三个独立审查单元：
A. **ACK最小单元**：POST路由、`appGroupsAckForDevice`、`readAppCatalogGenerations`及基础工具/设备token校验，依赖四张A+B表；无Protocol66模块import。
B. **GET V2单元**：V2 snapshot查询、generation稳定性、tombstone返回、完整性标记；另需逐项确认CARD映射数据模型。
C. **Mutation event producers**：将generation/event SQL计划嵌入所有APP可见group/source/node/card/entitlement/FREE grant mutation的同一batch；这是覆盖面最大且不可省略的单元。

建议回归矩阵：
- ACK：有效设备授权、无授权/错误token、跨admin越权、无效event、非tombstone、generation不匹配、清理期限未到、尚未应用generation、同hash重放、异hash冲突、跨设备相同event、批内多条ACK原子回滚。
- H2：generation递增、同代同hash重放、同代异hash拒绝、旧generation拒绝、并发交错CAS。
- DDL：复合FK错配、generation缺口/重复、append-only、ACK期限、设备应用进度回退、bulk event多行generation序列。
- Mutation coverage：每个APP可见业务写路径都验证业务变更与event在同一batch；故障注入确保任一失败时两者一起回滚。
- Node SQLite单同步连接测试必须标注为串行兼容性测试，不是真实D1并发；Miniflare/workerd需OS级禁网后才可启动；真实D1仍按Batch77单独审批。

## 9. 本批结论与边界

结论：
- ACK handler可在函数级与Protocol66管理/owner-transfer代码剥离；
- GET V2与完整CARD分组可见性仍有更宽的数据模型依赖；
- main的最小路由插入点明确，但事件生产路径尚未证明完整；
- H2/H3必须先修正，当前候选实现不能作为冲突安全版本移植；
- 四表DDL结构有清晰的append-only/generation/ACK约束，但仍有字段约束、既有schema形状、bulk触发器执行顺序待验证项。

本批仅GitHub只读源码与DDL静态审查。未修改业务源码、测试、workflow、DDL或API；未cherry-pick/merge；未连接真实D1或执行SQL；未安装/启动Miniflare/workerd；未读取/修改Secrets或bindings；未部署。Cloudflare production页面的DB→starjump-staging仍不是disposable隔离证明，Batch77 default-deny不变。

## 10. 下一批优先顺序

1. 逐一映射候选所有APP可见mutation路径，核对是否都与generation event同batch；重点覆盖source/node生命周期、card mapping、entitlement expiry/rebind、FREE grant与删除/禁用。
2. 对H2/H3形成最小原子SQL修复提案（先设计和测试，不自动实施），冻结冲突HTTP状态、回放语义及ack_count定义。
3. 将ACK最小单元、GET V2单元、mutation producers分开，生成面向main的文件/函数级补丁清单；仍不整体merge候选分支。
4. 继续等待OS级禁网环境；真实D1、Secrets/bindings、部署和merge继续default-deny。
