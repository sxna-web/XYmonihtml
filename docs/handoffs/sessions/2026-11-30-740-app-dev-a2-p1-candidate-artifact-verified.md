# 第740批会话｜DEV-A2 P1候选CI通过与工件本体核验

日期：2026-11-30  
报告：`docs/audits/StarJump_APP_DEV-A2第740批P1候选构建通过与源码补丁工件校验_2026-11-30.md`  
候选分支：`feature/starjump-app-dev-a2-rebuild`

## 目标
核验用户在GitHub UI看到的Validation #33 success，下载真实Artifact，检查ZIP、PATCH、SHA与测试报告，并完成第740批归档。

## 执行与证据
1. GitHub API确认Run `46374968606` / Job `141700261195`最终SUCCESS，head SHA `9c52444f684d58e3e4c685cffd0e4e5f67b423eb`。
2. 关键步骤全部成功：恢复DEV-A1、应用P1 overlay、迁移测试、LibCore、Room-only KSP、schema10 JSON校验、JUnit、Release Kotlin compile、PATCH/ZIP构建及上传。
3. 下载主Artifact `15356875728`与测试报告Artifact `15355469318`。
4. 主Artifact外层ZIP 2,274,680 bytes；本地SHA-256 `4fd83d145a93cd8d924828f98549178e22806ae08c21b3b0c9c4ca47008a5374`，与GitHub Artifact digest一致；外层ZIP integrity PASS。
5. 内层源码ZIP 2,397,690 bytes，SHA-256 `229ab65f28777d64ac9a84f020f5e58d84d4fbdb35d9c564b5a48cf6230d57d6`，ZIP integrity PASS。
6. PATCH 64,956 bytes，SHA-256 `928500955634bdb31a4afb315a14b642b252abfd918345f4fdf0615e074c4c80`。
7. SHA256SUMS对源码ZIP和PATCH执行`sha256sum -c`均PASS。
8. 测试报告XML：12 tests、0 failures、0 errors、0 skipped，12/12 PASS。
9. workflow的PATCH验证命令已read-back：`git apply --check`、实际`git apply`、`diff -qr`目录对比均处于成功的构建步骤中；清理LibCore AAR及测试cache后打包；内层ZIP integrity与SHA校验通过。
10. 未发现`libcore/libcore.aar`进入内层源码ZIP。

## 交付物定位
主Artifact是DEV-A2 P1源码ZIP、patch与SHA清单三件套，不是APK或可安装包，不是完整DEV-A2。GitHub Artifact自动保留至2026-12-30；本轮已将下载文件保存在当前会话工作目录用于校验。

## 尚未完成
P2 H1/H2/H3 canonicalization、token query transport双端协议冻结；P3/P4/P5 snapshot/LKG、tombstone/ACK、WorkManager、FREE/CARD/expiry、手动节点保护等尚未实现。Room instrumentation、真机、真实APP↔Worker E2E、真实D1运行时验证未执行。

## 安全边界
未连接真实D1、未执行SQL/PRAGMA/DDL/DML、未读取Secrets/bindings、未改Worker/生产、未部署/merge/cherry-pick；未覆盖原始6.00.50 ZIP或DEV-A1归档。
