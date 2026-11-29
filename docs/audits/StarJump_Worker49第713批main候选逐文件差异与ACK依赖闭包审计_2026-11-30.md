# 星跃 Worker49 第713批｜main与候选分支逐文件差异及ACK依赖闭包审计

- 日期：2026-11-30
- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-713
- main本批文档更新后HEAD：`3853b516cce1c203de55c751ee670a486b149aaf`
- 候选分支：`feature/starjump-worker-dynamic-groups-ab`
- 比较结果：`diverged`，ahead 894 / behind 592，merge base `665c978e4e8d847d6700217175187e3c5a5c7c52`，compare返回132个文件差异。
- 状态：`ACK_FEATURE_ABSENT_FROM_MAIN / DEPENDENCY_CLOSURE_INCOMPLETE / NO_CHERRY_PICK`

## 1. 强制资料与准入规则

本批重新读取main的AGENTS.md、README.md、功能基线、开发进度、工具可靠性总方案、最新AI接手卡及Batch77 D1-HARNESS-ADMISSION-CONTRACT。Batch77仍要求远端D1 default-deny、精确database ID与Worker/binding独立核验、读/写/清理分开授权；CI离线且不得持有D1凭据。

候选分支自己的AGENTS/README明显较短，不能用它替代main的强制协作规则。

## 2. 分支漂移复核

GitHub compare最新结果：
- candidate ahead 894 / behind 592；
- merge base `665c978e4e8d847d6700217175187e3c5a5c7c52`；
- compare文件列表132项；
- 第712批behind 588增加至592，增加部分包括本轮main文档归档提交。
结论：继续禁止整体merge。

## 3. main与候选文件逐项对照

| 文件 | main | 候选分支 | 结论 |
|---|---|---|---|
| Worker.js | blob `a4689380215e95c1c9f605fc974cc553b3e7037f`，267,812字符 | blob `5d766c2d9c4901aa894839a6645096f1bd6de9b8`，373,806字符 | 大幅不同，不能覆盖 |
| worker-auth-adapter.mjs | `2f91941c68082a44d5e23e1e25b416ae2901e0f0` | `58a1a8e6fc85f96b8aa35847946127d08b5c2320` | 只有少量路由动作分类扩展，但依赖新路由语义 |
| worker-auth-adapter.test.mjs | `86e226e1a14c00359f7e23ce08913830f1435814` | `73d0ff2cd951e550226a9e715781ecdaecba8b41` | 测试有扩展，不能独立证明Worker新路由 |
| worker-handler.integration.test.mjs | 7,388字符 | 147,604字符 | 候选增加大量mock/集成覆盖；不应整体替换main测试文件 |
| worker-handler.sqlite-compat.integration.test.mjs | 不存在 | blob `66acf7af55bc80ce7e55f3a3a0fbbab096b9e8e4` | 候选独有；依赖候选Worker与候选DDL |
| worker-auth49-tests.yml | blob `05a8bb3846a0a9728ce6812f21d1e58b336c0086` | blob `6343a0ad0d0d9d1d8fb29e4106de3497b309fd5e` | 候选workflow多跑SQLite兼容测试，并监听feature分支；main现有workflow不包含该步骤 |
| APP-GROUP-SYNC-002.sql | 不存在 | blob `6fd62f714d28aa867a55d98aa3f44a57b13db23e` | 候选独有migration，不能视为main schema |

## 4. ACK/H2/H3功能差异

候选Worker.js含main当前未见的catalog event实现与ACK路由：
- `app_admin_catalog_events`、`app_device_admin_sync_state`相关读写逻辑；
- `GET /api/app/groups`后续的事件同步逻辑；
- `POST /api/app/groups/ack`路由（main当前Worker只核实到GET /api/app/groups，未发现ACK POST路由）；
- H2 UPSERT在同代条件下仍会更新`snapshot_hash`；
- Worker源码未发现`ACK_RESULT_HASH_CONFLICT` guard字符串，不能声称H3异hash拒绝已实现。

