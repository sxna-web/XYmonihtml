# APP 构建指南（GitHub Actions 自动出包）

## 仓库与分支
- 仓库：https://github.com/sxna-web/XYmonihtml
- APP 代码分支：ai/app-693-ads
- 产物分支：artifacts/starjump-693（xingyue-<版本>.apk、xingyue-latest.apk、SHA256SUMS）
- 工作流：.github/workflows/starjump-app-693-signed.yml
- 基础源码：app/versions/6.00.93/starjump-6.00.93-dev-a2-run49-source.zip
- 补丁目录：app/versions/6.00.93/patches/*.patch（按文件名顺序打）
- 版本文件：app/versions/6.00.93/release-version.txt（VERSION_NAME / VERSION_CODE）

## 发一个新版本
1. 改 release-version.txt：VERSION_NAME=6.01.20、VERSION_CODE=149（每次 +1）
2. 如需改行为：新增 patches/NN-说明.patch（必须能从原始 zip 顺序打上）
3. 本地验证补丁：解压原始 zip，按顺序 patch -p1 --batch --forward < 每个补丁，全部 OK 再提交
4. 提交并推送 ai/app-693-ads
5. 等 Actions：Build → Sign → 发布到 artifacts 分支（约 10–25 分钟）
6. 下载包：git show FETCH_HEAD:xingyue-6.01.20.apk > 本地文件（或从 actions artifact）
7. 后台 releases 表：version_code = VERSION_CODE × 5，url 指向 https://admin.xingchi.work/dl/xingyue-6.01.20.apk
8. 上传 APK 到 admin/dl 并部署 Pages

## 签名与密钥
- 签名使用仓库 Secrets 中的 keystore（名称以工作流为准），不要在仓库里放明文密钥
- 换密钥会导致已装用户无法覆盖安装，务必沿用

## 构建失败排查
- “Only garbage was found in the patch input”：补丁文件是空的（diff 生成错误）。用原始 zip 重新生成，并本地验证
- “Apply patches” 失败：补丁互相冲突，按顺序在原始 zip 上重放确认
- “Assemble ARM64” 失败：很可能是 Kotlin 编译错误，常见为类型不一致（Long/Int）、协程 async 需要 scope、缺 import
- 版本号不生效：检查 patch 是否覆盖了 release-version.txt，以及 versionCode 是否被 ×5

## 版本号规则（务必记住）
- APP 显示 “6.01.19（740）”，740 = VERSION_CODE 148 × 5
- releases.version_code 必须填 740，而不是 148
