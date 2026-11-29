# StarJump APP 6.00.50｜动态分组 A+B 统一 API 与生命周期协议 V2

- 批次：SJ-APP-650-DYNAMIC-GROUPS-AB-PROTOCOL-V2
- 日期：2026-11-29
- 状态：**协议候选冻结稿；待 Worker handler 与 APP DEV1 源码逐项接线验证**
- 唯一 APP 基线：6.00.50 DEV；APP DEV1 报告对应源码包尚未进入 GitHub。
- Worker 基线：`feature/starjump-worker-dynamic-groups-ab` 上 Batch49 Worker49；本文件不代表已实现。
- 配套候选 DDL：`tools/database_migrations/migrations/APP-GROUP-SYNC-002.sql`（仅隔离 SQLite 测试，禁止直接执行真实 D1）。

## 1. 必须遵守的边界

1. 不再使用五个固定槽位、静态订阅 URL、固定槽 helper、显示名称匹配更新/删除。
2. 历史本地分组、节点、规则保留原状；不覆盖、不删除、不自动转成动态远端组。
3. 新动态组和节点必须建立独立远端映射；只有映射表明确归属 StarJump Remote 的资源才允许同步更新/清理。
4. APP A 与 Worker B 共用 admin-scoped generation、稳定 group/node ID、tombstone event ID 和 ACK 语义。
5. 所有时间戳为 Worker 服务器 Unix 秒；APP 本地时区不参与 deadline 计算。
6. 服务端无法在设备完全离线且未收到 tombstone 时远程删除其本地数据；恢复联网后必须补拉并立即处理已过期 tombstone。不得宣称离线设备已在 24 小时内完成清理。


## 2.1 CARD catalogs 的卡密驱动授权语义（用户本轮补充）

- CARD 分组可见范围必须由服务端验证的 entitlement/card identity 推导，关联主键使用内部 `admin_user_id + card_id + server_group_id`（必要时保留 entitlement_id 作为授权实例），不得以 APP user ID 作为唯一分组依据。
- VIP 管理员只能配置/查询自己名下卡密关联的分组；超级管理员可跨管理员管理。服务端从卡密发行/归属记录确认 admin scope，不信任请求体传入的 admin/card 字段。
- 同一用户持有不同管理员发行的卡密时，必须得到相互隔离的 catalogs；同一管理员不同卡密的来源关系也必须保留，不按组名、节点名或用户 ID 合并。
- FREE catalog 与 CARD catalog 独立：每个 VIP 管理员最多一个 FREE 分组（可关闭），由 FREE grant/管理员身份可见性规则控制；CARD catalog 由对应有效卡密 entitlement 控制。卡密到期/停用不撤销 FREE grant。
- CARD mapping 查询异常、缺表或 snapshot 不完整时，响应必须明确标记不完整/错误并 fail closed；APP 保留 last-known-good，不得将缺失 CARD 目录解释为删除。
- 卡密激活后的发行管理员归属沿用既有规则；VIP 会员到期不改变卡密归属，超级管理员可按权限调整归属。卡密原文不得放入 URL、分享链接或日志，关联使用内部 card_id/entitlement_id；公开分享使用独立随机令牌。
- 卡密分组关联变化、卡密换绑/撤销、分组改型与节点变化必须进入对应管理员 generation/event，并可追溯操作者、时间及前后关联。

**基数规则（用户本轮确认，正式冻结）：CARD 卡密与节点分组在同一 VIP 管理员 scope 内采用多对多关联。** 一张卡密可以关联多个 CARD 分组；一个 CARD 分组可以关联同一管理员名下多张卡密。数据模型使用显式 card-group mapping 关联表，不设单卡单组或单组单卡约束，只防止完全相同的 `(admin_user_id, card_id, server_group_id)` 重复关联。

协议语义：
- 新卡密后台默认先分配一个组仅为 UI 默认行为，不构成数据模型上限。
- 每次写入必须从服务端卡密发行/归属记录和分组归属记录验证二者属于同一管理员；不能信任请求体 admin/card/group 字段完成授权。
- APP 的 CARD catalog 按 `admin_user_id + server_group_id` 聚合；同一管理员同一分组被多张有效卡密授权时只返回一份 group，但必须保留完整 `card_ids` / `entitlement_ids` provenance。
- 删除某一 card-group mapping 或某张卡密失效时，只有在该设备不再通过任何其他有效 card/entitlement 获得该组时，才使该组对该设备不可见。不可因移除一条关联误撤销其他有效卡密的授权。
- 卡密状态、归属、mapping、entitlement 变化必须重算设备可见 scope，并按设备 snapshot diff 处理撤权；共享分组仍有有效授权时保持可见。
- FREE grant 不进入 CARD mapping 表，不与 CARD provenance 合并。
- 关联变更历史须保留操作者、时间、前后关系和事件；卡密原文不得作为关联键、URL 参数或日志字段。

## 2. 身份和 generation

- Catalog scope：`admin_user_id`。
- Group identity：`admin_user_id + server_group_id`。
- Node identity：`admin_user_id + server_group_id + server_node_id`。
- Generation：每个管理员目录单调递增；每条目录事件占用一个 generation（同一管理员不得重复或跳号）。
- Device progress：`device_id + admin_user_id` 独立保存 `applied_generation`，不同设备 ACK 不互相覆盖。
- 每个可见目录变化（创建/修改/启停/删除分组，节点增删/改型，FREE/CARD/分享关系变化）必须在同一原子写入中新增事件并推进 generation。事件日志只追加，不原地修改或删除；恢复后再次删除必须新增新的 tombstone event。

