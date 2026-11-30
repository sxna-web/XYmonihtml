# 第728批｜Manifest版本链、签名闭包与Readiness真值表复核

- 日期：2026-11-30
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-728
- main起始HEAD：5d10550a152112a67e6d181143ddfebb44cf276c
- candidate：feature/starjump-worker-dynamic-groups-ab @ 69e6d87861c065d03075be92b98b7bd32f7e8679
- 本批范围：独立复核Manifest 0.2.3/runtime record 0.1.2的精确引用、签名payload和A/B/C/Worker overall状态传播；新增0.2.4真值表；不连接D1。

## 1. 复核发现与修正

- 0.2.3固定的runtime record仍指向0.1.1，而0.1.2已成为最新trust-chain设计版本。0.2.4现已精确pin runtime record 0.1.2的path、schema_version和blob SHA ddadc88fee6601427eb6753f4f0baaf0a920abe5。
- 0.2.4增加runtime record版本链0.1.0/0.1.1/0.1.2及blob SHA，保留所有旧版本。
- 新增A/B/C与Worker sync-route/overall deploy readiness真值表，明确证据可信前置条件、每个能力自身依赖和状态继承规则。

## 2. Readiness真值表要点

- A_catalog_v2：只要求GET V2/catalog声明依赖、002四表/索引/FK/triggers和app_groups当前完整行结构；node_sync_logs不在A依赖闭包。
- B_device_ack_h2_h3：A READY + 003 H2/H3冲突guard行为验证 + APP result_hash跨进程稳定性证明 + readiness先于state init。
- C_card_owner_transfer：A READY + owner-transfer完整业务schema + old/new完整group snapshot CAS + 固定16 JSON binds + 双边同batch generation events。
- Worker sync-route compatibility：独立要求node_sync_logs含trigger_kind、duration_ms、missing_nodes；当前状态BLOCKED_NODE_SYNC_LOGS_SCHEMA_UNKNOWN。
- Worker bundle deploy：按实际bundle包含的所有route gate求合取；任一必需schema gate UNKNOWN/BLOCKED则不能标记deploy-ready。

## 3. 证据与信任边界

- 所有runtime evidence必须精确pin manifest和record path/version/blob SHA。
- 只有target binding匹配、challenge未过期且未消费、collector签名有效、trust root/key registry已pin且未撤销、capture完整、所有查询成功、hash有效时，证据才可能为TRUSTED_CURRENT。
- 当前trust root/key registry未配置，没有生成密钥，也没有签名的runtime schema证据。
- A/B/C readiness实现不存在；真实D1没有只读introspection。

## 4. node_sync_logs边界更正

Candidate Worker49源码显示node_sync_logs用于同步提交INSERT、同步日志查询及表存在清单，不在GET V2 catalog依赖闭包。因此它不应自动阻断A/B/C catalog readiness；但包含sync commit/log routes的Worker bundle部署必须通过独立node_sync_logs列兼容gate。当前三列状态仍UNKNOWN，整体Worker sync-route compatibility BLOCKED。

## 5. 新增产出

- Manifest v0.2.4：tools/database_migrations/candidate_migrations/APP-GROUP-SYNC-schema-manifest-v0.2.4.json。
- v0.2.4创建commit：5d10550a152112a67e6d181143ddfebb44cf276c。
- 旧版v0.2.3、runtime record 0.1.2及所有历史版本保留。

## 6. 测试与操作边界

- v0.2.4生成前通过JSON.parse语法解析；创建后执行read-back JSON解析及runtime record blob SHA/版本/状态核验。
- 未运行JSON Schema validator/CI、SQL/SQLite/Node/Miniflare/workerd；未连接D1；未读取Secrets/bindings；未生成密钥；未修改Worker/API/APP/DDL/tests/workflow；未merge/deploy。
- node_sync_logs当前真实D1列状态未知，Worker sync-route gate继续BLOCKED。

## 7. 下一批

第729批建议进行schema evidence contract的最终跨文档审计：
1. 统一manifest 0.2.4、runtime record 0.1.2、A/B/C/Worker gate和Batch77 default-deny引用。
2. 检查状态真值表是否有不可能READY组合或遗漏状态。
3. 定义只读证据采集的人工操作/输出交接模板，但不连接D1、不创建密钥。
4. 保持node_sync_logs阻断，直到用户提供或授权取得新鲜目标schema证据。

## 8. 回滚

本批仅新增manifest与审计/会话/进度/接手文档；可revert本批提交，无数据库回滚事项。