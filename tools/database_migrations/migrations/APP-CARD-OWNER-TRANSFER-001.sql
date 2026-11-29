-- Candidate-only idempotency ledger for privileged APP card owner transfer.
-- Depends on APP-GROUP-SYNC-002 and Protocol66 CARD mapping/history candidate schema.
-- SQLite syntax test only. Do NOT execute against a real D1 without explicit approval.

CREATE TABLE IF NOT EXISTS app_card_owner_transfer_requests (
    actor_user_id TEXT NOT NULL,
    from_admin_user_id TEXT NOT NULL,
    idempotency_key TEXT NOT NULL,
    card_id TEXT NOT NULL,
    to_admin_user_id TEXT NOT NULL,
    payload_sha256 TEXT NOT NULL CHECK (
        length(payload_sha256) = 64 AND payload_sha256 NOT GLOB '*[^0-9a-f]*'
    ),
    response_json TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (actor_user_id, idempotency_key),
    CHECK (from_admin_user_id <> to_admin_user_id)
);

CREATE INDEX IF NOT EXISTS ix_app_card_owner_transfer_requests_card
    ON app_card_owner_transfer_requests(from_admin_user_id, card_id, created_at DESC);

CREATE TRIGGER IF NOT EXISTS app_card_owner_transfer_requests_no_update
BEFORE UPDATE ON app_card_owner_transfer_requests
BEGIN
    SELECT RAISE(ABORT, 'CARD_OWNER_TRANSFER_REQUEST_APPEND_ONLY');
END;

CREATE TRIGGER IF NOT EXISTS app_card_owner_transfer_requests_no_delete
BEFORE DELETE ON app_card_owner_transfer_requests
BEGIN
    SELECT RAISE(ABORT, 'CARD_OWNER_TRANSFER_REQUEST_APPEND_ONLY');
END;