## 3. 候选数据库表 V2

`APP-GROUP-SYNC-002.sql` 包含：
- `app_admin_catalog_state`：管理员全局 current_generation。
- `app_admin_catalog_events`：append-only upsert/tombstone 事件；唯一键 admin + generation；tombstone delete_after 必须恰为 created_at + 86400。
- `app_device_admin_sync_state`：设备/管理员独立 applied_generation 与快照 hash。
- `app_device_catalog_event_acks`：设备对具体 event_id 的 ACK，复合外键绑定管理员和 generation。

DDL 内部触发器负责 generation 连续递增、阻止事件/ACK 更新删除、阻止 ACK 早于 deadline 或未应用对应 generation、阻止设备 applied_generation 超过目录当前版本。Worker handler 仍必须执行授权检查、业务事件写入和幂等处理；数据库约束不是授权替代品。

## 4. GET groups API 响应 V2

沿用现有 `GET /api/app/groups` 路由和重复 `token=` 查询参数；`device_id` 必须与经验证的 entitlement 绑定。不能只用设备 ID 代替卡密 token。

建议响应：
```json
{
  "ok": true,
  "data": {
    "schema_version": 2,
    "server_time": 1795910400,
    "catalogs": [
      {
        "admin_user_id": "admin-id",
        "generation": 12,
        "groups": [
          {
            "id": "server-group-id",
            "admin_user_id": "admin-id",
            "name": "分组名称",
            "mode": "free",
            "locked": true,
            "free": true,
            "card_ids": [],
            "nodes": [
              {
                "id": "server-node-id",
                "name": "节点",
                "protocol": "vless",
                "server": "example.invalid",
                "port": 443,
                "uri": "..."
              }
            ]
          }
        ]
      }
    ],
    "tombstones": [
      {
        "event_id": "immutable-event-id",
        "admin_user_id": "admin-id",
        "generation": 13,
        "resource_type": "node",
        "group_id": "server-group-id",
        "node_id": "server-node-id",
        "created_at": 1795910400,
        "delete_after": 1795996800
      }
    ]
  }
}
```

说明：
- catalogs 必须按管理员分别携带 generation，不能把多管理员合成一个无归属 generation。
- 每个管理员 groups 必须按 Worker 已验证的 token / free grant 可见范围过滤；客户端提交的 admin/card 字段不能扩权。
- 保留 Worker49 已有 entitlement、FREE grant、CARD provenance 和 `card_groups_ready` 语义；Protocol66 映射缺失时不得伪造 CARD 数据就绪。
- tombstones 只返回该 device 尚未 ACK 的 tombstone；已有 device/admin sync state 时，历史未 ACK 事件持续重发。全新 device 没有该 scope 的本地映射状态，不必重放其不存在的旧本地数据；完整当前 snapshot 作为初始状态。
- 响应必须进行 generation 一致性保护：读取目录 generation 前后比对；若期间发生变化，重试有限次数，仍不一致则返回 503，不返回混合快照。
- 对每个管理员的事件日志必须按 generation 顺序处理。目录 snapshot 与 tombstone 必须在同一 schema_version 契约下返回。

## 5. ACK API V2

建议新增 `POST /api/app/groups/ack`，仍携带 `device_id` 和重复 `token=` 查询参数。请求体：
```json
{
  "schema_version": 2,
  "applied_generations": [
    {
      "admin_user_id": "authorized-admin-id",
      "generation": 12,
      "snapshot_hash": "sha256-of-applied-admin-catalog"
    }
  ],
  "acks": [
    {
      "event_id": "immutable-event-id",
      "generation": 13,
      "result_hash": "sha256-of-local-cleanup-result"
    }
  ]
}
```

强制校验：
1. Worker 从重复 token 验证结果及已存在的 FREE grant 中推导允许的 admin scopes；请求体不接受 admin_user_id 作为授权依据。
2. device_id 必须通过 entitlement token 绑定校验；纯 FREE grant scope 只能确认该设备已有该管理员的 grant。
3. event_id 必须存在且属于允许的管理员 scope，generation 必须精确匹配，事件必须是 tombstone。
4. 当前 Worker server time 必须大于等于 delete_after；未到期 ACK 返回 409/明确错误码。
5. `app_device_admin_sync_state.applied_generation` 必须大于等于该 tombstone generation；未完成 snapshot/tombstone 持久化的设备不能 ACK。
6. APP 仅在本地事务完成精确清理（或确认对应映射不存在）后才调用 ACK；Worker 无法直接观察 APP 本地数据库，ACK 是经设备认证的客户端完成声明。
7. 插入 `app_device_catalog_event_acks` 使用 `(device_id,event_id)` 幂等键；重复相同 ACK 返回成功，不得重复副作用；scope/generation 不匹配必须拒绝。
8. ACK 只能确认当前 token/grant 授权范围，不得跨管理员确认。

## 6. APP 原子同步与清理状态机

