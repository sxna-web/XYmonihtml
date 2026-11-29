# 2026-11-29｜VIP 卡密与动态分组多对多分配规则确认

- 日期：2026-11-29
- 项目：StarJump APP 6.00.50 Dynamic Groups A+B
- 仓库：sxna-web/XYmonihtml
- 本记录性质：用户业务规则确认与设计/协议文档更新；不是业务代码实现、数据库迁移或部署证明。

## 1. 用户本轮确认

用户对“一张卡密可关联几个节点分组、一个分组可关联几张卡密”的基数规则回复：“按 vip 管理员分配或你建议”。

据此采用并正式记录建议：**同一 VIP 管理员作用域内，CARD 卡密与 CARD 节点分组采用多对多关联，由 VIP 管理员自行分配。**

- 一张卡密可关联一个或多个 CARD 分组。
- 一个 CARD 分组可关联同一管理员名下多张卡密。
- 新卡密默认先分配一个分组仅是后台默认操作体验，不是数据上限。
- 显式关联表只禁止相同 `(admin_user_id, card_id, server_group_id)` 重复，不设单卡单组或单组单卡唯一约束。
- 每次关联必须由服务端验证卡密和分组的真实管理员归属；跨管理员关联拒绝。
- APP 对同一管理员的同一 server_group_id 聚合成一个分组展示，但保留完整 card_id / entitlement_id 来源关系。
- 移除一条卡密关联或某张卡密失效时，只有设备不再通过任何其他有效卡密/entitlement 获得该组，才撤销该设备对该组的可见性；不能误伤共享该组的其他有效卡密。
- FREE grant / FREE 分组继续独立，不进入 CARD mapping。
- 关联变更、操作者、时间、前后关系和 generation/event 必须可追溯；卡密原文不得进入 URL、关联键或日志。

## 2. 实际修改

1. main 主设计：
   - 文件：`docs/app/versions/6.00.50/APP_动态分组与服务端生命周期A+B联合实施设计_V1_2026-11-29.md`
   - commit：`21f6bc0e852411c09b6e9a29f7c760e026118f9b`
   - 新 blob：`d2c23fdcd68e11f344f7f31c7307300fb62a71c6`
   - 将原待确认 cardinality 改为用户本轮确认的管理员 scope 多对多，并补充共享分组授权聚合和撤权保护。

2. Worker 候选协议：
   - 分支：`feature/starjump-worker-dynamic-groups-ab`
   - 文件：`docs/backend/StarJump_APP动态分组A+B统一API与生命周期协议_V2_2026-11-29.md`
   - commit：`3743ae0212f39ee26482c8fc044449018e2f538f`
   - 新 blob：`c5056c8629e753e11f0a3eef03d3c33247ecb575`
   - 将原待确认 cardinality 改为正式多对多协议语义。

## 3. 影响分析

- 预期数据模型采用管理员作用域的 card-group mapping 关系表；不能在 card_id 或 server_group_id 单列上设置排他唯一约束。
- 需要保留 mapping 状态/历史和审计事件；业务变更与 admin-scoped generation/event 必须原子提交。
- APP snapshot 必须按设备实际有效 entitlement 聚合组，并在撤权时计算其他有效授权是否仍提供同一组。
- 该规则不改变每个 VIP 管理员最多一个 FREE 分组、FREE grant 永久独立、管理员归属校验和多管理员隔离规则。
- 未修改 Worker/APP 业务代码、数据库 schema、D1、Cloudflare 配置、Secrets 或部署工作流。

## 4. 测试与验证

- 文档更新调用成功并返回 GitHub commit SHA。
- 本记录创建后应由后续归档步骤读回核验。
- 本轮未运行自动化测试；未执行 Kotlin/Gradle、SQLite、Worker handler、真实 D1、Staging、生产或 APP 真机测试。
- 不得将本轮文档规则更新称为多对多功能已编码或已上线。

## 5. 未完成事项与风险

