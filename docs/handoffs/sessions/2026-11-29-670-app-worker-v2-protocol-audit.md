# 第670批｜APP DEV-A2 与 Worker49 动态目录 V2 / ACK 协议逐字段核对

日期：2026-11-29  
仓库：`sxna-web/XYmonihtml`  
APP 基线：6.00.50 DEV；DEV-A2 本体尚未在 GitHub 归档  
Worker 候选分支：`feature/starjump-worker-dynamic-groups-ab`  
Worker HEAD：`548c250f826c6bf371304a006e1fc87a6ee341af`

## 1. 本批恢复与核对
- 按仓库要求读取了 `AGENTS.md`、README、功能基线、开发进度、工具可靠性方案、最新 AI 接手卡、动态分组接手补充、第669批记录、DEV-A2 实施记录、DEV1 静态验收、空状态冻结规则、联合设计及 Worker V2 协议记录。
- 重新核对当前 8 个 GitHub 分支；DEV-A2 ZIP/PATCH 仍未在 Git tree 中找到。没有要求用户重复上传，没有修改任何二进制文件。
- APP 代码分支 `feature/starjump-app-650-dynamic-groups-ab` 与 `feature/starjump-app-dynamic-groups-a1` 当前树中均没有 DEV-A1/DEV-A2 源码 patch 或实际 Kotlin 动态同步实现；分支仅含基础仓库资料/原始 6.00.50 ZIP。不能把分支名当成 APP 代码已实施的证据。

## 2. 接口判断纠正
- 早期独立模块 `V2.5-DEV-B1-APP-PROTOCOL-64/app-v2-read-handler.mjs` 按单 entitlement 读取 groups/nodes/links/status，但它不是当前 Worker49 主路由的动态目录聚合实现。
- 当前 Worker49 主路由明确注册 `GET /api/app/groups`、`POST /api/app/groups/ack`；GET 的 `schema_version=2` 进入 `appGroupsForDeviceV2()`。
- 因此 DEV-A2 记录的 GET 聚合接口路径与当前 Worker49 候选主路由一致。前一阶段把 Protocol64 模块视为当前主路由的判断已撤回。

## 3. Worker 当前协议核对结论
- GET 请求：`/api/app/groups?device_id=...&schema_version=2&token=...`，重复 token 参数；最多 100 枚。设备所有 entitlement token 必须完整，缺失返回 403 `INCOMPLETE_ENTITLEMENT_SET`。
- 成功响应：`data.schema_version=2`、`snapshot_complete`、`server_time`、`catalogs[]`（每管理员独立 generation/groups）、`tombstones[]`，以及 active/expired/free admin IDs、entitlements、expired_entitlements、card_groups_ready 等元数据。
- group identity 以 `admin_user_id + group.id` 聚合；同一管理员多卡共同授权组只出现一次，并保留 card_ids/entitlement_ids。跨管理员同名组不合并。
- 每组节点列表最多 2000 条；2001 条哨兵触发 `nodes_complete=false` 和 `snapshot_complete=false`。CARD mapping 表缺失/读取错误同样令快照不完整。
- generation 在查询前后复核；并发变化重试，仍不稳定返回 503 `APP_CATALOG_SNAPSHOT_UNSTABLE`。过期维护尚未完成返回 503 `ENTITLEMENT_EXPIRY_PENDING`。
- 设备没有 entitlement/FREE grant 时返回 403 `ENTITLEMENT_EXPIRED`，不是成功空快照；APP 本地默认空分组必须独立保留。
- tombstone 包含 event_id/admin_user_id/generation/resource_type/group_id/node_id/created_at/delete_after；仅返回该设备已建立同步状态范围内、未 ACK 且未被更高 generation upsert supersede 的事件。
- ACK：`POST /api/app/groups/ack?device_id=...`，body 含 schema_version=2、applied_generations（admin/generation/snapshot_hash）和 acks（event_id/generation/result_hash），各最多 100 条。应用代次不能超过服务端当前代次或倒退；事件 ACK 仅允许精确 tombstone、服务端 delete_after 已到、且设备 applied_generation 已覆盖事件 generation。两类写入同一 D1 batch。
- 相关自动化测试证据：Worker integration test lines 535-549（FREE-only V2 catalog）、564-578（tombstone）、605-672（applied generation + ACK、跨管理员拒绝、提前 ACK 拒绝、未应用事件拒绝）、1142-1184（完整 token 集和多管理员）、1186-1224（expired scope 与 expiry pending）、1226-1260（过期 token ACK 与节点截断）、1277-1295（CARD mapping 缺表时不完整快照）。

## 4. 发现的安全/互操作风险
1. **Bearer token 放在 URL query**：GET snapshot 与 POST ACK 都从重复 `token` query 参数取授权 token。它不是卡密原文，但仍是 bearer credential，可能进入边缘访问日志/诊断/错误追踪。Worker 当前未支持专用 header 或 POST body token 集。建议 APP/Worker 联调前设计 header 或 POST JSON 安全传递方案，并避免记录凭证；本批未单边改 Worker，以免 APP 本体不可读时造成断链。
2. **hash canonicalization 未冻结**：Worker 只验证 snapshot_hash/result_hash 为 64 位 SHA-256 hex 并持久化，不重新计算内容。DEV-A2 实施记录未提供可复核的 canonical JSON 序列化、字段排序、Unicode/空值/数字规则及 result hash 算法。必须在双端固定向量测试前冻结。
3. **空态与授权错误区分**：无任何 entitlement/FREE grant 时 Worker 返回 403，而不是 snapshot_complete=true 空目录。APP 必须保留本地默认空分组，不能把 403 当成空快照或删除上次有效目录。

## 5. 文档交付
- 新增逐字段审计：`docs/audits/StarJump_APP_DEV-A2与Worker49动态目录V2及ACK协议逐字段核对_2026-11-29.md`。
- 审计文档提交：`11392f0ecb0bdc9d34249e6f3143d74e56b1d819`。
- 本批未修改 APP/Worker 业务代码、DDL、Secrets/bindings 或 workflow；没有新 Actions run。
- 未执行真实 D1、Worker runtime、Android Gradle、Room instrumentation、APP 真机、Staging/生产端到端验证；未部署、未 merge、未执行 DDL/DML。

## 6. 下一步
1. 继续按 DEV-A2 README 中预期 SHA 定位/核验二进制归档与上传 commit；不要求用户重复上传，除非确认确实没有可读取的副本。
2. 在 APP 本体可读取后，核验 snapshot_hash/result_hash 的真实实现、Room transaction 与 ACK 顺序，以及默认空分组 UI。
3. 在双端源码可修改的情况下，设计并测试 token 非 URL 传输；先做向后兼容方案与安全影响分析。
4. 维持 Worker 候选分支独立，不合并、不部署、不触碰真实 D1。


## 7. 归档定位补充（本批结束前）
- 除逐分支 recursive tree 检查外，又按两个 DEV-A2 目标文件名及组合关键词执行 GitHub commit search；三组查询均无命中。
- 这只说明当前可检索分支树/提交搜索没有命中，不等于证明用户从未上传；不据此要求用户重复上传。若后续出现新的 commit SHA、PR 附件或文件路径，优先按 SHA/路径核验。
- 最新 Worker Actions 复核：Run #284 / `46263415153` SUCCESS，head 与候选分支当前 HEAD `548c250f826c6bf371304a006e1fc87a6ee341af` 一致。本批没有 Worker 代码变更，因此没有新 Actions。