- 收到完整 schema_version=2 响应后，先校验 catalogs、admin scopes、group/node ID 唯一性、generation 单调性、tombstone 字段和时间边界。
- 在单个 Room transaction 内 upsert 新远端映射与节点、持久化所有 tombstone、更新各 admin 的 applied_generation 和 snapshot hash。任一校验/写入失败则整个事务回滚，last-known-good 不变。
- 不触碰没有 StarJump Remote 映射的本地历史分组/节点/规则，不按名称、数组序号或相似 URI 认领。
- 未到 delete_after 的 tombstone 持久化等待；WorkManager/启动恢复任务以服务器时间差计算剩余等待，到期后再次以数据库服务器时间/同步回传 server_time 校正。
- 到期清理在单个 Room transaction 内仅删除映射表明确拥有的 node/group；用户手动节点、其他订阅源、普通本地组不受影响。
- 清理事务成功后才调用 ACK；网络失败保留待 ACK 状态并安全重试。重复清理必须幂等。
- 设备启动/恢复联网时先补拉所有未 ACK tombstone；若 delete_after 已过期，立即清理，不再等待 24 小时。

## 7. 现有 Worker49 的兼容性事实

已读取候选 Worker49 的 `appGroupsForDevice()`：
- 当前 GET groups 已支持重复 token、逐 entitlement 验证、多管理员聚合、免费 grant 合并及 card provenance。
- 当前响应只有旧式 `groups` 聚合结构，没有 schema_version、admin-scoped catalogs、generation、tombstones。
- 当前 Worker route 只有 GET `/api/app/groups`，没有 ACK route/handler。
- FREE grant 可在无有效卡密 entitlement 时独立返回；因此 B 端不能把 ACK 授权简单写成“必须有 active card token”，必须按已有 grant scope 处理。
- Worker49 仍需核查所有影响 APP 可见目录的写路径：超级管理员组 create/update/delete、VIP 用户组 create/update/delete、CARD mapping 变更、节点/成员关系变更、授权撤销和分享启停。未覆盖的写路径不得宣称 generation 完整。

## 8. 24 小时保证的准确表述

- 服务端在事件创建时设置 `delete_after = created_at + 86400`。
- 已收到 tombstone 的设备应在本地 deadline 到期时清理并 ACK。
- 在 deadline 前持续离线且未收到 tombstone 的设备，无法被远程强制删除；重新联网后必须收到未 ACK 事件并立即补清理。
- 服务端必须持久保留未 ACK tombstone；本候选事件表 append-only，尚未制定归档/清除政策。未经另行设计不得删除事件历史。

## 9. 当前未完成

- Worker49 generation 事件写入 helper 及所有目录变更写路径覆盖。
- GET groups schema_version=2 snapshot decorator。
- POST groups ACK handler 与认证、幂等、deadline 校验。
- Worker mock-D1 handler integration tests。
- APP DEV1 ZIP 上传/源码差异复核、Kotlin snapshot parser、Room 原子同步、WorkManager cleanup、ACK-after-commit。
- Room instrumentation、真实 D1/Staging、真机测试。

## 10. 安全边界

本文件和配套 DDL 仅为候选协议与隔离测试设计。未执行真实 D1 DDL/DML、未修改 Cloudflare Secrets、未部署、未合并 PR。任何真实数据库迁移或环境发布必须另获用户明确批准。

## 11. 2026-11-29 后续候选代码接线状态（部分完成）

- Batch49 Worker49 新增 `appCatalogEventStatements()`，统一生成管理员级 generation event statements；事件写入与业务 mutation 放在同一 D1 batch。
- 已接入 Worker49 的 APP group create/update/delete、source add/remove、member add/remove（超级管理员路由）以及 VIP 管理员 group create/update/delete、source add/remove、member add 路径。
- group delete 生成 append-only group tombstone，`created_at` 与 `delete_after` 使用同一 SQLite CTE 时钟值，确保严格 +86400 秒。
- Protocol66 CARD mapping 候选 D1 adapter/SQL plan：映射集合发生变化时，对旧/新 group ID 并集追加 admin-scoped group upsert events；相同映射快照不产生事件；事件写入与 mapping replace、审计处于同一 D1 batch。该 Protocol66 adapter 仍是隔离候选模块，尚未被 Batch49 Worker 路由导入。
- 当前未覆盖：subscription source enable/edit/approval/ownership 变化、node_records 批量同步/更新/删除、node lifecycle 自动删除、entitlement/grant revoke 等 APP 可见性写路径。不得声称 generation event 已完整覆盖全部 APP 目录变更。
- GET groups 尚未输出 schema_version=2 catalogs/generation/tombstones；ACK route 仍不存在。
- Worker group routes 的 event SQL 依赖 V2 DDL 表；真实 D1 尚未执行迁移，部署前必须同批审核/部署 V2 schema，否则写批次会 fail-closed。
- 最新 GitHub Actions V2 run：`46218098813`，HEAD `e2ea20758fb57f2b40e291714318a48205beba0e`，结论 success。实际通过：SQLite schema 8/8、Protocol66 SQL plan 11/11、Protocol66 adapter 17/17、Batch49 Worker handler integration 92/92，Worker.js node --check PASS。合计 128 项断言/测试通过。该证据仍是 GitHub runner SQLite/mock-D1/Node integration，不是真实 Cloudflare D1、Staging 或生产验证。

## 12. 2026-11-29｜Worker V2 snapshot / ACK 与来源事件候选接线更新

### 已实现的候选代码

