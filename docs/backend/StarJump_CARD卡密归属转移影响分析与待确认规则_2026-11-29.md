# StarJump APP 卡密归属转移｜影响分析与待确认规则

- 日期：2026-11-29
- 项目：星跃管理平台 V2.5 / APP CARD 多对多分组
- 当前状态：只读审计完成；未实现转移 API；等待用户确认已激活/已使用卡密的转移规则。
- 候选分支：`feature/starjump-worker-dynamic-groups-ab`
- 候选 Worker HEAD：`c10f6cb915494958800ca64159f6a8690c956738`

## 1. 已确认的源码事实

### 1.1 目前没有超级管理员卡密 owner-transfer 路由

Worker49 当前存在 VIP 自己管理卡密、卡密分组配置/历史读取、超级管理员跨管理员读取 CARD history 等路由；没有发现任何 `UPDATE app_cards SET admin_user_id=...` 的 owner-transfer 语句或专用转移 service/API。

`/api/super/app-cards/:cardId/groups/history` 是只读历史接口，不是卡密转移接口。

### 1.2 候选 trigger 只保护直接更新，不负责完整转移

Protocol66 候选 schema 中：
- `app_cards_owner_transfer_guard`：卡密存在 active CARD mapping 时，拒绝直接修改 `app_cards.admin_user_id`。
- `app_groups_owner_transfer_guard`：分组存在 active CARD mapping 时，拒绝直接修改分组 owner。
- mapping 软撤销后，trigger 不会替应用自动追加 mapping history、catalog generation/event、幂等记录或审计。
- 物理删除 CARD group/card 的历史保护 trigger 不允许抹除已有 mapping/history。

因此完整转移必须由服务端原子工作流完成；不能把 trigger 当作 transfer workflow。

### 1.3 CARD mapping 与 history 的 owner scope

- mapping key：`admin_user_id + card_id + group_id`。
- 一卡多组、一组多卡，不能在转移时把同一组下其他卡密的关系一起撤销。
- 旧 owner 的 active mapping 应逐条软撤销为 removed，并保留旧 `admin_user_id`。
- 每条实际撤销关系必须追加独立 append-only history，保留 actor、request_id、before/after 与时间。
- 旧 history 的 admin scope 不得改写为新 owner；新 owner 后续分配时创建新的 mapping/history。

### 1.4 已激活卡密的 entitlement 会受 owner 变更影响

Worker49 `appGroupsForDevice()` 的 entitlement 主查询使用：
`app_entitlements e JOIN app_cards c ON c.id=e.card_id AND c.admin_user_id=e.admin_user_id`。

CARD mapping 读取再次要求：
- mapping.admin_user_id = entitlement.admin_user_id；
- card.admin_user_id = mapping.admin_user_id；
- entitlement/card 当前状态、设备和有效期均通过；
- group 属于同一 admin，且 mode='card'、enabled=1。

因此，若卡密已经激活且存在 `app_entitlements.admin_user_id=旧管理员`，仅把 `app_cards.admin_user_id` 改为新管理员，会导致上述 JOIN 不再匹配。旧 entitlement 不会自动变成新 owner entitlement；原设备可能立即失去该卡密的 CARD 分组访问。新 owner 也不能仅凭 owner 更新继承原 entitlement。

### 1.5 FREE grant 是独立、持久的授权

- `app_free_grants` 以 `device_id + admin_user_id` 记录。
- FREE grant 不与 CARD mapping 表合并，也不因卡密到期自动撤销。
- 只转移卡密 owner 不会自动改变既有 FREE grant：旧管理员 grant 仍保留；新管理员 grant 不会自动创建。
- 不得未经确认把 FREE grant 从旧 owner 移到新 owner，或删除旧 grant。

## 2. 转移原子事务必须覆盖的候选步骤

以下是实施约束草案，不代表用户已确认全部业务政策：

1. 仅允许本人登录的有效超级管理员 session；拒绝 legacy ADMIN_TOKEN、acting-as/代操作会话。
2. 读取当前 card owner/status/expiry/activation、entitlements、旧 owner active mappings 与 history scope；读取失败 fail closed。
3. 锁定/条件断言 card 当前 owner、status、activation、mapping snapshot、目标管理员存在且状态允许；使用 request idempotency key 防止重复转移。
4. 对旧 owner 下该 card 的每条 active mapping 逐条软撤销；不碰同一 group 下其他 card mapping。
5. 为每条撤销关系追加旧 owner scope 的 append-only history；为受影响旧 owner groups 追加目录 refresh/upsert events，确保设备完整 snapshot diff 可发现权限变化。
6. 如业务规则允许转移已激活卡，必须明确处理现存 `app_entitlements.admin_user_id`、设备 token/授权连续性、卡密事件历史和新 owner 可见范围；不能只更新 card owner。
7. 对 `app_cards.admin_user_id` 执行 CAS 更新。
8. 同批追加转移审计、幂等结果；任一 statement 失败必须整体回滚。
9. 转移后旧 owner history 仍可按原始 admin/card scope 由超管审计读取；VIP 不得跨 owner 读取。
10. 新 owner 的 mapping 必须由新 owner 后续明确配置，不自动继承旧 owner 的 group。

