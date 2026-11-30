import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import worker from "./Worker.js";

// Offline-only: one in-memory SQLite database per test; no network, credentials,
// Wrangler configuration, Cloudflare account, or persistent D1 target is read.
// Promise.all cases below overlap handler promises, but this single synchronous
// SQLite connection serializes DB work; they are not true parallel D1 races.
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATION_PATH = resolve(
  HERE,
  "../../../tools/database_migrations/candidate_migrations/APP-GROUP-SYNC-002.sql",
);
const MIGRATION_SQL = readFileSync(MIGRATION_PATH, "utf8");
const DEVICE_ID = "device-sqlite-0001";
const ADMIN_A = "admin-sqlite-a";
const ADMIN_B = "admin-sqlite-b";
const HASH_A = "a".repeat(64);
const HASH_B = "b".repeat(64);
const HASH_C = "c".repeat(64);

function createSqliteD1ApiShapeAdapter() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec("PRAGMA foreign_keys = ON");
  sqlite.exec(`
    CREATE TABLE app_entitlements (
      id TEXT PRIMARY KEY,
      admin_user_id TEXT NOT NULL,
      device_id TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE app_free_grants (
      device_id TEXT NOT NULL,
      admin_user_id TEXT NOT NULL,
      created_at INTEGER NOT NULL DEFAULT (unixepoch()),
      PRIMARY KEY (device_id, admin_user_id)
    );
  `);
  sqlite.exec(MIGRATION_SQL);

  function statement(sql, args = []) {
    return {
      sql,
      args,
      bind(...nextArgs) {
        return statement(sql, nextArgs);
      },
      first() {
        return sqlite.prepare(sql).get(...args) ?? null;
      },
      all() {
        return { results: sqlite.prepare(sql).all(...args), success: true };
      },
      run() {
        const result = sqlite.prepare(sql).run(...args);
        return {
          success: true,
          meta: {
            changes: Number(result.changes || 0),
            last_row_id: Number(result.lastInsertRowid || 0),
          },
        };
      },
    };
  }

  const DB = {
    prepare(sql) {
      return statement(sql);
    },
    batch(statements) {
      // Local SQLite transaction model for the D1 batch contract. This is not
      // Cloudflare D1, Miniflare, workerd, or evidence of their runtime behavior.
      sqlite.exec("BEGIN IMMEDIATE");
      try {
        const results = statements.map(item => item.run());
        sqlite.exec("COMMIT");
        return Promise.resolve(results);
      } catch (error) {
        try { sqlite.exec("ROLLBACK"); } catch {}
        return Promise.reject(error);
      }
    },
  };

  return {
    DB,
    sqlite,
    close() { sqlite.close(); },
  };
}

function installTestOnlyAckHashGuard(sqlite) {
  // Test fixture only. This trigger is deliberately NOT added to the candidate
  // migration or any deployable schema in this batch.
  sqlite.exec(`
    CREATE TRIGGER trg_test_ack_result_hash_guard
    BEFORE INSERT ON app_device_catalog_event_acks
    WHEN EXISTS (
      SELECT 1
        FROM app_device_catalog_event_acks old
       WHERE old.device_id = NEW.device_id
         AND old.event_id = NEW.event_id
         AND (
           old.admin_user_id IS NOT NEW.admin_user_id
           OR old.generation IS NOT NEW.generation
           OR old.result_hash IS NOT NEW.result_hash
         )
    )
    BEGIN
      SELECT RAISE(ABORT, 'ACK_RESULT_HASH_CONFLICT');
    END;
  `);
}

function seedAdmin(fixture, adminId, eventCount) {
  const { sqlite } = fixture;
  const now = Number(sqlite.prepare("SELECT unixepoch() AS now").get().now);
  sqlite.prepare(`
    INSERT INTO app_admin_catalog_state(admin_user_id,current_generation,updated_at)
    VALUES(?,0,?)
  `).run(adminId, now);

  const insertEvent = sqlite.prepare(`
    INSERT INTO app_admin_catalog_events
      (event_id,admin_user_id,generation,event_kind,resource_type,group_id,node_id,
       payload_json,content_hash,created_at,delete_after)
    VALUES(?,?,?,'tombstone','group',?,NULL,NULL,'fixture',?,?)
  `);
  const events = [];
  for (let generation = 1; generation <= eventCount; generation += 1) {
    const eventId = `evt-${adminId}-${generation}`;
    const createdAt = now - 172800 + generation;
    const deleteAfter = createdAt + 86400;
    insertEvent.run(eventId, adminId, generation, `group-${generation}`, createdAt, deleteAfter);
    events.push({ event_id: eventId, admin_user_id: adminId, generation, delete_after: deleteAfter });
  }
  return events;
}