1. 需要在候选 Worker 现有 CARD mapping 实际 SQL/adapter/handler 中核对是否已经完整支持一卡多组、同组多卡；本轮没有修改业务代码。
2. 需要为共享分组做测试：两张有效卡密授权同组，撤销其中一张后另一张仍可见；两张均失效后才对设备撤销。
3. 需要确认多卡多组情况下 GET groups provenance、设备 snapshot diff 和 generation/event 的幂等行为。
4. APP DEV1 ZIP 本体仍按项目记录处理；未取得源码包前不能实施 APP V2 客户端闭环。
5. 真实 D1 DDL/DML、Worker 部署、Cloudflare 修改、Staging/生产和 PR merge 均未执行。

## 6. 回滚与下一步

- 本批仅文档变更；可在相应分支分别对上述两个文档提交执行 Git revert，不重写历史。
- 下一步优先只读审计 Worker CARD mapping SQL/adapter/handler 的真实 cardinality 和撤权聚合实现；若发现不支持，再在候选分支提出最小兼容补丁及 SQLite/mock-D1 测试。
- 不执行真实 D1、部署或合并，除非用户另行明确授权。

## 7. Worker 候选实现只读审计与测试补充

### 7.1 候选源码核查结果

- 候选分支：`feature/starjump-worker-dynamic-groups-ab`。
- `app_card_group_mappings` 候选表使用 `UNIQUE(card_id, group_id)`，没有对 card_id 或 group_id 单独施加唯一约束，因此关系结构可表达一张卡多个组、一个组被多张卡关联。
- 插入/更新触发器要求卡密和 CARD 分组均归属同一 `admin_user_id`，并且 group mode 为 `card`。
- replace adapter 的软解绑条件限定 `admin_user_id + card_id`，不会将同组其他卡密的 mapping 一并删除。
- Worker 的 APP groups 查询按 `admin_user_id + group_id` 聚合，并将多个有效卡密的 card_id 汇总到同一 group 的 `card_ids`；查询同时要求设备 entitlement active 且未过期。
- 当前 service/adapter 对每张卡最多 100 个组设有防御性上限；这属于当前候选实现的技术容量限制，不是单卡单组业务规则，正式 UI/容量验收前需复核。
- 候选 Worker.js 已导入 CARD handler/service/adapter，路由在候选 mapping/request 表缺失时 fail closed。原 adapter 注释和计划文档中的“未接入 Worker”描述已更正为“候选源码已接线、真实运行/部署未验证”。

### 7.2 测试补充

- 发现既有 SQLite schema test 未显式覆盖“同组多卡”和“移除一条关联不影响另一张卡”的场景。
- 已在 `tools/database_migrations/tests/test_app_card_group_admin_sql_candidate.py` 新增 `test_card_group_mapping_is_many_to_many_and_removal_is_card_scoped`：同一管理员下 c1 -> g1/g2、c3 -> g1；软解绑 c1 -> g1 后，c3 -> g1 仍 active。
- 测试文件 commit：`4a1520ad6194d2bafc1df47b1e9bb33ba424fcc9`。
- 对候选 schema 的核心唯一键/owner trigger 关系做了独立 SQLite in-memory 最小复现，结果 PASS。该复现不是完整仓库 unittest，也不是 D1 测试。
- 本轮没有发现并运行与该 feature 分支关联的 GitHub Actions；PR #2 当前 head 为 `release/v2.5.0-rc1-converge`，不是本候选 feature 分支，不能把 PR #2 的旧 CI 说成本轮测试。
- 候选注释修正 commit：`97d1d00003452d0d9acbe5fbec2a74a5649ddca0`；候选 adapter plan 文档审计补充 commit：`0a31d1fa3a00ca7eb246b57e3e2881ebafe519e1`。

### 7.3 本轮状态与边界

- 已完成：用户多对多规则冻结、主设计/协议更新、候选 mapping 结构静态审计、SQLite 测试用例补充、候选文档状态纠正。
- 未完成：尚未运行新 Python unittest/Worker CI；尚未做真实 D1 schema/数据验证、Worker runtime、APP 客户端多 entitlement 聚合验证、Staging/生产/真机验证。
- 本轮没有执行真实 D1 DDL/DML、Cloudflare 配置/Secrets 修改、Worker 部署或 PR merge。

