# 2026-11-29｜第657批 CARD owner-transfer 规则冻结与实施启动

- 项目：星跃管理平台 V2.5 / StarJump APP CARD 多对多分组
- 用户指令：按助手推荐方案执行
- 候选分支：`feature/starjump-worker-dynamic-groups-ab`
- 工作边界：仅候选分支代码/文档与 GitHub runner 自动化验证；不操作真实 D1、Cloudflare Secrets/bindings、Worker 部署、Staging/生产或 PR merge。

## 1. 本批恢复检查

已重新读取：
- `AGENTS.md`
- `docs/handoffs/StarJump_V2.5_最新AI接手卡_2026-11-29.md`
- `docs/handoffs/sessions/2026-11-29-656-card-owner-transfer-policy-block.md`
- `docs/backend/StarJump_CARD卡密归属转移影响分析与待确认规则_2026-11-29.md`
- `docs/星跃管理平台V2.5_开发进度与测试验收记录.md`
- A+B V2 实施记录、Worker49、Protocol66 CARD adapter/service/handler/SQL plan 与 BLOCKED owner-transfer spec。

第656批撤回状态属历史事实；不得把临时 Run 46236666899 的 258 项测试当作当前代码证据。候选分支此前撤回后的基线记录为 `8d968cdf4ca992ca27c0ebbacba5bd900a9e5c4f`，clean Run `46236974945` 为 235 项 GitHub runner SQLite/Node/mock-D1 测试。实际实施前仍需再核对分支当前 HEAD 与测试 workflow。

## 2. 用户本次正式确认的业务规则

用户回复“按你推荐”，确认采用以下完整方案：

1. **CARD entitlement 跟随卡密转移**：转移时同步更新该卡密关联的 `app_entitlements.admin_user_id`，保留原 `entitlement.id`、`device_id`、`starts_at`、`expires_at`、`purge_at`、`status` 和激活时间，不重新激活、不重置有效期、不重新签发 entitlement token。当前 Worker token HMAC 由 entitlement ID 与 device ID 组成；保留二者和服务端密钥可保持既有 token 的输入不变。此为代码静态推导，尚非真实运行验证。
2. **旧 CARD mappings 撤销并留痕**：只软撤销旧 owner + 该 card 的 active mappings；逐条追加 append-only `app_card_group_mapping_history`，旧 owner/admin scope 永远保留。对每个受影响旧 owner group 写入 admin-scoped catalog generation/event，使 APP 完整快照能观察该设备不再获该卡密授权。新 owner 不自动继承旧组，需在新 owner scope 下重新分配；同一组下其他卡密 mapping 不得受影响。
3. **FREE grant 不跟随转移**：既有 `app_free_grants(device_id, old_admin_id)` 原样保留；不迁移、不删除、不为新 owner 自动创建 grant。FREE 与 CARD 继续隔离。
4. 仅本人有效 super_admin session 可发起转移；拒绝 legacy ADMIN_TOKEN、acting-as/代操作。old owner 从数据库读取，不能由请求体指定；target admin 必须是存在且 active 的用户。
5. 转移需由单一 D1 batch/事务完成：幂等记录、最终 owner/card/entitlement/mapping 快照断言、mapping 软撤销、history、catalog events/generation、card owner CAS、entitlement owner 同步、审计及结果记录整体原子提交；任一步失败全部回滚。重复相同 idempotency key+payload 返回首次成功结果；同 key 不同 payload 冲突。
6. 旧 owner 的 card/group/history/audit 记录不改写归属；`app_card_events` 等原始激活事件保留其发生时 owner scope。新 owner 后续可在自身 scope 分配 CARD groups。
7. 不允许改动 FREE grant、设备 ID、entitlement ID、授权期限、卡密原始 code 或密钥；不得在日志/URL/审计 JSON 写入卡密原文或 token。

## 3. 本批源码审计发现

- Worker49 `appGroupsForDevice()` 用 `app_entitlements e JOIN app_cards c ON c.id=e.card_id AND c.admin_user_id=e.admin_user_id`，因此 card owner 与 entitlement owner 必须在同一事务内同步更新。
- 激活流程写入 `app_entitlements` 与 `app_free_grants`；FREE grant 的 owner scope 是独立的。
- 当前 token HMAC 的输入为 entitlement ID + device ID；保留这两个值不变时不会因 admin owner 字段变化而改变 HMAC 输入。
- CARD mapping history insert trigger 要求 card/group 仍属于 history.admin_user_id；owner-transfer guard 拒绝仍有 active mappings 的直接 owner update。因此顺序必须是：先在旧 owner scope 撤销 mapping，再在 card 仍属于旧 owner 时追加 history/catalog events，最后在同一 batch 中同步更新 card 与 entitlement owner。
- CARD mapping 是 admin/card/group 多对多；只能撤销目标 card 的 mapping，不能影响同组其他卡密。
- 当前仍没有完整 owner-transfer service/API；BLOCKED 草案必须升级为已批准实施规范后再写代码。

