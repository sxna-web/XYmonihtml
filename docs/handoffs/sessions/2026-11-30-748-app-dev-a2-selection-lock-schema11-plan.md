# 第748批会话｜跨进程SelectionCoordinator推荐方案与Room v11最小迁移草案

日期：2026-11-30
批次：SJ-APP-650-DYNAMIC-GROUPS-AB-748
对应报告：docs/audits/StarJump_APP_DEV-A2第748批跨进程SelectionCoordinator推荐方案与Room11最小迁移草案_2026-11-30.md

## 目标
承接第747批多进程实证，比较FileLock、迁入SagerDatabase和进程内Mutex方案；形成唯一推荐、锁覆盖范围、调用点语义、Room v11字段候选与历史outbox安全迁移策略。

## 实际工作
- 根据Manifest确认: bg多进程；排除进程内Mutex。
- 根据DataStore/PublicDatabase/SagerDatabase源码确认选择与H3数据跨两个Room数据库。
- 根据QuickToggleShortcut/AutoNodeStartup/MainActivity/SwitchActivity/ConfigurationFragment/GroupManager/ProfileManager确认选择写入语义不同，Coordinator不能统一把所有入口设成manual=true。
- 比较三种方案，推荐应用内部稳定FileLock + 每进程Mutex；选择双键在PublicDatabase事务中原子写入；H3持锁覆盖selection snapshot、单个Room事务内Chain scan/preflight/delete/outbox commit。
- 明确Chain scan必须与删除、outbox位于同一个SagerDatabase事务，避免独立扫描后数据变化。
- 根据schema10实际字段形成Room v11候选字段及旧outbox canonicalBytes缺失的安全处理；旧记录不得猜测重建。

## 结论
- 推荐方案A为最小影响候选，不是已实现方案。
- FileLock为协作式跨进程锁；任何直接写入旁路都会使H3继续blocked。
- 迁入SagerDatabase是长期备选，需处理PublicDatabase旧值、BackupFragment导入导出和版本回退。
- Room v11仍是候选，migration不创建/不执行。
- H3仍BLOCKED / NOT FROZEN。

## 测试与边界
仅静态设计；未运行FileLock、双进程、Room MigrationTestHelper、Chain坏BLOB、WorkManager、D1或Worker测试。未修改APP/Worker业务代码、DataStore、Room schema/migration/API/workflow；未连接D1、未执行SQL/DDL/DML、未读Secrets、未部署/merge/cherry-pick。

## 下一批
第749批形成Coordinator/锁接口伪代码与全部调用点迁移顺序、锁超时/死锁测试计划、Room10→11逐字段diff；继续不实施业务代码，直至获得实施授权并完成canonical bytes冻结前置。
