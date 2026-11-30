# 第771批｜H1 Canonicalization v1实施契约与双端测试入口设计

日期：2026-11-30  
批次：SJ-APP-650-DYNAMIC-GROUPS-AB-771  
状态：DESIGN_AUDIT_COMPLETE / NOT_FROZEN / NO_BUSINESS_CODE_CHANGED

## 1. 目标与范围

承接第770批generation safe-integer门禁通过，继续处理H1双端canonicalization。目标是把P2 v0.1中的H1候选语义拆成APP与Worker可独立实现、可逐字节比较的契约和测试入口。

本批只读审计源码、设计契约并更新协议文档：
- 未修改APP/Worker业务代码、Room、DDL、H1/H2/H3业务调用。
- 未生成canonical bytes或SHA。
- 未将任何fixture从pending改为verified。
- 未连接真实D1、未执行生产SQL、未读Secrets、未部署、未merge/cherry-pick。

## 2. 核对依据与分支

- APP候选分支：`feature/starjump-app-dev-a2-rebuild`
- APP候选HEAD：`498498878e11778a14ddf796de15aa53167e40f0`
- Worker候选分支：`feature/starjump-worker-dynamic-groups-ab`
- Worker候选HEAD：`516f979e79bf7f9043dd2dba2f40d9959b5cd4af`
- P2协议候选：`docs/protocols/app-groups-v2/P2-H1-H2-H3-Canonicalization-and-Transport-Candidate-v0.1.md`
- H1向量Schema：`docs/protocols/app-groups-v2/hash-vectors/vector.schema.json`
- Pending向量：H1-01..H1-05。

APP源码：
- `StarJumpCatalogV2.kt` Blob `ceea0872449d9c374e9d7a7181cab2fe8c3ff925`
- `StarJumpSnapshotApplyPlanner.kt` Blob `9909998e949bb9dfb569725fe6a3ae8569181d2f`
- `StarJumpApi.kt` Blob `29927331da4749976bea36a4d9f3b406991884f5`

Worker源码：
- `Worker.js` Blob `519fa256b610b00c589d1aa0333ded635f3af236`

## 3. 已有能力与缺口

### APP
- DTO parser已支持严格generation lexical/safe-integer、admin/group/node身份、FREE/locked、port、tombstone scope校验。
- SnapshotApplyPlanner只生成内存plan，并在完整快照后解析URI、校验protocol/server/port。
- `StarJumpApi.groups()`与`acknowledge()`传输方法存在，但API方法不计算H1；ACK hash由调用方提供。
- Room已有admin sync state、pending tombstone、ACK outbox、canonicalAckBytes等DAO原语，但尚无完整同步业务链。
- `stringList()`对card_ids/entitlement_ids当前拒绝空白和重复，但未执行ID regex；H1 canonicalizer必须二次校验，或后续修正parser。

### Worker
- `appCatalogV2Response()`返回按管理员隔离的catalog、generation、groups和tombstones。
- group/node响应字段可映射到P2 H1白名单。
- Worker SQL/Map输出顺序是展示/查询顺序，不是H1稳定顺序。
- `stableJson()`只用于subscription sync stage payload，不是H1/JCS。
- Worker尚无H1 canonicalizer或SHA业务链；当前ACK不代表服务端重算H1。

## 4. 关键契约结论

已形成候选文档：

`docs/protocols/app-groups-v2/H1-CANONICALIZATION-V1-IMPLEMENTATION-CONTRACT-CANDIDATE.md`

核心建议：
1. 一个admin catalog单独计算H1，不对整个HTTP response求hash。
2. Canonicalizer构造root envelope：domain固定`starjump.app.groups.h1`、version候选整数1、admin_user_id、generation、groups。向量fixture的`canonicalization_version="h1-jcs-v1"`映射到root payload的`version:1`，与既有profile候选文档一致。
3. group白名单：id/admin_user_id/name/mode/locked/free/card_ids/entitlement_ids/nodes。
4. node白名单：id/source_name/name/protocol/server/port/uri/tier。
5. groups、nodes、card_ids、entitlement_ids均按ASCII ID字节升序；重复ID拒绝。
6. JCS对象键按UTF-16 code unit排序；数字限制为safe integer；字符串不做NFC/NFD归一，拒绝未配对surrogate，严格UTF-8，无BOM/尾随换行。
7. optional字段missing/null归一为null；空字符串不自动转null；业务要求非空白的字段在前置校验时拒绝空白。
8. URI原样保留，不parse后重建、不percent-decode、不改大小写/query/fragment。
9. canonicalBytes、SHA-256分阶段；先逐字节比较，再比较hash。
10. Worker是否在生产response/ACK路径计算或回传H1，属于后续API/事务决策；本批不增加response字段、不改变ACK。

