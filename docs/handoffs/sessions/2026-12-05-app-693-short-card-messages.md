# 2026-12-05｜APP 6.00.97：用户端卡密提示改为短文案（补丁 13）

- 分支 `ai/app-693-ads`，提交 `9e88de4`；版本 6.00.97（versionCode 125 → 625）
- 构建 run23 SUCCESS，APK 已交付

## 1. 用户要求

- 激活/到期时用户端只给短提示：
  - 失活：`卡密已失活，可稍后再试或请联系管理员处理`
  - 过期：`卡密已过期，请更换卡密`
- 详细失活原因（管理员后台到期 7 天等）只出现在管理后台与邮件里。

## 2. 改动（补丁 13）

| 文件 | 改动 |
|---|---|
| `starjump/StarJumpEntitlementCodes.kt` | `activationMessage` 改为短文案：`CARD_INACTIVE` / `CARD_EXPIRED` / `CARD_DISABLED` / `CARD_USED`；未知码仍回退服务端文本 |
| `app/src/test/.../StarJumpEntitlementCodesTest.kt` | 断言精确短文案（失活与过期必须不同） |

未改后台与 Worker：详细状态本来就在后台卡密列表与管理员邮件里。

## 3. 验证

- ZIP + `01..13` 顺序应用成功，结果与工作树一致。
- 构建 run `47397382805`（run23，head `9e88de4`）Build + Sign success。
- 产物：`xingyue-6.00.97.apk`，17,216,192 bytes，SHA-256 `cd3e186ab6cbe69129cb816484e07ab4e37a10e56c4c5ff247ac61358b91402f`，手机 `Download/DSH-Go/xingyue-6.00.97.apk`。
- 未真机验证（需失活/过期卡密场景）。

## 4. 交付链接（最终版只保留最新）

- 后台：https://admin.xingchi.work/
- API 健康检查：https://api.xingchi.work/health
- 最新包直链：https://raw.githubusercontent.com/sxna-web/XYmonihtml/artifacts/starjump-693/xingyue-latest.apk
- 指定版本：https://raw.githubusercontent.com/sxna-web/XYmonihtml/artifacts/starjump-693/xingyue-6.00.97.apk
- 产物分支（含 SHA256SUMS）：https://github.com/sxna-web/XYmonihtml/tree/artifacts/starjump-693
- 构建记录：https://github.com/sxna-web/XYmonihtml/actions/workflows/starjump-app-693-signed.yml

## 5. 回滚

删除 `patches/13-simplify-card-messages.patch`，版本回退 6.00.96/124 后重建。
