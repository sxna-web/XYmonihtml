# 第773批实施计划｜H1-01至H1-05双端Golden向量补齐

日期：2026-12-01  
批次：SJ-APP-650-DYNAMIC-GROUPS-AB-773  
状态：PLAN_RECORDED / CANDIDATE_TEST_ONLY / NO_SCHEMA_OR_RUNTIME_CHANGE

## 1. 目标

在第772批APP/Worker纯函数canonicalizer与H1-06/07排列向量验证通过后，补齐现有H1-01..05五个基础语义向量的APP/Worker独立canonical bytes与SHA证据。所有expected值必须来自两端独立运行结果逐字节一致后的共同输出，不得由单端单独定值。

## 2. 当前事实

- APP候选：`feature/starjump-app-dev-a2-rebuild`，当前正在运行Run #124 `46464682100`，新增H1-01..05 fixture与输出测试。
- Worker候选：`feature/starjump-worker-dynamic-groups-ab`，Run #60 `46464684600` SUCCESS；H1 canonicalizer 12/12通过，并打印H1-01..05 bytes与SHA。
- H1-01..05主分支fixture当前均为pending；H1-02的Trojan URI已从`trojan://a`修正为与server/port元数据一致的`trojan://password@a.example:443#A`，主分支Schema Run #50 `46464699603` SUCCESS。
- H1-06/H1-07已verified；两端bytes 930 bytes一致，SHA `832bc9d048c84b04dc95d424c188729bb52d2fbb778d9b9d72cf35b302946290`。
- APP/Worker canonicalizer仍未接入API、Room或ACK业务调用链。

## 3. 影响范围

### 计划修改
- APP候选分支测试资源：`app/versions/6.00.50/DEV-A2/rebuild-overlay/app/src/test/resources/starjump-h1/H1-01..05.json`。
- APP候选分支JUnit：`StarJumpH1CanonicalizerTest.kt`。
- Worker候选分支fixture：`backend/worker/V2.5-DEV-B1-CORE-AUTH-49/fixtures/h1-v1/H1-01..05.json`。
- Worker候选分支Node tests：`app-groups-h1-canonicalizer.test.mjs`。
- main协议向量：`docs/protocols/app-groups-v2/hash-vectors/pending/H1-01..05.json`。
- 向量Schema/README如需变更，另行说明并单独CI验证。

### 明确不修改
- APP生产业务调用点、StarJumpApi、Planner、Room Entity/DAO/Migration/WorkManager。
- Worker.js、Worker API response、ACK handler、DDL、迁移文件、D1 bindings。
- H2 receipt/outbox、H3 cleanup、真实D1/Secrets/部署/merge/cherry-pick。

## 4. 实施步骤

1. 等待APP Run #124完成；检查Room schema、JUnit、Release compile-only、patch round-trip、ZIP/SHA与Artifact。
2. 从Worker Run #60日志提取H1-01..05的`canonical_bytes_hex`与SHA；从APP Run #124日志提取同一组输出。
3. 按vector ID逐项比较两端canonical bytes hex完全相同，再核对SHA一致。任何一个字节不同即停止，不得把某一端输出写成expected值。
4. 对H1-01..05分别确认业务语义：
   - H1-01基础完整public目录；
   - H1-02 unsorted groups/nodes/card_ids/entitlement_ids；
   - H1-03 NFD Unicode、emoji、percent-encoded URI原文；
   - H1-04仅generation与H1-01不同，canonical bytes必须不同；
   - H1-05 FREE group（mode=free、locked=true、free=true、card_ids/entitlement_ids为空）。
5. 在两端测试中增加verified fixture断言：当status=verified时，实际bytes与expected_canonical_bytes_hex完全相同、SHA与expected_sha256相同。
6. 将两端完全一致的expected bytes/SHA写回main H1-01..05，补APP/Worker source/test commit、test name、verified_at证据；更新状态为verified。
7. 同步更新APP/Worker候选分支fixture；重新运行两端CI。再次确认两端仍与main golden bytes一致。
8. 运行主分支官方Draft 2020-12 Schema/fixture workflow，检查所有H1-01..07状态与证据结构。
9. 更新总进度、批次报告、会话记录和最新接手卡。

## 5. 风险与门禁

- H1-02 URI曾与node server metadata不一致；已修正。若APP parser/Planner仍拒绝该URI，必须修复fixture输入而不是放宽安全校验。
- H1-03 Unicode NFD不得被NFC归一；URI percent-encoding大小写、query顺序、fragment必须原样保留。
- H1-04必须与H1-01因generation变化产生不同canonical bytes/SHA。
- H1-05 FREE组必须保留真实free语义，不可因card_ids/entitlement_ids为空而误拒绝。
- safe-integer最大合法上界、port null/1/65535的专门向量尚未在H1-01..05完整覆盖；若本批未新增独立边界向量，明确列入后续批次，不以本批通过替代。
- schema status=verified必须有APP/Worker source/test证据；缺任一端证据保持pending。
- 纯函数CI不代表API、Room、ACK、D1、生产或端到端验证。

