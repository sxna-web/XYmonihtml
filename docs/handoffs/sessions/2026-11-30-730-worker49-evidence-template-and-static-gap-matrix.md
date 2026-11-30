# 第730批会话记录｜Evidence模板一致性与A/B/C静态差距矩阵

- 日期：2026-11-30
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-730
- candidate：feature/starjump-worker-dynamic-groups-ab @ 69e6d87861c065d03075be92b98b7bd32f7e8679

## 1. 目标

核对Manifest 0.2.4、Runtime record 0.1.2与人工采集模板字段一致性；建立A/B/C和Worker整体部署静态差距矩阵。

## 2. 产出

- 新增人工采集模板v0.1.1，补充目标fingerprint、binding alias、challenge/nonce/expiry/ledger、trust root/key registry、collector signature、JCS hash、SQL redaction和query completeness规则。
- 新增readiness gap matrix v0.1，覆盖15项GET V2基础依赖、A/B/C、Worker sync-route和overall deploy gates。
- 发现矩阵v0.1把create commit SHA误当blob SHA；保留v0.1，新增v0.1.1修正精确blob SHA。

## 3. 静态状态

- A：readiness未实现、当前schema unknown、app_groups SELECT * row shape unknown。
- B：003缺失，H2/H3冲突guard缺失，result_hash跨进程稳定性未证明。
- C：完整old/new snapshot CAS、固定16 binds、双边事件与readiness未完成。
- Worker sync-route：node_sync_logs三列历史缺失、当前状态unknown，BLOCKED。
- Worker整体部署：按bundle routes求合取，不能标记deploy-ready。

## 4. 验证与边界

- JSON read-back解析和source blob SHA核对通过。
- 未连接D1、未执行SQL/PRAGMA/SQLite/Node/Miniflare/workerd；未读取Secrets；未生成密钥；未改业务源码/DDL/tests/workflow；未部署/merge。

## 5. 下一批

第731批：独立负面复核A/B/C矩阵，检查optional CARD mapping fallback、readiness入口映射；保持只读，不改源码。