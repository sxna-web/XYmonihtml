# StarJump APP DEV-A2 第760批｜Worker H2/H3 回执冲突保护候选实施记录

日期：2026-11-30
基线：Worker 候选分支 `feature/starjump-worker-dynamic-groups-ab`
性质：隔离候选代码变更；未部署、未连接真实 D1。

## 授权边界

用户已明确授权在 APP/Worker 独立候选分支修改业务代码、测试与 CI。该授权不包含真实 D1、生产 Secrets、生产部署、合并 main 或 cherry-pick。

## 本批已提交变更

提交：
- `5d713d97c4b802a16f4d44f90910f272efa49076`：新增候选 DDL H2/H3 immutable identity guards、SQLite 专项测试、CI 步骤，并在 Worker ACK handler 将候选冲突映射为 HTTP 409。
- `88a54541a8f533b30f42f76d0708afffd19641dd`：修正 SQLite fixture 的管理员目录代次初始化顺序，先从 generation 0 插入 event 1/2，再写设备进度。
- `de4116248319c9c3276391f297eb0df80f633879`：新增 Worker handler 集成测试，验证 H3 immutable ACK evidence 冲突映射为稳定 HTTP 409。
- `3b09e76cb34329527a393fe92b5185dac5f3ccc9`：修正 Worker handler mock，使 H2 同代异 hash 拒绝覆盖；新增精确重放成功、冲突 409、原始 hash 保留的集成断言。
- `16f930c93b8c1f8750ac7befdcdbcba8d66d7e10`：新增 Worker body credential transport v1：POST `/api/app/groups/snapshot`、POST `/api/app/links`，ACK 接口也支持 JSON body 凭证；保留旧 query 兼容并拒绝 URL/body 混用。
- `6ed5bfd6528206b4a3d8acc294821ac6a89652cc`：修复目录代次重试时丢失 body credential context 的问题。

涉及文件：
- `tools/database_migrations/candidate_migrations/APP-GROUP-SYNC-002.sql`
- `tools/database_migrations/tests/test_app_group_sync_h2_h3_conflict_guards.py`
- `.github/workflows/starjump-dynamic-groups-lifecycle-v2.yml`
- `backend/worker/V2.5-DEV-B1-CORE-AUTH-49/Worker.js`

## 规则

1. H2：同一 device/admin/generation 已存在不同 snapshot_hash 时，拒绝覆盖并抛出 `H2_RECEIPT_HASH_CONFLICT`；相同摘要重放允许。
2. H3：同一 device/event 已存在不同 admin、generation 或 result_hash 时，拒绝插入并抛出 `H3_ACK_RESULT_HASH_CONFLICT`；相同事件、相同摘要的重放仍幂等。
3. Worker 将以上两类冲突映射为 HTTP 409 稳定错误码，不将冲突误报成功。
4. 变更仅落在候选分支和候选 migration 文件；未对真实 D1 执行 migration。

## 验证状态

- 已 read-back 确认两个 trigger 存在、测试 fixture generation 初始化修正、workflow 包含新测试命令、Worker 包含 H2/H3 409 映射。
- GitHub Actions run `46413888029`（commit `88a54541a8f533b30f42f76d0708afffd19641dd`，workflow `StarJump Dynamic Groups Lifecycle Schema V2`）已完成，结论 **SUCCESS**；job `sqlite-only-schema` 全部步骤成功，包括 H2/H3 SQLite 专项测试、Worker syntax 与 handler integration tests。
- GitHub Actions run `46413784714`（commit `5d713d97c4b802a16f4d44f90910f272efa49076`，workflow `Worker Auth49 Tests`）已完成，结论 **SUCCESS**；Worker syntax、adapter mock、handler integration 与 SQLite ACK compatibility 步骤全部成功。
- GitHub Actions run `46416718928`（commit `de4116248319c9c3276391f297eb0df80f633879`，workflow `Worker Auth49 Tests`）已完成，结论 **SUCCESS**；新增 H3 冲突 HTTP 409 集成测试通过。
- GitHub Actions run `46417205251`（commit `3b09e76cb34329527a393fe92b5185dac5f3ccc9`，workflow `Worker Auth49 Tests`）已完成，结论 **SUCCESS**；新增 H2 同代异摘要 409、相同证据重放幂等与原摘要保留测试通过。
- 同提交 Schema workflow run `46417205282` 已完成 **SUCCESS**，H2/H3 candidate DDL 与隔离 SQLite 验证全部通过。
- body credential transport 测试提交 `bd6042347061c4251ffae79de84b6690078a460f` 的 Worker Auth49 run `46419146926` 与 Schema run `46419147133` 均 **SUCCESS**；覆盖 groups snapshot body、ACK body、links POST body 与 URL/body 混用拒绝。
- 重试上下文修复提交 `6ed5bfd6528206b4a3d8acc294821ac6a89652cc` 的 Worker Auth49 run `46419243897` 与 Schema run `46419244006` 均 **SUCCESS**。
- Schema workflow run `46416719014` 后续已完成 **SUCCESS**；其后续修复提交 `3b09e76...` 的两条 workflow 也均通过。
- 上述是隔离 CI / SQLite / mock 验证，不代表真实 D1、生产 Worker 或 APP APK 验证。
- 本批未执行真实 D1、Cloudflare workerd/Miniflare 生产环境、生产 Worker 或 APP APK 验证。

