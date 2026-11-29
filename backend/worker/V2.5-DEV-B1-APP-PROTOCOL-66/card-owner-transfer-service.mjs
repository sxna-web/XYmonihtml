import {
  buildCardOwnerTransferStatements,
  canonicalCardOwnerTransferPayload,
} from "./card-owner-transfer-sql-plan.mjs";

const ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const KEY_RE = /^[A-Za-z0-9._:-]{8,128}$/;

async function sha256Hex(value) {
  if (!globalThis.crypto?.subtle) throw new Error("WEB_CRYPTO_UNAVAILABLE");
  const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map(v => v.toString(16).padStart(2, "0")).join("");
}

function safeResult(row, idempotent = false) {
  if (!row || !ID_RE.test(row.card_id || "") ||
      !ID_RE.test(row.from_admin_id || "") || !ID_RE.test(row.to_admin_id || "") ||
      !Number.isInteger(row.revoked_mapping_count) || row.revoked_mapping_count < 0 ||
      row.revoked_mapping_count > 100) return null;
  return {
    ok: true,
    cardId: row.card_id,
    fromAdminId: row.from_admin_id,
    toAdminId: row.to_admin_id,
    revokedMappingCount: row.revoked_mapping_count,
    idempotent,
  };
}

export function createCardOwnerTransferService({ db }) {
  if (!db || typeof db.prepare !== "function" || typeof db.batch !== "function") {
    throw new TypeError("CARD_OWNER_TRANSFER_D1_REQUIRED");
  }

  async function findRequest(actorId, key) {
    return db.prepare(`SELECT from_admin_user_id, card_id, to_admin_user_id,
        payload_sha256, response_json
      FROM app_card_owner_transfer_requests
      WHERE actor_user_id = ? AND idempotency_key = ?
      LIMIT 1`).bind(actorId, key).first();
  }

  async function replay(actorId, cardId, toAdminId, key, knownFrom = null) {
    const prior = await findRequest(actorId, key);
    if (!prior) return null;
    if (prior.card_id !== cardId || prior.to_admin_user_id !== toAdminId ||
        (knownFrom && prior.from_admin_user_id !== knownFrom)) {
      return { ok: false, status: 409, code: "IDEMPOTENCY_CONFLICT" };
    }
    const canonical = canonicalCardOwnerTransferPayload(cardId, prior.from_admin_user_id, toAdminId);
    const digest = await sha256Hex(canonical);
    if (prior.payload_sha256 !== digest) return { ok: false, status: 409, code: "IDEMPOTENCY_CONFLICT" };
    let parsed;
    try { parsed = JSON.parse(prior.response_json); } catch {
      return { ok: false, status: 503, code: "IDEMPOTENCY_RECORD_INVALID" };
    }
    const result = safeResult(parsed, true);
    return result || { ok: false, status: 503, code: "IDEMPOTENCY_RECORD_INVALID" };
  }

  return Object.freeze({
    async transfer({ actorId, cardId, toAdminId, idempotencyKey, requestId }) {
      if (!ID_RE.test(actorId || "") || !ID_RE.test(cardId || "") ||
          !ID_RE.test(toAdminId || "") || !KEY_RE.test(idempotencyKey || "") ||
          typeof requestId !== "string" || !requestId.trim() || requestId.length > 80) {
        return { ok: false, status: 400, code: "INVALID_CARD_OWNER_TRANSFER" };
      }

      try {
        const prior = await replay(actorId, cardId, toAdminId, idempotencyKey);
        if (prior) return prior;
      } catch {
        return { ok: false, status: 503, code: "IDEMPOTENCY_READ_UNAVAILABLE" };
      }

      let card, target, mappings;
      try {
        card = await db.prepare("SELECT id, admin_user_id, status FROM app_cards WHERE id = ? LIMIT 1")
          .bind(cardId).first();
        if (!card || !ID_RE.test(card.admin_user_id || "")) {
          return { ok: false, status: 404, code: "CARD_NOT_FOUND" };
        }
        if (card.admin_user_id === toAdminId) {
          return { ok: false, status: 409, code: "CARD_ALREADY_OWNED_BY_TARGET" };
        }
        target = await db.prepare("SELECT id, role, status FROM app_users WHERE id = ? LIMIT 1")
          .bind(toAdminId).first();
        if (!target || target.id !== toAdminId || target.status !== "active" || target.role !== "user") {
          return { ok: false, status: 409, code: "TARGET_ADMIN_NOT_ACTIVE" };
        }
        const result = await db.prepare(`SELECT m.id, m.card_id, m.admin_user_id, m.group_id, m.status,
            g.admin_user_id AS group_admin_user_id, g.mode AS group_mode
          FROM app_card_group_mappings m
          JOIN app_groups g ON g.id = m.group_id
          WHERE m.admin_user_id = ? AND m.card_id = ? AND m.status = 'active'
          ORDER BY m.group_id ASC`).bind(card.admin_user_id, cardId).all();
        mappings = Array.isArray(result?.results) ? result.results : null;
        if (!mappings || mappings.length > 100 ||
            mappings.some(row => row.admin_user_id !== card.admin_user_id ||
              row.card_id !== cardId || row.status !== "active" ||
              row.group_admin_user_id !== card.admin_user_id || row.group_mode !== "card" ||
              !ID_RE.test(row.group_id || "")) ||
            new Set(mappings.map(row => row.group_id)).size !== mappings.length) {
          return { ok: false, status: 503, code: "CARD_MAPPING_STATE_INVALID" };
        }
      } catch {
        return { ok: false, status: 503, code: "CARD_OWNER_TRANSFER_READ_UNAVAILABLE" };
      }

      const fromAdminId = card.admin_user_id;
      let digest;
      try {
        digest = await sha256Hex(canonicalCardOwnerTransferPayload(cardId, fromAdminId, toAdminId));
      } catch {
        return { ok: false, status: 503, code: "CRYPTO_UNAVAILABLE" };
      }
      const makeIds = prefix => mappings.map(() => {
        if (typeof globalThis.crypto?.randomUUID !== "function") throw new Error("WEB_CRYPTO_UNAVAILABLE");
        return prefix + globalThis.crypto.randomUUID().replace(/-/g, "");
      });
      let statements;
      try {
        statements = buildCardOwnerTransferStatements(db, {
          actorId, fromAdminId, toAdminId, cardId, requestId, idempotencyKey,
          payloadSha256: digest, activeMappings: mappings,
          historyEventIds: makeIds("cgh_"), catalogEventIds: makeIds("evt_"),
        });
      } catch {
        return { ok: false, status: 503, code: "CARD_OWNER_TRANSFER_PLAN_INVALID" };
      }

      try {
        const results = await db.batch(statements);
        const last = Array.isArray(results) ? results[results.length - 1] : null;
        const rows = Array.isArray(last?.results) ? last.results : [];
        if (rows.length !== 1 || rows[0].id !== cardId || rows[0].admin_user_id !== toAdminId) {
          return { ok: false, status: 503, code: "CARD_OWNER_TRANSFER_RESULT_INVALID" };
        }
        return {
          ok: true, cardId, fromAdminId, toAdminId,
          revokedMappingCount: mappings.length, idempotent: false,
        };
      } catch {
        try {
          const recovered = await replay(actorId, cardId, toAdminId, idempotencyKey, fromAdminId);
          if (recovered) return recovered;
        } catch {
          return { ok: false, status: 503, code: "CARD_OWNER_TRANSFER_RECOVERY_UNAVAILABLE" };
        }
        return { ok: false, status: 409, code: "CARD_OWNER_TRANSFER_CONFLICT" };
      }
    },
  });
}