### 7.4 Worker APP groups 共享授权撤权回归用例补充

- 现有 Worker integration test 已覆盖同一管理员的同一 CARD 分组由两张有效卡密授权时，只返回一个 group 并汇总 `card_ids=[card-1, card-2]`。
- 为覆盖撤销边界，新增 `shared CARD group remains visible when one card mapping is removed but another valid card still grants it`：模拟 card-1 的关联已移除、card-2 仍有效授权同一组，预期 APP groups 仍返回该组且只列出 card-2。
- 测试文件：`backend/worker/V2.5-DEV-B1-CORE-AUTH-49/worker-handler.integration.test.mjs`；候选分支 commit：`b9a07cc0d89ee8d2b57830a8ad0a200bbbb86960`。
- 该测试已写入候选分支但本轮未运行；需在对应 CI/本地 Node harness 执行后才能标记测试通过。

## 8. 续批：共享授权回归测试修复与 V2 snapshot 缺表 fail-closed（2026-11-29）

### 8.1 本轮起始状态与发现

- 开始前按仓库规则重新读取 AGENTS、功能基线、工具可靠性总方案、最新 AI 接手卡、进度、A+B 主设计、候选 V2 协议和本会话记录。
- 候选分支初始 HEAD 为 `b9a07cc0d89ee8d2b57830a8ad0a200bbbb86960`。
- 上轮新增共享 CARD group 测试触发 Run `46226034736`，结果 failure：Worker handler 116 项中 115 pass、1 fail。失败在新测试 fixture：mock 查询返回 `g.*`，测试却把 mapping row id 当成 mapping ID，而不是 group ID，导致断言找不到 group。此为测试夹具错误，不是已证明的 Worker 业务缺陷。
- 修正 fixture：将返回的 id 改为 group ID，并补充完整 appGroups 与 purge_at 字段。修正 commit：`0810f7ab775e60dd90876578191fed86df13f43b`；Run `46226478939` success。

### 8.2 发现并修复 V2 缺表快照完整性问题

- 对照候选 Worker 与 V2 协议发现：当 `app_card_group_mappings` 表不存在时，Worker 会返回 `card_groups_ready=false`，但此前没有设置 `card_groups_error=true`；V2 decorator 因而可能错误输出 `snapshot_complete=true`。
- 风险：APP V2 客户端可能把缺少 CARD 目录误当成完整空目录，进而对 last-known-good 进行错误差异清理。
- 最小修复：仅当请求 `schema_version=2` 且 CARD mapping 表缺失时设置 `cardGroupsError=true`。legacy groups 响应保持原样，不增加错误字段，不破坏旧客户端兼容。
- 新增 Worker integration test：`APP groups V2 marks a missing CARD mapping table incomplete while preserving legacy groups`。断言 V2 返回 `card_groups_ready=false`、`card_groups_error=true`、`snapshot_complete=false`，同时仍返回可用的 public catalog group。
- 该测试与现有 legacy 缺表测试一起确保：旧协议兼容，新协议缺表 fail closed。

### 8.3 候选分支提交与 CI 证据

1. 共享 CARD group fixture 修正：
   - commit：`0810f7ab775e60dd90876578191fed86df13f43b`
   - Worker handler integration Run：`46226478939` success。
2. V2 missing CARD table completeness 修复 + 新回归测试（同一原子 Git tree commit）：
   - commit：`394e04675126efb01a384e571f489d93eb543beb`
   - Worker.js blob：`2d7867b77877aa43ae0768917767b105063d07e8`
   - Worker handler test blob：`ffb993ef4bc8188194605bdbcd4e4dcf895fd082`
   - GitHub Actions Run：`46226712938`，结论 success；Job：`141233301318`。
   - SQLite lifecycle schema 8/8；Worker bulk/expiry SQL 6/6；CARD SQL plan 11/11；CARD adapter 17/17；Worker handler integration 117/117；Worker syntax PASS。合计 **159 项**测试/断言通过（8+6+11+17+117）。
   - 运行环境为 GitHub runner 的 SQLite in-memory / mock-D1 / Node integration；不是 Cloudflare 真实 D1、Worker runtime、Staging、APP 真机或生产验证。