- `GET /api/app/groups?schema_version=2`：保留旧 GET 默认响应；显式 V2 请求返回 `schema_version=2`、Worker server_time、每管理员独立 `catalogs[]`（generation + groups）和该设备已有 sync state 下尚未 ACK 的 tombstones。
- V2 GET 从有效 entitlement token 与设备已有 FREE grants 推导管理员范围；每管理员 generation 在读取目录前后及 tombstone 读取后复核，变化时有限重试，仍不稳定返回 503。
- 首次 V2 GET 对授权范围内尚无 catalog state 的管理员初始化 generation=0 状态行。旧目录可作为 generation=0 初始快照；后续变更从 generation=1 开始。
- `POST /api/app/groups/ack`：重复 token 验证与设备 FREE grant scope 合并；请求体新增 `applied_generations[]`（admin_user_id、generation、snapshot_hash）与 `acks[]`（event_id、generation、result_hash）。admin scope 由服务端验证结果推导，不能靠请求体扩权。
- ACK handler 校验 generation 不超过服务端目录、不允许设备进度回退、event 必须是匹配 generation 的 tombstone、服务端时间必须到 delete_after；同步进度更新和 ACK insert 在同一个 D1 batch，ACK 使用 INSERT OR IGNORE 幂等。
- FREE-only grant 可读取 V2 免费目录并确认其管理员范围的 tombstone；不能跨管理员 ACK。
- subscription source enable/edit/approval/ownership/archive 变化追加关联 APP groups 的 group upsert refresh events；关联组集合通过 JSON snapshot CAS guard 防止并发变更漏事件。
- commitTask 节点同步有真实 added/updated/missing 变化时，在节点 upsert/disableMissing 同一 D1 batch 追加相关 group refresh events。
- node lifecycle 超过 30 天 stale 节点物理清理时，在同一 D1 batch 写入逐 group/node tombstone，再删除 node_records/node_lifecycle。

### 仍未闭环的边界

- commitTask 目前使用 group refresh event 通知客户端刷新完整组快照；尚未对每个同步新增/更新节点生成独立 node upsert event，也尚未对 disableMissing 的每个节点生成独立 node tombstone。不得将 source sync 的 node-level event coverage 标记为完整。
- entitlement 过期/清理、卡密手动停用/撤销、FREE grant 变更尚未统一追加事件。
- source create 若尚未关联任何 APP group，不产生目录事件；后续 source attach 会生成 group event。
- 手动节点、node override 和其他不属于 APP group source 的节点不进入本协议清理范围。
- Protocol66 CARD mapping adapter 仍为候选隔离模块，尚未导入 Batch49 Worker 路由；其映射事件仅在 adapter candidate 同批处理。
- APP 6.00.50 DEV1 客户端尚未实现对应 V2 parser、Room atomic snapshot、last-known-good、WorkManager deadline cleanup 与 ACK-after-commit；APP DEV1 ZIP 本体待取得。
- 所有新 Worker event/API 依赖 APP-GROUP-SYNC-002 V2 DDL。真实 D1 尚未执行迁移；缺表时相关操作 fail-closed。未部署、未改 Cloudflare、未合并 PR。

### GitHub Actions 证据

- Run `46219291763`，HEAD `67cc7699461813748927e4c46acb95312f0f5008`，结论 success。
- SQLite V2 schema 8/8；Protocol66 CARD SQL plan 11/11；CARD adapter 17/17；Batch49 Worker handler integration 104/104；Worker.js `node --check` PASS。
- 合计 140 项测试/断言通过。属于 GitHub runner SQLite/mock-D1/Node handler integration，不是真实 Cloudflare D1、Staging 或生产测试。
- 该 run 使用临时 CI 诊断输出定位并修复两个实现问题：V2 GET/ACK 的 server clock 查询必须 bind；ACK handler 原先被嵌套在 groups 函数内。随后均已修复。临时调试日志与 DIAGNOSTICS 测试标记已移除，需以清理后 HEAD 的下一轮 CI 复核为最终证据。


### 12.1 最终清理后 CI 复核（覆盖本节前述临时调试版本）

- 临时调试日志和测试环境 `DIAGNOSTICS=1` 已移除。
- 清理后最新 Actions Run：`46219341575`，HEAD `ecf812851357f8fd1da22fee6c158caffb225158`，结论 success。
- SQLite schema：8/8；CARD SQL plan：11/11；CARD adapter：17/17；Worker handler integration：104/104；Worker.js syntax PASS。合计 140 项通过。
- 该 clean run 才是本轮最终候选代码测试证据；仍属于 GitHub runner SQLite/mock-D1/Node tests，非真实 D1、Staging 或生产验证。


## Worker 候选实现补充：逐节点事件与恢复语义（2026-11-29）

1. 订阅源同步提交按每个受影响的管理员目录写入 node-level upsert events；当同步策略明确启用“缺失节点停用”时，为缺失节点写入 node-level tombstone，业务节点 upsert/disableMissing 与事件写入处于同一 D1 batch。
2. Worker 使用单条有序 INSERT-SELECT + json_each(?) 为每个管理员批量写入节点事件；generation 从该管理员当前值开始严格连续递增。SQLite-only 测试直接执行 Worker 源码中的同一 SQL，验证多事件顺序、管理员隔离与 24 小时 deadline。
3. 来源被停用、拒绝审核、归档或解除归属时，为每个关联 group/node 写 tombstone；来源恢复可见时，仅对当前 node_records.enabled=1 的节点写 upsert。已停用节点不得因来源恢复事件被错误恢复。
4. 卡密激活、已激活卡密手动停用、授权换绑和 entitlement 到期会为对应管理员的分组目录追加 refresh upsert events；FREE grant 仍是永久授权 scope，不因卡密到期自动撤销。
5. GET V2 只返回尚未 ACK 且没有被更高 generation 的同资源 upsert 取代的 tombstone。节点恢复后，旧 tombstone 不再被重放；同一资源后续再次删除会生成新的历史 tombstone。
6. 这些是 Worker 候选代码与 SQLite/mock-D1 自动化验证，不等于真实 D1、Staging、APP 设备或生产验收。V2 DDL 仍未执行，Worker 仍未部署。

