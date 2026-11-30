# 第760批会话交接｜Worker H2/H3 immutable receipt guards

- Repo：`sxna-web/XYmonihtml`
- Branch：`feature/starjump-worker-dynamic-groups-ab`
- Current HEAD before this archive refresh: `6ed5bfd6528206b4a3d8acc294821ac6a89652cc`
- User authorization: APP/Worker candidate code + tests + CI allowed; real D1/production secrets/deployment/main merge remain prohibited.
- Implemented: candidate DDL H2 same-generation hash guard; H3 same-event identity/hash guard; Worker ACK handler stable 409 mapping; SQLite-only unit test and CI step.
- Commits: `5d713d97c4b802a16f4d44f90910f272efa49076`, `88a54541a8f533b30f42f76d0708afffd19641dd`.
- Read-back: guard SQL/test/workflow/Worker mapping present.
- CI: PASS for isolated candidate checks. Run `46413888029` on commit `88a54541a8f533b30f42f76d0708afffd19641dd`: sqlite-only-schema all steps success, including H2/H3 SQLite tests, Worker syntax and handler integration. Run `46413784714` on commit `5d713d97c4b802a16f4d44f90910f272efa49076`: Worker Auth49 syntax, adapter mock, handler integration and SQLite ACK compatibility all success. New commit `de4116248319c9c3276391f297eb0df80f633879` adds a handler integration test for H3 conflict -> HTTP 409; run `46416718928` passed, including that test. Schema run `46416719014` later completed successfully; the follow-up commit `3b09e76cb34329527a393fe92b5185dac5f3ccc9` passed both Worker Auth49 run `46417205251` and Schema run `46417205282`. H2 same-generation hash conflict -> 409, exact replay idempotency and original receipt retention are now covered. Body credential transport v1 is now implemented for POST `/api/app/groups/snapshot`, POST `/api/app/links`, and POST ACK body; legacy query transport remains compatible, and mixed URL/body credentials are rejected. Runs `46419146926`, `46419147133`, `46419243897`, and `46419244006` all passed. These do not verify real D1, production Worker or APP APK.
- Not implemented: POST body token transport; APP API/Room transaction/H2 receipt/H3 cleanup/outbox sender; dual-end H1 JCS vectors.
- Next: H2/H3 handler conflict and exact replay tests now pass; retain batch rollback and real D1 trigger integration as follow-up verification; body credential transport v1 implemented on Worker and APP API client; APP run `46422188244` PASS; next verify real D1 error wrapping and APP Room apply/outbox integration; then implement APP Room canonical-byte persistence/replay.
- Safety: no D1/SQL execution against remote database, no production deployment, no main merge/cherry-pick.


## APP transport follow-up (2026-11-30)
- APP API layer added on `feature/starjump-app-dev-a2-rebuild`, code commit `82c2dc9dd5bc60033fabf6e208a2cb0a76643f57`.
- `StarJumpApi.groups()` -> POST `/api/app/groups/snapshot`; `acknowledge()` -> POST `/api/app/groups/ack`; existing `links()` now POSTs `/api/app/links`.
- Credentials use JSON body transport v1; pure Kotlin validation and APP CI run `46422188244` passed. APP candidate artifact ID `15378628805`.
- APP UI/startup does not yet invoke groups/ACK; snapshot application, LKG, H2/H3 transaction and WorkManager replay are not implemented. Therefore no end-to-end APP↔Worker feature claim.

- FREE-only compatibility: body credential parser permits an empty token array while preserving strict validation for each supplied token. This is required because a device with a valid per-admin FREE grant may have no card entitlement token; server-side completeness checks still reject an empty/incomplete token set whenever device-bound card entitlements exist. Integration test verifies POST snapshot returns the FREE catalog for that case. Worker runs `46423919477` (handler/syntax) and `46423919502` (SQLite schema) both **SUCCESS**.


## 第762批 Worker body transport 安全补强
- Commit `151a842bf4e4d9020e4377df3fbe4d059e4c349b`：JSON body reader 增加可配置字节上限、强制 Content-Type。
- Commit `1c51268ac75b7994305bde69a361d6b2b6850aba`：修正 UTF-8 解码后最终长度检查，必须使用 route maxBytes。
- Commit `dc98f4880c0916d45440c730cb18828c6b2e65f6`：增加 transport_version 类型、空 token、空白 token/device ID、重复 token等负向测试；旧测试冲突错误码同步为 `CREDENTIAL_TRANSPORT_CONFLICT`。
- Commit `c19174890644b66392a1000569a5c012fffd72f2`：groups snapshot/ACK 允许空 token list，以保持 FREE-only 设备的授权和 tombstone ACK 能力；links 仍强制至少一个 entitlement token。
- Commit `4951d6fa1e5e01c03abf6153324d4547302de64e`：增加 snapshot 32 KiB 与 ACK 64 KiB body size 集成测试。
- Commit `c271892d5b0032fb8c985f02ac93f12f539769d2`：修正 requireTokens 逻辑，确保 links 强制非空 token，而 groups/ACK 可空。
- Final Worker Auth49 run `46424308154` 与 Schema run `46424308158`，commit `c271892d5b0032fb8c985f02ac93f12f539769d2`，均 **SUCCESS**。
- 追加的空token语义细化：Groups/ACK 允许空列表但必须由服务端 FREE grant 授权；Links 不允许空 token。通用协议草案需评审此例外，FREE grant 绝不能扩展到 Links。
- 仍未验证真实 D1 对触发器错误的包装；未执行真实 D1、未部署 Worker。