### 8.4 本批范围、边界和后续

- 本批修改候选 Worker.js 与 integration test；没有修改 APP Kotlin/Room 源码、数据库 migration、真实 D1、Cloudflare Secrets/bindings、部署或 PR 状态。
- 不执行真实 D1 DDL/DML、Worker 部署、Staging/生产部署或 PR merge，除非用户另行明确授权。
- APP DEV1 ZIP 本体仍需按仓库记录核实；未取得本体不能实施 APP V2 parser/Room atomic snapshot/last-known-good/WorkManager/ACK-after-commit。
- 下一步继续只读审计 CARD mapping 的历史审计字段、重复关联幂等、共享组移除/卡密失效后的设备级 snapshot diff，以及当前每卡 100 组防御性上限的容量依据；不擅自放宽容量阈值或引入新业务限制。

## 9. CARD mapping append-only 历史与按卡密读取接口（2026-11-29）

### 9.1 实施内容

- 新增候选表 `app_card_group_mapping_history`，每次实际发生的 card/group 关系变化分别追加一条事件，保存管理员、card ID、group ID、动作、操作者、request ID、before/after JSON、服务端 created_at。
- 新增 owner/mode insert trigger，确保历史事件中的卡密和 CARD 分组同属同一管理员；新增 UPDATE/DELETE 阻止触发器，历史事件不可改写/删除。
- CARD mapping replace 将 history event 与 mapping soft remove/upsert、管理员 catalog events、幂等请求、通用审计放在同一 D1 batch；无变化的 no-op 不生成 history 或 generation。
- 新增 SQL history read、D1 adapter `loadCardGroupHistory`、service `getHistory`、handler 路由 `GET /api/user/app-cards/:cardId/groups/history`。
- 历史读取默认最近 50 条，最大 100 条；服务端使用有效管理员身份过滤 `admin_user_id + card_id`，验证卡密归属，只返回事件和 before/after 状态，不返回卡密原文。
- Worker card-group route 现在要求 mapping、idempotency、history 三张候选表同时存在，否则 fail closed；APP schema diagnostics 纳入 history table。

### 9.2 测试与 CI

- 新增 SQLite schema tests：历史事件自动写入 created_at、UPDATE/DELETE 被拒绝、跨管理员历史事件写入被拒绝。
- 扩展失败 audit 原子回滚测试：mapping、幂等记录与 history event 同批失败时，history event 不残留。
- 新增 service/adapter/Worker integration tests，覆盖历史读取时间、管理员 scope、limit、无卡密原文返回。
- 更新 `.github/workflows/starjump-dynamic-groups-lifecycle-v2.yml`：纳入候选 schema Python tests 和 CARD service/handler tests，避免仅测 SQL plan/adapter/Worker handler 而漏掉服务层与历史 schema。
- 首次 CI Run `46229000302` failure：新历史读取集成测试 mock 不能识别 SQL 换行，修正后 Run `46229104828` success；扩展全套测试工作流后 Run `46229195330` failure：Python 测试误用不存在的 `insert_mapping()` helper，修正为既有 `insert()` 后 Run `46229252606` success。
- 再增加跨管理员历史事件 trigger 测试后，Run `46229307523` success。该 Run 覆盖：生命周期 SQLite 8、Worker bulk SQL 6、CARD mapping/admin SQLite 27、CARD SQL plan 11、CARD adapter 18、CARD service/handler 24、Worker integration 118；合计 **212 项**通过，Worker syntax PASS。
- 测试运行环境仍是 GitHub runner 的 SQLite in-memory / mock-D1 / Node harness，不是真实 Cloudflare D1、Worker runtime、Staging、APP 真机或生产验证。

### 9.3 关键提交