7. APP group source attach/detach 是 group-scoped node visibility change：attach 为该 group 写 enabled + approved nodes 的 upsert；detach 只为该 group 写关联 nodes 的 tombstone，不影响同一 source 在其他 groups 的节点。事件与 app_group_sources mutation 同一 D1 batch；重复 attach/detach 不推进 generation。

8. 对按设备授权变化的可见性（assigned member、card mapping、entitlement 失效等），不能写全局 node tombstone，否则会误删其他设备仍可见的节点。Worker 写 admin group refresh upsert，GET V2 返回该设备的完整有效 catalogs/groups；APP 必须按 admin scope 对比 last-known-good 的远端映射快照，将本设备快照中消失的远端映射标为本地待清理 tombstone，并以响应 server_time + 86400 秒作为 cleanup deadline。只有 snapshot 完整且无 card_groups_error 时才能执行差异；若卡密分组查询错误，保留 last-known-good，不得把缺失组当删除。手动节点、其他订阅来源和历史本地组不参与该差异。

9. Entitlement 可见性以授权本身和卡密状态共同判定：entitlement 到期、卡密状态不再为 used、manual_disabled 非 0、或卡密 expires_at 到期，均视为 APP entitlement 不再有效。Worker 定时维护使用同一 predicate 标记 expired，并与管理员目录 refresh event 同一 D1 batch；FREE grant 不随卡密失效自动撤销。

## 13. 2026-11-29｜Worker 逐节点事件、来源恢复与授权可见性补充

本节记录候选实现，不改变第 1–10 节的授权、历史数据保护和 24 小时语义。

### 13.1 逐节点目录事件

- commitTask 已改为受控 bulk SQL：按管理员把本次真实新增/更新节点与 disableMissing 缺失节点编码为有序 JSON，使用单条 CTE + json_each(?) 批量插入 node events。
- 每条事件在同一管理员 generation 序列中严格递增；节点 upsert/disableMissing、目录事件、sync task/log/audit 处于同一 D1 batch。
- disableMissing=false 不产生缺失节点 tombstone；disableMissing=true 才对确实缺失的远端映射节点产生 tombstone。
- 同资源仍处于最新状态的 tombstone 不会因重复同步被重复追加；资源后续 upsert 恢复后，GET V2 会抑制更高 generation upsert 已取代的旧 tombstone。
- 单管理员单批超过 10,000 条 node events 当前 fail-closed；未实现跨批拆分，以免破坏 generation 连续性和业务同批原子性。

### 13.2 来源可见性与恢复

- source disable、approval reject、archive、ownership unassign 等可见性变化，为关联 group 写 refresh event，并为该 source 下对应节点写 node tombstones。
- source re-enable / approval restore 时，只对当前 enabled=1 且来源可见的节点写 node upsert；不会复活已停用节点。
- group source attach/detach 按目标 group 精确写 node upsert/tombstone；同一 source 在其他 group 的节点不受 detach 影响。
- source group 关联集合通过 snapshot CAS guard 防止并发 attach/detach 漏记事件。

### 13.3 卡密与 entitlement 变化

- 新卡密激活、已激活卡密手动停用、entitlement rebind、entitlement expiry 会为管理员目录追加 refresh event；事件与相应业务写入同一 D1 batch。
- entitlement expiry predicate 同时检查 entitlement 自身 expiry，以及关联卡密是否已停用、manual_disabled 或卡密 expiry；过期候选列表、CAS guard、status update 和目录 refresh 在一个 batch 内完成。
- 这些属于管理员目录 refresh，不等同于对所有设备广播全局 node tombstone。卡密/成员/授权造成的设备级可见性变化仍必须由 APP 在 snapshot_complete=true 的完整 V2 snapshot 下按 device_id + admin_user_id 比较远端映射；对当前设备不再可见的 StarJump Remote 映射本地创建 server_time + 86400 cleanup deadline。snapshot 不完整时必须保留 last-known-good。
- FREE grant 当前无撤销路由，既有 FREE grant 继续按正式规则永久保留；不能为方便实现增加撤销或到期语义。

### 13.4 定时任务可靠性

- scheduled handler 将 VIP card maintenance、node lifecycle、entitlement maintenance 分别包装为独立的 Promise 任务；某一任务同步抛错或异步失败不再跳过后续维护任务。
- entitlement expiry candidate 查询与批量 UPDATE 使用显式空参数 bind()，保证 D1 statement 在 batch 中有稳定 SQL/bind 形态，也便于 mock-D1 验证。

### 13.5 最新候选验证证据

- 候选分支：feature/starjump-worker-dynamic-groups-ab。
- 验证 HEAD：04bac2717f488fafe56823ff3b5bffdf5dc49365。
- Worker.js blob：ca789998e925a52baa94c73139c510a52136016b。
- Worker integration tests blob：fd0e11af39c8723ed6827eddd3a03ceaa80d0748。
- Worker bulk SQL SQLite tests blob：3c5bc784f433c7e4173548efa579edc56bf4c976。
- V2 DDL blob：6fd62f714d28aa867a55d98aa3f44a57b13db23e；workflow blob：21e9637625456ddcf6167ef489cc30a987a29fa6。
- GitHub Actions Run 46223417470 success：V2 schema SQLite 8/8、Worker bulk event SQL SQLite 5/5、Protocol66 CARD SQL plan 11/11、CARD D1 adapter 17/17、Worker handler integration 108/108、Worker syntax PASS；合计 148 项自动化测试/断言通过。
- 上述仅是 GitHub runner SQLite in-memory / mock-D1 / Node handler integration；不是 Cloudflare 真实 D1、Staging、APP 真机或生产验证。

