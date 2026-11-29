-- Candidate-only A+B lifecycle model v2.
-- Replaces the v1 per-device resource-state design conceptually; v1 is retained as history.
-- SQLite/D1 syntax candidate only. Do NOT apply to any real D1 without explicit approval.
-- All timestamps are Unix seconds supplied by Worker server time.

CREATE TABLE IF NOT EXISTS app_admin_catalog_state (
    admin_user_id TEXT PRIMARY KEY NOT NULL,
    current_generation INTEGER NOT NULL DEFAULT 0 CHECK (current_generation >= 0),
    updated_at INTEGER NOT NULL
);

-- Append-only event log: one monotonically increasing generation per admin/event.
-- A tombstone is an event, never an in-place mutation of the resource's previous row.
CREATE TABLE IF NOT EXISTS app_admin_catalog_events (
    event_id TEXT PRIMARY KEY NOT NULL,
    admin_user_id TEXT NOT NULL,
    generation INTEGER NOT NULL CHECK (generation > 0),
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
    applied_generation INTEGER NOT NULL DEFAULT 0 CHECK (applied_generation >= 0),
    snapshot_hash TEXT NOT NULL DEFAULT '',
    last_applied_at INTEGER,
    last_seen_at INTEGER NOT NULL,
    PRIMARY KEY (device_id, admin_user_id)
);

-- ACK is per device and per tombstone event, not a single generation watermark.
-- The composite FK prevents cross-admin or wrong-generation ACK references.
CREATE TABLE IF NOT EXISTS app_device_catalog_event_acks (
    device_id TEXT NOT NULL,
    event_id TEXT NOT NULL,
    admin_user_id TEXT NOT NULL,
    generation INTEGER NOT NULL CHECK (generation > 0),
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
