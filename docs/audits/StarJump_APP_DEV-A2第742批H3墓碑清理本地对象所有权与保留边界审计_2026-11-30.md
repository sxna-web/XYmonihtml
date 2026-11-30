# 第742批｜DEV-A2 H3墓碑清理的本地对象所有权与保留边界审计

日期：2026-11-30  
批次：SJ-APP-650-DYNAMIC-GROUPS-AB-742  
性质：P1源码静态复核、Room关系与H3 outcome风险审计；不修改业务代码/DDL/API。

## 1. 基线与证据

- APP基线：6.00.50 DEV。
- P1候选：`feature/starjump-app-dev-a2-rebuild`；候选提交 `9c52444f684d58e3e4c685cffd0e4e5f67b423eb`。
- 源码ZIP SHA-256：`229ab65f28777d64ac9a84f020f5e58d84d4fbdb35d9c564b5a48cf6230d57d6`。
- 本批检查的文件：
  - `app/src/main/java/io/nekohasekai/sagernet/database/ProxyGroup.kt`
  - `app/src/main/java/io/nekohasekai/sagernet/database/ProxyEntity.kt`
  - `app/src/main/java/io/nekohasekai/sagernet/database/GroupManager.kt`
  - `app/src/main/java/io/nekohasekai/sagernet/database/StarJumpDynamicCatalogEntity.kt`
  - `app/src/main/java/io/nekohasekai/sagernet/fmt/internal/ChainBean.java`
  - `app/schemas/io.nekohasekai.sagernet.database.SagerDatabase/10.json`

## 2. 源码可证明的关系

1. `ProxyGroup` 有两个不同标记：
   - `starJumpBuiltIn`：旧内置/历史保留组；
   - `starJumpRemote`：新服务端动态目录组。
   两者不可互相替代，历史内置组不能被远端墓碑认领。

2. `starjump_remote_group_map` 主键是 `deviceId + adminUserId + remoteGroupId`，`localGroupId` 唯一并引用 `proxy_groups.id`。

3. `starjump_remote_node_map` 主键是 `deviceId + adminUserId + remoteGroupId + remoteNodeId`，`localProxyId` 唯一并引用 `proxy_entities.id`；同时以device/admin/group复合键引用remote group map。

4. `proxy_entities` 本身没有remote owner/source标记。精确remote node map是目前唯一能证明某个本地ProxyEntity属于某个远端node的映射证据。没有map的ProxyEntity不能按名称、URI、protocol或相似内容推断删除。

5. `GroupManager.clearGroup()` 与 `deleteGroup()` 对 `isStarJumpReservedGroup()` 直接return；普通`deleteGroup()`在删除group后会无差别删除该group下全部ProxyEntity。因此它不是安全的远端墓碑清理入口。

6. `ChainBean.proxies`保存ProxyEntity ID列表，序列化到`chainBean` BLOB，没有SQL外键。被chain引用的ProxyEntity不能直接删除；检查引用需要在APP层反序列化/扫描chain记录。

7. P1中`starJumpRemote`目前只出现在ProxyGroup定义、GroupManager保护与Room migration/schema；未发现墓碑清理实现、group demote逻辑或chain引用保护实现。

## 3. H3清理安全矩阵

| 墓碑类型 | 状态 | 建议安全处理 | ACK状态 |
|---|---|---|---|
| group | 精确remote group map存在，所有节点都有精确remote node map，且没有chain引用 | 精确删除remote-owned proxies、group及映射；事务内完成 | 可候选deleted |
| group | 组内存在无remote node map的本地/手动/历史proxy | 不得整组删除；需要确认保留组并转本地的规则 | 未确认前不ACK |
| group | 有remote-owned proxy被ChainBean引用 | 不删proxy、不改写chain；需确认detach/保留体验 | 未确认前不ACK |
| group | map缺失但本地remote标记仍在，或标记/映射不一致 | 不按名称猜归属；作为完整性异常 | 不ACK |
| node | 精确node map和proxy存在，且没有chain引用 | 只删除该映射拥有的proxy | 可候选deleted |
| node | 精确node map存在，但proxy被chain引用 | 不删proxy、不改chain；等待本地保留/迁移规则 | 未确认前不ACK |
| node | 精确node map不存在 | 不删除任何本地proxy；确认无映射不一致后可候选already_absent | 可候选already_absent |
| group/node | 同资源已有更高generation upsert | 不执行旧删除，保留新资源 | 可候选superseded_by_newer_generation |

## 4. 对P2协议候选的影响

