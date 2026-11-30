# 第727批会话记录｜Manifest版本兼容、信任链与Readiness传播

- 日期：2026-11-30
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-727
- candidate：feature/starjump-worker-dynamic-groups-ab @ 69e6d87861c065d03075be92b98b7bd32f7e8679

## 1. 目标

核对manifest/runtime record版本链；设计严格版本兼容、trust root/key rotation与A/B/C readiness状态传播；复核node_sync_logs是否属于A/B/C依赖。

## 2. 实际复核

- 重新fetch Manifest 0.1/0.2/0.2.1/0.2.2及Runtime record 0.1/0.1.1，逐个核对blob SHA。
- 复核candidate Worker49 node_sync_logs引用：同步提交INSERT、sync logs route读取和表存在清单；不在GET V2 catalog业务依赖闭包。
- 发现0.2.2将node_sync_logs列差异列入A_catalog_v2 known_blockers过宽，可能误阻断A/B/C catalog readiness。

## 3. 修订产出

- 新增Manifest 0.2.3，runtime record ref包含精确blob SHA。
- 新增Runtime record 0.1.2，定义root pin、collector public-key registry、环境范围、有效期、rotation epoch、revocation和签名payload绑定。
- 版本选择要求精确path/version/blob SHA；禁止implicit latest、fallback和静默降级。
- node_sync_logs改为独立Worker sync-route compatibility gate；不自动阻断A/B/C catalog readiness。Worker bundle包含同步route时，整体部署仍须通过该gate。
- 明确UNATTESTED/EXPIRED/REPLAYED/TARGET_MISMATCH/PARTIAL/FAILED/REDACTED_UNVERIFIABLE/UNKNOWN的fail-closed传播。

## 4. 安全边界

- 只设计trust model；没有生成密钥、创建key registry、读取Secrets或签名。
- 未连接D1、未执行SQL/SQLite/Node/Miniflare/workerd。
- 未修改Worker/API/APP/DDL/tests/workflow；未merge/deploy。
- node_sync_logs三列当前真实schema仍UNKNOWN，Worker sync-route gate保持BLOCKED。

## 5. 下一批

第728批：独立复核v0.2.3/runtime record 0.1.2的source refs、签名payload闭包、版本pin与A/B/C/Worker overall状态矩阵；继续离线。