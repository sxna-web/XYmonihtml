# 第658批｜CARD owner-transfer 候选 CI 验证触发记录

本分支仅用于触发并核验 `feature/starjump-worker-dynamic-groups-ab` 的候选 CI：
- PR base: `feature/starjump-worker-dynamic-groups-ab`
- 不向 main 提交、不合并、不部署。
- 验证范围：候选分支中 CARD owner-transfer Python SQLite、Node SQL plan/adapter、Worker49 syntax/integration tests。
- 本文件只是 CI 触发标记，不是测试结果或验收报告。

本轮 CI 首次执行已触发，首次失败定位为测试夹具幂等键长度不足（7字符，接口要求至少8字符）；候选分支已修复，更新此标记以触发第二次验证。
第二轮 CI：SQLite 7/7、Node 9/9 均通过；Worker integration 因 Worker.js 新增路由正则过度转义而失败。候选 Worker49 已修正两处正则，现触发第三轮验证。
第三轮候选安全加固：owner-transfer SQL batch 增加 user_sessions 原子校验，要求本人 active super_admin、session 未撤销/未过期且非 acting-as；Python SQLite 增加对应拒绝测试，Node 增加契约断言。触发下一轮 CI。
第四轮回归补充：SQLite 测试进一步覆盖 actor 被降级为普通用户、账号被停用时，同一原子 session guard 必须拒绝转移。
第五轮回归：新增独立候选迁移 APP-CARD-GROUP-MAPPING-001.sql，移除基础 fixture 中映射表/历史表/管理员幂等表及触发器定义，相关 SQLite tests 改为实际执行该 migration；owner-transfer tests 也按 mapping → A+B catalog → owner-transfer 的顺序执行。
第六轮回归：候选 migrations 已从 tools/database_migrations/migrations/ 移至 candidate_migrations/，避免被本地正式迁移校验器自动加载；CI 增加 test_runner.py 回归，确认 active migrations 清单仍仅 CORE-MIG-001/NTF-001/NTF-002。
第七轮修正：迁移校验器测试发现旧版 APP-GROUP-SYNC-001 仍留在 active migrations 目录，导致CORE迁移前被错误加载；该V1候选文件也已移至 candidate_migrations，active目录恢复只含 CORE/NTF 三项。
第八轮修正：V2 lifecycle 与 Worker bulk-event SQLite tests 也改为读取 candidate_migrations/APP-GROUP-SYNC-002.sql；active migrations 目录保持 CORE/NTF 三项，候选测试路径全部统一。