function grant(fixture, adminId) {
  fixture.sqlite.prepare(`
    INSERT INTO app_free_grants(device_id,admin_user_id) VALUES(?,?)
  `).run(DEVICE_ID, adminId);
}

function seedDeviceProgress(fixture, adminId, generation, snapshotHash = HASH_C) {
  const now = Number(fixture.sqlite.prepare("SELECT unixepoch() AS now").get().now);
  fixture.sqlite.prepare(`
    INSERT INTO app_device_admin_sync_state
      (device_id,admin_user_id,applied_generation,snapshot_hash,last_applied_at,last_seen_at)
    VALUES(?,?,?,?,?,?)
  `).run(DEVICE_ID, adminId, generation, snapshotHash, now, now);
}

function seedAck(fixture, event, resultHash) {
  const now = Number(fixture.sqlite.prepare("SELECT unixepoch() AS now").get().now);
  fixture.sqlite.prepare(`
    INSERT INTO app_device_catalog_event_acks
      (device_id,event_id,admin_user_id,generation,acked_at,result_hash)
    VALUES(?,?,?,?,?,?)
  `).run(DEVICE_ID, event.event_id, event.admin_user_id, event.generation, now, resultHash);
}

async function postAck(DB, { applied = [], acks = [] } = {}) {
  const response = await worker.fetch(
    new Request(`https://worker.test/api/app/groups/ack?device_id=${DEVICE_ID}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        schema_version: 2,
        applied_generations: applied,
        acks,
      }),
    }),
    { DB },
  );
  const text = await response.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { response, text, json };
}

function ackRow(sqlite, eventId) {
  return sqlite.prepare(`
    SELECT device_id,event_id,admin_user_id,generation,acked_at,result_hash
      FROM app_device_catalog_event_acks
     WHERE device_id=? AND event_id=?
  `).get(DEVICE_ID, eventId) ?? null;
}

test("SQLite-backed Worker fetch: first ACK and same-hash replay remain idempotent", async t => {
  const fixture = createSqliteD1ApiShapeAdapter();
  t.after(() => fixture.close());
  const [event] = seedAdmin(fixture, ADMIN_A, 1);
  grant(fixture, ADMIN_A);
  seedDeviceProgress(fixture, ADMIN_A, 1);
  installTestOnlyAckHashGuard(fixture.sqlite);

  const first = await postAck(fixture.DB, {
    acks: [{ event_id: event.event_id, generation: event.generation, result_hash: HASH_A }],
  });
  assert.equal(first.response.status, 200);
  assert.equal(first.json?.ok, true);
  assert.equal(ackRow(fixture.sqlite, event.event_id)?.result_hash, HASH_A);

  const replay = await postAck(fixture.DB, {
    acks: [{ event_id: event.event_id, generation: event.generation, result_hash: HASH_A }],
  });
  assert.equal(replay.response.status, 200);
  assert.equal(replay.json?.ok, true);
  assert.equal(
    fixture.sqlite.prepare("SELECT COUNT(*) AS n FROM app_device_catalog_event_acks WHERE device_id=? AND event_id=?")
      .get(DEVICE_ID, event.event_id).n,
    1,
  );
  assert.equal(ackRow(fixture.sqlite, event.event_id)?.result_hash, HASH_A);
});

test("SQLite-backed Worker fetch: trigger marker is hidden by current generic 500 handling", async t => {
  const fixture = createSqliteD1ApiShapeAdapter();
  t.after(() => fixture.close());
  const [event] = seedAdmin(fixture, ADMIN_A, 1);
  grant(fixture, ADMIN_A);
  seedDeviceProgress(fixture, ADMIN_A, 1);
  installTestOnlyAckHashGuard(fixture.sqlite);

  const first = await postAck(fixture.DB, {
    acks: [{ event_id: event.event_id, generation: event.generation, result_hash: HASH_A }],
  });
  assert.equal(first.response.status, 200);

  const conflict = await postAck(fixture.DB, {
    acks: [{ event_id: event.event_id, generation: event.generation, result_hash: HASH_B }],
  });
  assert.equal(conflict.response.status, 500);
  assert.equal(conflict.text.includes("ACK_RESULT_HASH_CONFLICT"), false);
  assert.equal(conflict.text.includes(HASH_A), false);
  assert.equal(conflict.text.includes(HASH_B), false);
  assert.equal(ackRow(fixture.sqlite, event.event_id)?.result_hash, HASH_A);
});

test("SQLite-backed Worker fetch: late H3 conflict rolls back earlier H3 insert and H2 progress", async t => {
  const fixture = createSqliteD1ApiShapeAdapter();
  t.after(() => fixture.close());
  const eventsA = seedAdmin(fixture, ADMIN_A, 2);
  seedAdmin(fixture, ADMIN_B, 2);
  grant(fixture, ADMIN_A);
  grant(fixture, ADMIN_B);
  seedDeviceProgress(fixture, ADMIN_A, 2);
  seedAck(fixture, eventsA[1], HASH_A);
  installTestOnlyAckHashGuard(fixture.sqlite);

  const result = await postAck(fixture.DB, {
    applied: [{ admin_user_id: ADMIN_B, generation: 2, snapshot_hash: HASH_C }],
    acks: [
      { event_id: eventsA[0].event_id, generation: eventsA[0].generation, result_hash: HASH_B },
      { event_id: eventsA[1].event_id, generation: eventsA[1].generation, result_hash: "d".repeat(64) },
    ],
  });

  assert.equal(result.response.status, 500);
  assert.equal(ackRow(fixture.sqlite, eventsA[0].event_id), null, "earlier H3 insert must roll back");
  assert.equal(ackRow(fixture.sqlite, eventsA[1].event_id)?.result_hash, HASH_A, "first ACK must remain unchanged");
  assert.equal(
    fixture.sqlite.prepare("SELECT COUNT(*) AS n FROM app_device_admin_sync_state WHERE device_id=? AND admin_user_id=?")
      .get(DEVICE_ID, ADMIN_B).n,
    0,
    "H2 row inserted earlier in the same batch must roll back",
  );
});

test("SQLite-backed Worker fetch: Promise.all same-hash requests serialize and remain idempotent", async t => {
  const fixture = createSqliteD1ApiShapeAdapter();
  t.after(() => fixture.close());
  const [event] = seedAdmin(fixture, ADMIN_A, 1);
  grant(fixture, ADMIN_A);
  seedDeviceProgress(fixture, ADMIN_A, 1);
  installTestOnlyAckHashGuard(fixture.sqlite);

  const payload = { event_id: event.event_id, generation: event.generation, result_hash: HASH_A };
  const results = await Promise.all([
    postAck(fixture.DB, { acks: [payload] }),
    postAck(fixture.DB, { acks: [payload] }),
  ]);

  assert.deepEqual(results.map(x => x.response.status).sort(), [200, 200]);
  assert.equal(
    fixture.sqlite.prepare("SELECT COUNT(*) AS n FROM app_device_catalog_event_acks WHERE device_id=? AND event_id=?")
      .get(DEVICE_ID, event.event_id).n,
    1,
  );
  assert.equal(ackRow(fixture.sqlite, event.event_id)?.result_hash, HASH_A);
});

test("SQLite-backed Worker fetch: Promise.all different-hash requests serialize; the later conflict is generic 500", async t => {
  const fixture = createSqliteD1ApiShapeAdapter();
  t.after(() => fixture.close());
  const [event] = seedAdmin(fixture, ADMIN_A, 1);
  grant(fixture, ADMIN_A);
  seedDeviceProgress(fixture, ADMIN_A, 1);
  installTestOnlyAckHashGuard(fixture.sqlite);

  const results = await Promise.all([
    postAck(fixture.DB, {
      acks: [{ event_id: event.event_id, generation: event.generation, result_hash: HASH_A }],
    }),
    postAck(fixture.DB, {
      acks: [{ event_id: event.event_id, generation: event.generation, result_hash: HASH_B }],
    }),
  ]);

  assert.deepEqual(results.map(x => x.response.status).sort(), [200, 500]);
  const stored = ackRow(fixture.sqlite, event.event_id);
  assert.ok(stored);
  assert.ok([HASH_A, HASH_B].includes(stored.result_hash));
});

test("SQLite candidate DDL caps catalog generations and rolls back resource writes at JS safe-integer overflow", async t => {
  const fixture = createSqliteD1ApiShapeAdapter();
  t.after(() => fixture.close());
  const { sqlite, DB } = fixture;
  const now = Number(sqlite.prepare("SELECT unixepoch() AS now").get().now);
  const maxSafe = Number.MAX_SAFE_INTEGER;

  sqlite.prepare(`
    INSERT INTO app_admin_catalog_state(admin_user_id,current_generation,updated_at)
    VALUES(?,?,?)
  `).run(ADMIN_A, maxSafe - 1, now);

  sqlite.prepare(`
    INSERT INTO app_admin_catalog_events
      (event_id,admin_user_id,generation,event_kind,resource_type,group_id,node_id,
       payload_json,content_hash,created_at,delete_after)
    VALUES(?,?,?,'upsert','group',?,NULL,NULL,'fixture',?,NULL)
  `).run("evt-max-safe", ADMIN_A, maxSafe, "group-max-safe", now);

  assert.equal(
    sqlite.prepare("SELECT current_generation FROM app_admin_catalog_state WHERE admin_user_id=?")
      .get(ADMIN_A).current_generation,
    maxSafe,
    "MAX_SAFE_INTEGER must remain a valid final generation",
  );

  sqlite.exec("CREATE TABLE test_resource_mutations (id TEXT PRIMARY KEY NOT NULL)");
  const overflowEvent = DB.prepare(`
    INSERT INTO app_admin_catalog_events
      (event_id,admin_user_id,generation,event_kind,resource_type,group_id,node_id,
       payload_json,content_hash,created_at,delete_after)
    VALUES(?,?,?,'upsert','group',?,NULL,NULL,'fixture',?,NULL)
  `).bind("evt-overflow", ADMIN_A, maxSafe + 1, "group-overflow", now);

  await assert.rejects(DB.batch([
    DB.prepare("INSERT INTO test_resource_mutations(id) VALUES(?)").bind("must-rollback"),
    overflowEvent,
  ]), /catalog generation exhausted|CHECK constraint failed|APP_CATALOG_GENERATION_UNSAFE/);

  assert.equal(
    sqlite.prepare("SELECT COUNT(*) AS n FROM test_resource_mutations").get().n,
    0,
    "resource mutation earlier in the same batch must roll back",
  );
  assert.equal(
    sqlite.prepare("SELECT COUNT(*) AS n FROM app_admin_catalog_events WHERE event_id='evt-overflow'").get().n,
    0,
    "overflow event must not be persisted",
  );
  assert.equal(
    sqlite.prepare("SELECT current_generation FROM app_admin_catalog_state WHERE admin_user_id=?")
      .get(ADMIN_A).current_generation,
    maxSafe,
    "catalog generation must remain at MAX_SAFE_INTEGER",
  );

  assert.throws(() => sqlite.prepare(`
    INSERT INTO app_admin_catalog_state(admin_user_id,current_generation,updated_at)
    VALUES('admin-overflow',?,?)
  `).run(maxSafe + 1, now), /CHECK constraint failed/);

  assert.throws(() => sqlite.prepare(`
    INSERT INTO app_device_admin_sync_state
      (device_id,admin_user_id,applied_generation,snapshot_hash,last_applied_at,last_seen_at)
    VALUES(?,?,?,'',NULL,?)
  `).run(DEVICE_ID, ADMIN_A, maxSafe + 1, now), /CHECK constraint failed|applied generation exceeds catalog/);
});
