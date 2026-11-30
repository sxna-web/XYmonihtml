# 星跃管理平台 V2.5｜最新 AI 接手卡（2026-11-30）

> 本文件为最新接手入口。开始工作前先读AGENTS.md、功能基线、工具可靠性总方案、总进度和本卡指向的最近会话记录。

## 当前项目位置

- 仓库：sxna-web/XYmonihtml；归档分支：main。
- Worker候选分支：feature/starjump-worker-dynamic-groups-ab；候选HEAD：69e6d87861c065d03075be92b98b7bd32f7e8679。
- main/candidate仍diverged；禁止整体merge/cherry-pick。

## 最新批次

- 第728批报告：docs/audits/StarJump_Worker49第728批Manifest版本链签名闭包与Readiness真值表复核_2026-11-30.md
- 第728批会话：docs/handoffs/sessions/2026-11-30-728-worker49-manifest-version-trust-readiness-matrix.md
- Manifest v0.2.4：tools/database_migrations/candidate_migrations/APP-GROUP-SYNC-schema-manifest-v0.2.4.json
- Runtime Evidence record v0.1.2：tools/database_migrations/candidate_migrations/APP-GROUP-SYNC-runtime-schema-evidence-record-v0.1.2.json
- 报告创建commit：cc8ac0460e5252401a24b715a0ece3dd9aa36621
- 会话创建commit：5dbb87535d22b4fb009e0cc753eb907872966440

## 第728批结论

- v0.2.4修正runtime record版本引用，精确pin 0.1.2 blob SHA ddadc88fee6601427eb6753f4f0baaf0a920abe5。
- 增加Manifest与Runtime record版本链及精确blob pin策略；禁止implicit latest/fallback/downgrade。
- 增加A/B/C和Worker sync-route/overall deploy readiness真值表。
- node_sync_logs不属于GET V2 catalog A/B/C依赖；单独阻断sync-route兼容，且若Worker bundle包含同步routes则阻断整体部署。
- trust root/key registry仍未配置；没有生成密钥；没有签名runtime evidence。
- node_sync_logs三列当前真实D1状态UNKNOWN，Worker sync-route gate BLOCKED。

## 永久安全边界

- Batch77真实D1 default-deny；不连接/读写/迁移真实D1。
- 不读取Secrets/bindings，不部署Worker/APP，不merge/cherry-pick候选分支。
- 未经用户明确授权，不改候选Worker/API/APP/DDL/tests/workflow。
- 不擅自新增node_sync_logs扩列迁移。
- APP版本基线仍为6.00.50 DEV。

## 第729批唯一首要任务

最终跨文档一致性审计：
1. 统一manifest 0.2.4、runtime record 0.1.2、A/B/C/Worker gate和Batch77 default-deny引用。
2. 检查状态真值表是否有不可能READY组合或遗漏状态。
3. 定义只读证据采集的人工操作/输出交接模板，但不连接D1、不创建密钥。
4. node_sync_logs继续BLOCKED_FAIL_CLOSED。

## 基础入口

- AGENTS.md
- docs/星跃管理平台V2.5_功能基线与权限验收规范.md
- docs/audits/StarJump_V2.5_工具可靠性项目连续性与总进度控制总方案_V1_2026-11-27.md
- docs/星跃管理平台V2.5_开发进度与测试验收记录.md
- 最近会话：docs/handoffs/sessions/2026-11-30-728-worker49-manifest-version-trust-readiness-matrix.md
- 第727批报告：docs/audits/StarJump_Worker49第727批Manifest版本兼容信任链与Readiness状态传播审计_2026-11-30.md