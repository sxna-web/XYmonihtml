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
