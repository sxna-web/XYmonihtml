-- Candidate-only APP dynamic group lifecycle metadata.
-- This SQL is for isolated SQLite syntax/invariant tests only.
-- It is NOT approved for Cloudflare D1 execution or production deployment.

CREATE TABLE IF NOT EXISTS app_group_sync_state (
    device_id TEXT NOT NULL,
    admin_user_id TEXT NOT NULL,
    generation INTEGER NOT NULL DEFAULT 0 CHECK (generation >= 0),
    acked_generation INTEGER NOT NULL DEFAULT 0 CHECK (acked_generation >= 0),
    snapshot_hash TEXT NOT NULL DEFAULT '',
    last_synced_at INTEGER,
    last_ack_at INTEGER,
    PRIMARY KEY (device_id, admin_user_id),
    CHECK (acked_generation <= generation)
);

CREATE TABLE IF NOT EXISTS app_group_sync_items (
    device_id TEXT NOT NULL,
    admin_user_id TEXT NOT NULL,
    resource_key TEXT NOT NULL,
    resource_type TEXT NOT NULL CHECK (resource_type IN ('group', 'node')),
    group_id TEXT NOT NULL,
    node_id TEXT,
    content_hash TEXT NOT NULL DEFAULT '',
    generation INTEGER NOT NULL CHECK (generation >= 0),
    state TEXT NOT NULL DEFAULT 'active'
        CHECK (state IN ('active', 'pending_delete', 'acknowledged')),
    tombstone_id TEXT,
    created_at INTEGER NOT NULL,
    delete_after INTEGER,
    acknowledged_at INTEGER,
    PRIMARY KEY (device_id, admin_user_id, resource_key),
    CHECK (
        (resource_type = 'group' AND node_id IS NULL)
        OR (resource_type = 'node' AND node_id IS NOT NULL)
    ),
    CHECK (
        (state = 'active' AND tombstone_id IS NULL AND delete_after IS NULL AND acknowledged_at IS NULL)
        OR (state = 'pending_delete' AND tombstone_id IS NOT NULL AND delete_after IS NOT NULL AND acknowledged_at IS NULL)
        OR (state = 'acknowledged' AND tombstone_id IS NOT NULL AND delete_after IS NOT NULL AND acknowledged_at IS NOT NULL)
    )
);

CREATE UNIQUE INDEX IF NOT EXISTS ux_app_group_sync_items_tombstone
    ON app_group_sync_items(tombstone_id)
    WHERE tombstone_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS ix_app_group_sync_items_pending
    ON app_group_sync_items(device_id, admin_user_id, state, delete_after);

CREATE INDEX IF NOT EXISTS ix_app_group_sync_items_group
    ON app_group_sync_items(device_id, admin_user_id, group_id, resource_type);

CREATE INDEX IF NOT EXISTS ix_app_group_sync_state_admin
    ON app_group_sync_state(admin_user_id, device_id);