- append-only history 表/SQL plan/adapter/service/handler/Worker 与第一批测试：`c811f9786074c2542bb1f03d9ffc5423ba4e6cf0`
- history endpoint mock SQL 换行修复：`5fab6b5e132fa80487994da2793406615efcdbeb`
- 工作流补齐候选 Python schema + service tests：`7de70c37fca81b9bd7d83fc5202e643a276e6816`
- Python fixture helper 修正：`07351c92fa93e00cdd909666b78706253dc696ad`
- 跨管理员 history insert 拒绝测试：`e4acb5c8f29fbd651c1d726d96e34458141e8bf0`
- Worker fail-closed 注释与候选 plan 状态说明更新：`742cf7af653b52fae506bb6382c1b29994cce49d`、`ac518956aec51de2aaa74bea8713b2aa3d64520b`、`c9cc0596f2b9b49660f6c83d9413525e670ff794`
- A+B API 协议补充历史读取合同：`7ea7c5c1f0e9dd62c9411ee79fb7bbf51f2f2e88`
- 主设计补充历史读取要求：`a0544425874f964901f23052e45df68b6dc19f07`

### 9.4 边界与后续

- 上述 history schema 仍是候选 fixture/候选 Worker 实现；未创建或修改真实 D1 表，未执行生产 migration。
- 未部署 Worker、未改 Cloudflare Secrets/bindings、未进入 Staging/生产、未合并 PR。
- 需要继续核对最新候选 branch HEAD 和最新 CI；再只读审计每卡 100 组防御性上限、历史分页/保留策略、超管跨管理员 history 专用 scope。
- APP DEV1 ZIP 和 APP V2 客户端 snapshot/last-known-good/ACK-after-commit 闭环仍未完成。

## 10. 精确 mapping delta 与 entitlement provenance 最终核验（2026-11-29）

- 进一步审计发现，若旧集合为 `[g1,g2]`、新集合为 `[g2,g3]`，不能把 union 中仍保留的 g2 误记为新增。候选 SQL plan 与 adapter 已改为对称差，只为实际变化的 pair 生成 history/catalog event：g1 `mapping_removed`、g3 `mapping_added`；g2 不产生事件或额外 generation。
- 新增 SQL plan 与 D1 adapter tests 覆盖上述变化集合；service 增加 before/after snapshot 一致性、action 与 mapped 状态一致性校验；非法/不一致历史返回 fail closed。
- APP groups 目录项现在除 `card_ids` 外还返回完整 `entitlement_ids`；FREE/非 CARD group 的 entitlement_ids 为明确空数组；同一共享 CARD group 只呈现一份，但所有有效卡密 entitlement 来源完整保留。
- 首次两轮测试失败原因均为测试 fixture：Run `46229498300` 中 delta 测试的 g3 未加入该用例可用组；随后将 g3 放到单独 delta 测试 fixture，避免污染其他用例。Run `46229540005` 中曾把 g3 放入全局 fakeDb fixture，导致基础读取测试意外看到 g3；最终 commit `f6d9a82e7196a63611adb878cb1ce81070ccca18` 将 g3 限定在 delta 用例内部。
- 最新 CI Run `46229741469` success，最新候选 branch HEAD：`9b991f7ba17f931b23bafc2335b95f61e01a01d6`。覆盖 SQLite lifecycle 8、Worker bulk SQL 6、CARD mapping/admin SQLite 27、CARD SQL plan 12、CARD adapter 19、CARD service/handler 25、Worker integration 118；合计 **215 项**通过，Worker syntax PASS。
- 关键提交：精确 mapping delta/provenance 修复 `73ff8fb8686563eca90705199916937d94c72826`；delta 测试 fixture 收敛 `7cfee4330f1a9c89d171aad6f37b9060229de2a0`、`f6d9a82e7196a63611adb878cb1ce81070ccca18`；API 协议 provenance 补充 `f17430ea3cfc2b8989030c9e1b3542b2f848aff1`；候选 plan 文档补充 `9b991f7ba17f931b23bafc2335b95f61e01a01d6`。
- 主设计精确 delta/provenance 补充 commit：`f2944c27b44eb5a493923a6950195d14b9208cad`。
- 所有测试仍为 GitHub runner SQLite/mock-D1/Node 验证；不等于真实 D1、Worker runtime、APP 真机、Staging/生产验证。

