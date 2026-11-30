# 第749批会话｜SelectionCoordinator调用点迁移契约、锁顺序与Room v11字段差异

日期：2026-11-30
批次：SJ-APP-650-DYNAMIC-GROUPS-AB-749
对应报告：docs/audits/StarJump_APP_DEV-A2第749批SelectionCoordinator调用点迁移契约锁顺序与Room11字段差异_2026-11-30.md

## 目标
承接第748批，输出可实施的SelectionCoordinator伪代码契约、每个原写入点迁移语义、统一锁顺序、FileLock故障边界、Room v10→v11字段差异和测试矩阵。

## 实际工作
- 定义SelectionSnapshot、SelectionWriteResult和Coordinator API语义。
- 逐项映射SwitchActivity、ConfigurationFragment、QuickToggleShortcut(:bg)、AutoNodeStartup、MainActivity、GroupManager、ProfileManager。
- 明确MainActivity保留manual flag；手动选择true；自动选择false；fallback必须在锁内CAS；组/节点删除须与selection协调。
- 固定锁顺序：本地Mutex→跨进程FileLock→PublicDatabase事务→SagerDatabase事务；禁止反向申请。
- 固定H3同一Room事务内完成Chain raw scan、preflight、精确删除、outbox/canonicalBytes写入和pending状态CAS。
- Room v11字段草案：pendingReasonsJson、attemptCount、lastAttemptAt、nextAttemptAt、lastErrorClass、rowVersion；outbox canonicalBytes(nullable for legacy)、nextAttemptAt、ackConfirmedAt、lastErrorClass、rowVersion。
- 明确旧outbox缺canonicalBytes时blocked_legacy_payload，不从JSON猜测重建。
- 建立多进程、选择语义、H3事务三组测试矩阵和实施门禁。

## 结论
本批仅形成实施契约，没有获得/使用业务代码修改授权。H3仍BLOCKED / NOT FROZEN；FileLock方案尚未实现或验证；Room v11仍为候选。

## 测试与安全边界
未运行任何Android/Room/多进程/SQLite/Worker/D1测试；未创建代码/migration/workflow；未执行SQL/DDL/DML；未连接D1、未读Secrets、未部署/merge/cherry-pick。

## 下一批
第750批核对canonical bytes双端冻结证据，形成具体文件改动清单、兼容影响与回滚方案；未冻结前不写H3删除代码。
