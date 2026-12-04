# 2026-12-05｜APP 6.00.95：失活/停用卡密的明确提示（补丁 11）

- 分支 `ai/app-693-ads`，提交 `68da858`；版本 6.00.95（versionCode 123 → 615）
- 状态：构建 run21 SUCCESS，APK 已交付；单测未在本机运行（无 JDK），真机未验证

## 1. 问题

后台停用卡密后，APP 的目录同步会收到 Worker 的 `ENTITLEMENT_EXPIRY_PENDING`（503），但：
- `StarJumpApi.groups` 只保留 `error` 文案，丢掉了机器码；
- `StarJumpCatalogSyncCoordinator` 一律折成 `CATALOG_FETCH_FAILED`，策略按「网络瞬时失败」重试；
- 用户侧表现：节点不再更新/消失，没有任何「卡密失效」的说明。

## 2. 改动（补丁 11）

| 文件 | 改动 |
|---|---|
| `starjump/StarJumpEntitlementCodes.kt`（新增） | 统一判定 `ENTITLEMENT_EXPIRY_PENDING` / `ENTITLEMENT_EXPIRED` / `INCOMPLETE_ENTITLEMENT_SET` / `CARD_INACTIVE` / `CARD_DISABLED`；`noticeText()` 返回「授权已失效 · 节点停止更新 · 点此续费」 |
| `starjump/StarJumpApi.kt` | `CatalogResult` 增加 `errorCode`，解析响应体顶层的 `code` |
| `starjump/StarJumpCatalogSyncCoordinator.kt` | 授权类错误按原码拒绝，不再折成 `CATALOG_FETCH_FAILED` |
| `starjump/StarJumpCatalogSync.kt` | 授权类错误归为 `WAIT_FOR_USER`，不做热重试 |
| `starjump/StarJumpOfflineStatus.kt` | `State.reason` + 持久化 `catalog_stale_reason`；`recordFailure(context, code)` |
| `starjump/StarJumpCatalogSyncRunner.kt` | 把 `outcome.code` 传给离线状态 |
| `widget/StarJumpOfflineBanner.kt` | 授权失效时显示续费文案，点击直达激活页；其它失败仍是离线/同步失败 + 重试 |
| `starjump/StarJumpGate.kt` | 启动时若「本地看起来有效但服务端拒绝」，弹「卡密已失效，节点已停止更新」+ 续费 |
| `app/src/test/.../StarJumpEntitlementCodesTest.kt`（新增） | 4 项：码识别、网络码不误判、策略为 WAIT_FOR_USER、文案 |

## 3. 验证

- 原始 ZIP + `01..11` 顺序应用成功，结果与工作树一致。
- 构建 run `47389168187`（run21，head `68da858`）Build + Sign success；`Verify APK` 断言 `versionName='6.00.95'` 通过。
- 产物：`xingyue-6.00.95.apk`，17,216,192 bytes，SHA-256 `1a9cbc560994decacee3d7fcce7e6628da5fab6391fadfe815b92facaad9132b`，手机 `Download/DSH-Go/xingyue-6.00.95.apk`。
- APK 抽查：dex 含 `StarJumpEntitlementCodes`、`ENTITLEMENT_EXPIRY_PENDING`、「授权已失效」「卡密已失效，节点已停止更新」。
- 单测本机未运行；CI 只跑 `assembleOssRelease`，不跑单测。
- 未真机验证：需要一张停用卡密才能复现。

## 4. 回滚

删除 `app/versions/6.00.93/patches/11-card-inactive-notice.patch`，把 `release-version.txt` 回退为 6.00.94/122 后重建。

## 5. 说明

- 这版只改 APP；Worker 与后台无改动。
- 想让停用立刻生效仍依赖 Worker 的维护任务（Cron 每日 09:00 或超管「运行到期维护」）。
