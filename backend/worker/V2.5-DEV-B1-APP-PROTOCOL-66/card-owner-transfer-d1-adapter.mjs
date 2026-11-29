import {
  buildCardOwnerTransferStatements,
  canonicalCardOwnerTransferPayload,
} from "./card-owner-transfer-sql-plan.mjs";

const ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const KEY_RE = /^[A-Za-z0-9._:-]{8,128}$/;
const HASH_RE = /^[a-f0-9]{64}$/;

async function sha256Hex(value) {
  if (!globalThis.crypto?.subtle) throw new Error("WEB_CRYPTO_UNAVAILABLE");
  const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map(v => v.toString(16).padStart(2, "0")).join("");
}

function validSavedResponse(row, digest, cardId, toAdminId) {
  if (!row || row.payload_sha256 !== digest || row.card_id !== cardId ||
      row.to_admin_user_id !== toAdminId) return null;
  let saved;
  try { saved = JSON.parse(row.response_json); } catch { return null; }
  if (!saved || saved.card_id !== cardId ||
      saved.from_admin_id !== row.from_admin_user_id ||
      saved.to_admin_id !== toAdminId ||
      !Number.isInteger(saved.revoked_mapping_count) ||
      saved.revoked_mapping_count < 0 || saved.revoked_mapping_count > 100) return null;
  return { ok: true, ...saved, idempotent: true };
}