## 6. 回滚

- 本批只修改候选分支测试/fixture和main协议fixture/docs，不修改业务代码、数据库、API或生产环境。
- 若新增fixture导致CI失败，先保留失败日志；通过后续commit修正或恢复对应测试资源到前一提交版本。
- 若双端bytes不一致，保持main向量pending、不写expected bytes/SHA、不标verified；修复两端实现后重新独立运行。
- 不使用强制推送、不重写main历史、不merge/cherry-pick候选业务分支。

## 7. 完成判定

必须同时满足：
1. H1-01..05 APP/Worker每一项bytes逐字节一致；
2. 两端SHA一致；
3. 两端测试均断言main golden expected bytes/SHA；
4. APP和Worker最新CI均SUCCESS；
5. 主分支官方Schema/fixture验证SUCCESS；
6. 报告与会话归档已read-back核验。

完成本批仍不自动冻结H1。H1 profile冻结还要求所有边界覆盖和业务调用链审计通过。H1未冻结前不写Room、不创建H2 receipt、不ACK、不做H3 cleanup。

## 8. 安全边界

真实D1 default-deny；不连接D1、不执行生产SQL/PRAGMA/DDL/DML、不读取Secrets、不部署、不merge/cherry-pick。用户无需下载或上传文件。


## 9. 第772批后续边界补充｜每管理员唯一FREE分组

根据已确认产品规则，每个VIP管理员全局最多只能有一个FREE分组（不是每个APP用户一份，也不是允许管理员创建多个FREE组）。因此：
- APP H1 canonicalizer与Worker H1 canonicalizer都必须拒绝同一admin catalog中出现多个FREE group。
- APP已新增`H1_MULTIPLE_FREE_GROUPS`拒绝门禁与JUnit测试；Worker已新增同一门禁与Node测试。
- Worker Run #64 `46465535011`在重复FREE guard清理前通过；最终去重后的Worker Run #66 `46465803166`和新增边界Run #67 `46465833338`均SUCCESS。APP对应代码/测试已提交，最新Run #127 `46465871364`尚待最终验收。
- 本规则在每个admin catalog范围内判断；不同管理员各自可以拥有自己的唯一FREE group。不得跨管理员全局只允许一个。


## 10. Worker单端预计算（仅候选，不是golden）

Worker Run #67 `46465833338`已打印H1-01..05 canonical bytes/SHA，H1测试14/14通过。以下仅作为APP对照的临时基准，**未与APP逐字节比较前不得写入main fixture expected字段**：

| 向量 | Worker provisional SHA-256 | canonical bytes |
|---|---|---:|
| H1-01 | `9b84b179f52e3f9f9935a64a3a798406787d5f8ba855cd82a3863c939736216f` | 457 bytes |
| H1-02 | `048ac3abaac20ac72dc4445ec3262c3b27fe633c3b0b5ed1b693af0ef85b49ba` | 616 bytes |
| H1-03 | `560bb5d3116e9e461d3b257a000fd3e9a6957b3e5cacdd959b50723d5fe39eef` | 488 bytes |
| H1-04 | `e2128df7b42daf1b43daf00cd916de17f0d48cc8ceea46e623a3b3ba334c869a` | 457 bytes |
| H1-05 | `8d3d429a4ce1157a2f343a9a8d37a6d242bc20baa2869af9c4f45729d820130f` | 464 bytes |

APP Run #127 `46465871364`在Room schema生成阶段因Maven Central返回HTTP 429（Kotlin 1.9.24 artifacts）失败，尚未执行Kotlin tests。已对失败Job `142014462294`发起retry；该失败归类为依赖仓库限流，不是源码/测试失败。


## 11. 双端测试入口清理与最新CI状态

- APP/Worker此前各自出现过第二套重复H1 canonicalizer（APP `StarJumpCatalogH1Canonicalizer.kt`、Worker.js内`canonicalizeAppCatalogH1`）；已删除重复实现，保留APP `StarJumpH1Canonicalizer.kt`与Worker独立模块`app-groups-h1-canonicalizer.mjs`作为唯一候选实现。
- Worker handler integration test曾因旧import引用已删除的Worker.js导出而失败（Run #68 `46466319131` / Job `142015861277`）；已删除重复测试入口，统一使用独立H1测试文件。后续Worker Auth49 Run #69 `46466331196` / Job `142015905978` SUCCESS，Lifecycle Run #327 `46466331356` / Job `142015907090` SUCCESS。
- Worker Run #69独立H1 suite 14/14通过；H1-01..05输出与Run #67一致，safe generation上界与port null/1/65535测试通过。
- APP Run #127 `46465871364`因Maven Central返回HTTP 429（Kotlin 1.9.24 artifacts）失败，未执行Kotlin测试；attempt 2因后续去重提交被取消。最新APP候选HEAD `bff8423764d2222ce07146852f2f48bedb54d102`对应Run #129 `46466368778`仍在执行Room schema生成，待结果。
- APP最新测试覆盖：H1-01..05 canonical bytes输出、每管理员多个FREE group拒绝、MAX_SAFE_INTEGER合法上界、port null/1/65535边界。只有Run #129或其后继Run成功，才可采信APP输出。