## 4. 实施计划与验收要求

候选实现将拆分为 SQL plan、D1 adapter、service/handler、Worker route、候选 migration/SQLite fixture 与独立回归测试。覆盖：
- 仅本人 super_admin；legacy、acting-as、VIP、普通用户均拒绝；
- target missing/inactive、same owner、card missing/owner changed、manual disabled/expired/invalid state；
- 未激活 normal 与已激活 used card；多 entitlement（若 schema允许）逐条保留 ID/device/time；
- 0/1/多条 active mappings；一组多卡共享 mapping 隔离；
- old-owner mapping/history/catalog event 与新 owner 无自动 mapping；
- FREE grant 逐字节/行级保持旧 owner，不为新 owner创建；
- token HMAC 输入稳定性静态回归；
- 同 key 同 payload 幂等、同 key 不同 payload 冲突；
- owner/mapping/entitlement 快照 CAS 与并发冲突；
- history/catalog/audit/owner/entitlement 任一步失败的整批回滚；
- batch outcome unknown 后只通过幂等记录恢复，不能猜测成功。

## 5. 当前状态与安全边界

- 本批完成了用户业务规则确认和源码只读审计；**尚未修改业务代码、DDL、候选 migration 或测试**。
- 真实 D1 schema/trigger 与 Cloudflare Worker runtime 尚未验证；候选 SQLite/mock-D1 测试不等于真实 D1。
- 未执行真实 D1 DDL/DML；未部署 Worker；未修改 Secrets/bindings；未合并 PR；未进行 Staging/生产或 APP 真机测试。
- 6.00.50 APP 动态分组闭环仍受 DEV1 ZIP 缺失阻塞；本批不请求用户再次上传，不回退旧 APP 版本。

## 6. 回滚与下一步

- 代码只在候选分支实施；可通过 revert 本批候选 commits 回滚，不对 main/生产做 mutation。
- 下一步：先将本规格从 BLOCKED 更新为 APPROVED，并按上述规则实施最小候选事务；在真实 D1 schema 与触发器未核实前，migration 仅为隔离候选，不执行。
- 交付时必须报告实际 commit、workflow Run、测试数量和失败修复；若尚未完成实现或 CI，明确标注未完成。


## 7. 第657批后续候选实现进展（未验收）

用户规则冻结后，已在候选分支 feature/starjump-worker-dynamic-groups-ab 开始实施，未写 main 业务代码：
- 新增 backend/worker/V2.5-DEV-B1-APP-PROTOCOL-66/card-owner-transfer-sql-plan.mjs：构造单批事务语句，包含 card/target/entitlement/mapping 快照断言、幂等插入、mapping软撤销、history、旧 owner catalog generation/events、card owner CAS、entitlement owner同步、审计和最终读回。
- 新增 card-owner-transfer-d1-adapter.mjs：只读预取状态、校验 target active、校验 entitlements/mappings owner、生成随机 history/catalog IDs、执行 D1 batch；异常后只通过幂等记录恢复，未确认结果 fail closed。
- 新增 card-owner-transfer.test.mjs：SQL顺序、CARD/entitlement字段不变、FREE grant不触碰、target/entitlement校验和幂等回放测试。
- 新增候选迁移 tools/database_migrations/migrations/APP-CARD-OWNER-TRANSFER-001.sql，创建 actor-scoped 幂等请求表；没有接入生产 migration runner。
- 扩展隔离 fixture fixtures/card-group-admin-candidate-schema.sql，加入 users/entitlements/free grants/owner-transfer request 表。
- 新增 tools/database_migrations/tests/test_app_card_owner_transfer_candidate.py：隔离 SQLite 事务、共享 group 下其他卡 mapping 隔离、旧 owner history、FREE grant保留和 audit failure rollback。
- Worker49 导入 adapter 并新增 POST /api/super/app-cards/:cardId/transfer-owner；要求本人 super_admin session、拒绝 legacy/acting-as、target_admin_id来自请求体，card旧owner只从DB读取。
- Worker integration 增加 route authorization regression；workflow 增加 owner-transfer Python/Node 测试步骤与路径触发。
- CARD_OWNER_TRANSFER_ATOMIC_SPEC.md 第9节和 CARD_GROUP_D1_ADAPTER_PLAN.md 已更新为 APPROVED candidate contract。

