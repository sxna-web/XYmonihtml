# 星跃管理平台 V2.5｜最新 AI 接手卡（2026-11-30）

> 本文件为最新接手入口。开始工作前先读AGENTS.md、功能基线、工具可靠性总方案、总进度和本卡指向的最近会话记录。

## 当前项目位置

- 仓库：sxna-web/XYmonihtml；归档分支：main。
- Worker候选分支：feature/starjump-worker-dynamic-groups-ab；候选HEAD：69e6d87861c065d03075be92b98b7bd32f7e8679。
- main/candidate仍diverged；禁止整体merge/cherry-pick。

## 最新批次

- 第726批报告：docs/audits/StarJump_Worker49第726批RuntimeEvidence目标绑定哈希确定性与FailClosed审计_2026-11-30.md
- 第726批会话：docs/handoffs/sessions/2026-11-30-726-worker49-runtime-evidence-hardening.md
- Manifest v0.2.2：tools/database_migrations/candidate_migrations/APP-GROUP-SYNC-schema-manifest-v0.2.2.json
- Runtime Evidence record v0.1.1：tools/database_migrations/candidate_migrations/APP-GROUP-SYNC-runtime-schema-evidence-record-v0.1.1.json
- 报告创建commit：7df9140725eca9fcb3ac26c03313f1959ce2c8b4
- 会话创建commit：21c826b77a6a060ed95b36c76ccca9a86f94d209

## 第726批结论

- 目标身份必须绑定environment、opaque target ref、expected/observed binding alias和target fingerprint；fingerprint只作关联，不作认证。
- 加入one-time challenge/nonce/expiry/verifier ledger及trusted collector detached signature；缺失时UNATTESTED/UNKNOWN。
- 规范化采用RFC8785 JCS；定义数组排序和精确SQL字节保留；schema payload hash与完整evidence record hash分开。
- Trigger SQL脱敏后不能独立证明语义；没有trusted raw-digest attestation时必需trigger gate阻断。
- query-by-query结果、COMPLETE/PARTIAL/FAILED、views/unknown objects和collector errors必须完整；部分采集一律UNKNOWN_FAIL_CLOSED。
- v0.2.2和runtime record v0.1.1仅设计草案；没有D1连接、SQL执行或生产验证。

## 永久安全边界

- Batch77真实D1 default-deny；不连接/读写/迁移真实D1。
- 不读取Secrets/bindings，不部署Worker/APP，不merge/cherry-pick候选分支。
- 未经用户明确授权，不改候选Worker/API/APP/DDL/tests/workflow。
- 不擅自新增node_sync_logs扩列迁移；trigger_kind/duration_ms/missing_nodes当前状态未知，持续BLOCKED_FAIL_CLOSED。
- APP唯一开发基线仍为6.00.50 DEV。

## 第727批唯一首要任务

跨版本一致性审计：
1. 核对v0.2.2引用的runtime record版本与路径/blob SHA。
2. 设计manifest版本迁移/兼容规则，避免接手者误用v0.2/v0.2.1。
3. 离线设计collector trust root与key rotation，不创建密钥、不读取Secrets。
4. 检查A/B/C对UNATTESTED/EXPIRED/REPLAYED/PARTIAL/REDACTED/UNKNOWN的状态传播。
5. node_sync_logs继续BLOCKED_FAIL_CLOSED。

## 基础入口

- AGENTS.md
- docs/星跃管理平台V2.5_功能基线与权限验收规范.md
- docs/audits/StarJump_V2.5_工具可靠性项目连续性与总进度控制总方案_V1_2026-11-27.md
- docs/星跃管理平台V2.5_开发进度与测试验收记录.md
- 最近会话：docs/handoffs/sessions/2026-11-30-726-worker49-runtime-evidence-hardening.md
- 第725批报告：docs/audits/StarJump_Worker49第725批Manifest证据来源负面复核与RuntimeEvidence记录设计_2026-11-30.md