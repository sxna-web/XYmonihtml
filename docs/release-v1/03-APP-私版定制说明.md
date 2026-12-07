# 私版 APP：首次打开直达预设链接（含构建方法）

## 已有的机制
- `StarJumpPurchase.applyPrefill` 会在首次启动时读取 `assets/starjump_prefill.properties`
- 私版补丁 50 增加了 `skip_activation`：未激活且为 true 时，打开 APP 直接跳转 `purchase_url`

## 文件位置（仓库）
- app/versions/private/assets/starjump_prefill.properties   ← 改这里
- app/versions/private/patches/50-private-link.patch        ← 私版补丁（已生成）
- app/versions/private/release-version.txt                  ← 私版版本号（6.10.00 / 200）
- .github/workflows/starjump-private-signed.yml             ← 私版构建工作流
- 产物分支：artifacts/starjump-private（xingyue-private-<版本>.apk）

## 放链接的完整步骤
1. 打开 app/versions/private/assets/starjump_prefill.properties，填写：
   purchase_url=https://你的购买页地址
   skip_activation=true
   （skip_activation=false 表示仍需激活，只是预置购买入口）
2. 修改 app/versions/private/release-version.txt：
   VERSION_NAME=6.10.01（每次改）
   VERSION_CODE=201（每次 +1）
3. 提交并推送（任意分支，工作流路径触发）：
   git add app/versions/private
   git commit -m "private: set purchase link"
   git push
4. 打开 GitHub → Actions → “StarJump Private Signed APK” 等待成功
5. 下载：
   产物分支 artifacts/starjump-private 下 xingyue-private-<版本>.apk
   或用同名 workflow 的 Artifact（starjump-private-unsigned-*）
6. 发给用户安装（和公版可共存或在另一台手机安装；签名相同，可覆盖同包名旧版）

## 注意
- 私版不要上传到后台 releases 表，也不要放 admin/dl，避免公版用户更新到私版
- 私版与公版同包名 com.xingyue.app，同签名时互相覆盖；如果要并行安装，需要改 applicationId（那会变成另一个应用，卡密/数据不共享）
- 链接必须 http(s)，留空则不跳转
- 私版首次启动跳转后用 finish 回主页，不阻断用户后续输入卡密
- 私版仍需后台和卡密才能拉节点；如果只想跳转购买页可单独 `skip_activation=true`

## 以后怎么更新私版
- 改链接：只改 properties，版本号 +1，推送 → Actions 出包
- 代码更新：把公版补丁同步到 6.00.93/patches（私版自动包含），私版补丁不用改
- 换构建环境/仓库：见 07-重构与另起仓库.md
