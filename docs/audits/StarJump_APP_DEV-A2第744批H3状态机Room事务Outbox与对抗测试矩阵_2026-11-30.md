# 第744批｜DEV-A2 H3状态机、Room事务、Outbox与对抗测试矩阵

日期：2026-11-30  
批次：SJ-APP-650-DYNAMIC-GROUPS-AB-744  
基线：APP 6.00.50 DEV；P1候选源码ZIP SHA-256 229ab65f28777d64ac9a84f020f5e58d84d4fbdb35d9c564b5a48cf6230d57d6  
性质：协议/设计候选；未实施业务代码，未运行测试。

## 1. 本批承接与规则锁定

本批先读取AGENTS、功能基线、工具可靠性总方案、总进度、最新AI接手卡、第743批报告/会话和P2候选规范。第743批已由用户确认的规则作为本批不可弱化约束：
- Chain引用存在：保留节点、remote map和Chain原内容；pending blocked_by_chain_reference；不生成成功H3、不ACK。
- selectedProxy仍指向目标：保留节点、不静默清空/替换；pending blocked_by_selected_proxy。
- group tombstone整组fail-closed preflight；任一Chain引用、selectedProxy、未映射本地节点或mapping不一致，整组不做部分删除。
- 不自动demote、不移动本地节点、不修改reserved标记。
- 清理和H3 outbox在同一Room transaction；服务端确认后才标记ACK完成。

## 2. 本批完成内容

更新P2候选协议第13节，形成：
1. 每事件状态机：received、waiting_delete_after、preflight、blocked、ready_to_commit、terminal_outbox_pending、ack_in_flight、ack_confirmed、superseded。
2. Node与Group不同的preflight范围；Group严格整组原子预检，不允许部分删除。
3. DAO/Repository职责边界：pending event、group/node maps、ProxyEntity、ChainBean扫描、selection状态、H3 outbox。
4. 单Room事务顺序：身份/代次核对→精确映射核对→Chain全量解码扫描→selectedProxy检查→精确删除→固定H3 canonical bytes/hash与outbox；commit后才发网络ACK。
5. DataStore与Room跨存储竞态门禁：所有选择写入口需纳入统一SelectionCoordinator，否则fail closed。
6. pending/outbox持久化字段需求、WorkManager恢复触发、崩溃点与ACK丢包重放。
7. 24项对抗性验收矩阵H3-AT-01..24。
8. 协议README增加入口链接。

## 3. 关键设计结论

- Pending reason必须是多值集合，不能单值覆盖导致遗漏其他阻塞原因。
- Room pending记录是恢复事实来源，WorkManager仅负责唤醒；不得只依赖内存队列。
- group tombstone必须在同一Room transaction内完成整组preflight与删除；任一阻塞即整组无删除。
- outbox必须有device/admin/event唯一键；相同键只能逐字节相同幂等重放，不同hash/bytes视为冲突。
- ACK网络调用不在Room transaction内；服务端响应丢失时重放相同event_id/result_hash。
- DataStore不在Room事务内；选择读写必须有统一协调器覆盖整个preflight至Room commit窗口。不能证明时保持阻塞。
- canonical bytes是否已经在Room v10实体中持久化尚未核对；若只有hash，需在实施前明确旧canonicalizer重建保证或补充持久化方案，不能升级后重算覆盖。

## 4. 尚未核实/实施前置

1. P1源码中ChainBean所有DAO、全量读取路径、BLOB反序列化错误处理和事务边界。
2. selectedProxy/selectedProxyManuallyChosen所有写入点，是否能统一经过SelectionCoordinator。
3. Room v10实体、DAO、唯一索引是否已有pending reason多值、attempt、next attempt、canonical bytes、outbox状态字段。
4. WorkManager是否已有可靠unique work、启动恢复和网络约束入口。
5. 同一事件跨多个Worker/进程是否需DB lease/CAS，而不只是内存Mutex。
6. ACK endpoint批量部分失败语义和服务端幂等确认行为需对照Worker49当前候选源码/测试再次核验。

## 5. 测试矩阵

已新增24项待实现测试：Chain引用、引用解除重试、selectedProxy阻塞/竞态、group整组fail-closed、未映射本地节点、mapping错配、Chain BLOB损坏、delete_after、事务中途失败、并发Worker、commit前/后崩溃、ACK响应丢失、确认写回失败、outbox hash冲突、canonicalizer升级、generation supersession、跨设备管理员隔离、同名节点误删、多阻塞原因、重复触发和ACK批量部分失败。

**测试实际状态：未执行。** 没有Android/Gradle/Room instrumentation/WorkManager/Mock API/JCS/Worker测试证据。

## 6. 文件与状态

- 修改：docs/protocols/app-groups-v2/P2-H1-H2-H3-Canonicalization-and-Transport-Candidate-v0.1.md（新增第13节）。
- 修改：docs/protocols/app-groups-v2/README.md（增加第744批入口）。
- 新增：docs/audits/StarJump_APP_DEV-A2第744批H3状态机Room事务Outbox与对抗测试矩阵_2026-11-30.md。
- 新增：docs/handoffs/sessions/2026-11-30-744-app-dev-a2-h3-state-machine-room-outbox.md。
- 已更新：总进度与最新AI接手卡，并已执行GitHub read-back核对。

## 7. 变更影响、回滚与安全边界

本批只修改协议/审计/交接文档；无APP/Worker业务代码、API、Room schema、migration、DDL、workflow或Secrets改动。回滚仅需revert本批文档提交；无数据库/生产数据影响。

未连接真实D1；未执行SQL/PRAGMA/DDL/DML；未读取Secrets/bindings；未部署、merge或cherry-pick；未构建APK、未真机验证。

## 8. 下一批第一优先

第745批不直接编码。先从DEV-A2 P1候选源码ZIP本体逐项审计：ChainBean DAO/所有读写点和BLOB反序列化；selectedProxy及manual flag所有写入点；Room v10实体/DAO/索引/outbox字段；WorkManager任务入口与恢复。输出“已有字段→用途→缺口→是否需要migration”映射和选择协调器覆盖证明。若任何关键能力不能证明，H3继续BLOCKED，不写业务清理代码。P2整体仍NOT FROZEN。
