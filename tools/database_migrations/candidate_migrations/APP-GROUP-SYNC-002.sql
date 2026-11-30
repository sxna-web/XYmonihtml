-- Candidate-only A+B lifecycle model v2.
-- Replaces the v1 per-device resource-state design conceptually; v1 is retained as history.
-- SQLite/D1 syntax candidate only. Do NOT apply to any real D1 without explicit approval.
-- All timestamps are Unix seconds supplied by Worker server time.

CREATE TABLE IF NOT EXISTS app_admin_catalog_state (
    admin_user_id TEXT PRIMARY KEY NOT NULL,
    current_generation INTEGER NOT NULL DEFAULT 0 CHECK (current_generation BETWEEN 0 AND 9007199254740991),
    updated_at INTEGER NOT NULL
);

-- Append-only event log: one monotonically increasing generation per admin/event.
-- A tombstone is an event, never an in-place mutation of the resource's previous row.
CREATE TABLE IF NOT EXISTS app_admin_catalog_events (
    event_id TEXT PRIMARY KEY NOT NULL,
    admin_user_id TEXT NOT NULL,
    generation INTEGER NOT NULL CHECK (generation BETWEEN 1 AND 9007199254740991),
    event_kind TEXT NOT NULL CHECK (event_kind IN ('upsert', 'tombstone')),
    resource_type TEXT NOT NULL CHECK (resource_type IN ('group', 'node')),
    group_id TEXT NOT NULL,
    node_id TEXT,
    payload_json TEXT,
    content_hash TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    delete_after INTEGER,
    UNIQUE (admin_user_id, generation),
    UNIQUE (event_id, admin_user_id, generation),
    FOREIGN KEY (admin_user_id) REFERENCES app_admin_catalog_state(admin_user_id),
    CHECK (
        (resource_type = 'group' AND node_id IS NULL)
        OR (resource_type = 'node' AND node_id IS NOT NULL)
    ),
    CHECK (
        (event_kind = 'upsert' AND delete_after IS NULL)
        OR (event_kind = 'tombstone' AND delete_after IS NOT NULL AND delete_after = created_at + 86400)
    )
);

-- Per-device progress is separate from the admin-wide catalog generation.
CREATE TABLE IF NOT EXISTS app_device_admin_sync_state (
    device_id TEXT NOT NULL,
    admin_user_id TEXT NOT NULL,
    applied_generation INTEGER NOT NULL DEFAULT 0 CHECK (applied_generation BETWEEN 0 AND 9007199254740991),
    snapshot_hash TEXT NOT NULL DEFAULT '',
    last_applied_at INTEGER,
    last_seen_at INTEGER NOT NULL,
    PRIMARY KEY (device_id, admin_user_id),
    FOREIGN KEY (admin_user_id) REFERENCES app_admin_catalog_state(admin_user_id)
);

-- ACK is per device and per tombstone event, not a single generation watermark.
-- The composite FK prevents cross-admin or wrong-generation ACK references.
CREATE TABLE IF NOT EXISTS app_device_catalog_event_acks (
    device_id TEXT NOT NULL,
    event_id TEXT NOT NULL,
    admin_user_id TEXT NOT NULL,
    generation INTEGER NOT NULL CHECK (generation BETWEEN 1 AND 9007199254740991),
    acked_at INTEGER NOT NULL,
    result_hash TEXT NOT NULL DEFAULT '',
    PRIMARY KEY (device_id, event_id),
    FOREIGN KEY (event_id, admin_user_id, generation)
        REFERENCES app_admin_catalog_events(event_id, admin_user_id, generation)
);

CREATE INDEX IF NOT EXISTS ix_app_catalog_events_admin_generation
    ON app_admin_catalog_events(admin_user_id, generation);

CREATE INDEX IF NOT EXISTS ix_app_catalog_events_admin_tombstone
    ON app_admin_catalog_events(admin_user_id, event_kind, delete_after, generation);

CREATE INDEX IF NOT EXISTS ix_app_device_sync_admin_seen
    ON app_device_admin_sync_state(admin_user_id, last_seen_at);

CREATE INDEX IF NOT EXISTS ix_app_device_event_acks_event
    ON app_device_catalog_event_acks(event_id, admin_user_id, generation);

-- Guard generation allocation and advance the admin-wide counter atomically.
CREATE TRIGGER IF NOT EXISTS trg_app_catalog_event_generation_guard
BEFORE INSERT ON app_admin_catalog_events
BEGIN
    SELECT CASE
        WHEN NOT EXISTS (
            SELECT 1 FROM app_admin_catalog_state WHERE admin_user_id = NEW.admin_user_id
        ) THEN RAISE(ABORT, 'catalog state missing')
    END;
    SELECT CASE
        WHEN (
            SELECT current_generation
              FROM app_admin_catalog_state
             WHERE admin_user_id = NEW.admin_user_id
        ) >= 9007199254740991 THEN RAISE(ABORT, 'catalog generation exhausted')
    END;
    SELECT CASE
        WHEN NEW.generation != (
            SELECT current_generation + 1
              FROM app_admin_catalog_state
             WHERE admin_user_id = NEW.admin_user_id
        ) THEN RAISE(ABORT, 'catalog generation must increment by one')
    END;
END;

CREATE TRIGGER IF NOT EXISTS trg_app_catalog_event_advance_generation
AFTER INSERT ON app_admin_catalog_events
BEGIN
    UPDATE app_admin_catalog_state
       SET current_generation = NEW.generation,
           updated_at = NEW.created_at
     WHERE admin_user_id = NEW.admin_user_id;
END;