## 3. 唯一待用户确认的关键业务规则

用户此前确认了 CARD 多对多分组、FREE 独立及历史保留方向，但尚未明确：
- 已激活/已使用卡密是否允许转移 owner；
- 如果允许，现有 entitlement 是否应一并转移到新 owner；
- 原设备已有 FREE grant 是否仍只保留在旧 owner，还是需要额外授予新 owner。

其中最重要的实施阻断是“已激活/已使用卡密是否允许转移”。在确认前不得实现或部署会影响这些记录的转移行为。

## 4. 推荐的安全默认方案（待用户确认，不自动生效）

推荐先只允许 `status='normal'`、未激活、未使用、未手动停用、未过期的卡密转移；已激活/已使用卡密暂时拒绝转移。这样不需要猜测 entitlement 与 FREE grant 的归属迁移规则。

若用户希望允许已激活卡密转移，则必须另行冻结 entitlement/device continuity/FREE grant 的迁移规则，并增加对应事务与端到端测试。

## 5. 本次核查边界

- 只读检查 Worker49、Protocol66 service/adapter/SQL plan、候选 CARD schema/trigger 与 A+B 协议。
- 未修改 Worker 业务代码、DDL、真实 D1、Secrets、Cloudflare、部署配置。
- 未执行真实 D1 查询/DDL/DML；没有验证真实 Worker runtime。
- 该文件是影响分析与待确认项，不是已批准实施规范。


## 6. 2026-11-29｜用户明确确认允许转移已激活/已使用卡密

用户已明确回复“允许”，确认超级管理员可以转移已经激活或使用过的卡密。此前“已激活/已使用一律禁止转移”的建议不再适用。

但该确认只解决“是否允许转移”这一项，不等于授权实现时擅自搬迁 entitlement、设备绑定、CARD mappings 或 FREE grants。以下仍须在实施前冻结：
- 现有 app_entitlements 是否随卡密转移到新 owner，并保留原 device_id、activated_at、expires_at/status；还是保持旧 owner 并导致设备访问终止。
- 旧 owner 的 CARD mappings 是否撤销后由新 owner重新分配（建议）；不能直接把旧 owner 的 group 归属/历史迁移到新 owner。
- 旧 owner 的 app_free_grants 是否继续保留旧 scope（建议），是否另行给新 owner创建 grant。
- 转移后旧 owner与新 owner分别可见哪些卡密/激活历史，审计记录如何展示。

当前状态：**TRANSFER ALLOWED / ENTITLEMENT & FREE-GRANT POLICY NOT YET FROZEN**。在下一项关键规则确认前，不得实现会改写 entitlement/device continuity/FREE grant 的 owner mutation。


## 7. 2026-11-29｜用户确认完整 CARD owner-transfer 方案（第657批）

用户明确回复“按你推荐”，正式确认以下实施语义，覆盖本文件第6节仍待确认的项目：
- 已激活/已使用卡密允许超级管理员转移。
- 对该卡密现有的全部 entitlement，同步更新 `admin_user_id` 为新 owner；保留 entitlement ID、device_id、starts_at、expires_at、purge_at、status，不重新激活、不重置有效期。由于 token HMAC 输入是 entitlement ID + device ID，保留这两个字段可保持既有 token 输入不变；仍需静态测试，不宣称已运行验证。
- 只软撤销旧 owner + 该 card 的 active CARD mappings；逐条追加旧 owner scope 的 append-only history，并写旧 owner catalog generation/events。不得撤销同组其他卡密的 mapping。新 owner 不自动继承旧 CARD groups，需自行重新分配。
- 既有 `app_free_grants(device_id, old_admin_id)` 原样保留，不转移、不删除、不自动创建新 owner grant。
- 原始卡密激活事件和历史审计保留发生时 owner，不回写为新 owner。
- 仅本人有效 super_admin session 可转移；拒绝 legacy ADMIN_TOKEN 和 acting-as；target 必须存在且 active。
- 幂等、最终 CAS/快照断言、mapping/history/catalog/card owner/entitlement owner/audit 必须在一个 D1 batch 内原子完成；任一步失败全部回滚；重复请求不得重复产生历史、generation 或审计。
- 不修改卡密原文、设备 ID、entitlement ID、授权期限、token、FREE grant 或密钥。

第657批源码静态核对进一步确认：Worker APP groups 读取通过 card owner 与 entitlement owner JOIN，因此必须同步更新 card 与 entitlement owner；CARD history insert trigger 要求 card/group 仍属于旧 owner，owner-transfer guard 要求更新 card owner 前先撤销全部目标卡 active mappings；FREE grant 独立于 CARD mapping。

**状态更正：**第6节中“entitlement/FREE grant 处理仍待确认”的旧描述仅保留为历史；以上第7节为当前正式业务规则。第657批独立记录：`docs/handoffs/sessions/2026-11-29-657-card-owner-transfer-policy-approved.md`，main commit `bdc54014aaad2331b9e7611fe92d019fd0eee974`。本次规则冻结不等于代码已实现、真实 D1 已迁移或 Worker 已部署。
