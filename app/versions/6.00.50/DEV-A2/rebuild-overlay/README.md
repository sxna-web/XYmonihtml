# DEV-A2 candidate rebuild overlay — phase 1

This overlay is applied to the recovered DEV-A1 source artifact by the isolated
GitHub Actions workflow. It is not the original historical DEV-A2 archive.

## Included in this phase

- Strict Worker49 groups schema v2 DTO/parser with type, identity, scope,
  duplicate, mode, completeness, and tombstone validation.
- Additive Room 9→10→11 schema with admin-scoped remote group/node mappings,
  per-admin applied generation state, durable tombstone outcome/hash slots,
  ACK outbox rows, and a nullable BLOB column for exact canonical ACK bytes.
- DAO-level immutable H2 receipt checks and one-time H3 canonical ACK byte persistence;
  conflicting same-generation hashes or changed replay evidence fail closed.
- H2 applied-generation receipts written by the same Room transaction that applies a
  snapshot (`StarJumpCatalogCommit`); a rollback or same-generation hash conflict refuses
  the snapshot before any mapping row is written.
- H3 24h tombstone lifecycle: server tombstones keep their deadline, mappings dropped by a
  complete snapshot get a `server_time + 24h` local tombstone, a returning resource
  supersedes the evidence, and cleanup deletes only rows the mapping table still owns.
- One complete sync run (`StarJumpCatalogSyncRun`) with retry classification, a Room binding,
  a `:bg` WorkManager worker (15-minute periodic + coalesced immediate), and triggers on card
  activation and foreground entry.
- A `:bg` -> main-process refresh signal (app-internal, non-exported) that redraws groups and
  nodes through the app's own `GroupManager` listeners.
- Confirmed display naming (`星跃N` per administrator, `星跃免费`, `·last-two-admin-id` suffix when
  several administrators exist) written through the applier, plus pure node ranking/status rules.
- Backup-restore self-heal (policy B) and the FREE-grant claim client/entry (`POST /api/app/free-grant`).
- JUnit parser tests, an offline SQLite migration test, and JVM tests for the applier,
  the H2 commit and the tombstone lifecycle.

## Explicitly not implemented yet

- No snapshot repository/apply transaction or last-known-good promotion.
- No remote node URI → ProxyEntity conversion.
- No H1/H2/H3 canonicalization algorithm or fixed SHA vectors. The bilateral
  canonicalization contract remains unfrozen; placeholder hash versions are
  intentionally not emitted.
- No ACK sender and no H3 result hash: cleanup writes a deterministic outcome, but the
  bilateral H1/H2/H3 canonicalization is still unfrozen, so `resultHash` stays NULL and
  nothing consumes the outbox yet.
- No Room instrumentation or device evidence for the new sync/cleanup/refresh paths; the
  cross-process broadcast is only compile-checked, not delivered on a real device.
- Empty-placeholder group visibility is implemented (`StarJumpGroupVisibility`): hidden once a
  remote group exists, kept when it still holds user-imported nodes.
- The overlaid UI/connection files (`ConfigurationFragment`, `AutoNodeStartup`, `SagerConnection`,
  `layout_profile.xml`) shadow their DEV-A1 originals; DEV-A1 changes to those files must be merged
  into the overlay.
- The node-list UI is now overlaid (`ConfigurationFragment`, `layout_profile.xml`, `AutoNodeStartup`):
  the hand-picked node is pinned and auto-scrolled to, and rows show a colored dot + label for
  selected / connecting / testing / connected / connected-testing / failed. The connection
  phases come from an overlaid `SagerConnection` (state changes) and are only in-process.
- No last-known-good promotion beyond "a refused snapshot writes nothing": the current
  ownership rows are simply left untouched.
- No new token transport. Worker49 currently reads bearer tokens from repeated
  URL query parameters; APP and Worker must migrate together. This overlay does
  not silently ship a one-sided transport change.
- No Worker code, DDL candidate, production D1, secrets, or deployment changes.

## Validation boundary

The SQLite migration test checks SQL shape, constraints, cascade ownership,
and preservation of pre-existing sample rows. It is not Room instrumentation
or a real Android migration test. The candidate workflow attempts JUnit and
the full unsigned compile-only OSS build; no signed APK is exported.
