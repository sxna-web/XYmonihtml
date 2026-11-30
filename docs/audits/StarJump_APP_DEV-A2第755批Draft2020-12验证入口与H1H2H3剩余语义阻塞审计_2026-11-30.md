# 第755批｜Draft 2020-12验证入口与H1/H2/H3剩余语义阻塞复核

- 日期：2026-11-30
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-755
- 状态：OFFICIAL_VALIDATOR_AUTOMATION_ADDED / EXECUTION_PENDING / P2_BLOCKED / NO_RUNTIME_CHANGE
- 主仓库：`sxna-web/XYmonihtml`
- 起始main HEAD：`34d8ef850c7b37b726bc5b629fcf75580768803b`
- 本批验证脚本提交：`da7418c4db81bcd918d3975907273b426fe35465`
- Workflow初始提交：`5daffa460cd97ceb57c1efac935f753ad8f60a84`
- Workflow修正提交：见main最新HEAD及独立会话记录

## 1. 范围与影响
本批新增隔离的官方Schema验证脚本与GitHub Actions workflow；复核当前main的两份Schema、14个active fixture及Worker候选分支源码。没有修改APP/Worker业务逻辑、API、DDL、Room migration、Secrets或生产配置。

## 2. 官方Draft 2020-12验证入口
新增：
- `tools/protocol_validation/app_groups_v2/validate_schemas.py`
- `.github/workflows/app-groups-v2-schema-validation.yml`

脚本固定使用 `jsonschema==4.26.0`，执行两份schema的 `Draft202012Validator.check_schema`、14个fixture的完整实例校验、FormatChecker，以及5项负面变异拒绝检查。workflow在相关协议文件/脚本变更时自动触发，并支持workflow_dispatch。

写入后已从GitHub main逐文件read-back，内容与提交返回一致。当前GitHub连接未提供该push workflow run的可查询run ID；本批没有把workflow已添加误报为官方validator已通过。官方校验的真实执行状态仍为PENDING，须取得Actions run/job/log证据后才能标记PASS。

本地容器尝试访问raw.githubusercontent.com失败（DNS不可用）；未把网络失败包装成测试结果。

## 3. 当前Worker候选源码实证复核
重新读取候选分支 `feature/starjump-worker-dynamic-groups-ab` HEAD `69e6d87861c065d03075be92b98b7bd32f7e8679`，Worker49文件blob `5d766c2d9c4901aa894839a6645096f1bd6de9b8`，候选DDL `APP-GROUP-SYNC-002.sql` blob `6fd62f714d28aa867a55d98aa3f44a57b13db23e`。

静态源码仍确认：
1. H2 UPSERT使用 `excluded.applied_generation >= existing.applied_generation`；同generation不同snapshot_hash仍可覆盖，未见同代hash冲突原子保护。
2. H3 ACK仍使用 `INSERT OR IGNORE INTO app_device_catalog_event_acks`；未见先验证既有admin/generation/result_hash一致性的原子断言，也未见稳定的 `ACK_RESULT_HASH_CONFLICT` 409映射。
3. GET groups V2 / ACK的device_id与token仍存在query transport路径；未发现已冻结的能力协商与完整旧客户端兼容切换证据。不能单边把APP请求改为body/header。
4. 因上述问题，H2/H3不得标记双端通过，P2继续BLOCKED / NOT FROZEN。

## 4. Schema表达能力与语义边界
- H1 Schema可限制结构、字段白名单、类型、safe integer数值范围；不能单独证明顶层admin_user_id与每个group.admin_user_id相等、canonical排序、UTF-8/JCS字节规则。
- H2 Schema可限制字段结构及部分条件分支；不能证明generation与prior_receipt数值关系、重放值与已存值完全相等、事务实际commit/rollback或ACK网络行为。H2-05/06/07仍需行为测试。
- H3 Schema的resource_type/node_id关系约束仅为结构校验；不能证明远端mapping所有权、Chain BLOB完整扫描、选择状态锁、Room事务与outbox持久化。
- JSON实例校验无法恢复原始JSON数字词法；APP parser仍需拒绝1.0、1e2等非整数词法并限制JS safe integer范围。

## 5. APP端与H3阻塞保持
DEV-A2 P1此前已核实仍缺Groups V2 GET/ACK业务调用、canonicalizer/JCS/SHA、完整H2 receipt事务、H3 cleanup/outbox/WorkManager链路。Chain BLOB strict scan、跨进程SelectionCoordinator、Room canonical bytes持久化仍未解决。不得进入破坏性清理实现。

## 6. 回滚与安全边界
本批新增的脚本/workflow可通过单独恢复其文件版本回滚；未改变业务运行路径。未连接真实D1；未执行SQL/PRAGMA/DDL/DML；未读取Secrets/bindings；未部署、未merge、未cherry-pick；未覆盖6.00.50原始ZIP或DEV-A1归档。

## 7. 下一步
1. 取得本workflow实际Actions run/job/log，验证官方Draft 2020-12 schema meta-check、14 fixtures和5负向样例。
2. 若官方验证失败，按第一处失败修复schema或脚本，不放宽字段白名单。
3. 后续独立工作应先补Worker H2同代异hash与H3异hash原子冲突保护的候选测试/DDL设计，再解决APP兼容协商；不执行真实D1。
4. H3清理继续BLOCKED，直到Chain严格扫描、跨进程选择协调、Room canonical bytes outbox和Worker冲突语义均有可复核证据。


## 补充更正
- Workflow修正提交：`867ed4ed0711ac079bcf1a0d107ea6c0d9c7b27c`；删除setup-python的pip cache配置，避免无requirements/pyproject依赖清单时缓存路径解析失败。read-back blob：`94d1174cb54bdc878906d53a0c9d86ad884af0a5`。此修正已写入main，但Actions实际执行仍PENDING。
