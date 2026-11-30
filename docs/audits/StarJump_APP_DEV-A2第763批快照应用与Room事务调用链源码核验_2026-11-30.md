# 第763批｜APP DEV-A2 快照应用与 Room 事务调用链源码核验

日期：2026-11-30
APP候选分支：`feature/starjump-app-dev-a2-rebuild`
核验候选提交：`e52a19f3646ae91243977c99da9901658fccda04`
来源Artifact：Run `46424891281` / Artifact `15379979653`

## 1. 工件核验

- 已从GitHub Actions下载候选Artifact并解开外层ZIP。
- 外层ZIP包含：DEV-A1→DEV-A2 patch、完整DEV-A2 source ZIP、SHA256SUMS。
- 内层源码ZIP：2,400,470 bytes，784 entries。
- 内层源码SHA-256：`990361d8360178ac206f98cbe93fc13b09c9ec817f635e1aefe115a6581ebf32`，与工件内SHA256SUMS一致。
- patch SHA-256：`0f8c40e6f385c1ee9d1e737a4a7d2444fa02d76ec4c20ed33d0e4063942742a6`，与工件内SHA256SUMS一致。
- 本次对源码ZIP作只读提取和审计，没有修改原始基线，也没有将其覆盖回仓库。

## 2. 实际源码核验结论

### 2.1 当前已有能力

- `StarJumpCatalogV2`：schema v2严格解析、管理员归属/重复ID/FREE语义/节点完整性/墓碑范围检查；完整性门禁失败不可应用。
- `StarJumpApi.groups()`：POST snapshot body transport client；`acknowledge()`：POST ACK body transport client。
- `StarJumpDynamicCatalogEntity.kt`：5类Room实体及DAO原语；H2 receipt与H3 canonical ACK evidence的局部持久化方法。
- `SagerDatabase.kt`：Room v11；9→10增量创建远端映射/同步状态/墓碑/outbox表；10→11增量添加canonicalAckBytes列。
- `ProxyGroup`：有明确`starJumpRemote`标记；`ProxyEntity.putBean(AbstractBean)`可写入解析后的协议bean。
- `ProxyEntity.Dao`有按group读取、按ID读取、插入/更新等方法；原有分组/节点排序以userOrder为主。

### 2.2 关键缺口：没有完整快照应用调用链

对784-entry源码ZIP全量检索：
- 未发现任何业务调用`StarJumpApi.groups()`。
- 未发现任何业务调用`StarJumpApi.acknowledge()`。
- `ActivationActivity`目前只调用redeem、resolve、links、version。
- 未发现Catalog Repository/Applier/Sync Worker负责把RemoteGroup/RemoteNode映射到ProxyGroup/ProxyEntity。
- DAO虽有groupsForAdmin、nodesForGroup、syncState、insert/update map等方法，但没有一个完整的`applySnapshot`事务入口；DAO方法本身不等于同步链路完成。
- H2/H3 DAO helper没有业务调用方，不能据此声称已写入应用回执或ACK outbox。

### 2.3 事务实施必须遵守的源码约束

1. 远端节点唯一可验证的本地所有权依据是`starjump_remote_node_map`；没有map的ProxyEntity必须视为本地/非本批远端数据，不得按名称、URI或相似内容覆盖/删除。
2. `ProxyGroup.starJumpRemote`与历史`starJumpBuiltIn`不可混用。新远端组只能明确标记remote。
3. group map的localGroupId有唯一索引；node map的localProxyId有唯一索引；必须在事务内先核验映射唯一性和所有权，再更新。
4. 普通GroupManager delete/clear路径会触碰组内节点，不可直接用于动态目录回收。
5. 节点URI解析必须在Room写事务外完成，全部节点预解析成功后才能进入写事务；现有`parseProxies()`会记录原始链接日志，可能泄露节点URI/凭证，不能不加修改直接用于远端预解析。
6. Room事务失败必须整体回滚；不能先改一部分组/节点，再将失败当作部分成功。
7. H2仅能在本地快照事务成功时记录；当前DAO要求snapshotHash和canonicalizationVersion。H1规范未冻结前不能生成/伪造该hash，也不能推进H2或发送applied_generations。
8. H3 cleanup继续独立阻塞：不得借快照upsert顺带删除缺失资源；不得触碰无remote map节点、手动节点、其他管理员资源或Chain引用资源。

## 3. H1/H2/H3与事务设计边界

P2 v0.1仍为候选、未冻结。H1 payload字段白名单/JCS/数组排序和跨端固定向量尚无APP+Worker逐字节证据。故本批不编写任何hash实现，不写假H1、不提交H2、不发ACK。

安全实现顺序应为：
1. 纯函数阶段：逐个URI解析为恰好一个AbstractBean；任一失败则整份快照预检失败；不输出原始URI日志。
2. 写事务阶段：只针对显式remote map执行组/节点insert/update；所有本地/手动对象保持不变；新组/新节点及map关系同事务写入。
3. 在同一事务内完成 generation/H1合法性检查与H2 receipt（前提是H1 profile已冻结并有双端固定向量）；否则整份事务不得提交为已应用状态。
4. 事务成功后才允许ACK发送；ACK字节必须从已冻结profile生成并先持久化outbox。
5. 墓碑清理由独立H3状态机处理，不与快照upsert混做。

## 4. 本批范围与限制

- 本批为只读源码/工件审计与事实核验；未改APP/Worker业务代码、Room schema或DDL。
- 未连接真实D1、未执行SQL/PRAGMA、未读取Secrets、未部署Worker/APP、未合并main或Cherry-pick候选分支。
- CI SUCCESS仍不等于APP↔Worker端到端、真机、Room instrumentation或生产验证。

## 5. 下一步

- 先补充不含hash/ACK/cleanup的纯预解析单元测试契约：合法协议URI一对一解析、未知scheme拒绝、坏节点导致整份快照拒绝、无原始URI日志。
- 再在H1 profile双端冻结前完成纯内存的apply plan/preflight，不对Room作持久化修改。
- 只有H1冻结、双端golden vectors逐字节一致后，才实施单一Room事务写入+H2 receipt；失败测试必须证明所有表零变更且不ACK。
- H3继续BLOCKED，直至strict Chain BLOB scanner和跨进程SelectionCoordinator有真实实现与测试。
