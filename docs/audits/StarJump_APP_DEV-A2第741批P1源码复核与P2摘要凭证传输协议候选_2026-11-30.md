# 第741批｜DEV-A2 P1源码复核与P2摘要/凭证传输协议候选

日期：2026-11-30  
批次：SJ-APP-650-DYNAMIC-GROUPS-AB-741  
性质：APP P1源码工件复核、H1/H2/H3协议候选、token transport双端迁移候选、pending固定输入向量归档；**未修改业务代码/API/DDL/Worker/Secrets**。

## 1. 基线与读取证据

- 仓库：`sxna-web/XYmonihtml`，归档分支 `main`。
- APP候选分支：`feature/starjump-app-dev-a2-rebuild`；P1候选提交 `9c52444f684d58e3e4c685cffd0e4e5f67b423eb`。
- P1主Artifact：Run `46374968606` / Artifact `15356875728`；内层源码ZIP SHA-256 `229ab65f28777d64ac9a84f020f5e58d84d4fbdb35d9c564b5a48cf6230d57d6`。
- Worker候选分支：`feature/starjump-worker-dynamic-groups-ab`；最新接手卡记录HEAD `69e6d87861c065d03075be92b98b7bd32f7e8679`；本批读取的Worker.js blob `5d766c2d9c4901aa894839a6645096f1bd6de9b8`。
- 已读取：AGENTS.md、工具可靠性总方案、功能基线、开发进度、最新AI接手卡、第740批会话记录、第686/693/694/698/699批相关协议/审计、DEV-A2实施计划/README、Worker49当前候选Worker.js及ACK handler片段、P1源码ZIP本体。

## 2. P1源码本体复核结果

实际检查P1源码ZIP并解压至本会话临时工作目录：
- `app/src/main/java/io/nekohasekai/sagernet/starjump/StarJumpCatalogV2.kt`
- `app/src/main/java/io/nekohasekai/sagernet/starjump/StarJumpApi.kt`
- `app/src/main/java/io/nekohasekai/sagernet/database/StarJumpDynamicCatalogEntity.kt`

确认：
1. `StarJumpCatalogV2.kt`实现schema_version=2严格解析、admin/group/node/tombstone身份和类型检查、完整性门禁；没有H1/H2/H3 canonicalizer。
2. `StarJumpDynamicCatalogEntity.kt`有管理员同步状态、pending tombstone结果字段、ACK outbox字段；尚未发现同步业务调用链、Room原子快照提交、H3 outcome/hash固定、WorkManager重启重放实现。
3. `StarJumpApi.kt`现有redeem/resolve/links/version；links token仍放GET query；没有Groups V2 GET/ACK调用实现。
4. 因此P1构建成功不构成P2实现证据；不能复用旧设计记录宣称H3跨重启稳定。

Worker静态核对：
- GET groups V2响应含catalogs、groups、nodes、tombstones及metadata；server_time和完整性标记是响应层动态/门禁字段。
- 当前Worker数组顺序来自多类SQL查询和Map插入次序，不具备统一全局groups comparator；不得直接将响应数组原始顺序作为跨端hash顺序。
- GET groups、POST groups/ack的device_id与重复token仍从URL query读取；ACK body包含schema_version/applied_generations/acks。
- Worker仅检查snapshot_hash/result_hash的64位小写hex格式，不重新计算摘要；H2同代不同hash当前可覆盖；H3同event异hash当前INSERT OR IGNORE可能静默成功；ack_count是请求数组长度。
- Links token授权是partial-token语义；Groups V2要求完整设备entitlement token set；ACK还允许历史/过期entitlement token仅用于墓碑ACK，并由FREE grants独立构成scope。三者不可统一化。

## 3. 本批新增文档与固定输入

新增协议候选：
- `docs/protocols/app-groups-v2/P2-H1-H2-H3-Canonicalization-and-Transport-Candidate-v0.1.md`
- `docs/protocols/app-groups-v2/README.md`
- `docs/protocols/app-groups-v2/rejection-cases.md`

新增pending语义输入向量13项：
- H1-01至H1-04；
- H2-01至H2-04；
- H3-01至H3-05；
- 路径：`docs/protocols/app-groups-v2/hash-vectors/pending/`。
- 更新 `docs/protocols/app-groups-v2/hash-vectors/README.md` 以登记pending目录。

