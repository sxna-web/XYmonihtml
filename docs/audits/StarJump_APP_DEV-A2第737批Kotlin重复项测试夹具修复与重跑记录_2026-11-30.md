# StarJump APP DEV-A2 第737批｜Kotlin重复项测试夹具修复与重跑记录

日期：2026-11-30  
仓库：`sxna-web/XYmonihtml`  
APP候选分支：`feature/starjump-app-dev-a2-rebuild`  
基线：6.00.50 DEV；DEV-A1恢复Artifact `15351530659`

## 本批目标
核验第736批最新候选Run `46370814201`，定位P1 parser/Room验证阻塞，并只修复测试夹具，不改业务parser、Room实体/DAO、Worker、DDL或main业务源码。

## 核验结果
- Run `46370814201`：FAIL；Job `141686980503`。
- DEV-A1恢复与补丁应用、Python DEV-A1/迁移测试、Android SDK、LibCore AAR、KSP/测试源码编译均到达SUCCESS。
- `app:testOssDebugUnitTest`：12 tests completed，2 failed。
- `rejectsDuplicateCatalogAdmin`：测试自身substring边界定位失败，抛出 `StringIndexOutOfBoundsException`（测试文件旧行109）。
- `rejectsDuplicateNodeIdentity`：测试自身字符串替换/拼接产生非法JSON，抛出 `MalformedJsonException`（测试文件旧行133）。
- `compileOssReleaseKotlin`因同一Gradle命令先执行的单元测试失败而未获完成证据；Room exported schema一致性/Room instrumentation仍未验收。
- 后续ZIP/PATCH round-trip及DEV-A2 Artifact上传步骤SKIPPED。
- 诊断Artifact：`DEV-A2-Kotlin-Test-Reports`，ID `15354796870`，SHA-256 `bd8950a05111ed36f8424e8be8944c08430658d409f841067f05a27ece5342a1`。

## 实际修改
仅修改候选overlay测试文件：
`app/versions/6.00.50/DEV-A2/rebuild-overlay/app/src/test/java/io/nekohasekai/sagernet/starjump/StarJumpCatalogV2Test.kt`

- 旧blob SHA：`97af5061de6b3c00614abf2c7d828789c10b85ed`
- 新blob SHA：`dfd910057ac5db57e47faf753bbd0892e94443e7`
- 候选分支提交：`cf06a3176e6d9464290b6e8834aaa764cbdd0a31`
- 两个重复项测试改用Gson JsonParser读取有效fixture，向catalog/node JsonArray追加deepCopy对象，再序列化给parser；不再使用脆弱的substring/replace构造JSON。
- 已从候选分支重新fetch回读，新blob SHA与提交结果一致。

## 新一轮验证
候选分支push触发 `.github/workflows/dev-a2-rebuild-validation.yml` 的push路径过滤工作流。新run ID及结果尚未取得可核验数据；不得标记通过。待验证JUnit 12项、KSP/Room/Roomigrant、release Kotlin compile、patch apply round-trip、ZIP integrity与新SHA。

## 未执行与安全边界
- 未修改main业务源码、原始6.00.50 ZIP或DEV-A1历史归档。
- 未修改parser/Room业务实现、Worker、DDL、tests以外workflow。
- 未连接真实D1；未执行SQL/PRAGMA/DDL/DML；未读取Secrets/bindings。
- 未部署APP/Worker，未merge/cherry-pick，未签名或发布APK。
- 无Room instrumentation、真机或真实APP↔Worker端到端证据。

## 下一步
1. 读取候选分支push触发的新Actions run状态、job、logs、artifact。
2. 若JUnit通过，继续确认Room/KSP/Roomigrant、exported schema与v9→v10一致性以及release Kotlin compile。
3. 通过后核验patch apply check/round-trip、ZIP完整性和新SHA，才可生成P1候选Artifact。
4. P1通过不等于完整DEV-A2；再按P2协议冻结H1/H2/H3与token双端迁移，不猜hash；随后才实现snapshot/LKG/H2、24h tombstone/H3、WorkManager/ACK及授权边界。