## 11. 超级管理员卡密归属变更与历史保留边界（候选安全约束）

- 候选 schema 将 mapping 唯一键明确为 `UNIQUE(admin_user_id, card_id, group_id)`，而不是全局 `UNIQUE(card_id, group_id)`；同一卡密/分组在历史管理员 scope 下的 removed mapping 可保留，转移后新管理员 scope 可建立新 mapping。
- 候选 owner-transfer trigger 允许在旧管理员名下不存在 active CARD mapping 时转移 card/group owner；存在 active mapping 时拒绝，要求先由原管理员/超管按授权流程撤销 active mapping。removed mapping 与 append-only history 不删除，保留原 admin scope。
- 这是当前候选 DDL 的安全约束与历史保留策略；“超级管理员是否必须先撤销全部 active mapping 才可改归属”尚未单独作为新业务规则向用户冻结，后续应由超管转移流程验收确认。
- 本轮候选测试最初 Run `46229853692` failure，原因为 owner-scoped unique key 改动后 Python SQL fixture 的 ON CONFLICT key 与旧 schema 不一致，以及按 id 排序的期望顺序未同步；候选 fixture/test 已修正。
- 最新 CI Run `46229928590` success；候选 branch HEAD `440500413aadee76d57657ebdd8f47ed6cf32b3e`。覆盖 SQLite lifecycle 8、Worker bulk SQL 6、CARD mapping/admin SQLite 28、CARD SQL plan 12、CARD adapter 19、CARD service/handler 25、Worker integration 118；合计 **216 项**通过，Worker syntax PASS。
- 仍未部署真实 D1 或 Worker；super-admin 跨管理员 CARD history 专用读取路由仍待后续设计/验收。

## 12. 超管归属转移合同与最新分支/CI 校准（2026-11-29）

- 候选实现把 mapping 唯一键调整为 `UNIQUE(admin_user_id, card_id, group_id)`，支持旧 owner 的 removed mapping/history 保留，并在新 owner scope 下创建新的关系行。
- API 协议进一步明确：超级管理员变更卡密归属前，必须在同一原子管理事务中软撤销旧 owner 下全部 active mappings、逐条追加 history/catalog/audit event，再修改 owner；不能把旧 mapping/history 的 admin scope 改写成新管理员。当前候选 trigger 只拒绝仍有 active mapping 的直接 owner transfer；完整超管转移 service/API 尚未实现。
- VIP history API 仅允许当前 effective admin 读取自己名下卡密；超级管理员跨管理员 history 读取需独立超管 scope 与审计，尚未实现。当前历史接口 limit 1–100，无 cursor 分页；历史保留/归档策略待设计，不得擅自删除。
- 候选协议最新文档 commit：`7de0cea5471aaecb4d702d43841645b3b877d7c7`；候选 adapter plan 最新文档 commit：`d468666dad630685fbb7e905671cf6a304f946f6`。
- 当前候选分支 HEAD：`7de0cea5471aaecb4d702d43841645b3b877d7c7`（其父级代码/测试 HEAD 为 `440500413aadee76d57657ebdd8f47ed6cf32b3e`）。最新 workflow Run `46229989278` success，**216 项**通过：SQLite lifecycle 8、Worker bulk SQL 6、CARD mapping/admin SQLite 28、CARD SQL plan 12、CARD adapter 19、CARD service/handler 25、Worker integration 118；Worker syntax PASS。该 run 对应文档 HEAD `d468666dad630685fbb7e905671cf6a304f946f6`，功能代码测试证据由 Run `46229928590` 对代码 HEAD `440500413aadee76d57657ebdd8f47ed6cf32b3e` 提供。
- 主设计新增超管 owner transfer history guard commit：`edf7eae795db4bd6a564bbaae7e542870a7ae711`。
- 本批仍未执行真实 D1 migration、Cloudflare Secrets/bindings 修改、Worker 部署、Staging/生产或 PR merge。APP DEV1 ZIP 与 APP V2 客户端 snapshot/last-known-good/ACK-after-commit 仍未闭环。

