# 第729批｜Evidence Contract跨文档一致性与采集交接模板审计

- 日期：2026-11-30
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-729
- main起始HEAD：04a006c427acb60e0746340ec35a4930f1eeee98
- candidate：feature/starjump-worker-dynamic-groups-ab @ 69e6d87861c065d03075be92b98b7bd32f7e8679
- compare：diverged；candidate ahead 894 / behind 692；merge base 665c978e4e8d847d6700217175187e3c5a5c7c52
- 本批范围：跨文档核对manifest/runtime record/状态真值表/AGENTS/README/进度/接手卡；新增人工只读采集交接模板；不连接D1。

## 1. 跨文档一致性

- Manifest v0.2.4 runtime record ref精确匹配Runtime record v0.1.2 path/version/blob SHA。
- Manifest版本链与runtime record版本链保留历史文件，不覆盖旧版本；消费者需pin exact path/version/blob SHA。
- AGENTS.md与README.md均指向docs/handoffs/StarJump_V2.5_最新AI接手卡_2026-11-30.md。
- 最新接手卡与总进度均已包含第728批；本批结束后同步更新为第729批。
- A/B/C capability gate与Worker overall deployment gate分开；node_sync_logs只属于Worker sync-route兼容门禁，不自动阻断GET V2 catalog A/B/C。

## 2. 状态真值表负面复核

- TRUSTED_CURRENT要求target/binding匹配、有效且未消费challenge、trusted collector签名、trust root/key registry pin、capture完整、必需查询成功、hash有效。
- UNATTESTED/EXPIRED/REPLAYED/TARGET_MISMATCH/PARTIAL/FAILED/REDACTED_UNVERIFIABLE/UNKNOWN不得READY。
- A只评估GET V2/catalog依赖；B=A+003 H2/H3及APP hash稳定性；C=A+owner-transfer完整schema/CAS/binds/双边事件。
- Worker sync-route compatibility独立检查node_sync_logs三列；Worker整体部署按实际bundle包含的全部route gates求合取。
- schema mismatch按依赖闭包定向阻断，不把无关表错误扩大到所有能力。

## 3. 新增人工采集交接模板

- 文件：docs/backend/StarJump_D1只读SchemaEvidence采集交接模板_v0.1_2026-11-30.md
- 模板仅用于未来单独授权后的schema-only只读证据交接。
- 明确目标环境、database alias、opaque target ref、expected/observed binding alias、UTC时间、授权引用。
- 采集sqlite_master table/index/trigger/view/unknown objects及table_info/index_list/index_info/foreign_key_list完整结果。
- 对敏感trigger SQL采用raw SQL SHA-256 + redacted SQL + trusted attestation；仅有脱敏SQL不能证明语义。
- 任何unsupported/error/遗漏/partial query或collector error都令capture PARTIAL/FAILED，readiness UNKNOWN_FAIL_CLOSED。
- 手工提供的schema文件默认UNATTESTED；无可信签名与challenge ledger不得解除readiness阻断。

## 4. 当前阻断

- 未连接任何D1；没有当前Staging/Production schema证据。
- trust root/key registry未配置，未生成密钥，未签名任何runtime evidence。
- node_sync_logs的trigger_kind/duration_ms/missing_nodes当前状态UNKNOWN；Worker sync-route gate BLOCKED。
- A readiness gate未实现；B缺003 H2/H3；C owner-transfer完整闭包未完成。

## 5. 测试与操作边界

- 模板为Markdown文档，无代码测试。
- 未执行SQL/PRAGMA/SQLite/Node/Miniflare/workerd；未读取Secrets/bindings；未改Worker/API/APP/DDL/tests/workflow；未merge/deploy。
- 本批仅新增模板和审计/会话/进度/接手文档。

## 6. 下一批

第730批建议：
1. 最终核对Manifest 0.2.4、Runtime record 0.1.2和人工采集模板的字段命名/必填条件一致性；
2. 建立候选Worker A/B/C schema readiness静态差距矩阵，仍不实施代码；
3. 复核node_sync_logs与Worker整体部署门禁的适用路由；
4. 保持Batch77 default-deny，不连接D1、不创建密钥、不部署。

## 7. 回滚

本批仅新增采集模板与审计/会话/进度/接手文档；可revert本批提交，无数据库回滚事项。