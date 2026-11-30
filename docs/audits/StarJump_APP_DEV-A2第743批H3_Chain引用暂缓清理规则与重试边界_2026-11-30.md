# 第743批｜DEV-A2 H3 Chain 引用暂缓清理规则与重试边界

- 日期：2026-11-30
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-743
- 性质：产品规则确认记录、P2候选协议补充、静态风险收敛；不修改APP/Worker业务代码。

## 1. 本批依据

- 仓库：sxna-web/XYmonihtml，资料分支 main。
- APP基线：6.00.50 DEV。
- P1候选：feature/starjump-app-dev-a2-rebuild，源码候选提交 9c52444f684d58e3e4c685cffd0e4e5f67b423eb；源码ZIP SHA-256 229ab65f28777d64ac9a84f020f5e58d84d4fbdb35d9c564b5a48cf6230d57d6。
- 本批重新读取：AGENTS、README、功能基线、工具可靠性总方案、总进度、最新接手卡、P2候选规范、第742批审计与会话记录。
- 第742批证明：ChainBean以BLOB保存ProxyEntity ID，没有Room FK；DataStore.selectedProxy独立于Room；remote node map是当前唯一可证明远端节点所有权的映射；普通GroupManager.deleteGroup会无差别删除整组ProxyEntity。

## 2. 用户确认的规则

用户选择采用“Chain仍引用时暂缓清理”的推荐方案：

1. 被Chain引用的远端节点不得删除，不得改写Chain配置，不得静默转成本地节点。
2. APP必须持久化待处理原因 blocked_by_chain_reference；不生成成功H3、不ACK。
3. Chain引用解除后重新检查并重试；覆盖Chain变更、下次同步/启动恢复、WorkManager持久化重试和手动重试。
4. 当前selectedProxy也必须保护；不静默清空/替换，先等待用户切换选择。
5. group tombstone采取整组fail-closed preflight：只要存在Chain引用、当前选中节点、未映射本地节点或映射不一致，整组不做部分删除。
6. 不自动demote远端组、不自动移动本地节点、不改写reserved标记。仅在所有节点均有精确远端映射且无任何引用/异常时，才允许专用Room事务清理整组。
7. pending原因不是H3成功outcome；清理完整成功后才固定H3 result_hash/outbox，服务端确认后才标记ACK完成。

## 3. 设计理由与安全边界

- ChainBean引用与selectedProxy都没有数据库外键，Room无法替APP自动保护。
- 组内无remote node map的ProxyEntity必须视为本地/手动/历史数据，不能通过名称、URI或相似内容推断所有权。
- group级部分删除会留下远端组、映射与本地对象的半完成状态；在没有明确demote/迁移规则前，整组暂缓比部分删除更容易保持原子性、可重试性和用户预期。
- 不能复用普通GroupManager/ProfileManager删除路径；必须由未来专用服务按精确device/admin/group/node复合身份执行。
- pending/outbox须跨进程重启恢复；任何Chain解析失败、映射异常、选择状态读取失败、Room事务失败均fail closed。

## 4. P2候选规范修改

更新文件：
- docs/protocols/app-groups-v2/P2-H1-H2-H3-Canonicalization-and-Transport-Candidate-v0.1.md

新增第12节：
- node tombstone的Chain/selectedProxy阻塞与解除后重试；
- group tombstone整组preflight、阻塞原因多值记录；
- pending reason与H3成功outcome分离；
- cleanup + H3 outbox同Room事务、ACK确认后再完成；
- 9项待实现/待测试验收用例。

未修改P1源码、Worker49、API、DDL、migration、test/workflow、Secrets/bindings。

## 5. 状态与测试

- 产品规则：本轮用户已确认采用暂缓清理方案。
- P2协议：候选规范已补充，整体仍BLOCKED / NOT FROZEN。
- APP/Worker业务代码：未修改，未实现。
- 测试：未运行Android Gradle、Room instrumentation、Kotlin、JCS、H1/H2/H3 golden vectors、Worker/Miniflare/workerd或APP↔Worker联调。
- D1/SQL：未连接真实D1，未执行SQL/PRAGMA/DDL/DML。
- Secrets/bindings：未读取、未修改。
- 部署/merge/cherry-pick：均未执行。
- APK/真机：未构建新APK，未进行设备验证。

## 6. 风险与未完成事项

1. P1仍无Chain引用扫描、selectedProxy保护、H3 cleanup/outbox/WorkManager业务调用链。
2. ChainBean BLOB反序列化/扫描的错误语义与性能仍需实现阶段验证；异常必须fail closed。
3. selectedProxy读取与Room事务无法天然组成单一数据库事务；实现时必须定义并验证竞态防护，不能只做一次非原子预检。
4. 组内本地节点移出远端组的用户交互尚未设计；本批选择不自动demote、不自动迁移。
5. H1 safe integer负向fixture、H1/H2/H3跨端canonical bytes和token body transport仍未冻结。

## 7. 回滚与下一步

- 本批仅修改候选协议与归档文档；回滚可通过Git revert对应文档提交恢复，不涉及业务数据。
- 下一批优先：将本节规则拆成H3状态机/Room DAO事务设计与对抗测试矩阵；特别验证Chain引用扫描、selectedProxy竞态、整组原子preflight、重启恢复、ACK丢包重放。
- 在P2双端冻结门槛满足前，不写H3业务清理代码、不启用异hash冲突拒绝、不部署/合并。
