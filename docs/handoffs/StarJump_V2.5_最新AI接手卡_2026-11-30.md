# 星跃管理平台 V2.5｜最新 AI 接手卡（2026-11-30）

> 本文件为最新接手入口。开始工作前先读AGENTS.md、功能基线、工具可靠性总方案、总进度和本卡指向的最近会话记录。

## 当前项目位置

- 仓库：sxna-web/XYmonihtml；归档分支：main。
- Worker候选分支：feature/starjump-worker-dynamic-groups-ab；候选HEAD：69e6d87861c065d03075be92b98b7bd32f7e8679。
- main/candidate仍diverged；禁止整体merge/cherry-pick。

## 最新批次

- 第727批报告：docs/audits/StarJump_Worker49第727批Manifest版本兼容信任链与Readiness状态传播审计_2026-11-30.md
- 第727批会话：docs/handoffs/sessions/2026-11-30-727-worker49-manifest-trust-lineage-readiness.md
- Manifest v0.2.3：tools/database_migrations/candidate_migrations/APP-GROUP-SYNC-schema-manifest-v0.2.3.json
- Runtime Evidence record v0.1.2：tools/database_migrations/candidate_migrations/APP-GROUP-SYNC-runtime-schema-evidence-record-v0.1.2.json
- 报告创建commit：b8966212e7cfd85038073a86b2c82a17f6168086
- 会话创建commit：1aeb9c29f0ed31bf89aa5c1a1770803f742c66e8

## 第727批结论

- Manifest版本链已核对；0.2.3固定Runtime record 0.1.1精确blob SHA。消费者必须pin path/version/blob SHA，禁止implicit latest/fallback/downgrade。
- 新增离线trust root/collector key registry/key rotation/revocation/签名payload设计；没有创建密钥、registry或读取Secrets。
- 修正node_sync_logs与A/B/C的过度耦合：它属于Worker sync-route compatibility gate，不属于GET V2 catalog A/B/C依赖；但若Worker bundle包含sync routes，整体部署必须满足该gate。
- 所有非TRUSTED_CURRENT状态均fail closed；能力依赖按各自闭包传播，Worker整体部署另按bundle route闭包计算。
- node_sync_logs三列当前真实数据库状态UNKNOWN，Worker sync-route gate仍BLOCKED。

## 永久安全边界

- Batch77真实D1 default-deny；不连接/读写/迁移真实D1。
- 不读取Secrets/bindings，不部署Worker/APP，不merge/cherry-pick候选分支。
- 未经用户明确授权，不改候选Worker/API/APP/DDL/tests/workflow。
- 不擅自新增node_sync_logs扩列迁移。
- APP版本基线仍为6.00.50 DEV。

## 第728批唯一首要任务

独立复核v0.2.3/runtime record v0.1.2：
1. source refs、runtime record精确blob SHA、trust registry pin和签名payload闭包。
2. 版本pin/兼容规则和禁止降级策略。
3. A/B/C与Worker overall deployment gate完整状态真值表。
4. 保持离线，不连接D1、不创建密钥、不实现collector/readiness代码。
5. node_sync_logs继续BLOCKED_FAIL_CLOSED。

## 基础入口

- AGENTS.md
- docs/星跃管理平台V2.5_功能基线与权限验收规范.md
- docs/audits/StarJump_V2.5_工具可靠性项目连续性与总进度控制总方案_V1_2026-11-27.md
- docs/星跃管理平台V2.5_开发进度与测试验收记录.md
- 最近会话：docs/handoffs/sessions/2026-11-30-727-worker49-manifest-trust-lineage-readiness.md
- 第726批报告：docs/audits/StarJump_Worker49第726批RuntimeEvidence目标绑定哈希确定性与FailClosed审计_2026-11-30.md