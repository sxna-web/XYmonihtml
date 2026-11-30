# 第761批会话交接｜APP Room v11 H2/H3 持久化基础

- Repo：`sxna-web/XYmonihtml`
- APP branch：`feature/starjump-app-dev-a2-rebuild`
- Current APP code commit: `835cf7b1471929e4f5bac22d7d28b417f5287282` (docs-only follow-up `5d69cd45fcd04381f87bbfbe96cedae7c5dd58ce`)
- Worker branch remains separate: `feature/starjump-worker-dynamic-groups-ab`
- Authorization: APP/Worker candidate source, tests and CI only. No real D1, production secrets, production deploy, main merge/cherry-pick.

## APP implementation
- Room DB version advanced 10 -> 11.
- Added `MIGRATION_10_11`: additive nullable `canonicalAckBytes BLOB` column on `starjump_ack_outbox`; existing rows remain NULL and must not be sent without exact canonical bytes.
- Added transactional `persistAppliedGenerationReceipt`: monotonic generation, exact same-generation hash + canonicalization-version replay only, H2 conflict fails closed.
- Added transactional `persistCanonicalAckEvidence`: exact H3 canonical bytes/hash/version stored once; retries must match bytes/hash/version.
- Added offline SQLite migration checks for version 11, old row preservation, BLOB persistence, DAO guard presence.
- Updated workflow to generate and package Room schema `11.json`.

## Commits
- `9a87d837c1cbcb858c1885553f79470dd5bad772`: Room v10 -> v11 migration.
- `d10551f9e45e0b2c9de883e1800006631c65aebc`: immutable H2/H3 DAO primitives.
- `11aca9b5c17b5943620443710db1e9ac8e8bbdb4`: SQLite migration tests.
- `c4c15c744b3e822582684c79cb877e7988d0f3e1`: workflow Room schema version 11.
- `0e447daabd70e2aeff662cf90ac1bfd7c7cb1d87`: README status.
- `749f5fc565407a8ab80f0d2ce0f8a8f2ebd463cd`: implementation plan / batch record.
- `835cf7b1471929e4f5bac22d7d28b417f5287282`: include Room schema 11.json in source patch.

## Validation
- Earlier run `46418089837`: DEV-A1 and new SQLite migration tests PASS; Room v11 KSP schema generation PASS; Kotlin unit tests and compile-only Release Kotlin sources PASS. Final source patch packaging failed only because workflow staged schema `10.json` instead of generated `11.json`.
- That packaging path was corrected in commit `835cf7b...`.
- Final run `46419394130` completed **SUCCESS**: DEV-A1 + SQLite migration tests, Room v11 KSP schema generation, Kotlin unit tests, Release Kotlin compile, patch apply-check/apply/round-trip, ZIP integrity and SHA256 checks all passed.
- Artifact `StarJump-6.00.50-DEV-A2-Rebuilt-Candidate`, ID `15378094254`, is uploaded to the Actions run and contains source ZIP, patch and SHA256SUMS.
- Source ZIP SHA-256: `f1fb9af9b238bac8eaad08ff73684d1ade2ede20295c63b9318e8116da0bf817`; patch SHA-256: `687a95adf36b25f7fbbaf4309e91e680b190f3db45537a798ea611c47e8eee97`; artifact bundle SHA-256: `1154195b8c35320695cc99f83e6c897ef964455583707f95afd3e782c29e2548`.
- The artifact was downloaded into an isolated check environment; internal SHA256SUMS matched and source ZIP extraction plus Room schema `11.json` presence were verified.
- This is not a signed APK, device test, Room instrumentation migration test, or production verification.

## Not implemented
- Snapshot application transaction and last-known-good promotion.
- Real post-commit H2 network sender.
- Tombstone cleanup / 24h deadline / H3 cleanup outcome generation.
- WorkManager restart-safe outbox replay and per-event ACK sender.
- APP client integration with Worker body credential transport v1.
- Bilateral H1/H2/H3 canonicalization algorithm and fixed vectors remain NOT FROZEN; do not invent them.

## Safety
- No real D1 SQL/migration executed.
- No production Worker deployment or secrets changes.
- No merge/cherry-pick to main.


## 第762批 APP body transport v1 客户端接入与 CI（2026-11-30）

- APP 当前代码提交：`82c2dc9dd5bc60033fabf6e208a2cb0a76643f57`。
- 新增/更新 `StarJumpApi.kt`：
  - 纯 Kotlin `bodyCredentials` 校验：device ID 格式、token 数量上限、非空与长度限制、token 去重。
  - POST `/api/app/groups/snapshot` 使用 transport_version=1、schema_version=2、device_id 与 tokens JSON body。
  - POST `/api/app/links` 使用 JSON body，不再把设备 ID/token 放入 URL query。
  - POST `/api/app/groups/ack` 使用 JSON body，包含 applied_generations 与 ACK evidence；不计算/猜测 canonical hash。
  - 原有 redeem/resolve/version 调用保留。
- `StarJumpCatalogV2Test.kt` 增加 body credentials 纯 Kotlin 校验测试，避免 Android JVM mock 的 org.json stub。
- GitHub Actions run `46422188244`，commit `82c2dc9...`，结论 **SUCCESS**。
  - DEV-A1 原有测试及 Room v11 SQLite migration test PASS。
  - Room v11 KSP schema 生成 PASS。
  - Kotlin unit tests PASS。
  - `app:compileOssReleaseKotlin` PASS。
  - DEV-A1→DEV-A2 patch apply-check/apply、目录 round-trip、source ZIP integrity、SHA256 校验 PASS。
- Artifact：`StarJump-6.00.50-DEV-A2-Rebuilt-Candidate`，ID `15378628805`；测试报告 artifact ID `15378479019`。
- Actions 页面：`https://github.com/sxna-web/XYmonihtml/actions/runs/46422188244`。
- 该 artifact 是候选源码 ZIP + patch + SHA256SUMS，不是 APK；用户无需下载后再上传到 GitHub。

### 尚未完成（不可标记为已接入/可上线）
- APP 端尚未调用 groups snapshot 并将 catalog 原子应用到 Room/代理分组。
- 尚未实现快照 apply transaction、last-known-good、节点 URI 解析写库、组/节点删除和 tombstone 24 小时清理。
- ACK API client 方法已实现，但尚未由持久化 outbox/WorkManager 调用；canonical ACK bytes 与 hash 算法尚未双端冻结。
- Worker body transport v1 隔离 CI 已通过，但没有真实 D1 runtime 验证。
- 无 APK、真机安装或生产部署验收。