## 5. 新发现的向量与parser缺口

- H1-02 notes原先使用含混措辞“同一业务集合换输入顺序”；其内部数组确实未按ID排序，但H1-02与H1-01不是同一业务数据，不能作为成对排列不变性证据。该notes已修正，真正成对向量为H1-06/H1-07。
- 当前缺少同一业务数据、仅groups/nodes/card_ids/entitlement_ids顺序反转的成对向量。
- 缺少nullable字段missing vs null、empty string vs null、JCS控制字符/引号/反斜杠/U+2028/U+2029、孤立surrogate拒绝、MAX_SAFE_INTEGER边界和未知响应字段投影测试。
- APP stringList尚未对card_ids/entitlement_ids执行ID regex。
- H1-01..05全部保持pending；schema通过不等于canonical bytes或APP/Worker互操作通过。

## 6. 双端测试入口设计

Worker建议新增纯模块`app-groups-h1-canonicalizer.mjs`和Node test；APP建议新增纯Kotlin `StarJumpH1Canonicalizer.kt`与JUnit test。两端读取同一语义fixture，各自输出vector_id、canonical_bytes_hex、SHA-256。第三步使用独立脚本/Workflow比较canonical bytes逐字节相等；任一端缺输出、bytes不一致或拒绝行为不一致即失败。

APP DEV-A2 workflow使用显式overlay文件清单，新增Kotlin source/test/resource必须同时加入copy、Gradle test和source/patch staging。Worker helper不得访问D1/env/request；两端canonicalizer不得相互调用。

建议补充H1-06/H1-07真正的排列不变性成对向量、H1-08 missing/null、H1-09 empty/null、H1-10 Unicode/JCS转义、H1-11 MAX_SAFE_INTEGER；非法输入放入rejection cases，不生成成功hash。

## 7. 未冻结事项

以下仍为候选建议，不得当作冻结结论：
- payload version整数1与fixture metadata字符串`h1-jcs-v1`的映射已由profile候选文档给出；本批不再将其列为未决项；
- Worker生产API是否返回/重算H1；
- 未知response字段是否永远只由白名单projection忽略；
- optional字符串空值与业务非空白门禁的字段级规则；
- H1 profile version升级策略。

## 8. 验证结果

本批为只读设计审计，无业务代码变更，不触发业务CI。协议Schema Run #15（46449965754）仍是第769批schema/fixture验证证据，不是本批canonicalizer实现证据。

本批文档commit：
- H1实施契约候选commit：`cbd3327257048dd78ce6ca2b7f766a14ef9ac3d1`。
- P2协议索引追加commit：`4dd1b969effb215a4b2026c592b2b8bcf33224d5`。
- 本批报告commit：`1e7adcfa89d49e2a4202cc30ed6700805724b8cd`；会话commit：`f20aec17b05373a106afa054bc8b7337c7e7fd15`。

## 9. 下一批唯一首要任务

第772批：按本候选契约实现APP与Worker两套独立、纯函数H1 canonicalizer和测试入口：
- 先补齐真正的排列成对fixture和rejection cases；
- APP parser补card_ids/entitlement_ids ID约束；
- Worker helper与APP Kotlin helper分别生成canonical bytes；
- 在双端byte equality之前不写expected bytes/SHA，不标记verified；
- 集成测试仅验证纯函数与fixture，不调用D1，不改变Worker API/ACK，不写Room。

H1未双端逐字节验证前，H1/H2/H3均NOT FROZEN；不写Room snapshot、不生成H2 receipt/ACK、不做H3 cleanup。


## 10. Profile主文档对齐补充

- 复核发现同日新增的主profile候选：`docs/protocols/app-groups-v2/H1-CANONICALIZATION-PROFILE-CANDIDATE-v1.md`，commit `9a24efd8a26de68c4853f39c390f25d82f5b0ee4`。
- 该profile已明确vector/持久化metadata的`canonicalization_version=h1-jcs-v1`，canonical root payload仍使用数值`version:1`。本批实施契约和会话已修正为该值，不再建议metadata字符串`"1"`。
- `docs/protocols/app-groups-v2/README.md`已同时链接主profile与本批实施契约，README更新commit `2c7c268332ea0298abf3fb884bb851a5aa3d6fab`。
- 实施契约修订commit：`3f1cfc5d3e3bd5460e5623fa503e69db4d62a253`；报告修订commit：`e5d3ea06ae515d8831d4c1942f823bf93f533088`；会话修订commit：`8a260addbecc008bea0116679516786c5dd91455`。