候选分支相关提交（按写入顺序）：
- SQL plan：35ca66a512db8840550803f4e776b7249031f015
- D1 adapter：53ead63867c77647d9c3e199db9d1777cad16ae8
- candidate migration：2c890205722eab06624ef0618668ec5c7fefd695
- fixture：423eba9d57f0087912ac4e5a1ea1c301a9332cba
- Worker route：0f2b74949860eb02910f79c3f7e80e514af79ae3
- Node tests：67021606d35dd08c269336b7c36fcf9195ebf6d6
- workflow：ddb2584755aa047e59768621db08ff7847ffb5ca
- Worker route auth test：d2ec151d04337ce64bd11bad2943e47a60485071
- card state CAS hardening：833d3c591ccfb5c16e6f1a0f32eb50f8319de539、27f10cccc31a6ff427602fdd5014b665c47f5cd7
- adapter bounds/recovery：3a3d0afb013b9c48a007006de4c8b4cd754a7929
- latest test/doc updates: 4a0ddc01d9e2eaba9ab0cc8f8daa4bdc064c6d99、a4e3d8a68e1c0aaf8efaca3e642673ea150bac43。
- 最新已知候选变更提交：a4e3d8a68e1c0aaf8efaca3e642673ea150bac43；下一步仍需重新读取 branch ref 确认真实 HEAD。

**测试状态：**新建的 Python/Node/Worker integration 测试尚未取得 GitHub Actions 可核验 run/job/log；GitHub combined status 当前返回空 statuses，PR-triggered workflow lookup也没有结果。不得标记 PASS。当前只能标记“测试已编写，CI待核验”。没有执行本地 Python/Node测试。

**未完成与风险：**
- 需要先取得 workflow run 的真实结果并修复任何失败；之后再独立复核 SQL bind 顺序、D1 batch changes() 语义、catalog trigger顺序和 request recovery。
- 真实 D1 schema/trigger 与 Cloudflare Worker runtime未验证；候选 migration 未执行。
- 没有 APP 管理后台 UI/交互接入；没有 APP Room/真机验证；DEV1 ZIP仍缺。
- 未执行真实 D1 DDL/DML、Secrets/bindings、Worker部署、Staging/生产、PR merge或APK构建。


### 7.1 后续复核补充（2026-11-29）

- 检查 Worker requestId 生成逻辑：ctx.requestId 由 requestId(req) 生成，非法用户传入值会回退到服务端 newId，符合本接口 ID 校验。
- 检查 appGroupsForDevice 后续逻辑：设备 FREE grant 会独立读取并 merge，即使设备同时存在其他管理员 active CARD entitlement；因此保留 old-owner FREE grant 在现有 Worker 路径下仍可见，前提是旧管理员 free_group_enabled 与 FREE group enabled。
- 新接口使用 Idempotency-Key header；发现 CORS allow-headers 原先未包含该 header，已在候选 Worker49 加入 Idempotency-Key，并新增 OPTIONS preflight regression。
- 从候选 fixture 移除 owner-transfer request table 定义，改由独立 APP-CARD-OWNER-TRANSFER-001.sql migration 创建，确保 Python SQLite 测试实际执行该 migration，而不是 fixture 预先建表。
- 最新候选分支文件读回已看到 CORS 更新与 fixture/migration分离；最新已知提交：49671f9437c294e6212d2bc71b382a146a6fdcab。
- 最新 combined status 仍为空，未取得 workflow run/job/log；测试仍为“已编写、CI待核验”。


### 7.2 回滚备份分支

- 已创建只读保留用途的备份分支：backup/starjump-worker-dynamic-groups-ab-before-owner-transfer-2026-11-29。
- 备份分支固定指向第656批撤回后、owner-transfer实施前的候选基线 commit：8d968cdf4ca992ca27c0ebbacba5bd900a9e5c4f。
- 当前候选实现仍保留在 feature/starjump-worker-dynamic-groups-ab；需要回滚时可对候选实现提交逐项 revert，或以该备份分支对照恢复。未对 main 或生产执行回滚/覆盖。


### 7.3 回归测试补充与最新候选指针

- Python SQLite tests 新增 owner-transfer migration 幂等与 actor-scoped idempotency key 唯一性覆盖。
- Node adapter tests 新增 manual-disabled、expired、inactive card 拒绝，以及 batch失败且无已提交幂等记录时返回 503 fail-closed。
- 最新候选分支代码/测试提交：826a5dd38fc8403799529ca242cd892885e57c29（Python migration/idempotency test）；c20c1f4203ff779297770c887fcce3583e577011（Node fail-closed tests）。
- 当前最新已知候选分支 HEAD：c20c1f4203ff779297770c887fcce3583e577011。下一轮需重新 fetch 分支文件确认。
- 最新 combined status 仍为空；没有可核验 workflow run/job/log。上述测试仍未执行，不能标记通过。
