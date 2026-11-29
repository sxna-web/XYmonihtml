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
