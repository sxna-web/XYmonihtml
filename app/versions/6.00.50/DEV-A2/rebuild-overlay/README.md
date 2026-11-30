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
- JUnit parser tests and an offline SQLite migration test.

## Explicitly not implemented yet

- No snapshot repository/apply transaction or last-known-good promotion.
- No remote node URI → ProxyEntity conversion.
- No H1/H2/H3 canonicalization algorithm or fixed SHA vectors. The bilateral
  canonicalization contract remains unfrozen; placeholder hash versions are
  intentionally not emitted.
- No tombstone cleanup worker or ACK sender. H3 canonical bytes can now be stored and compared exactly, but the bilateral canonicalization algorithm is not frozen and no sender consumes the outbox yet.
- No new token transport. Worker49 currently reads bearer tokens from repeated
  URL query parameters; APP and Worker must migrate together. This overlay does
  not silently ship a one-sided transport change.
- No Worker code, DDL candidate, production D1, secrets, or deployment changes.

## Validation boundary

The SQLite migration test checks SQL shape, constraints, cascade ownership,
and preservation of pre-existing sample rows. It is not Room instrumentation
or a real Android migration test. The candidate workflow attempts JUnit and
the full unsigned compile-only OSS build; no signed APK is exported.
