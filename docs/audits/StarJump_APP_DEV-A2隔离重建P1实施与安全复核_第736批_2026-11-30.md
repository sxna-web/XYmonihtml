# 第736批｜DEV-A2隔离重建P1实施与安全复核

日期：2026-11-30  
仓库：`sxna-web/XYmonihtml`  
APP基线：6.00.50 DEV  
候选分支：`feature/starjump-app-dev-a2-rebuild`  
候选HEAD：`7deee52288e6ba9988548a0fa680b69b15f5fac4`  
性质：DEV-A1恢复副本上的APP候选overlay；不修改main业务源码、不部署。

## 1. 恢复基线

- DEV-A1恢复Artifact：Run `46362492204` / Artifact `15351530659`。
- 内层DEV-A1源码ZIP SHA-256：`aec684469db825c323fc90851b386a4c9530e24f3215e69996065c3cdc1d361c`。
- Workflow每次重新下载该Artifact并校验SHA，再解压为干净副本叠加候选overlay。
- DEV-A1历史归档和原始6.00.50 ZIP未覆盖。

## 2. P1候选代码

候选文件均位于 `app/versions/6.00.50/DEV-A2/rebuild-overlay/`：

1. `app/src/main/java/io/nekohasekai/sagernet/starjump/StarJumpCatalogV2.kt`：schema_version=2严格解析器；验证schema、类型、ID、管理员归属、FREE语义、generation、节点完整性和墓碑身份；不完整快照不可应用。
2. `app/src/main/java/io/nekohasekai/sagernet/database/StarJumpDynamicCatalogEntity.kt`：新增远端组映射、节点映射、设备/管理员代次、墓碑与ACK outbox实体及DAO。
3. `app/src/main/java/io/nekohasekai/sagernet/database/SagerDatabase.kt`：Room v9→v10增量迁移，新增5表与索引，不改写旧数据。
4. `app/src/test/java/io/nekohasekai/sagernet/starjump/StarJumpCatalogV2Test.kt`：parser拒绝/完整性测试。
5. `dev-a2-tests/test_room_v10_migration.py`：SQLite in-memory迁移与设备/管理员复合键测试。
6. `IMPLEMENTATION-PLAN.md`：影响分析、文件清单、API/数据库影响、风险、回滚和阶段验收门槛。

## 3. 本批独立安全复核及修正

- 发现初始DAO使用 `OnConflictStrategy.REPLACE`。SQLite REPLACE可能先删除冲突父行，再插入新行，触发FK ON DELETE CASCADE并误删节点映射。
- 已改为 `ABORT` 插入 + 显式 `@Update`，不允许REPLACE隐式替换。
- pending tombstone / ACK outbox读取和更新增加 `deviceId + adminUserId + eventId` 精确scope，避免仅按event或device范围误操作其他管理员。
- Room实体的主键包含deviceId/adminUserId/resource ID；墓碑与ACK主键为deviceId+eventId。
- workflow加入concurrency group，并在patch round-trip diff前清除Python `__pycache__`/`.pyc`，防止测试副产物混入patch或导致目录diff失败。
- 已增加parser测试：不完整节点列表、card_groups_error、重复管理员目录、Long溢出、未知mode、重复节点身份。

## 4. 测试证据

### 已完成
- 恢复DEV-A1本地回归：`python3 -m unittest discover -s app/versions/6.00.50/dev-a1-tests -v`，6/6 PASS。
- DEV-A2候选Actions Run `46369745265`：`Run existing DEV-A1 and new migration tests` 步骤已完成SUCCESS。该步骤包括DEV-A1六项测试与新增SQLite Room v10 migration test。
- Run URL：https://github.com/sxna-web/XYmonihtml/actions/runs/46369745265

### 尚未完成
- Kotlin parser JUnit、Room annotation processor/schema export、`app:testOssDebugUnitTest`、`app:compileOssReleaseKotlin` 尚未取得成功证据。
- DEV-A2 ZIP/PATCH生成、apply round-trip、SHA256和artifact上传尚未完成。
- 最新候选HEAD `7deee52288e6ba9988548a0fa680b69b15f5fac4` 对应Actions Run `46370218000` 当前pending；另有早期run仍在执行/排队。不得把pending或in_progress写成PASS。
- 完整APK构建、Room instrumentation、真机、进程死亡恢复、APP↔Worker真实E2E未执行。

## 5. 重要协议风险仍保持阻塞

- Worker49当前GET V2以URL query传device_id与重复token；token query泄漏风险未解决。不能只改APP请求方法，须双端兼容方案。
- H1/H2/H3摘要canonicalization尚未由APP/Worker双端冻结；不猜测字段白名单、数组顺序、Unicode/数字编码或domain/version，不对整个HTTP response直接hash。
- Worker ACK当前对摘要只做64位hex格式检查，使用INSERT OR IGNORE；ack_count是请求数组长度，不是逐事件确认数。APP不能提前清除pending，也不能启用异hash409。
- H3 result_hash跨重启稳定复用仍未由完整APP代码证明；本批仅建立持久化字段候选，不声称闭环。
- snapshot原子同步/LKG、H2 commit后ACK、24h清理、WorkManager、FREE/CARD/expiry与手动节点保护尚未实现。

## 6. 数据库、生产与回滚边界

- Room v10只在隔离APP候选副本中；真实Room instrumentation和schema校验待执行。
- Room v10没有已批准downgrade migration；未准备备份/向前修复策略前不得发布。
- 未连接真实D1，未执行SQL/PRAGMA/DDL/DML；未读取Secrets/bindings；未修改Worker候选业务代码；未部署、未merge、未cherry-pick。
- 回滚：丢弃候选分支overlay commit，重新从已校验DEV-A1 Artifact重建干净副本。不能将清空用户数据作为Room升级回滚默认方案。

## 7. 下一批

1. 等待最新Actions Run `46370218000` 完成；若失败，读取job日志并按首个失败步骤修复。
2. 取得Kotlin/Room compiler结果，修复Room schema与迁移SQL不一致、DAO SQL或parser测试问题。
3. 通过P1后再实现P3原子快照/LKG/H2；H1/H2/H3未冻结前不得填入猜测hash算法。
4. 分阶段实现H3持久化/outbox、WorkManager与24h清理，新增进程重启和同event重放测试。
5. 通过所有阶段后才生成新DEV-A2 ZIP/PATCH和SHA；本批不交付APK。



## 第736批补充复核｜Roomigrant注解保留

- 在DEV-A1基线源码中发现 `SagerDatabase` 使用 `@GenerateRoomMigrations`（Roomigrant 0.3.4）。早期overlay曾遗漏该注解，属于潜在的迁移生成兼容性回归。
- 已在overlay恢复 `import dev.matrix.roomigrant.GenerateRoomMigrations` 与 `@GenerateRoomMigrations`；Python migration test增加对应静态断言。
- 补充实施计划：`app/versions/6.00.50/DEV-A2/rebuild-overlay/IMPLEMENTATION-PLAN.md`。
- 新增候选提交：`2036251ac7eb4efa4a3591c83c0779f137bfa825`（保留Roomigrant注解）、`b811e30f3972676fdeb6fc60ce3ab7ed22ee808e`（测试断言）、`a11e5423dbafd7b6b0677c0f1c17f4259707d56c`（计划补充）。当前候选HEAD为 `a11e5423dbafd7b6b0677c0f1c17f4259707d56c`。
- Run `46370218000` 被并发策略取消；最新HEAD Run `46370814201` 当前queued。Roomigrant/KSP/Room compiler最终结果仍待该run。
