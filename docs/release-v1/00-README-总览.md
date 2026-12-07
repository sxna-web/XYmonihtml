# 星跃（StarJump）正式版 v1 资料包

版本基线：APP 6.01.19（versionCode 740）、后台 admin/index.html、Worker starjump-api-staging
日期：2026-12-07

## 目录
- 00-README-总览.md              本文件，先看这里
- 01-后台部署指南.md             Cloudflare Worker / D1 / Pages 全流程
- 02-APP构建指南-公版.md         GitHub Actions 自动构建 APK
- 03-APP-私版定制说明.md         预设购卡链接、免激活进入（需二次开发）
- 04-版本发布与强制更新.md       版本号、releases 表、force 策略、回滚
- 05-排错手册.md                 症状 → 原因 → 处理（含易错点）
- 06-数据模型与接口清单.md       表结构、关键接口
- 07-重构与另起仓库.md           换成新仓库/新账号怎么迁移
- 08-备份与恢复.md               D1 导出、文件备份、恢复步骤
- 09-安全与保密.md               密钥、账号、不要外发的内容

## 快速开始（5 分钟）
1. 后台：浏览器打开 https://admin.xingchi.work/#super 用超管登录；普通管理员用 https://admin.xingchi.work
2. APP 下载页：https://admin.xingchi.work/dl/
3. 修改后台：编辑 admin/index.html → 部署 Pages（见 01）
4. 修改后端：编辑 backend/worker/live/starjump-api-staging-2026-12-03-purchase.js → wrangler deploy（见 01）
5. 发新版 APP：改 app/versions/6.00.93/release-version.txt → 推送 ai/app-693-ads（见 02）

## 关键事实
- 后台 API 有两个入口：https://api.xingchi.work 和 https://admin.xingchi.work/api/*（同一 Worker）
- 手机网络可能拦截 api 域名，APP 默认优先用 admin 域名
- APP 显示的版本号 = release-version.txt 的 VERSION_CODE × 5
- 数据库 releases.version_code 必须等于这个乘积，否则 APP 认为“已是最新”
- 卡密到期时间从第一次激活算，解绑/换设备不重置