### 13.6 仍未完成

- APP DEV1 ZIP 本体仍待用户提供/上传；不能凭旧报告重建或回退到 6.00.47/6.00.48。
- APP V2 parser、Room 原子 snapshot、last-known-good、设备级 snapshot diff、独立远端映射保护、WorkManager 24h cleanup、cleanup ACK-after-commit 尚未实现/验证。
- Room instrumentation、Kotlin/Gradle build、真机安装升级均未完成。
- 真实 D1 DDL/DML 未执行；Worker 未部署；Cloudflare 未修改；Staging/生产未验证；PR #2 未合并。
- 仍需独立审计影响 APP 可见性的边缘 mutation paths，尤其管理员权限/免费组配置、未来 grant revoke，以及 node/source status mutation。不能因为本批 CI 全绿就宣称 mutation coverage 已完全闭环。
- 所有生产边界不变：真实 D1 migration、Worker/Staging/生产部署、Cloudflare Secrets 修改和 PR merge 均需用户另行明确授权。

### 13.7 FREE group permission 开关边界复核

- 已复核 Worker49 的 `admin_app_perms.free_group_enabled` 引用：该开关控制 legacy `/api/app/free-group` 获取与 `/api/app/resolve` 状态返回；动态 `/api/app/groups` 仍按设备现存 `app_free_grants` 返回 FREE group。
- 当前无 `app_free_grants` revoke/delete route；关闭开关不会删除既有 grant，不会撤销永久 FREE 授权，因此不应生成对既有设备的全局删除 tombstone。
- 若未来要求开关关闭时撤销既有 grant，需先确认产品规则，再设计设备级撤销/快照差异；不得直接用全局 node tombstone。

- 后续优化：commitTask 的 staged-node 选择 SQL 现在仅对新节点、重新启用节点或实际可见字段变化的节点写 upsert event；不会因为单个节点变更而给该 source 的全部未变化节点重复推进 generation。
- 新增 SQLite 实际执行 Worker staged-node selection SQL 的测试，验证 unchanged node 不产生 event，而 changed/new node 被准确选中。
## 14. 2026-11-29｜FREE 分组唯一性约束补充

- 正式业务规则：每个 VIP 管理员全局只能拥有/配置一个 FREE APP 分组；该唯一分组可授权给该管理员名下多个 APP 用户。每个 APP 用户对同一管理员的 FREE grant 只领取一次；卡密激活后写入的 FREE grant 永久保留，不随卡密到期或禁用撤销。
- Worker49 新增 appFreeGroupAlreadyExists() 预检查，以及 appFreeGroupUniquenessGuard() 原子断言；已接入超级管理员与 VIP 管理员的 FREE group create，以及非 FREE group 转为 FREE 的更新路径。断言与 group mutation 同一 D1 batch，防止并发请求创建第二个 FREE group。
- 对已有 FREE group 的改名/普通属性更新不额外占用第二个槽位；从 FREE 改为其他 mode 不需要唯一性检查。
- 本次不删除、不合并、不覆盖任何历史 FREE group。若真实 D1 已有重复 FREE groups，必须先做只读数据审计，再由用户确认数据处置；当前 guard 只阻止新增重复，不擅自清理历史记录。
- 已复核 free_group_enabled 当前只影响 legacy /api/app/free-group 获取与 /api/app/resolve 中的提示状态；动态 /api/app/groups 读取设备已有 app_free_grants。关闭开关不会撤销既有永久 FREE grant；当前没有 grant revoke/delete route。不得将开关变化解释成全局 FREE 资源删除。

### 14.1 最新代码与测试证据

- 候选代码 HEAD：3a72a3cf9ebc32d053eaad7794fa6c845829cec8。
- Worker.js blob：6bf20fe48ab1cb650ada270b156571a1bb895da1。
- Worker handler test blob：432445cb8bee38a105c4fa52621b846c7bb48432。
- 最新 Actions Run：46224288328 success：SQLite V2 schema 8/8、Worker bulk/selection/FREE-grant SQL 6/6、CARD SQL plan 11/11、CARD D1 adapter 17/17、Worker handler 115/115、Worker syntax PASS；合计 **157 项自动化测试/断言通过**。
- 测试仍为 GitHub runner SQLite in-memory / mock-D1 / Node integration；不是真实 D1、Staging、APP 真机或生产验证。
- APP DEV1 ZIP、APP V2 parser/Room atomic snapshot/snapshot diff/WorkManager cleanup/ACK-after-commit 仍未完成；真实 D1 migration、Worker deployment、Cloudflare changes、PR merge 均未执行。
- FREE grant 写入已从 INSERT OR IGNORE 改为 INSERT ... SELECT ... WHERE NOT EXISTS，按 device_id + admin_user_id 幂等插入；同一激活 batch 中串行执行，避免把正确性完全寄托于尚未取得真实 D1 schema 证据的 unique index。
- 新增 SQLite 实际执行 FREE grant insert SQL 的测试，特意使用没有 unique index 的表：同一 device/admin 重放两次仍只有一条 grant，不同 device 可分别拥有各自 grant。

