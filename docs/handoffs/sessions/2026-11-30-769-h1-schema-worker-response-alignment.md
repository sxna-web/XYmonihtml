# 2026-11-30 会话记录｜第769批 H1 Schema 与Worker响应一致性修订

## 1. 身份与范围

- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-769
- 归档：main
- APP候选：feature/starjump-app-dev-a2-rebuild
- Worker候选：feature/starjump-worker-dynamic-groups-ab
- 报告：docs/audits/StarJump_APP_DEV-A2第769批H1字段Schema与Worker响应一致性审计_2026-11-30.md
- 本批仅修改协议schema、pending fixtures、validator与文档；未改APP/Worker业务代码、Room、候选/生产DDL或部署。

## 2. 核对依据

- Worker49 Worker.js：appCatalogV2Response、appGroupsForDeviceV2、groupNodeList、readAppCatalogGenerations、stableJson。
- Worker候选SQL：tools/database_migrations/candidate_migrations/APP-GROUP-SYNC-002.sql。
- APP候选：StarJumpCatalogV2.kt、StarJumpSnapshotApplyPlanner.kt。
- 协议：P2 H1/H2/H3 candidate、hash-vectors schema/fixtures、official validator workflow。

## 3. 发现与修改

- Worker/APP都支持FREE组，但原hash schema遗漏mode=free；修复mode enum并加locked=true、free与mode一致性。
- 原port schema允许0/超范围；收紧1..65535/null。
- node.name与APP nullable DTO对齐为string/null；node.uri收紧为必需非空无空白字符串。
- admin/group/event/device ID约束收紧。
- H1-01..04修成Worker49当前支持且URI与metadata一致的VLESS输入；新增pending H1-05 FREE组。
- validator新增H1语义检查：管理员scope一致、ID唯一、整数词法与safe range、locked/free、port、URI scheme/protocol和UTF-8。
- 官方workflow最初出现两个真实失败：Run #10数量预期过时；Run #13 URI regex双重转义。修复后Run #14 schema/fixtures通过，Run #15新增语义校验后最终通过。

## 4. GitHub提交与验证

主要提交：
- schema更新：e32ca041ba487f3a1d3b4bd2ad2ad31c274054ee
- H1-01：d6a805a006147bdf9a512676102c0130e5854c32
- H1-02：d5b3d982c4ea2ae117920122ce6828749423a38c
- H1-03：cf23b065cb2e498d63e7b67b10d27c8cd0f6093f
- H1-04：5128d11f52871d5454b2153acc82848e5b4cb3d1
- H1-05：8290b033220a71fb58b4b61e02d9a7106006c13c
- official validator count/negative tests：f9c1abd665d9c9a9de4576002c74721a657106c5
- regex修正：3622edde7b571996a918df1cc8beb8e8c70e7129
- H1 semantic validator：a3fd592740e614efde84d2fae2bb5b02053a3de1
- README/P2协议更新：e96dc4494d12a79b72552fc6c998b58943bd7a19、f9ba9198289b5c50b9b2f46f7df2627b0aef0d30、6c85653e010848553750ff24d81a40645efabe4b

最终Actions Run #15：46449965754，SUCCESS：
- Draft 2020-12 meta-schema 2/2
- 8 H1/H3 + 7 H2 = 15 fixtures PASS
- JSON Schema negative mutations 11/11 PASS
- H1 semantic negative checks 4/4 PASS
- 所有向量继续pending_cross_implementation；没有golden canonical bytes或SHA。

## 5. 新识别的H1阻塞

- Worker stableJson仅用于subscription sync stage payload，不用于appCatalogV2Response/H1；它不是JCS/H1实现。
- APP与Worker都没有H1 canonicalizer/SHA业务调用链。
- Worker readAppCatalogGenerations把current_generation直接Number()，没有safe integer检查。
- APP-GROUP-SYNC-002.sql current_generation仅>=0、event generation仅>0；trigger current_generation+1未限制JS safe integer上界。
- APP parser严格拒绝小数词法、科学计数法和超JS safe integer；Worker可能输出舍入generation，造成APP拒绝或H1身份不稳定。
- H1 group/node集合输出顺序来自SQL/Map；Worker nodes按name/id，groups按业务顺序。H1必须独立按ID排序。

## 6. 下一批

第770批先在Worker候选分支建立generation safe-integer fail-closed边界，并用isolated SQLite/adapter测试覆盖MAX_SAFE_INTEGER、越界、overflow和资源/事件/代次同事务回滚。不要连接真实D1、不要执行生产SQL、不要部署。

generation边界通过后再进入H1 canonicalizer设计/实现；H1/H2/H3仍未冻结，禁止H2 receipt/ACK和H3 cleanup。
