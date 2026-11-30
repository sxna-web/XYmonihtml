# 2026-11-30 会话记录｜第771批 H1 canonicalization v1实施契约设计

## 1. 批次身份与范围

- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-771
- 本批性质：只读源码审计 + 协议实施契约/双端测试入口设计。
- APP候选：feature/starjump-app-dev-a2-rebuild，HEAD 498498878e11778a14ddf796de15aa53167e40f0。
- Worker候选：feature/starjump-worker-dynamic-groups-ab，HEAD 516f979e79bf7f9043dd2dba2f40d9959b5cd4af。
- 未改APP/Worker业务代码、Room、DDL、H1/H2/H3调用或API response。
- 未生成canonical bytes/SHA；未将fixture标为verified；未连接真实D1/部署。

## 2. 读取文件与源码证据

- AGENTS.md、最新AI接手卡、总进度、工具可靠性总方案。
- 第769批报告与会话。
- 第770批报告/会话与最终Run #34/#321/#38证据。
- P2协议候选、vector schema、H1-01..05。
- APP StarJumpCatalogV2.kt、StarJumpSnapshotApplyPlanner.kt、StarJumpApi.kt、StarJumpDynamicCatalogEntity.kt。
- Worker49 Worker.js：appCatalogV2Response、groupNodeList、readAppCatalogGenerations、stableJson等。

## 3. 发现

- P2 H1 payload候选含domain/version/admin_user_id/generation/groups；当前fixture input只保存业务字段，不含domain/version，canonicalizer必须构造root envelope。
- Worker stableJson只服务订阅stage，不是H1/JCS。
- APP DTO parser/planner和Worker response字段可映射到H1白名单，但无H1 canonicalizer/SHA业务链。
- APP groups()/acknowledge()传输API已存在，方法不计算hash；ACK hash由调用方传入。
- APP Room实体/DAO有H2/H3/outbox primitives，但没有完整snapshot apply/H1/H2/ACK业务调用链。
- APP stringList对card_ids/entitlement_ids目前拒绝空白/重复但不检查ID regex，canonicalizer需补强。
- H1-02说明文字声称与另一fixture是同一集合顺序变化，但H1-01和H1-02实际业务集合不同，不能作为成对排列不变性证据。
- 缺少missing/null、empty/null、JCS控制字符、surrogate拒绝、MAX_SAFE_INTEGER边界、unknown-field projection测试。

## 4. 本批输出

1. 协议实施契约候选：
   `docs/protocols/app-groups-v2/H1-CANONICALIZATION-V1-IMPLEMENTATION-CONTRACT-CANDIDATE.md`
   commit：`cbd3327257048dd78ce6ca2b7f766a14ef9ac3d1`
2. P2协议索引补充：
   `docs/protocols/app-groups-v2/P2-H1-H2-H3-Canonicalization-and-Transport-Candidate-v0.1.md`
   commit：`4dd1b969effb215a4b2026c592b2b8bcf33224d5`
3. 批次报告：
   `docs/audits/StarJump_APP_DEV-A2第771批H1CanonicalizationV1实施契约与双端测试入口设计_2026-11-30.md`
   commit：`1e7adcfa89d49e2a4202cc30ed6700805724b8cd`

所有建议均标记candidate/not frozen；不修改H1 fixture和expected hash。

## 5. 实施契约核心建议

- 每admin独立H1；canonicalizer构造root envelope：domain `starjump.app.groups.h1`、version整数1、admin_user_id、generation、groups。
- vector metadata canonicalization_version采用profile候选文档定义的字符串`h1-jcs-v1`，映射payload version=1。
- group/node字段白名单严格沿用P2；groups/nodes/card_ids/entitlement_ids按ASCII ID升序；重复ID拒绝。
- JCS对象键UTF-16 code unit排序；generation/port限制safe integer；严格UTF-8；拒绝未配对surrogate；不做NFC/NFD归一。
- optional missing/null归一null；空字符串保留，但业务规定非空白字段须前置拒绝。
- URI原样保留；不parse重建、decode、trim或大小写折叠。
- Worker/APP各自纯函数实现；先逐字节比较canonical bytes，再比较SHA。
- Worker生产response/ACK是否计算或回传H1是独立API/事务决策，本批不加字段、不改行为。

## 6. 未完成事项与下一批

第772批唯一首要任务：实现APP/Worker独立H1 canonicalizer与测试入口，补齐真实排列成对fixture、missing/null、empty/null、Unicode/JCS转义、MAX_SAFE_INTEGER及rejection cases；APP parser补card_ids/entitlement_ids ID regex。双端bytes一致前不填写expected bytes/SHA，不标verified。

H1/H2/H3继续NOT FROZEN；不得写Room snapshot、H2 receipt/ACK或H3 cleanup。真实D1 default-deny；不执行生产SQL/PRAGMA/DDL/DML，不读Secrets、不部署、不merge/cherry-pick。


## 10. H1 profile version metadata对齐补充

- 主profile候选文档：`docs/protocols/app-groups-v2/H1-CANONICALIZATION-PROFILE-CANDIDATE-v1.md`，commit `9a24efd8a26de68c4853f39c390f25d82f5b0ee4`。
- profile明确`canonicalization_version=h1-jcs-v1`，root payload使用数值`version:1`。本会话原先建议metadata字符串"1"已更正。
- 实施契约修订commit：`3f1cfc5d3e3bd5460e5623fa503e69db4d62a253`；报告修订commit：`e5d3ea06ae515d8831d4c1942f823bf93f533088`；README索引commit：`2c7c268332ea0298abf3fb884bb851a5aa3d6fab`。
