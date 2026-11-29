# 第689批｜6.00.50基线源码工件回收、APP本地排序证据与Worker最新CI复核

- 日期：2026-11-29
- main起始HEAD：`2791d2b78b8b8ce7f4e94510095d71234d1f8a2e`
- APP动态分组候选分支HEAD：`bcb4a9b42ea59c59e734a20dfb48cca29ec58c89`
- Worker候选分支HEAD：`f5bf5c02b71c4dc381e72531da4ec3bf09573b40`
- 本批性质：只读恢复已有Actions工件、源码证据审计与CI复核；未修改业务代码/测试。

## 1. 找回的APP源码工件（重要边界）

从 GitHub Actions run `46250684161`（workflow：StarJump APP 6.00.50 Source Inspect，head `898368743b5c25bfdc352cb491c89a7240df84a5`）发现未过期Artifact：
- Artifact ID：`15305393954`
- 名称：`StarJump-6.00.50-Source-Extracted-ReadOnly`
- 工件ZIP大小：2,317,256 bytes
- 本次下载后工件SHA-256：`40f91b3731832441859f333fda075dac769318c0dba2a2ec7b3adc9be2121347`
- ZIP entries：622
- 解压/读取来自 GitHub Actions artifact，不是 DEV-A2 上传包。

对照 workflow `.github/workflows/starjump-app-650-source-inspect.yml`（run commit）确认其只验证并解压固定路径 `app/versions/6.00.50/StarJump-6.00.50-source.zip`，并校验锁定SHA-256 `1a031e2dc18115e2448b42873d9ace957dc256a2daeb050468fbb9ec3bcbe018`。它没有读取DEV-A2 ZIP/PATCH。因此该工件是6.00.50原始DEV基线源码，不是动态分组DEV-A2。不得用它冒充DEV-A2实现证据。

## 2. 6.00.50原始基线的本地排序实现（可读源码事实）

从只读工件中直接读取：
- `app/src/main/java/io/nekohasekai/sagernet/database/ProxyGroup.kt`：DAO `allGroups()` 使用 `SELECT * FROM proxy_groups ORDER BY userOrder`。
- `app/src/main/java/io/nekohasekai/sagernet/database/ProxyEntity.kt`：DAO `getIdsByGroup()` 与 `getByGroup()` 均使用 `ORDER BY userOrder`。
- `app/src/main/java/io/nekohasekai/sagernet/group/GroupFragment.kt`：`GroupAdapter.loadGroups()` 读取 `groupDao.allGroups()`，按该列表顺序填入 `groupList`；分组拖动操作会更新本地 `userOrder`。

基线结论：**6.00.50原始APP本地分组和节点展示顺序以Room的userOrder为主，不是按名称排序，也没有在这些入口看到按服务端ID排序。**

严格边界：这是锁定6.00.50原始基线源码，不是DEV-A2。动态分组实现可能新增独立映射、DAO、UI adapter或远端快照排序；因此不能推断DEV-A2仍沿用完全相同的排序行为。也没有找到任何APP snapshot hash/canonicalization实现证据。H1/H2/H3数组顺序依赖仍未知。

## 3. DEV-A2状态

main的 `app/versions/6.00.50/DEV-A2/README.md`仍登记：
- `StarJump-6.00.50-DynamicGroups-AB-DEV-A2-source.zip`：2,432,258 bytes，SHA-256 `5c3decb10525091c634d3fc6a6c677c708e4c7e34f8e1e674ce97cbb78735d13`
- `StarJump-6.00.50-DynamicGroups-AB-DEV-A1-to-DEV-A2.patch`：136,676 bytes，SHA-256 `eb8f95a1919c1815347ae808d207153a5a37800635bd7466f51686801a185868`

这些仍是README登记的目标身份，不是已取得二进制的证据。本批新发现的Artifact与上述文件身份不匹配，不能替代。没有重复要求用户上传，也没有据此推断用户从未提供过。

## 4. Worker最新CI复核

最新可见Worker候选分支CI：
- Run：`46273082184`，workflow run #286
- head：`f5bf5c02b71c4dc381e72531da4ec3bf09573b40`（与当前候选HEAD一致）
- conclusion：SUCCESS
- job：`sqlite-only-schema`，job ID `141378163524`
- 通过步骤包括本地迁移runner安全测试、隔离SQLite schema invariants、bulk catalog event SQL、CARD mapping/audit history、Protocol66 CARD SQL/adapter/service/handler、CARD owner transfer SQLite/SQL adapter、Worker syntax及Batch49 Worker handler integration。
- 日志明确：Worker handler integration `1..150`，150 tests、150 pass、0 fail。

该CI比此前第284批146项测试更新；但本轮workflow名称虽为schema任务，job内包含150项Worker集成测试。它不是新增排序tie-break专测，不能证明第688批建议排序补丁已经实现；也不等于Cloudflare真实D1或线上Worker runtime验证。

## 5. 对第688批方案的影响

- 基线APP的Room展示排序主要由本地userOrder控制，说明“服务端数组顺序=最终UI顺序”并不成立于原始基线。
- 但DEV-A2可能已新增动态分组的本地映射/排序，必须取得A2实际源码才可判断。
- 对快照hash而言，即使UI使用本地userOrder，HTTP响应数组仍可能在解析/规范化阶段被hash；hash是否排序或保留原数组顺序仍未知。
- 因此第688批Worker ORDER BY tie-break补丁仍保持待实施；不能仅凭基线APP userOrder就认定服务端排序变化对hash无影响。

## 6. 下一步与安全边界

下一步优先恢复/读取DEV-A2本体的可读内容（如果其Artifact、上传文件或新路径出现），重点找：
1. Groups V2响应DTO/Retrofit调用与token参数；
2. Room实体、DAO及动态分组本地映射键；
3. Repository/同步器对catalog/group/node数组的排序和去重；
4. snapshot_hash、result_hash canonicalization；
5. Room事务提交后generation ACK与tombstone延迟清理。

若A2源码仍不可读，则继续Worker只读审计与补丁准备，不重复扫描无新线索的历史路径，不单边改排序业务代码。

本批未改Worker/APP业务代码、测试、DDL/DML、Secrets/bindings；未运行新的测试；未执行真实D1/Worker runtime、Android Gradle/Room/真机/Staging/生产；未部署/merge。