-- Event and ACK history is append-only; corrections are new events/records.
CREATE TRIGGER IF NOT EXISTS trg_app_catalog_events_no_update
BEFORE UPDATE ON app_admin_catalog_events
BEGIN
    SELECT RAISE(ABORT, 'catalog events are append-only');
END;
CREATE TRIGGER IF NOT EXISTS trg_app_catalog_events_no_delete
BEFORE DELETE ON app_admin_catalog_events
BEGIN
    SELECT RAISE(ABORT, 'catalog events are append-only');
END;

-- A device may ACK only a tombstone it has applied, and only after server deadline.
CREATE TRIGGER IF NOT EXISTS trg_app_device_event_ack_validate
BEFORE INSERT ON app_device_catalog_event_acks
BEGIN
    SELECT CASE
        WHEN NOT EXISTS (
            SELECT 1
              FROM app_admin_catalog_events e
              JOIN app_device_admin_sync_state s
                ON s.device_id = NEW.device_id
               AND s.admin_user_id = NEW.admin_user_id
             WHERE e.event_id = NEW.event_id
               AND e.admin_user_id = NEW.admin_user_id
               AND e.generation = NEW.generation
               AND e.event_kind = 'tombstone'
               AND NEW.acked_at >= e.delete_after
               AND s.applied_generation >= NEW.generation
        ) THEN RAISE(ABORT, 'ACK requires applied tombstone after deadline')
    END;
END;
CREATE TRIGGER IF NOT EXISTS trg_app_device_event_acks_no_update
BEFORE UPDATE ON app_device_catalog_event_acks
BEGIN
    SELECT RAISE(ABORT, 'device event ACKs are append-only');
END;
CREATE TRIGGER IF NOT EXISTS trg_app_device_event_acks_no_delete
BEFORE DELETE ON app_device_catalog_event_acks
BEGIN
    SELECT RAISE(ABORT, 'device event ACKs are append-only');
END;

-- Applied progress cannot claim a generation newer than the admin catalog.
CREATE TRIGGER IF NOT EXISTS trg_app_device_sync_generation_guard_insert
BEFORE INSERT ON app_device_admin_sync_state
BEGIN
    SELECT CASE
        WHEN NOT EXISTS (
            SELECT 1 FROM app_admin_catalog_state c
             WHERE c.admin_user_id = NEW.admin_user_id
               AND NEW.applied_generation <= c.current_generation
        ) THEN RAISE(ABORT, 'applied generation exceeds catalog')
    END;
END;
CREATE TRIGGER IF NOT EXISTS trg_app_device_sync_generation_guard_update
BEFORE UPDATE OF applied_generation, admin_user_id ON app_device_admin_sync_state
BEGIN
    SELECT CASE
        WHEN NOT EXISTS (
            SELECT 1 FROM app_admin_catalog_state c
             WHERE c.admin_user_id = NEW.admin_user_id
               AND NEW.applied_generation <= c.current_generation
        ) THEN RAISE(ABORT, 'applied generation exceeds catalog')
    END;
END;

CREATE TRIGGER IF NOT EXISTS trg_app_catalog_state_generation_guard
BEFORE UPDATE OF current_generation ON app_admin_catalog_state
WHEN NEW.current_generation != OLD.current_generation + 1
BEGIN
    SELECT RAISE(ABORT, 'catalog state generation must advance by one');
END;

CREATE TRIGGER IF NOT EXISTS trg_app_catalog_state_no_delete
BEFORE DELETE ON app_admin_catalog_state
BEGIN
    SELECT RAISE(ABORT, 'catalog state is retained');
END;

CREATE TRIGGER IF NOT EXISTS trg_app_device_sync_no_generation_rollback
BEFORE UPDATE OF applied_generation ON app_device_admin_sync_state
WHEN NEW.applied_generation < OLD.applied_generation
BEGIN
    SELECT RAISE(ABORT, 'device applied generation cannot move backwards');
END;


-- Batch 760: protect H2 same-generation receipt identity and H3 ACK result identity.
-- Exact replay is idempotent; same key with different immutable evidence fails closed.
CREATE TRIGGER IF NOT EXISTS trg_app_device_sync_same_generation_hash_guard
BEFORE UPDATE OF applied_generation, snapshot_hash ON app_device_admin_sync_state
WHEN NEW.applied_generation = OLD.applied_generation
 AND NEW.snapshot_hash IS NOT OLD.snapshot_hash
BEGIN
  SELECT RAISE(ABORT, 'H2_RECEIPT_HASH_CONFLICT');
END;

CREATE TRIGGER IF NOT EXISTS trg_app_device_sync_same_generation_identity_guard
BEFORE INSERT ON app_device_admin_sync_state
WHEN EXISTS (
  SELECT 1 FROM app_device_admin_sync_state old
   WHERE old.device_id = NEW.device_id
     AND old.admin_user_id = NEW.admin_user_id
     AND old.applied_generation = NEW.applied_generation
     AND old.snapshot_hash IS NOT NEW.snapshot_hash
)
BEGIN
  SELECT RAISE(ABORT, 'H2_RECEIPT_HASH_CONFLICT');
END;

CREATE TRIGGER IF NOT EXISTS trg_app_device_event_ack_result_hash_guard
BEFORE INSERT ON app_device_catalog_event_acks
WHEN EXISTS (
  SELECT 1 FROM app_device_catalog_event_acks old
   WHERE old.device_id = NEW.device_id
     AND old.event_id = NEW.event_id
     AND (
       old.admin_user_id IS NOT NEW.admin_user_id
       OR old.generation IS NOT NEW.generation
       OR old.result_hash IS NOT NEW.result_hash
     )
)
BEGIN
  SELECT RAISE(ABORT, 'H3_ACK_RESULT_HASH_CONFLICT');
END;
