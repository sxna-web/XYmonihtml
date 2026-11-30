# StarJump APP DEV-A2 第738批｜Kotlin测试通过与LibCore打包副产物隔离修复

日期：2026-11-30  
候选分支：`feature/starjump-app-dev-a2-rebuild`  
APP基线：6.00.50 DEV；固定恢复输入为已校验DEV-A1 Artifact

## Run 29 核验
- Actions Run：`46372183248`，head `cf06a3176e6d9464290b6e8834aaa764cbdd0a31`，结论FAIL。
- Job：`141691341215`。
- DEV-A1 Artifact恢复/SHA验证、overlay应用、DEV-A1与DEV-A2 Python migration tests、Android SDK、LibCore AAR、KSP、JUnit与release Kotlin compile均SUCCESS。
- `app:testOssDebugUnitTest` + `app:compileOssReleaseKotlin`命令BUILD SUCCESSFUL；第737批修复的两个重复项fixture通过。该轮12项JUnit整体通过。
- 唯一失败步骤：`Build and verify DEV-A2 source and patch`。日志明确：`Only in .../project/libcore: libcore.aar`，退出码1。
- 原因：`./run lib core`构建产生`libcore/libcore.aar`，这是构建副产物，不属于干净DEV-A1基线或应交付的源码差异。该文件使PATCH apply后的目录比较失败。
- 诊断Artifact `15355760177`，SHA-256 `1a5293653e00eb7759de79f568968d752bdbc0593ae8138209e21be33307d76f`。

## 修复
- 修改候选workflow：`.github/workflows/dev-a2-rebuild-validation.yml`。
- 在生成PATCH与目录比较前，清理步骤增加 `rm -f "$PROJECT/libcore/libcore.aar"`，并注释说明该AAR是LibCore构建输出，不纳入源码包。
- workflow旧blob：`b64b957a48662edd09c54c62373859e0c25203dc`。
- workflow新blob：`0c8d64d607e4a660cb4c1efd7c16e555e41f52ec`。
- 候选分支修复提交：`ec8e40d20ef023f99dfd3b5bf08b19c9b2079b6b`；GitHub read-back已确认新blob。

## Run 30 状态
- 新Run：`46373258128`，head `ec8e40d20ef023f99dfd3b5bf08b19c9b2079b6b`，run number 30。
- 当前最后核验状态：`in_progress`；Job `141694774499`。
- 已开始Set up Go；后续SDK、恢复、Python、Kotlin/Room编译、PATCH round-trip、ZIP/SHA与Artifact尚未完成。
- 不得提前标记Run 30成功，不得声称已生成DEV-A2 ZIP/PATCH。

## 当前P1证据与限制
- Kotlin parser JUnit与compile-only release Kotlin在Run 29通过；Room/KSP/Roomigrant编译路径通过，但这不是Room instrumentation或真实设备迁移验收。
- PATCH/ZIP尚未通过round-trip；尚无新的DEV-A2 source Artifact。
- P1仅覆盖严格V2 parser与Room v10候选schema/DAO，不是完整DEV-A2。
- H1/H2/H3 canonicalization、token query transport双端迁移、原子快照/LKG/H2、24h tombstone/H3、WorkManager/逐事件ACK、FREE/CARD/expiry及手动节点保护仍未完成。

## 安全边界
未修改main业务源码、原始6.00.50 ZIP或DEV-A1历史归档；未连接真实D1；未执行SQL/PRAGMA/DDL/DML；未读取Secrets；未改Worker/生产；未部署、merge或cherry-pick；未生成APK。

## 下一步
1. 等待并核验Run `46373258128`完整job、日志与artifact。
2. 若目录round-trip通过，继续核对ZIP完整性、PATCH/ZIP SHA-256和Artifact本体。
3. P1候选归档完成后，单独审计Room exported schema与v9→v10实体/SQL一致性；再进入P2双端协议冻结。