## 12. Shared fixture identity read-back

已逐项重新读取main H1-01..05、APP test resources H1-01..05、Worker fixtures H1-01..05，5项均字节级完全相同。H1-02修正后的Trojan URI已同步到两端；不存在两端fixture版本漂移。


---

## 第773批最终验收结果（2026-12-01）

状态：**完成（H1-01..05 fixture 双端 golden 验证）；H1整体仍 NOT FROZEN。**

### 1. 双端实现与测试证据

- APP候选HEAD：`49d72c94729a41dd8698e9e530c8a28923693d9c`；APP Run #136 `46469036930` / Job `142025764769` SUCCESS。Room schema生成、Kotlin unit tests、Release Kotlin compile-only、DEV-A2 source/patch构建与验证步骤均通过。
- Worker候选HEAD：`ed6be2e785c16fe8be21b375d8fbe851dd4227cc`；Worker Auth49 Run #75 `46469026607` / Job `142025525108` SUCCESS。
- Worker测试明细：H1 canonicalizer 14/14；auth adapter 15/15；handler integration 173/173；SQLite本地ACK兼容6/6，均0失败。
- 主分支官方Schema/fixture Run #57 `46470051344` / Job `142029174038` SUCCESS：Draft 2020-12 meta-schema 2/2；10项H1/H3 + 7项H2，共17项fixture通过；schema负向变异14/14；H1语义负向检查7/7；H1向量状态7 verified、0 pending。

### 2. H1-01..05 golden结果

以下每项均先比较APP与Worker canonical bytes hex逐字节一致，再确认SHA-256一致；main fixture已写入expected bytes/SHA及双端source/test证据。

| 向量 | canonical bytes | SHA-256 |
|---|---:|---|
| H1-01 | 457 bytes | `9b84b179f52e3f9f9935a64a3a798406787d5f8ba855cd82a3863c939736216f` |
| H1-02 | 616 bytes | `048ac3abaac20ac72dc4445ec3262c3b27fe633c3b0b5ed1b693af0ef85b49ba` |
| H1-03 | 488 bytes | `560bb5d3116e9e461d3b257a000fd3e9a6957b3e5cacdd959b50723d5fe39eef` |
| H1-04 | 457 bytes | `e2128df7b42daf1b43daf00cd916de17f0d48cc8ceea46e623a3b3ba334c869a` |
| H1-05 | 464 bytes | `8d3d429a4ce1157a2f343a9a8d37a6d242bc20baa2869af9c4f45729d820130f` |

H1-01..05的APP证据commit：`05649b77e0ba66b1039a0ec7321531b2238a79ed`；Worker证据commit：`7e0826a10b7611681a81c81ee422a1e22aa2308c`。具体source/test path与test name已写入每个fixture的`evidence`数组。

### 3. 本批边界与未完成项

- H1-01..07目前均为verified fixture；这不代表H1 profile冻结。
- H1-01..05的APP/Worker canonicalizer仍是纯函数测试入口，未接入APP Groups API/Planner或Worker.js生产业务调用链。
- 完整Groups snapshot -> Planner -> Room原子应用 -> H2 receipt/outbox -> ACK调用链尚未建立；H2不得启动。
- H3 cleanup仍BLOCKED；ChainBean raw BLOB scanner与跨进程SelectionCoordinator ownership proof仍未完成。
- 本批未连接真实D1、未执行SQL/PRAGMA/DDL/DML、未读取Secrets、未部署、未merge/cherry-pick；没有真机或生产端到端测试。
- H1-08以后剩余独立边界向量（含更多JCS/Unicode/数字边界）与APP/Worker业务调用链审计继续列入后续工作；不得将本批成功扩大解释为所有边界均已覆盖。

### 4. 回滚与后续

- 本批主要变更为候选测试/fixture、main H1向量证据与协议文档；未改生产API、Room schema、Worker业务handler或DDL。
- 如需撤销，仅回滚本批对应测试/fixture/docs commits；不得回滚或覆盖历史源码包。
- 下一批优先：审计APP与Worker当前业务调用点及数据映射，定义纯函数canonicalizer进入真实候选调用链所需的安全前置条件；先完成静态调用链差距矩阵，不写Room、不ACK、不cleanup。
