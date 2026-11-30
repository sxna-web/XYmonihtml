# 第746批会话记录｜ACK哈希冲突、Chain严格扫描、SelectionCoordinator与Room v11方案

日期：2026-11-30
批次：SJ-APP-650-DYNAMIC-GROUPS-AB-746
对应报告：docs/audits/StarJump_APP_DEV-A2第746批ACK哈希冲突Chain严格扫描SelectionCoordinator与Room11方案_2026-11-30.md

## 1. 目标
承接第745批，核对Worker event_id与ACK幂等行为；设计Chain raw BLOB严格扫描、SelectionCoordinator全覆盖和Room v11最小字段候选。仅静态核验与设计，不修改业务代码或数据库。

## 2. 强制资料
重新读取AGENTS.md、README.md、V2.5功能基线、工具可靠性总方案、总进度、最新AI接手卡、第745批报告/会话及P2候选协议。

## 3. 实际核验
- 当前main HEAD：714155071a72101848ae153a9c2f1112a06283ae。
- Worker候选分支与main compare：diverged；candidate ahead 894 / behind 816；merge base 665c978e4e8d847d6700217175187e3c5a5c7c52。
- 直接读取候选Worker文件 backend/worker/V2.5-DEV-B1-CORE-AUTH-49/Worker.js，blob 5d766c2d9c4901aa894839a6645096f1bd6de9b8，373806字符。
- 直接读取候选DDL tools/database_migrations/candidate_migrations/APP-GROUP-SYNC-002.sql，blob 6fd62f714d28aa867a55d98aa3f44a57b13db23e，7620字符。
- Worker ACK handler使用INSERT OR IGNORE；未查询已存在result_hash；无ACK_RESULT_HASH_CONFLICT catch/error code。
- DDL无ACK hash guard trigger；ACK表主键(device_id,event_id)，复合FK绑定event/admin/generation。
- 同hash重复请求会依靠主键冲突忽略；异hash也会被忽略，当前可能仍返回HTTP 200；ack_count仍是请求条目数。
- event_id生成方式与全局event_id主键已在第745批确认；不需要本批重复调整Room主键。

## 4. 设计结论
- Worker建议新增APP-GROUP-SYNC-003增量candidate migration：BEFORE INSERT ACK hash guard；同device/event的admin/generation/result_hash完全相同允许幂等no-op，任一不同则ABORT并映射409 ACK_RESULT_HASH_CONFLICT；保留旧ack_count语义。必须先SQLite测试，再按Batch77准入做隔离D1验证。当前未写migration/Worker代码。
- Chain scanner需raw BLOB projection绕开吞错TypeConverter；严格解码全部Chain行，任何坏BLOB/非法版本/长度/截断/读取失败均scan_failed，整次H3 fail closed。
- SelectionCoordinator统一接管SwitchActivity、ConfigurationFragment、MainActivity、QuickToggleShortcut、AutoNodeStartup、GroupManager、ProfileManager全部写入点；锁从读取selection snapshot持有到Room commit。必须核验Manifest是否多进程；多进程时进程内Mutex不够，需跨进程方案或把选择状态迁入Room。
- Room v11候选字段包括pendingReasonsJson、attemptCount、lastAttemptAt、nextAttemptAt、lastErrorClass、rowVersion；outbox增加canonicalBytes、ackConfirmedAt、lastErrorClass、rowVersion。历史outbox不可从JSON猜测恢复canonical bytes；缺失时必须阻止盲目ACK重放。
- 不改变(deviceId,eventId)主键；admin/generation每次scope校验。

## 5. 测试/边界
本批只执行GitHub文件读取和分支compare。未执行Node/SQLite/D1/Android/Room/WorkManager/真机测试；未连接真实D1、未执行SQL/DDL/DML、未读Secrets、未修改Worker/APP/schema/migration/API/workflow、未部署/merge/cherry-pick。

## 6. 下一步
第747批核对P1 ZIP内Manifest多进程声明、raw BLOB列名、Kryo严格解码边界和Room v10 schema；形成Coordinator逐文件接管清单、静态禁止旁路规则，以及ACK hash guard隔离测试夹具设计。H3继续BLOCKED / NOT FROZEN。
