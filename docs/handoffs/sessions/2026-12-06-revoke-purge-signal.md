# 2026-12-06｜卡密删除后 APP 清理本地缓存：服务端信号

- 分支 `ai/room-apply`；Worker `512704a1`

## 现状与边界

- APP 端目前**没有**「卡密被删除 → 定时清理本地缓存」的机制；已有的 24 小时清理只针对**卡密过期**（`purge_at = expires_at + 24h`，APP 读取 `expired_entitlements.purge_at_epoch`）。
- 删除卡密时服务端只能撤销授权、停止下发；已下载到本地的节点配置无法远程擦除。要做「删除后 N 小时清缓存」，必须发新版 APK。

## 服务端已加的信号（本次）

- 删除卡密 / 解绑设备时，`app_entitlements` 置为 `revoked` 并写 `purge_at = now + 1 小时`。
- APP 目录响应新增 `revoked_entitlements`：
  ```json
  { "id","admin_user_id","card_id","purge_at_epoch","status" }
  ```
  与 `expired_entitlements` 结构一致，便于 APP 复用现有清理逻辑。
- 清理时间目前固定 1 小时（可改为环境变量或 6/24 小时）。

## APP 需要的改动（下一版）

1. 解析 `revoked_entitlements`；
2. 若本机缓存对应 admin/card 的节点，先继续可用，到 `purge_at_epoch` 后删除本地配置并提示「授权已被管理员删除」；
3. 重新激活卡密后再次正常加载。

## 验证

- Worker 部署成功；目录接口结构未破坏（新增字段可选）。
- 未验证：APP 端清理行为（需要新版 APK 与本机测试）。