## 未完成与下一步

1. Worker H2/H3 冲突映射与 body credential transport 的隔离 CI 已通过；下一步需在受控 D1 兼容测试环境验证 SQLite trigger 错误信息在 D1 batch 中的实际包装形式（不得触碰生产 D1）。
2. APP DEV-A2 已开始 Room v11 H2/H3 持久化基础；但快照 apply transaction、last-known-good、事务提交后 H2 发送、H3 cleanup、WorkManager 持久重放及 ACK sender 仍未实现。
3. APP 候选分支已在 `StarJumpApi.kt` 接入 POST snapshot、POST links、POST ACK 的 body credential transport v1；APP run `46422188244` PASS。尚未完成目录快照持久应用/ACK outbox 调用链，因此只是 transport client integration，不等于动态分组完整双端联通。
4. P2/H1/H2/H3 canonicalization 双端固定算法/向量仍 BLOCKED / NOT FROZEN；不得猜测算法。H3 cleanup 仍 BLOCKED。


### APP 客户端 transport 进展（2026-11-30）
- APP 候选分支 `feature/starjump-app-dev-a2-rebuild` 在 commit `82c2dc9dd5bc60033fabf6e208a2cb0a76643f57` 增加 body transport v1 API。
- Worker 对应 body transport handler 的集成测试在 Worker Auth49 run `46419243897`、Schema run `46419244006` 均 PASS；APP DEV-A2 run `46422188244` Kotlin tests、Release Kotlin compile、patch round-trip 均 PASS。
- APP API methods 已提供 groups snapshot / ACK / links POST；groups 与 ACK 尚未连接 Room 事务、LKG、H2/H3 cleanup/outbox worker，因此端到端同步仍 BLOCKED。

- FREE-only compatibility: body credential parser permits an empty token array while preserving strict validation for each supplied token. This is required because a device with a valid per-admin FREE grant may have no card entitlement token; server-side completeness checks still reject an empty/incomplete token set whenever device-bound card entitlements exist. Integration test verifies POST snapshot returns the FREE catalog for that case. Worker runs `46423919477` (handler/syntax) and `46423919502` (SQLite schema) both **SUCCESS**.


### 第762批 body transport 严格校验补强（2026-11-30）

- Worker `readJson` 增加按路由配置 body 上限和强制 JSON Content-Type：snapshot/links 32 KiB，ACK 64 KiB；读取流时与解码后均按实际 UTF-8 字节数检查，避免仅依赖 Content-Length。
- transport version 必须是 JSON 数字 `1`，不接受字符串 `"1"`；device_id 不 trim、不归一化，必须原样符合 ASCII ID；token 不 trim，前后空白直接拒绝，精确字符串去重。
- URL query 与 body 凭证冲突返回稳定 `CREDENTIAL_TRANSPORT_CONFLICT`。
- 为兼容 FREE-only 设备，groups snapshot 与 ACK body transport 允许 `tokens: []`，实际 scope 仍由服务端 FREE grant 授权；links 继续要求至少一个 token，保持 Links 授权语义，不把 FREE grant 扩大到 Links。
- ACK body 上限按 64 KiB 实际执行；snapshot/links 限制 32 KiB。
- 新增集成测试：字符串 transport version 拒绝、空 token links 拒绝、FREE-only snapshot/ACK 可用、空白不归一、URL/body 混用拒绝、snapshot 32 KiB 与 ACK 64 KiB body limits。
- Worker Auth49 run `46424308154` 与 Schema run `46424308158`，commit `c271892d5b0032fb8c985f02ac93f12f539769d2`，均 **SUCCESS**。
- 此处 FREE-only 的空 token 例外是对 transport draft 通用 1–100 token 条款的业务兼容细化；需同步回协议候选文档评审，不能误读为 FREE grant 可访问 Links。