main当前Worker.js不含候选catalog event表名及相关hash字段命中，说明ACK事件同步主链路并未由main当前Worker吸收。候选SQLite测试使用独立fixture hash guard，不能把测试夹具效果当作Worker正式实现。

## 5. 模块依赖闭包

候选Worker.js相较main新增4个直接ES module imports：
1. `card-group-admin-handler.mjs`
2. `card-group-admin-service.mjs`
3. `card-group-admin-d1-adapter.mjs`
4. `card-owner-transfer-d1-adapter.mjs`

这4个Protocol66文件在main对应路径均不存在。D1 adapters继续导入：
- `card-group-admin-sql-plan.mjs`
- `card-owner-transfer-sql-plan.mjs`

两个SQL plan在main也不存在。故仅复制Worker.js必然留下缺失模块；复制4个直接模块仍会留下2个间接模块缺口。Protocol66整组又涉及自身API、授权、既有卡组/owner transfer表结构和测试，尚未证明它们是ACK/H2/H3最小实现的必要依赖。

`worker-auth-adapter.mjs`引用的CORE-AUTH-47 authorization.mjs在main与候选blob相同（`6dc7ed5656bb3d2bcdd01674c2ee36d0db3863a5`），这是已共享依赖，不需要重复摘取。

## 6. 候选migration边界

APP-GROUP-SYNC-002在main不存在，候选migration创建4张表：
- `app_admin_catalog_state`
- `app_admin_catalog_events`
- `app_device_admin_sync_state`
- `app_device_catalog_event_acks`

它们构成ACK事件同步的数据层基础，但当前仍是candidate-only。历史starjump-staging schema快照不证明这些表存在；Batch77也不允许因binding友好名称包含staging而执行测试SQL。不得执行migration。

## 7. 当前最小移植判断

可以确定：
- ACK/H2事件同步功能不是main当前Worker已具备的实现；
- Protocol66直接/间接依赖在main缺失，且不是ACK核心逻辑本身的已证必要依赖；
- 候选Worker.js包含大量非ACK业务代码，整体移植风险过高；
- 候选集成测试与SQLite测试不能整体覆盖main现有测试文件；
- 候选DDL需独立审查，不能与Worker代码自动捆绑执行。

因此本批不生成cherry-pick序列，不改源码。下一步应把ACK/H2/H3事件同步从Protocol66管理/owner-transfer路由中解耦，明确ACK专属Worker函数、SQL plan、migration和测试的最小文件集合，再针对main当前Worker重新设计小补丁。若实现确实依赖Protocol66，再另行提供证据和依赖审批。

## 8. 测试与环境边界

- 候选Actions 177/177仅属于候选分支历史CI证据；不代表main通过。
- SQLite Promise.all使用单同步连接串行化，不是真实D1并发。
- H3 hash guard只在SQLite测试fixture出现，不是候选Worker正式guard。
- OS级禁网环境此前实测不可用；本批未安装/启动Miniflare/workerd。
- 未连接Cloudflare或真实D1、未执行SQL；未读取/修改Secrets/bindings；未部署/merge/cherry-pick。

## 9. 下一步

1. 从候选Worker中按ACK/H2事件同步函数边界提取静态依赖，不复制整份Worker。
2. 逐段核对main现有Worker的APP组路由、鉴权和batch事务结构，确定无冲突的插入点。
3. 将Protocol66 card-group-admin / owner-transfer路由从ACK核心移植计划中剥离。
4. 独立审查APP-GROUP-SYNC-002四表DDL及其对既有表的引用。
5. 设计不依赖候选大集成测试的ACK最小回归测试；保留真实D1并发为未验证项。
6. 完成以上审查后再提交最小补丁提案；未经明确授权不写业务代码、不cherry-pick。
