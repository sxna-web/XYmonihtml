# 私版 APP 定制（预设购卡链接 / 免激活进入）

## 现状（6.01.19 公版）
- 首次打开先进入激活页，需要输入卡密
- 购买入口由后台“购买入口管理”下发，未配置时不显示
- 代码里已有 `StarJumpPurchase.applyPrefill` / `refresh` 的预填入口，可扩展

## 目标
1. 首次打开不要求激活，直接进入预设链接（例如机场订阅/购买页）
2. 可预置购买链接，点击即打开

## 实现建议（需单独打补丁，私版分支）
- 编译期注入：在 assets 放 `starjump_private.json`：
  { "skip_activation": true, "preset_url": "https://你的购买页", "title": "购买卡密" }
- ActivationActivity.onCreate：读取该配置，若 skip_activation=true 且有预设链接，直接 startActivity 打开预设链接，并 finish 回主页（或常驻一个“购买”按钮）
- 主页购买按钮：若配置存在，优先打开预设链接；否则沿用后台购买入口
- 私版必须使用不同的 applicationId 或渠道标记，避免和公版互相覆盖；版本号也要独立递增
- 私版不要打进公版仓库的 artifacts 分支，另建 `artifacts/starjump-private`

## 注意
- 该功能尚未实现，属于二次开发；先按 02 文档验证公版构建，再引入私版补丁
- 私版配置里不要写密钥/后台口令