候选设计要点：
- H1：单管理员/单generation目录摘要；明确字段白名单、按稳定ID排序、JCS/UTF-8、数字安全范围、Unicode不归一、null/缺失规则；排除server_time、metadata、tombstones和其他管理员目录。
- H2：定义为设备/管理员/generation/H1 snapshot_hash的应用回执canonical record，不另造第二个SHA；旧Worker的snapshot_hash继续承载H1。
- H3：按精确device/admin/event/resource/outcome生成独立摘要；提出deleted/already_absent/superseded_by_newer_generation候选结果；清理边界必须保护手动/共享/其他管理员资源。
- Token transport：候选新增POST groups/snapshot、POST links body transport；ACK同路径以transport_version=1启用body凭证；新模式拒绝query/body混合且不fallback；旧query入口受控保留。Groups/Links/ACK原有授权scope分别保持。
- 所有向量保持`pending_cross_implementation`、`canonicalization_version=null`，不填expected canonical bytes/SHA，不伪造双端证据。

主要提交：
- 协议候选文档：commit `89d3cdb4b9202a24ba4eb6d8933be19e2a869d83`；read-back blob `1763ab45ebe0b7a1acad4b626f5f98538a6ec791`。
- 协议索引：commit `128e6dc9a151fc1f05f44891708a7d6ad9ed69c5`，后续补充rejection link commit `659ec989fabe9f6e076ec629b357f6a2690dee68`。
- 向量目录补充：commit `7975ccac0319174fe46e1d43f1bf6be21d998869`。
- H1-04修订：commit `f751b1eaf22c6c9ea67a989b8b4055b0e89e7ab1`。
- H2-04：commit `a185eb758b1872bb7b09fba9cbb12d770ba262b1`。
- H3-05：commit `2a3413bfcd6316587c304dd9575e78420da519a8`。
- 负向拒绝样例：commit `f41915988bcd001635541c6144b1e1bda0bb4452`。

## 4. 校验与测试

实际执行：
- 13个JSON fixture逐一从GitHub main重新fetch；
- 对13个文件执行JSON.parse；
- 检查vector_id/hash_kind一致、status全部pending、canonicalization_version全部null、没有expected_canonical_bytes_hex/expected_sha256；
- 读取并JSON.parse现有vector.schema.json。

结果：13/13 JSON可解析，pending/no-golden不变量全部通过；每个文件read-back blob SHA已核验。

未执行：
- JSON Schema Draft 2020-12 validator；
- Kotlin/Worker canonicalizer实现、canonical bytes或SHA计算；
- APP与Worker双端固定向量互操作测试；
- Android Gradle、Room instrumentation、真机、APP↔Worker E2E；
- Node/Worker integration/Miniflare/workerd；
- D1/SQL/PRAGMA/DDL/DML/真实运行时；
- 部署、merge、cherry-pick。

## 5. P2状态与阻塞

**P2协议候选已归档；P2尚未冻结，状态 BLOCKED / NOT FROZEN。**

阻塞原因：
1. P1没有H1/H2/H3实际canonicalizer。
2. P1没有Groups V2/ACK实际调用链，H2 Room提交顺序和H3 outbox跨重启行为仍未证明。
3. H3 cleanup outcome与本地ProxyGroup/ProxyEntity/手动节点/共享引用的精确删除语义需要结合APP实际调用链和历史数据关系复核。
4. RFC 8785/JCS profile尚未由Kotlin和Worker分别实现并逐字节复算。
5. body transport候选路由未在Worker实现，旧客户端兼容测试尚未运行。

因此不得称协议已冻结，不得生成golden SHA，不得启用异hash409，不得提前实施依赖该协议的业务链路。

## 6. 安全边界与回滚

- 仅新增/更新main文档和pending JSON fixtures。
- 未修改APP/Worker业务源码、API handler、DDL、migration、tests、workflow。
- 未连接真实D1；未执行SQL/PRAGMA/DDL/DML；未读取Secrets/bindings。
- 未部署、未merge/cherry-pick；未覆盖6.00.50原始ZIP或DEV-A1历史归档。
- 文档回滚可逐项revert本批文档提交；无业务数据副作用。

## 7. 第742批唯一首要任务

继续P2冻结审查，先解决两个具体问题：
1. 结合P1 Room实体、ProxyGroup/ProxyEntity关系和Worker tombstone字段，形成H3 group/node cleanup outcome精确状态表，明确只删远端映射、何时清理孤立本地对象、如何保留手动/共享资源；不确定项列出待确认，不猜。
2. 逐字段复核H1 canonical payload与P1 parser DTO，修订13个pending fixtures及负向样例；然后制定Kotlin/Worker JCS独立实现与互操作测试计划。
3. 在P2正式冻结前，不改业务代码，不动Worker/D1/生产。
