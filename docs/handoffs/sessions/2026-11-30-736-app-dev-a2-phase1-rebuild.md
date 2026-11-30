# 第736批会话记录｜DEV-A2隔离重建P1实施与复核

日期：2026-11-30  
候选分支：`feature/starjump-app-dev-a2-rebuild`  
候选HEAD：`7deee52288e6ba9988548a0fa680b69b15f5fac4`

## 1. 任务目标

以第735批恢复并测试通过的DEV-A1源码为唯一输入，启动DEV-A2隔离重建。先建立严格V2 parser、Room v10 additive schema和SQLite迁移测试；不碰main业务源码、Worker业务实现、真实D1或部署。

## 2. 读取的项目基线

本批读取并核对：
- 根目录`AGENTS.md`；
- `README.md`；
- 功能基线；
- 工具可靠性总方案；
- 总进度；
- 最新AI接手卡及第735批报告/会话；
- DEV-A2历史实施记录、第664/666/671/685/693/695/698批资料；
- Worker49候选分支GET V2实际源码字段；
- 恢复DEV-A1本地Room实体、SagerDatabase、StarJumpApi、TokenVault和既有parser。

## 3. 实际操作

### 3.1 创建隔离候选分支与workflow
候选分支：`feature/starjump-app-dev-a2-rebuild`。workflow：`.github/workflows/dev-a2-rebuild-validation.yml`。工作流每次校验DEV-A1 recovery Artifact SHA，解压干净副本，再叠加overlay，跑Python、Kotlin、Gradle测试，最后生成候选ZIP/PATCH（不是APK）。

候选分支近期提交：
- `b51235b5a080683d1e49d680670694502a76abc2`：Room v10映射/墓碑/ACK主键增加device scope。
- `7bf9d4f314d7b118c168eeaf199ce8d46506abf5`：workflow LibCore cache与干净工作目录。
- `e1d0858432bd2796a1d1890550d1ae6ce75398ef`：排除build输出与patch打包路径调整。
- `e4e9fabd9d132ad7b0241937ee3b78851dbacf98`：移除REPLACE，改为ABORT + @Update，并为pending tombstone/ACK增加admin scope。
- `e1cf1a2fb36e80fbe027e90ef8e109d622b56c54`：新增parser拒绝/完整性测试。
- `c178e7dcd21f6d4bfc745f5a7b4ec3a82c202639`：workflow增加并发组。
- `469ced304073cdd49583c0fc211b4517bcab5de7`：patch round-trip前清理Python bytecode。
- `7deee52288e6ba9988548a0fa680b69b15f5fac4`：新增本批实施计划。

### 3.2 候选源文件
- `app/versions/6.00.50/DEV-A2/rebuild-overlay/app/src/main/java/io/nekohasekai/sagernet/starjump/StarJumpCatalogV2.kt`
- `app/versions/6.00.50/DEV-A2/rebuild-overlay/app/src/main/java/io/nekohasekai/sagernet/database/StarJumpDynamicCatalogEntity.kt`
- `app/versions/6.00.50/DEV-A2/rebuild-overlay/app/src/main/java/io/nekohasekai/sagernet/database/SagerDatabase.kt`
- `app/versions/6.00.50/DEV-A2/rebuild-overlay/app/src/test/java/io/nekohasekai/sagernet/starjump/StarJumpCatalogV2Test.kt`
- `app/versions/6.00.50/DEV-A2/rebuild-overlay/dev-a2-tests/test_room_v10_migration.py`
- `app/versions/6.00.50/DEV-A2/rebuild-overlay/IMPLEMENTATION-PLAN.md`

## 4. 测试记录

- 本地DEV-A1 unittest：6/6 PASS。
- Actions Run `46369745265` 中，恢复Artifact、overlay应用、DEV-A1 tests与DEV-A2 migration tests步骤均已完成；其中`Run existing DEV-A1 and new migration tests` SUCCESS。
- Run `46369787057` 被后续并发组策略取消，不作为最终验收。
- Run `46370002173` 仍in_progress；Run `46370218000` 当前pending，使用最新HEAD `7deee52288e6ba9988548a0fa680b69b15f5fac4`。Kotlin/Gradle/ZIP-PATCH步骤尚未取得最终结果。
- Actions URL：`https://github.com/sxna-web/XYmonihtml/actions/runs/46370218000`。

## 5. 关键审计修正

最初DAO的`OnConflictStrategy.REPLACE`可能触发SQLite父行删除和FK级联，导致远端节点映射丢失。已改为显式ABORT插入与UPDATE，且pending读写都限定device/admin/event scope。此修正已进入候选HEAD，需由Room compiler确认注解/SQL生成成功。

workflow早期patch round-trip可能受Python测试产生的`__pycache__`影响；已在diff/patch前清理`__pycache__`、`.pyc`、`.pytest_cache`，最新run待验。

## 6. 重要未完成与阻塞

- P1仅有parser、Room schema/DAO和SQLite migration测试；没有APP目录同步调用链。
- 原子快照、LKG、generation回退/同代冲突、提交后H2、24h tombstone清理、H3 hash固定/outbox、WorkManager、ACK分批和FREE/CARD/expiry尚未实现。
- token仍在GET query传输，双端POST body兼容方案未实施。
- H1/H2/H3 canonicalization尚未双端冻结；禁止猜测或启用异hash409。
- Room v10 schema export、Room instrumentation、完整Gradle构建、真机、APP↔Worker真实E2E未完成。
- 无Room 10 downgrade migration；发布前须有安全升级/回滚方案。

## 7. 安全边界

没有连接真实D1、执行SQL/PRAGMA/DDL/DML、读取Secrets/bindings、修改Worker业务代码、部署、merge或cherry-pick。候选分支与main隔离。回滚可丢弃本分支overlay并从已校验DEV-A1 Artifact重建；不清空用户数据作为默认回滚。

## 8. 下一批第一优先

核验Run `46370218000` 的job/steps/artifacts；先解决Kotlin/Room compiler或Gradle错误，生成候选DEV-A2 ZIP/PATCH仅限P1 overlay（如通过）。随后在P2协议冻结前，继续审查H1/H2/H3证据门槛；未冻结的hash算法不得进入代码。完整DEV-A2仍需继续分阶段实现。


## 第736批补记｜Roomigrant注解遗漏发现与修复

- 检查DEV-A1原始恢复源码时发现 `SagerDatabase.kt` 原有 `@GenerateRoomMigrations` 和Roomigrant 0.3.4依赖；第一版overlay覆盖该文件时未保留注解。
- 已在overlay恢复注解与import；在Python迁移测试中增加静态断言，避免后续覆盖时再次丢失。
- 提交：`2036251ac7eb4efa4a3591c83c0779f137bfa825`、`b811e30f3972676fdeb6fc60ce3ab7ed22ee808e`、`a11e5423dbafd7b6b0677c0f1c17f4259707d56c`。
- 当前候选HEAD `a11e5423dbafd7b6b0677c0f1c17f4259707d56c`；最新Actions Run `46370814201` queued。之前Run `46370218000` 被concurrency取消，不能算成功或失败的源码验证。
- 下一步等最新Run完成，重点看Roomigrant/KSP/Room compiler是否成功生成并校验schema。