## 2.2 CARD mapping append-only 历史与读取 API（2026-11-29）

### 历史写入

- 候选表：`app_card_group_mapping_history`；主键为独立随机 `event_id`，不使用卡密原文。
- 每个受影响的 card/group 关系变化各写一条事件，字段包括 `admin_user_id`、`card_id`、`group_id`、`action`、`actor_user_id`、`request_id`、`before_json`、`after_json`、`created_at`。
- `action` 仅允许 `mapping_added` / `mapping_removed`；before/after JSON 保存当前卡密完整 active group IDs 和该 group 的 mapped 状态。
- 历史表 append-only，数据库拒绝 UPDATE/DELETE。写历史事件与 mapping soft remove/upsert、catalog events、幂等记录、通用 audit 同批原子提交；任一失败整体回滚。
- history/catalog event 只针对映射集合对称差中的实际新增/移除 pair 生成；仍保留的 group 不生成伪造 mapping_added 事件或额外 generation。
- APP groups 对同一管理员同一 group 聚合时，必须同时汇总完整 `card_ids` 和 `entitlement_ids`；共享 group 只返回一份目录项但不丢失有效授权来源。
- no-op mapping replace 不写 history event，不推进 generation。

### 历史读取

- `GET /api/user/app-cards/:cardId/groups/history`，可选 `limit`，默认 50，允许 1–100。
- admin scope 从已验证会话 effective identity 获取；SQL 同时按 `admin_user_id + card_id` 过滤，先确认卡密归属，再读取事件。VIP 不得查询其他管理员卡密。
- 返回事件 ID、分组 ID、动作、操作者、request ID、服务端时间、before/after 状态；绝不返回 `app_cards.code`、卡密原文或兑换 token。
- VIP 过期只读时允许按现有只读权限查看历史，不得写入；超管跨管理员查询另走超管路由和审计。
- history 表缺失时管理端点 fail closed；V2 snapshot 必须 `snapshot_complete=false` 并保留 APP last-known-good。
- 当前实现仅在候选 Worker + SQLite/mock-D1 CI 验证，未部署真实 D1 或生产。



## 2.3 CARD mapping 管理员归属转移与历史读取边界（2026-11-29）

- mapping 唯一关系键为 `admin_user_id + card_id + group_id`；同一管理员 scope 内防止完全相同的关系重复，不限制一卡多组/一组多卡。
- 卡密或 CARD group 仍有 active mapping 时，禁止直接修改其 owner。超级管理员转移归属时，必须先在同一原子管理事务中软撤销旧 owner 下全部 active mappings，追加每条关系的 history/catalog/audit event，再变更 owner；不能把旧 mapping/history 的 admin scope 改写为新管理员。
- 转移后旧 mapping 保留 `removed` 状态与原管理员归属，旧 history 永久保留；新管理员若需要关联，应创建新的 admin/card/group mapping。物理删除 card/group 仍受历史保护。
- 当前候选 schema trigger 负责阻止带 active mapping 的直接 owner transfer；完整超级管理员原子转移服务/路由尚未实现，不能把 trigger 放行等同于 transfer workflow 已完成。
- 当前 VIP history API 仅允许当前 effective admin 读取自己名下卡密；超级管理员跨管理员 history 查询必须走独立超管 scope 与审计，尚未实现。当前 limit 1–100，无 cursor 分页；历史保留/归档策略尚待后续设计，不得擅自删除历史。
- 候选 SQLite 验证已覆盖 active mapping 阻止转移、soft revoke 后允许转移、旧关系保留且新 owner 可建立新 scope 关系；不代表真实 D1 migration/Worker runtime 已验证。


## 2.4 CARD mapping history 游标分页合同（2026-11-29）

- VIP 自身历史：`GET /api/user/app-cards/:cardId/groups/history?limit=50&cursor=...`。管理员 scope 必须从服务端 effective session 推导，不接受请求体/查询参数指定 admin_id。
- 超管跨管理员历史：`GET /api/super/app-cards/:cardId/groups/history?admin_id=...`，仅本人登录的有效 super_admin session 可用；拒绝普通用户、legacy ADMIN_TOKEN 和 acting-as 会话。admin_id 是查询目标，不是授权凭据。
- 两接口统一采用稳定排序 `created_at DESC, event_id DESC` 与复合 keyset cursor。SQL 下一页条件：`created_at < cursor.createdAt OR (created_at = cursor.createdAt AND event_id < cursor.eventId)`。
- cursor 使用严格校验的 base64url opaque token，payload 仅包含 createdAt/eventId；服务端校验格式、长度、控制字符和 event ID。无效 cursor 返回 400；不允许客户端提供任意排序字段或 SQL 片段。
- limit 默认 50，范围 1–100；服务端额外读取一条判断是否还有下一页。响应返回 `next_cursor`；末页返回 null。事件历史 append-only，不允许用分页清理或覆盖历史。
- 超管每页查询均写入 `app_card_groups.history.super_read` 审计，仅包含目标管理员、卡密 ID、limit 与 cursor_present；由于审计在读取前写入，不记录 event_count/has_more；审计失败时 fail closed，不向调用者返回历史数据。不得把 cursor 或卡密原文写入审计详情。
- 本轮实现仍只位于候选分支；真实 D1、Worker runtime、Staging/生产均未验证。

## 2.5 超管历史读取实现核验与前管理员历史兼容（2026-11-29）

