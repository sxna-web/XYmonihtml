# 2026-12-05｜APP 6.00.96：侧边栏分享 + 卡密「失活/过期」概念修正（补丁 12）

- 分支 `ai/app-693-ads`，提交 `22abd58`；版本 6.00.96（versionCode 124 → 620）
- 构建 run22 SUCCESS，APK 已交付；未真机验证

## 1. 用户提出的两点

1. 侧边栏没有分享功能，想把 App 分享给别人用。
2. 业务澄清：**卡密失活 ≠ 卡密过期**。
   - 失活：**未激活**的卡密，因为该 VIP 管理员的后台到期超过 7 天而被暂停，不能激活；管理员续费后自动恢复正常。
   - 过期：卡密自身有效期到了，需要换新卡。

Worker 证据：`deactivateCardsForAdmin` 只更新 `status='normal' AND manual_disabled=0 AND activated_at IS NULL AND used_at IS NULL AND 未过期` 的卡，`inactive_reason='admin_vip_expired'`；`restoreCardsForAdmin` 反向恢复同一批。

## 2. 改动（补丁 12）

| 文件 | 改动 |
|---|---|
| `res/menu/main_drawer_menu.xml` | 侧边栏「版本与下载」下新增「分享给朋友」（`nav_share`） |
| `ui/MainActivity.kt` | 处理 `nav_share` → `StarJumpShareApp.share(this)` |
| `starjump/StarJumpShareApp.kt`（新增） | 取 `/api/app/version` 的下载地址（未配置时回退 api_base），拼上本机管理员编号（有绑定才加），走系统分享面板；不含卡密、令牌、设备号 |
| `values/strings.xml` | `nav_share` = 分享给朋友 |
| `starjump/StarJumpApi.kt` | `RedeemResult` 增加 `errorCode`，解析失败响应顶层的 `code` |
| `starjump/StarJumpEntitlementCodes.kt` | 新增 `activationMessage(code, fallback)`：`CARD_INACTIVE` → 失活说明（管理员续费后自动恢复）；`CARD_EXPIRED` → 过期说明并注明「不是失活」；`CARD_DISABLED`/`CARD_USED` 各自文案；其它回退服务端文本 |
| `ui/ActivationActivity.kt` | 激活失败改用上面的映射，不再直接显示「卡密当前不可用」 |
| `app/src/test/.../StarJumpEntitlementCodesTest.kt` | 新增 2 项：失活与过期文案必须不同；未知码回退服务端文本 |

## 3. 验证

- 原始 ZIP + `01..12` 顺序应用成功，结果与工作树一致；补丁 12 覆盖 8 个文件。
- 构建 run `47391565432`（run22，head `22abd58`）Build + Sign success，`versionName='6.00.96'` 校验通过。
- 产物：`xingyue-6.00.96.apk`，17,216,192 bytes，SHA-256 `ef566c1aad73bf461679444a785a81758bc2c0a558706111f3268fa9ee6215fe`，手机 `Download/DSH-Go/xingyue-6.00.96.apk`。
- APK 抽查：dex 含 `StarJumpShareApp`、「卡密已失活」「不是失活」「续费后会自动恢复」「管理员编号」；资源含 `nav_share`「分享给朋友」。
- 未执行：真机点分享、用失活卡密激活验证文案。

## 4. 回滚

删除 `app/versions/6.00.93/patches/12-share-app-and-inactive-wording.patch`，版本回退 6.00.95/123 后重建。

## 5. 备注

- 分享文案里的下载地址来自后台「更新 APP 配置」的下载地址；没配置时分享出去的是 API 域名，需要运营补配置。
- 失活的卡在后台「管理员续费」后由维护任务恢复，APP 端提示的是「稍后再试」。