export function createCardOwnerTransferD1Adapter({ db }) {
  if (!db || typeof db.prepare !== "function" || typeof db.batch !== "function") {
    throw new TypeError("CARD_OWNER_TRANSFER_D1_ADAPTER_REQUIRED");
  }

  async function findRequest(actorId, idempotencyKey) {
    return db.prepare(`SELECT actor_user_id, from_admin_user_id, idempotency_key,
        card_id, to_admin_user_id, payload_sha256, response_json
      FROM app_card_owner_transfer_requests
      WHERE actor_user_id = ? AND idempotency_key = ?
      LIMIT 1`).bind(actorId, idempotencyKey).first();
  }

  async function recover(input, digest) {
    try {
      const prior = await findRequest(input.actorId, input.idempotencyKey);
      if (!prior) return null;
      if (prior.card_id !== input.cardId || prior.to_admin_user_id !== input.toAdminId) {
        return { ok: false, code: "IDEMPOTENCY_CONFLICT", status: 409 };
      }
      const saved = validSavedResponse(prior, digest, input.cardId, input.toAdminId);
      return saved || { ok: false, code: "IDEMPOTENCY_RECORD_INVALID", status: 503 };
    } catch {
      return { ok: false, code: "IDEMPOTENCY_RECOVERY_UNAVAILABLE", status: 503 };
    }
  }

  return Object.freeze({
    async transfer({ actorId, cardId, toAdminId, requestId, idempotencyKey }) {
      if (!ID_RE.test(actorId || "") || !ID_RE.test(cardId || "") ||
          !ID_RE.test(toAdminId || "") || typeof requestId !== "string" ||
          !requestId.trim() || requestId.length > 80 || !KEY_RE.test(idempotencyKey || "")) {
        return { ok: false, code: "INVALID_CARD_OWNER_TRANSFER", status: 400 };
      }

      let prior;
      try { prior = await findRequest(actorId, idempotencyKey); }
      catch { return { ok: false, code: "IDEMPOTENCY_READ_UNAVAILABLE", status: 503 }; }
      if (prior) {
        if (prior.card_id !== cardId || prior.to_admin_user_id !== toAdminId) {
          return { ok: false, code: "IDEMPOTENCY_CONFLICT", status: 409 };
        }
        const canonical = canonicalCardOwnerTransferPayload(cardId, prior.from_admin_user_id, toAdminId);
        const digest = await sha256Hex(canonical);
        return validSavedResponse(prior, digest, cardId, toAdminId) ||
          { ok: false, code: "IDEMPOTENCY_RECORD_INVALID", status: 503 };
      }

      let card;
      let target;
      let mappingRows;
      try {
        card = await db.prepare(`SELECT id, admin_user_id, status
          FROM app_cards WHERE id = ? LIMIT 1`).bind(cardId).first();
        if (!card || card.id !== cardId || !ID_RE.test(card.admin_user_id || "")) {
          return { ok: false, code: "CARD_NOT_FOUND", status: 404 };
        }
        if (card.admin_user_id === toAdminId) {
          return { ok: false, code: "CARD_ALREADY_OWNED_BY_TARGET", status: 409 };
        }
        target = await db.prepare(`SELECT id, role, status
          FROM app_users WHERE id = ? LIMIT 1`).bind(toAdminId).first();
        if (!target) return { ok: false, code: "TARGET_ADMIN_NOT_FOUND", status: 404 };
        if (target.role !== "user" || target.status !== "active") {
          return { ok: false, code: "TARGET_ADMIN_NOT_ACTIVE", status: 409 };
        }
        const result = await db.prepare(`SELECT m.id, m.card_id, m.admin_user_id,
            m.group_id, m.status, g.admin_user_id AS group_admin_user_id, g.mode AS group_mode
          FROM app_card_group_mappings m
          JOIN app_groups g ON g.id = m.group_id
          WHERE m.admin_user_id = ? AND m.card_id = ? AND m.status = 'active'
          ORDER BY m.group_id ASC`).bind(card.admin_user_id, cardId).all();
        mappingRows = Array.isArray(result?.results) ? result.results : null;
      } catch {
        return { ok: false, code: "CARD_OWNER_TRANSFER_STATE_UNAVAILABLE", status: 503 };
      }
      if (!mappingRows || mappingRows.length > 100 ||
          mappingRows.some(row => row.admin_user_id !== card.admin_user_id ||
            row.card_id !== cardId || row.status !== "active" ||
            row.group_admin_user_id !== card.admin_user_id || row.group_mode !== "card")) {
        return { ok: false, code: "CARD_OWNER_TRANSFER_MAPPING_STATE_INVALID", status: 503 };
      }

      const fromAdminId = card.admin_user_id;
      let digest;
      try {
        digest = await sha256Hex(canonicalCardOwnerTransferPayload(cardId, fromAdminId, toAdminId));
      } catch {
        return { ok: false, code: "CRYPTO_UNAVAILABLE", status: 503 };
      }
      const makeIds = prefix => mappingRows.map(() => {
        if (typeof globalThis.crypto?.randomUUID !== "function") throw new Error("WEB_CRYPTO_UNAVAILABLE");
        return prefix + globalThis.crypto.randomUUID().replace(/-/g, "");
      });
      let statements;
      try {
        statements = buildCardOwnerTransferStatements(db, {
          actorId, fromAdminId, toAdminId, cardId, requestId, idempotencyKey,
          payloadSha256: digest, activeMappings: mappingRows,
          historyEventIds: makeIds("cgh_"), catalogEventIds: makeIds("evt_"),
        });
      } catch {
        return { ok: false, code: "CARD_OWNER_TRANSFER_PLAN_INVALID", status: 503 };
      }

      try {
        const results = await db.batch(statements);
        const last = Array.isArray(results) ? results[results.length - 1] : null;
        const row = Array.isArray(last?.results) ? last.results[0] : null;
        if (!row || row.id !== cardId || row.admin_user_id !== toAdminId) {
          return { ok: false, code: "CARD_OWNER_TRANSFER_RESULT_INVALID", status: 503 };
        }
        return {
          ok: true, card_id: cardId, from_admin_id: fromAdminId,
          to_admin_id: toAdminId, revoked_mapping_count: mappingRows.length,
        };
      } catch (error) {
        const recovered = await recover({ actorId, cardId, toAdminId, idempotencyKey }, digest);
        if (recovered) return recovered;
        if (/assert-failed|malformed JSON|CARD_OWNER|CARD_GROUP/i.test(String(error?.message || ""))) {
          return { ok: false, code: "CARD_OWNER_OR_MAPPING_CONFLICT", status: 409 };
        }
        return { ok: false, code: "CARD_OWNER_TRANSFER_BATCH_ABORTED", status: 503 };
      }
    },
  });
}
