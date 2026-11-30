# 第747批会话｜多进程选择竞态、Chain严格解码与Room v10字段实证审计

日期：2026-11-30
批次：SJ-APP-650-DYNAMIC-GROUPS-AB-747
对应报告：docs/audits/StarJump_APP_DEV-A2第747批多进程选择竞态Chain严格解码与Room10字段实证审计_2026-11-30.md

## 目标
承接第746批，直接重新下载DEV-A2 P1 Artifact，核验Manifest进程声明、selectedProxy跨进程存储/写入路径、ChainBean完整序列化与raw BLOB列、Room v10实体/DAO/schema。纠正进程内Mutex方案是否适用的判断。

## Artifact实测
- 外层ZIP 2,274,680 bytes，SHA-256 4fd83d145a93cd8d924828f98549178e22806ae08c21b3b0c9c4ca47008a5374；unzip -t通过。
- 内层源码ZIP 2,397,690 bytes，SHA-256 229ab65f28777d64ac9a84f020f5e58d84d4fbdb35d9c564b5a48cf6230d57d6；unzip -t通过。
- PATCH SHA-256 928500955634bdb31a4afb315a14b642b252abfd918345f4fdf0615e074c4c80。
- 解压645个常规文件，Artifact SHA与第745批一致。

## 关键源码证据
- Manifest中QuickToggleShortcut、QuickEnable/DisableShortcut、ProxyService、VpnService、TileService、BootReceiver、MultiInstanceInvalidationService使用: bg进程。
- QuickToggleShortcut在: bg进程直接写selectedProxy和manual flag；AutoNodeStartup也执行后台自动选择/fallback。
- DataStore.selectedProxy与manual flag存储于RoomPreferenceDataStore(PublicDatabase.kvPairDao)，而H3实体位于独立SagerDatabase；两数据库不能共用Room事务。
- 两个数据库都启用enableMultiInstanceInvalidation；该机制不是互斥锁。
- ProxyEntity链式列名已由schema10确认是chainBean BLOB，筛选type=8。
- ChainBean当前版本1写version、length、Long ID列表；AbstractBean footer再写extraVersion/name/customOutboundJson/customConfigJson。deserialize允许version<1走legacy路径、不拒绝负length/未来version，也不验证尾随数据。
- KryoConverters捕获KryoException后调用initializeDefaultValues并返回对象，损坏BLOB可被误认为空引用。
- Room v10 pending/outbox实体、字段与DAO缺少pendingReasons/重试/CAS字段、canonicalBytes/ackConfirmedAt；DAO状态更新没有expectedStatus/rowVersion条件。

## 结论修正
第746批提出的进程内Mutex条件方案不适用。必须采用真正跨进程的共享锁（候选：稳定FileLock + 每进程Mutex，覆盖所有读写与H3 Room commit），或把选择状态迁入SagerDatabase并处理备份/升级兼容。任何直接写入口未纳入协调器都继续阻断H3。

## 测试与边界
只执行ZIP/SHA完整性核验、源码静态读取和搜索；未执行Android/Gradle、Room instrumentation、两进程锁测试、Chain坏BLOB测试、WorkManager/ACK互操作或真机测试。未修改业务代码/schema/migration/API/workflow；未连接真实D1、未执行SQL/DDL/DML、未读Secrets、未部署/merge/cherry-pick。

## 下一批
第748批比较跨进程FileLock与迁入SagerDatabase方案并给出唯一推荐；建立Chain strict decoder fixtures；形成schema11迁移diff及旧outbox无canonicalBytes的安全处理方案，不执行migration、不写H3删除代码。
