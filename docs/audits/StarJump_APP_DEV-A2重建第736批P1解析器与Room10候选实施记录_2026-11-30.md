# 第736批｜DEV-A2 P1动态目录解析器与Room v10候选实施记录

日期：2026-11-30  
仓库：`sxna-web/XYmonihtml`  
APP基线：6.00.50 DEV  
候选分支：`feature/starjump-app-dev-a2-rebuild`  
当前候选HEAD：`a11e5423dbafd7b6b0677c0f1c17f4259707d56c`

## 1. 基线与恢复来源

- DEV-A1恢复来源：Actions Run `46362492204` / Artifact `15351530659`。
- 内层源码ZIP SHA-256：`aec684469db825c323fc90851b386a4c9530e24f3215e69996065c3cdc1d361c`。
- 每次候选验证都重新下载该工件、验证SHA，再叠加独立overlay；不修改历史DEV-A1或原始6.00.50归档。
- DEV-A2历史目标SHA `5c3de...` / `eb8f...` 不再用于新包身份。

## 2. 本批候选实现

独立overlay目录：`app/versions/6.00.50/DEV-A2/rebuild-overlay/`

- `app/src/main/java/io/nekohasekai/sagernet/starjump/StarJumpCatalogV2.kt`：Worker49 schema_version=2严格解析器。检查原始JSON类型、代次整数边界、管理员归属、重复组/节点/事件、FREE组唯一性、CARD降级标志、节点完整性和墓碑时间/资源范围。不完整快照只可诊断，不允许应用。
- `app/src/main/java/io/nekohasekai/sagernet/database/StarJumpDynamicCatalogEntity.kt`：5类Room实体及DAO：远端组映射、远端节点映射、设备/管理员代次、设备级墓碑、设备级ACK outbox。
- `app/src/main/java/io/nekohasekai/sagernet/database/SagerDatabase.kt`：Room v9→v10增量迁移，新增5表与索引；保留原有Roomigrant生成钩子。
- `app/src/test/java/io/nekohasekai/sagernet/starjump/StarJumpCatalogV2Test.kt`：解析器单元测试，扩展至11个用例。
- `dev-a2-tests/test_room_v10_migration.py`：CI临时SQLite迁移测试，验证旧样本数据保留、外键级联、设备隔离主键、索引和DAO非级联写策略；测试脚本不会放入最终源码ZIP。
- `IMPLEMENTATION-PLAN.md`：P1/P2至P7分阶段计划和明确阻塞。

### 关键安全修正

- 所有本地映射使用deviceId + adminUserId + remote resource identity。
- tombstone和ACK以(deviceId,eventId)为主键，同一服务器事件可在不同设备分别待处理/确认。
- DAO禁止`OnConflictStrategy.REPLACE`；使用ABORT + 显式UPDATE，避免SQLite REPLACE先删除父行并触发映射级联删除。
- tombstone/ACK查询同时限定deviceId和adminUserId。
- Roomigrant `@GenerateRoomMigrations` 已保留；显式MIGRATION_9_10不构成删除既有生成钩子的理由。

## 3. 测试与CI证据

### 已有明确通过证据
- DEV-A1原有Python回归：6/6 PASS。
- P1 SQLite迁移脚本在Actions的`Run existing DEV-A1 and new migration tests`步骤：SUCCESS；该步骤在最新Run `46370814201` 中也已SUCCESS。
- 早期P1候选Run `46368517130`：`app:testOssDebugUnitTest`与`app:compileOssReleaseKotlin`均成功；JUnit报告Artifact `15354021259`，6/6 PASS。
- 该早期Run的源码/补丁round-trip阶段因编译产生的`.kotlin`、`app/libs`、`libcore/.build`、`libcore/gomobile`和Python bytecode副产物导致目录比较失败；不是Kotlin测试失败。后续workflow已改为只stage候选源码/Room schema，排除构建副产物，并在diff前清理Python bytecode。

### 当前最新Run
- Run：`46370814201`
- URL：https://github.com/sxna-web/XYmonihtml/actions/runs/46370814201
- 用户不需操作；工作流自动运行。
- 已完成：恢复工件SHA验证、overlay应用、DEV-A1及SQLite迁移测试。
- 当前状态：正在构建LibCore AAR；最新扩展11项JUnit、最新Room DAO/Roomigrant组合编译、patch round-trip、ZIP SHA及Artifact上传尚未取得结果。
- 因此本批**没有**把最新候选标记为完整编译通过，也没有生成可交付的DEV-A2 ZIP/PATCH工件。

## 4. APP-E01至E12当前差距

- E01：V2 DTO/parser已有候选实现；最新11项JUnit待本轮验证。
- E02：原始StarJumpApi仅有redeem/resolve/links/version；没有groups V2/ACK API调用链。现有links将重复token放在URL query。
- E03：H1目录canonicalizer未实现，字段白名单/排序/Unicode/数字/null编码尚未双端冻结。
- E04：没有完整快照Room原子事务与提交后H2 ACK。
- E05：Room v10实体/DAO/migration候选已编码；最新Room compiler验收待本轮。
- E06：精确资源墓碑清理器未实现。
- E07：H3 outcome/hash持久化列已预留；没有同事务固定摘要实现。
- E08：WorkManager唯一任务、退避、进程死亡恢复未实现。
- E09：ACK DTO、逐事件receipt和响应兼容未实现。
- E10：本地表已按deviceId隔离；deviceId获取、备份/恢复和设备更换完整策略仍待核验。
- E11：动态组Repository/UI排序未接入。
- E12：已有解析器测试；H1/H2/H3固定向量尚未定义，禁止猜测期望hash。

## 5. 明确未完成与禁止事项

- P1是基础解析/本地schema阶段，不等于完整DEV-A2。
- 尚未实现快照原子应用、last-known-good、代次单调性、H2、24小时墓碑清理、H3稳定摘要、WorkManager、ACK分批和FREE/CARD/过期授权完整闭环。
- token query transport存在安全风险；APP与Worker必须双端迁移，禁止单边改POST body。
- 不连接真实D1，不执行SQL/PRAGMA/DDL/DML；不读取Secrets/bindings；不改Worker业务代码/DDL；不部署、不merge、不cherry-pick。
- 未运行Room instrumentation、真机、APP↔Worker真实端到端；未生成或签名APK。

## 6. 下一步

1. 等待Run `46370814201`完成；确认最新11项JUnit、Roomigrant/KSP/Room compiler、迁移SQLite测试、patch apply round-trip、源码ZIP完整性与SHA。
2. 取得候选Artifact后，回读ZIP/PATCH本体并核对新SHA；更新DEV-A2 README，不复用历史SHA。
3. 完成P1后先冻结H1/H2/H3字段与固定向量规范，再实施P3原子快照/LKG/H2、P4 tombstone/H3/WorkManager/ACK。
4. 保持所有后续APP实现都在独立候选分支，不覆盖DEV-A1/原始源码。
