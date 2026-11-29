-- Candidate-only CARD owner-transfer idempotency schema.
-- Do NOT apply to a real D1 without separate explicit migration approval.
CREATE TABLE IF NOT EXISTS app_card_owner_transfer_requests (
  actor_user_id TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  card_id TEXT NOT NULL,
  target_admin_id TEXT NOT NULL,
  payload_sha256 TEXT NOT NULL CHECK(length(payload_sha256)=64),
  response_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(actor_user_id,idempotency_key)
);
CREATE INDEX IF NOT EXISTS ix_card_owner_transfer_requests_card_created
  ON app_card_owner_transfer_requests(card_id,created_at);
