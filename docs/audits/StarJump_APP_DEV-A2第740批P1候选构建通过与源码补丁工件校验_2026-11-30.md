# StarJump APP DEV-A2 第740批｜P1候选构建通过与源码补丁工件校验

日期：2026-11-30  
基线：6.00.50 DEV  
候选分支：`feature/starjump-app-dev-a2-rebuild`  
候选提交：`9c52444f684d58e3e4c685cffd0e4e5f67b423eb`

## 1. CI最终结果

- GitHub Actions Run：`46374968606`，run number 33，最终`success`。
- Job：`141700261195`，名称`rebuild-and-test`，最终`success`。
- 耗时：约6分32秒。
- 关键步骤全部SUCCESS：DEV-A1恢复、P1 overlay应用、DEV-A1与新迁移测试、LibCore构建、Room-only KSP schema生成、schema10 JSON/version校验、JUnit与Release Kotlin compile、源码/PATCH构建、Artifact上传。
- Room-only KSP日志：`BUILD SUCCESSFUL`；生成schema10为30,843 bytes，Python JSON校验通过。
- 原命令：`app:testOssDebugUnitTest app:compileOssReleaseKotlin`，步骤SUCCESS。
- JUnit报告Artifact中`StarJumpCatalogV2Test`共12项，failures=0、errors=0、skipped=0，12/12 PASS。

## 2. Artifact信息

主候选Artifact：
- 名称：`StarJump-6.00.50-DEV-A2-Rebuilt-Candidate`
- Artifact ID：`15356875728`
- Run：`46374968606`
- 外层ZIP大小：2,274,680 bytes
- GitHub与本地下载ZIP SHA-256：`4fd83d145a93cd8d924828f98549178e22806ae08c21b3b0c9c4ca47008a5374`
- 保留期至：2026-12-30（GitHub Actions Artifact自动过期时间）

外层ZIP内含三个文件：
1. `StarJump-6.00.50-DynamicGroups-AB-DEV-A2-source.zip`
2. `StarJump-6.00.50-DynamicGroups-AB-DEV-A1-to-DEV-A2.patch`
3. `SHA256SUMS.txt`

内层源码ZIP：
- 大小：2,397,690 bytes
- SHA-256：`229ab65f28777d64ac9a84f020f5e58d84d4fbdb35d9c564b5a48cf6230d57d6`
- `unzip -t`：PASS。

DEV-A1→DEV-A2 PATCH：
- 大小：64,956 bytes
- SHA-256：`928500955634bdb31a4afb315a14b642b252abfd918345f4fdf0615e074c4c80`。

SHA256SUMS：
- 两个内部文件均执行`sha256sum -c`通过。
- 外层Artifact ZIP SHA与GitHub Artifact API digest及本地下载计算值一致。
- 外层ZIP和测试报告ZIP均`unzip -t`通过。

## 3. PATCH round-trip与源码清洁核验

GitHub workflow执行了以下命令且整个步骤SUCCESS：
- 以已校验DEV-A1恢复副本为干净基线。
- `git diff --cached --binary`生成DEV-A1→DEV-A2 patch。
- `git apply --check`通过，随后`git apply`实际应用。
- 使用`diff -qr`比较应用补丁后的目录与DEV-A2构建目录；排除Git/Gradle/Kotlin构建目录、local.properties、libs、gomobile。
- 清理测试harness、Python bytecode/cache和LibCore生成的`libcore/libcore.aar`，避免构建副产物进入源码补丁。
- 生成源码ZIP后执行`unzip -t`和`sha256sum -c`，均通过。
- 候选源码包含Room v10 schema `app/schemas/io.nekohasekai.sagernet.database.SagerDatabase/10.json`及P1 parser/entity/test文件；不含LibCore生成AAR。

## 4. 产物边界与未完成验证

本批成功产物是**DEV-A2 P1源码候选ZIP + DEV-A1→DEV-A2 PATCH**，不是APK，不是可安装包，也不代表完整DEV-A2。
- 当前只完成P1 parser/Room v10候选与编译/单元测试/源码补丁封装。
- H1/H2/H3 canonicalization、token query transport双端迁移仍未完成或冻结。
- snapshot atomic/LKG/H2、24h tombstone/H3、WorkManager/ACK、FREE/CARD/expiry、手动节点保护等后续协议/业务链路尚未实现。
- Room instrumentation、真机安装/运行、APP↔Worker真实端到端、真实D1运行时验证均未执行。
- 不得将compile-only release Kotlin说成生成Release APK；本Run未生成APK。

## 5. 安全与范围

未连接真实D1；未执行SQL/PRAGMA/DDL/DML；未读取Secrets/bindings；未修改Worker/生产；未部署、未merge、未cherry-pick；未覆盖原始6.00.50 ZIP或DEV-A1历史归档。

## 6. 下一批建议

进入第741批，先以本批已校验源码ZIP/PATCH为P1稳定基线，按接手卡顺序冻结P2协议：
1. 明确H1/H2/H3 canonicalization与固定测试向量；
2. 明确token query transport双端迁移与兼容/拒绝规则；
3. 协议冻结并有测试向量后再进入P2/P3实现，避免猜hash或提前宣称完成；
4. 每阶段继续单独测试、审计和归档。