- 第741批提出的H3 outcome `deleted`、`already_absent`、`superseded_by_newer_generation`不足以表达“本地节点被chain引用而保留”或“远端组内混有未映射本地节点”的情况。
- 可以考虑新增`retained_as_local` / `retained_by_chain_reference`，但这要求明确APP UI/数据归属语义；不能只在hash枚举里增加状态而不定义业务效果。
- 对group tombstone，若要保留手动节点，可能需要将远端group demote为普通本地组（清除starJumpRemote但保留其proxy数据）；这不是当前已实现行为，也不是已确认产品规则。
- 对node tombstone，若chain引用节点需保留，必须决定继续留在远端组、移动到本地组或阻塞清理。当前没有自动迁移逻辑。
- 在上述规则未确认前，安全默认是：不删除不确定对象、不 ACK 不确定 outcome，保持pending并报告可恢复异常。

## 5. H1 DTO映射复核

P1 parser DTO的H1候选映射如下：
- catalog：`admin_user_id`、`generation`、`groups`；
- group：`id`、`admin_user_id`、`name`、`mode`、`locked`、`free`、`card_ids`、`entitlement_ids`、`nodes`；
- node：`id`、`source_name`、`name`、`protocol`、`server`、`port`、`uri`、`tier`。
- `nodes_complete`、`snapshot_complete`、`card_groups_error`只作H1前置门禁；server_time、metadata、tombstones不进入H1。

发现一个实现门槛：P1 parser的Long校验目前允许至64位有符号范围，而Worker使用JS Number；若采用JCS profile，Kotlin实现必须额外限制所有hash数字为JS safe integer，或改用双方一致的十进制整数扩展。当前候选规范选择safe integer限制，实施时必须新增边界拒绝测试。

## 6. 测试与未执行事项

实际执行：
- 对P1源码ZIP静态读取上述类、DAO、schema v10；
- 对源码目录搜索`starJumpRemote`与ChainBean引用路径；
- 对比Room外键/唯一索引和GroupManager删除/清空保护逻辑。

未执行：
- Kotlin/Room instrumentation、Android Gradle、设备运行；
- 实际H3 cleanup代码测试（当前无实现）；
- JSON Schema validator、JCS canonicalizer、H1/H2/H3 golden vectors；
- Worker/APP端到端、Node/Miniflare/workerd；
- D1/SQL/PRAGMA/DDL/DML；
- Secrets/bindings、部署、merge/cherry-pick。

## 7. 结论与下一步

**H3仍BLOCKED / NOT FROZEN。** 远端映射身份已清楚，但混合本地节点与chain引用的保留体验尚未定义。不能将“删除映射行”表述为“删除本地节点”，也不能为了ACK破坏用户chain配置。

第743批建议：
1. 将H3 cleanup outcome扩展为覆盖保留本地对象的明确状态，先由产品规则确认是否允许group demote为本地组、node是否可脱离远端组继续保留。
2. 设计chain引用扫描与同Room事务内cleanup/outbox持久化边界。
3. H1 safe integer与parser Long边界形成固定负向样例。
4. 继续不改业务代码、不触碰Worker/D1/生产。

## 8. 第742批补充：UI/选择状态与外键边界

进一步检查 `GroupFragment.kt`、`ConfigurationFragment.kt`、`GroupSettingsActivity.kt`、`ProfileManager.kt`、`DataStore.kt` 后确认：

- 远端/保留组在GroupFragment中禁用编辑、选项、订阅更新、滑动删除与拖动排序；GroupSettingsActivity拒绝编辑reserved group。
- ConfigurationFragment对reserved group禁用节点拖动/删除等操作；ProfileManager.deleteProfile/deleteProfile2对reserved group直接return。
- `proxy_entities.groupId` 没有指向 `proxy_groups.id` 的外键；删除ProxyGroup不会自动删除其ProxyEntity。通用GroupManager.deleteGroup之所以额外调用deleteByGroup，正是会无差别删除整组节点。
- `DataStore.selectedProxy` 与 `selectedProxyManuallyChosen` 保存在独立配置存储，不是数据库外键。若墓碑清理删除当前选中ProxyEntity，必须在同一安全流程中清除/重选当前选择，避免悬空ID或错误启动。
- `ChainBean.proxies`的BLOB引用与DataStore选择状态都不受Room外键自动保护；必须由APP逻辑显式处理。

因此H3 cleanup不能直接复用ProfileManager/GroupManager普通删除路径；需要独立、精确、可事务化的内部DAO/Service，并在删除前检查remote map、chain引用与当前选中节点。