本节覆盖并修正 2.3/2.4 中“超管跨管理员历史尚未实现”及审计字段描述的旧状态：

- 候选 Worker49 已增加独立只读路由：`GET /api/super/app-cards/:cardId/groups/history?admin_id=...&limit=50&cursor=...`。仅本人登录的有效 super_admin session 可访问；拒绝普通用户、legacy ADMIN_TOKEN 和 acting-as 会话。目标 `admin_id` 仅用于选择查询范围，不构成授权凭据。
- VIP 自身历史仍走 `/api/user/app-cards/:cardId/groups/history`，管理员范围由 effective session 推导；不能通过参数选择其他管理员。
- 卡密转移后，当前 `app_cards.admin_user_id` 可能已经变更。超管历史 adapter 必须先按 card ID 读取当前 owner，再在已验证 super-admin scope 下按原始 `admin_user_id + card_id` 读取旧历史；不能继续用 `card_id + 当前 owner` 限制旧历史。VIP adapter 不具备该跨 owner 读取能力，仍严格拒绝。
- 超管每页请求先写入 `app_card_groups.history.super_read` 审计，再读取历史；审计失败即 fail closed，不返回历史。审计记录目标 admin/card、limit 与是否携带 cursor，不写 cursor 内容或卡密原文。
- 历史分页使用固定 `created_at DESC, event_id DESC` keyset；cursor payload 仅含 createdAt/eventId。服务端对格式、长度、控制字符、event ID 和规范编码进行校验；limit 默认 50、最大 100，内部读取 limit+1，响应 snake_case `next_cursor`。
- cursor 编码修复：候选 CI 曾发现 base64url 编码器的尾部 padding 正则在当前 Node 执行环境触发 `ReferenceError: g is not defined`。现改为无正则的 `replaceAll(...).split("=")[0]`，并保留 canonical re-encode 校验。
- 最新候选代码提交：`d02eea8a329ccad3a9d5a8304ef351848f867630`；CI Run `46231327017` success。覆盖 SQLite schema 8、Worker bulk SQL 6、CARD mapping/admin SQLite 28、CARD SQL plan 12、CARD adapter 21、CARD service/handler 28、Worker integration 122；合计 **225 项**通过，Worker syntax PASS。
- 后续候选文档提交/CI：Run `46231329491` success，覆盖同一 225 项；当前候选分支文档 HEAD 以 GitHub 最新分支状态为准。
- 以上仅 GitHub runner SQLite/in-memory/mock-D1/Node 自动化验证；不代表真实 D1、Cloudflare Worker runtime、Staging/生产或 APP 真机验证。超管 owner-transfer 完整原子 service/API 仍未实现；真实 D1 migration、部署和 PR merge 未执行。
- **审计字段修正**：2.4 中曾写入 event_count/has_more；由于当前实现为“先写审计、后读取历史”，这两个结果字段在写审计时尚不可得。该描述作废，以本节为准：审计仅记录目标 admin/card、limit 与 cursor_present。
- 最新只读源码审计确认：当前 Worker49 没有 `UPDATE app_cards SET admin_user_id` 或 `UPDATE app_groups SET admin_user_id` 的管理路由；owner-transfer trigger 只是数据库保护栏，不会自动撤销 mapping，也不构成完整转移 workflow。超管 owner-transfer 原子服务/API 仍待实现。



## 2.6 APP CARD/FREE 分组读取隔离与卡密状态复核（2026-11-29）

- CARD 分组只由有效 entitlement token 对应的卡密映射授予；不能因为某管理员名下存在有效卡密，就隐式把该管理员 FREE 分组也加入该设备目录。
- FREE 分组只通过设备已有 `app_free_grants` 授权，并且必须同时满足管理员 `admin_app_perms.free_group_enabled = 1` 与 FREE group 自身 `enabled = 1`。关闭开关只隐藏 FREE 分组，不删除/撤销 `app_free_grants`；重新开启后既有 grant 可继续生效。
- APP groups 读取存在有效 CARD entitlement 时，FREE grants 仍独立合并；CARD 与 FREE 不能相互替代。仅有 CARD entitlement、没有 FREE grant 时，不返回 FREE group。
- CARD mapping read 除验证设备对应 active entitlement/token 外，再 join 当前 `app_cards` 复核 `status='used'`、`manual_disabled=0`、卡密 expires_at 未到期，避免初始 entitlement 查询后卡密被停用/到期时，后续 mapping 查询仍返回节点组。
- 多卡、多管理员授权仍按 `admin_user_id + card_id + group_id` 及 entitlement identity 精确隔离；共享 CARD group 只在至少一张当前有效且有 token 的卡仍映射该组时保留。
- 新增回归：CARD token 不隐式获得 FREE group；关闭 FREE switch 后保留 grant 但隐藏 FREE；FREE 关闭不影响 CARD group；卡密在 token 校验后状态变化时不再返回 CARD mapping。
- 候选代码 commit：`7e61ecbdc0e7961c34b4338783129663f664ae4a`（CARD/FREE 分离与 card-state recheck），`50ec953e332d365eb66abb188a7c7ccdad1dce28`（FREE switch SQL/测试），`dfe65887378e777049a3e040caa41530211703ad`（SQL template syntax correction）。最新 clean CI Run `46232372949` success，**229 项**通过，Worker syntax PASS。
- 以上仅候选 Worker + SQLite/mock-D1/Node 验证；真实 D1、Cloudflare Worker runtime、APP 真机、Staging/生产仍未验证。
