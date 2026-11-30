# 第756批会话｜Worker H2/H3冲突保护候选测试契约

日期：2026-11-30  
批次：SJ-APP-650-DYNAMIC-GROUPS-AB-756  
报告：docs/audits/StarJump_APP_DEV-A2第756批Worker-H2H3冲突保护候选测试契约审计_2026-11-30.md

## 开始前核对
- 重新读取根目录AGENTS、README、最新接手卡、功能基线、总进度、工具可靠性总方案、P2协议候选和第755批报告。
- main起始HEAD：ece7e2ab1d9f7874fa23e6e697373c5233a955f7。
- Worker候选分支HEAD：69e6d87861c065d03075be92b98b7bd32f7e8679。

## 只读源码核验
- Worker49 blob：5d766c2d9c4901aa894839a6645096f1bd6de9b8。
- APP-GROUP-SYNC-002.sql blob：6fd62f714d28aa867a55d98aa3f44a57b13db23e。
- test_app_group_sync_lifecycle_v2.py blob：0c5d0edabe6ad89d6da2e512e8da8da253139b49。
- Worker H2 UPSERT允许同代异snapshot_hash覆盖；H3 ACK使用INSERT OR IGNORE，缺少异hash/异admin/异generation稳定冲突拒绝。
- 当前SQLite测试覆盖同hash重复及scope/append-only，但没有证明候选DDL对异hash冲突的保护；未发现handler层稳定409映射。
- 形成H2/H3原子语义、DDL trigger、handler、batch rollback、并发与旧客户端能力协商测试矩阵。

## 测试状态
- 本批为只读静态核验和测试契约设计；没有运行Node/SQLite/Worker handler测试。
- 不得把候选测试矩阵写成实现或通过结果。
- 官方Draft 2020-12 workflow实际Actions run/job/log仍未取得，状态PENDING。

## 安全边界
未修改Worker业务代码、候选DDL、APP源码、Room migration、API、Secrets或生产配置；未连接真实D1；未执行SQL/PRAGMA/DDL/DML；未部署、merge、cherry-pick。

## 下一批
先获取Schema验证workflow实际Actions执行证据；若可获得则按日志处理。之后如获准，才在候选分支单独实现APP-GROUP-SYNC-003及隔离SQLite/handler测试。H3 cleanup仍BLOCKED。