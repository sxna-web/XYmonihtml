-- ISOLATED CANDIDATE FIXTURE ONLY. Not a production migration; never run against D1.
PRAGMA foreign_keys = OFF; -- Candidate schema deliberately has no FK constraints.

CREATE TABLE IF NOT EXISTS app_cards (
  id TEXT PRIMARY KEY,
  admin_user_id TEXT NOT NULL,
  status TEXT NOT NULL,
  manual_disabled INTEGER NOT NULL DEFAULT 0,
  expires_at TEXT
);

CREATE TABLE IF NOT EXISTS app_users (
  id TEXT PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'active',
  role TEXT NOT NULL DEFAULT 'user'
);

CREATE TABLE IF NOT EXISTS user_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  acting_as_user_id TEXT,
  expires_at TEXT NOT NULL,
  revoked_at TEXT
);

CREATE TABLE IF NOT EXISTS app_entitlements (
  id TEXT PRIMARY KEY,
  admin_user_id TEXT NOT NULL,
  device_id TEXT NOT NULL,
  card_id TEXT NOT NULL,
  starts_at TEXT,
  expires_at TEXT,
  purge_at TEXT,
  status TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_candidate_entitlements_card_owner
  ON app_entitlements(card_id,admin_user_id);

CREATE TABLE IF NOT EXISTS app_free_grants (
  device_id TEXT NOT NULL,
  admin_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(device_id,admin_user_id)
);

CREATE TABLE IF NOT EXISTS app_groups (
  id TEXT PRIMARY KEY,
  admin_user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  mode TEXT NOT NULL,
  sort INTEGER NOT NULL DEFAULT 0,
  enabled INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS admin_vip_activations (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('trial','formal')),
  starts_at TEXT NOT NULL,
  ends_at TEXT NOT NULL
);


CREATE TABLE IF NOT EXISTS admin_audit_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_user_id TEXT NOT NULL,
  effective_user_id TEXT NOT NULL,
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  request_id TEXT NOT NULL,
  before_json TEXT NOT NULL,
  after_json TEXT NOT NULL,
  result TEXT NOT NULL,
  reason TEXT NOT NULL,
  detail TEXT NOT NULL
);
