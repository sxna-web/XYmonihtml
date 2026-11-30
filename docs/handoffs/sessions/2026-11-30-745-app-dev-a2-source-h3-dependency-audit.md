# 第745批会话｜DEV-A2 P1源码H3依赖路径与Room字段缺口审计

日期：2026-11-30
批次：SJ-APP-650-DYNAMIC-GROUPS-AB-745
对应报告：docs/audits/StarJump_APP_DEV-A2第745批P1源码H3依赖路径与Room字段缺口审计_2026-11-30.md

## 目标
承接第744批，直接下载并校验P1 Artifact本体，核验Chain引用扫描、selectedProxy所有写入入口、Room v10 pending/outbox字段和WorkManager实际任务；不凭文档摘要推断实现状态。

## 读取资料
根目录AGENTS.md、V2.5功能基线、工具可靠性总方案、总进度、最新AI接手卡；第744批会话；P1构建报告/源码复核报告；DEV-A2 README；P2候选协议。

## 实际操作
1. 从GitHub Actions下载Artifact 15356875728到临时工作目录。
2. 外层ZIP SHA-256实测：4fd83d145a93cd8d924828f98549178e22806ae08c21b3b0c9c4ca47008a5374。
3. 内层源码ZIP SHA-256实测：229ab65f28777d64ac9a84f020f5e58d84d4fbdb35d9c564b5a48cf6230d57d6；PATCH SHA-256实测：928500955634bdb31a4afb315a14b642b252abfd918345f4fdf0615e074c4c80；与SHA256SUMS及历史记录匹配。
4. 内层ZIP完整性通过，解压784个条目。
5. 搜索并逐行核对ChainBean、ProxyEntity、KryoConverters、DataStore选择赋值、Room v10实体/DAO/schema、WorkManager和StarJumpApi。

## 实际发现
- ChainBean.proxies位于ProxyEntity Kryo BLOB；当前KryoConverters吞掉KryoException并返回默认初始化对象，H3不能用当前converter结果判定扫描完整。
- selectedProxy写入分散于SwitchActivity、ConfigurationFragment、MainActivity、QuickToggleShortcut、AutoNodeStartup、GroupManager、ProfileManager；全仓无SelectionCoordinator。局部锁不覆盖所有路径。
- Room v10已有pending tombstone和ACK outbox实体；pending缺少明确pendingReasons/nextAttempt/lastError等字段；outbox有hash/version/JSON/attempt字段，但无canonical bytes专用字段持久化证据。
- 两表主键均为(deviceId,eventId)，admin scope未入PK；需确认Worker event_id唯一性作用域。
- 未发现H3 cleanup/ACK replay Worker；StarJumpApi.kt没有Groups V2 GET/ACK方法。

## 结论
H3 BLOCKED / NOT FROZEN。没有写删除代码、没有新增Room migration。优先解决严格Chain BLOB扫描、统一SelectionCoordinator、Room pending/outbox schema和event_id唯一性契约。

## 测试
实际完成ZIP/SHA完整性核验、静态搜索和schema10字段/索引/主键读取。未执行Android/Gradle、Room instrumentation、坏BLOB注入、选择竞态、WorkManager重启、H3/ACK互操作、真机或真实D1测试。

## 安全边界
未修改APP/Worker业务代码、API、Room schema/migration、workflow或Secrets；未连接真实D1；未执行SQL/PRAGMA/DDL/DML；未部署、merge或cherry-pick；未生成APK。

## 下一批
第746批核对Worker event_id唯一性/ACK幂等契约；设计Chain raw BLOB scanner与严格Kryo decoder；设计SelectionCoordinator覆盖全部写入路径；形成schema 11最小迁移草案和回滚/测试计划，不执行迁移。


## 补充核验｜Worker event_id唯一性

继续读取候选Worker HEAD 69e6d87861c065d03075be92b98b7bd32f7e8679对应的Worker.js blob 5d766c2d9c4901aa894839a6645096f1bd6de9b8及候选DDL blob 6fd62f714d28aa867a55d98aa3f44a57b13db23e。Worker newId()使用crypto.randomUUID().replace(/-/g, "")，目录event producers使用newId()；候选DDL的app_admin_catalog_events以event_id为全局主键，ACK以(device_id,event_id)为主键并以event_id/admin/generation复合外键绑定。因此Room的(deviceId,eventId)主键与候选Worker生成方式相符，先前PK admin维度疑点降级为需测试验证，不列为硬阻塞。ACK handler仍INSERT OR IGNORE且不比较已存result_hash，异hash重放成功响应风险仍存在。补充核验为静态读取，未运行Worker/SQLite/D1测试，未修改业务代码或DDL。
