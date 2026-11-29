import {
  buildCardOwnerTransferStatements,
  canonicalOwnerTransferPayload,
} from "./card-owner-transfer-sql-plan.mjs";

const ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const KEY_RE = /^[A-Za-z0-9._:-]{8,128}$/;
const rows = result => Array.isArray(result?.results) ? result.results : [];

async function sha256Hex(value) {
  if (!globalThis.crypto?.subtle) throw new Error("WEB_CRYPTO_UNAVAILABLE");
  const bytes = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(bytes)].map(x => x.toString(16).padStart(2, "0")).join("");
}
function newId(prefix) {
  if (typeof globalThis.crypto?.randomUUID !== "function") throw new Error("WEB_CRYPTO_UNAVAILABLE");
  return prefix + globalThis.crypto.randomUUID().replaceAll("-", "");
}
function normalizeEntitlement(row) {
  return {
    id: row.id, admin_user_id: row.admin_user_id, device_id: row.device_id,
    starts_at: row.starts_at ?? null, expires_at: row.expires_at ?? null,
    purge_at: row.purge_at ?? null, status: row.status,
  };
}

export function createCardOwnerTransferAdapter({ db }) {
  if (!db || typeof db.prepare !== "function" || typeof db.batch !== "function") {
    throw new TypeError("CARD_OWNER_TRANSFER_DB_REQUIRED");
  }

  async function readRequest(actorId, key) {
    return db.prepare(`SELECT payload_sha256,response_json FROM app_card_owner_transfer_requests
      WHERE actor_user_id=? AND idempotency_key=? LIMIT 1`).bind(actorId, key).first();
  }

  function replay(record, digest) {
    if (!record) return null;
    if (record.payload_sha256 !== digest) return { ok: false, status: 409, code: "IDEMPOTENCY_CONFLICT" };
    let result;
    try { result = JSON.parse(record.response_json); } catch {
      return { ok: false, status: 503, code: "IDEMPOTENCY_RECORD_INVALID" };
    }
    if (!result || result.ok !== true || typeof result.cardId !== "string" ||
        typeof result.oldAdminId !== "string" || typeof result.newAdminId !== "string" ||
        !Number.isInteger(result.entitlementCount) || !Number.isInteger(result.revokedMappingCount)) {
      return { ok: false, status: 503, code: "IDEMPOTENCY_RECORD_INVALID" };
    }
    return { ...result, idempotent: true };
  }

  return Object.freeze({
    async transfer({ actorId, sessionId, requestId, idempotencyKey, cardId, targetAdminId }) {
      if (![actorId, sessionId, requestId, cardId, targetAdminId].every(v => ID_RE.test(v || "")) ||
          !KEY_RE.test(idempotencyKey || "")) {
        return { ok: false, status: 400, code: "INVALID_CARD_OWNER_TRANSFER" };
      }

      let payloadSha256;
      try {
        payloadSha256 = await sha256Hex(canonicalOwnerTransferPayload(cardId, targetAdminId));
      } catch {
        return { ok: false, status: 503, code: "CRYPTO_UNAVAILABLE" };
      }

      try {
        const prior = await readRequest(actorId, idempotencyKey);
        if (prior) return replay(prior, payloadSha256);
      } catch {
        return { ok: false, status: 503, code: "OWNER_TRANSFER_IDEMPOTENCY_UNAVAILABLE" };
      }

      const requiredTables = [
        "app_cards", "app_users", "user_sessions", "app_entitlements",
        "app_groups", "app_card_group_mappings", "app_card_group_mapping_history",
        "app_admin_catalog_state", "app_admin_catalog_events",
        "app_card_owner_transfer_requests", "admin_audit_events",
      ];
      try {
        const tableResult = await db.prepare(
          "SELECT name FROM sqlite_master WHERE type='table' AND name IN (" +
          requiredTables.map(() => "?").join(",") + ")",
        ).bind(...requiredTables).all();
        const present = new Set(rows(tableResult).map(x => x.name));
        const missing = requiredTables.filter(x => !present.has(x));
        if (missing.length) return { ok: false, status: 503, code: "OWNER_TRANSFER_SCHEMA_NOT_READY", missing };
      } catch {
        return { ok: false, status: 503, code: "OWNER_TRANSFER_SCHEMA_CHECK_UNAVAILABLE" };
      }

      let card, target, entitlements, mappings;
      try {
        card = await db.prepare(`SELECT id,admin_user_id,status,manual_disabled,expires_at,
          CASE WHEN expires_at IS NOT NULL AND datetime(expires_at)<=datetime('now') THEN 1 ELSE 0 END AS is_expired
          FROM app_cards WHERE id=? LIMIT 1`).bind(cardId).first();
        if (!card) return { ok: false, status: 404, code: "CARD_NOT_FOUND" };
        if (!["normal", "used"].includes(card.status) ||
            card.manual_disabled === 1 || card.manual_disabled === true ||
            card.is_expired === 1 || card.is_expired === true) {
          return { ok: false, status: 409, code: "CARD_NOT_TRANSFERABLE" };
        }
        if (card.admin_user_id === targetAdminId) {
          return { ok: false, status: 409, code: "CARD_ALREADY_OWNED_BY_TARGET" };
        }
        target = await db.prepare("SELECT id,status FROM app_users WHERE id=? LIMIT 1")
          .bind(targetAdminId).first();
        if (!target || target.status !== "active") {
          return { ok: false, status: 409, code: "TARGET_ADMIN_NOT_ACTIVE" };
        }
        entitlements = rows(await db.prepare(`SELECT id,admin_user_id,device_id,starts_at,expires_at,purge_at,status
          FROM app_entitlements WHERE card_id=? ORDER BY id`).bind(cardId).all()).map(normalizeEntitlement);
        if (entitlements.length > 1000) return { ok: false, status: 409, code: "CARD_ENTITLEMENT_LIMIT_EXCEEDED" };
        if (entitlements.some(e => e.admin_user_id !== card.admin_user_id)) {
          return { ok: false, status: 409, code: "CARD_ENTITLEMENT_OWNER_MISMATCH" };
        }
        mappings = rows(await db.prepare(`SELECT m.id,m.card_id,m.admin_user_id,m.group_id,m.status,
            g.admin_user_id AS group_admin_user_id,g.mode
          FROM app_card_group_mappings m LEFT JOIN app_groups g ON g.id=m.group_id
          WHERE m.card_id=? AND m.status='active'
          ORDER BY m.group_id,m.id`).bind(cardId).all());
        if (mappings.length > 100) return { ok: false, status: 409, code: "CARD_MAPPING_LIMIT_EXCEEDED" };
        if (mappings.some(m => m.admin_user_id !== card.admin_user_id ||
            m.group_admin_user_id !== card.admin_user_id || m.mode !== "card")) {
          return { ok: false, status: 409, code: "CARD_MAPPING_OWNER_MISMATCH" };
        }
      } catch {
        return { ok: false, status: 503, code: "OWNER_TRANSFER_STATE_UNAVAILABLE" };
      }

      const oldAdminId = card.admin_user_id;
      if (!ID_RE.test(oldAdminId || "")) return { ok: false, status: 503, code: "CARD_OWNER_INVALID" };
      const sortedMappings = mappings.slice().sort((a,b) => a.group_id.localeCompare(b.group_id));
      const groupIds = sortedMappings.map(m => m.group_id);
      let response;
      let statements;
      try {
        response = {
          ok: true, cardId, oldAdminId, newAdminId: targetAdminId,
          entitlementCount: entitlements.length, revokedMappingCount: mappings.length,
          requestId,
        };
        statements = buildCardOwnerTransferStatements(db, {
          actorId, sessionId, requestId, idempotencyKey, payloadSha256,
          responseJson: JSON.stringify(response),
          cardId, oldAdminId, targetAdminId,
          expectedCardStatus: card.status,
          expectedManualDisabled: card.manual_disabled === 1 || card.manual_disabled === true ? 1 : 0,
          expectedCardExpiresAt: card.expires_at ?? null,
          entitlements, mappings: sortedMappings,
          historyEventIds: sortedMappings.map(() => newId("cgh_")),
          catalogEventIds: groupIds.map(() => newId("evt_")),
        });
      } catch {
        return { ok: false, status: 503, code: "OWNER_TRANSFER_PLAN_UNAVAILABLE" };
      }

      try {
        const result = await db.batch(statements);
        const finalRows = rows(result?.[result.length - 1]);
        const final = finalRows[0];
        if (!final || final.id !== cardId || final.admin_user_id !== targetAdminId ||
            Number(final.entitlement_count) !== entitlements.length) {
          try {
            const saved = await readRequest(actorId, idempotencyKey);
            const recovered = replay(saved, payloadSha256);
            if (recovered) return recovered;
          } catch {
            return { ok: false, status: 503, code: "OWNER_TRANSFER_OUTCOME_UNKNOWN" };
          }
          return { ok: false, status: 503, code: "OWNER_TRANSFER_RESULT_UNCONFIRMED" };
        }
        return response;
      } catch {
        try {
          const saved = await readRequest(actorId, idempotencyKey);
          const recovered = replay(saved, payloadSha256);
          if (recovered) return recovered;
        } catch {
          return { ok: false, status: 503, code: "OWNER_TRANSFER_OUTCOME_UNKNOWN" };
        }
        try {
          const current = await db.prepare("SELECT admin_user_id FROM app_cards WHERE id=?").bind(cardId).first();
          if (current && current.admin_user_id !== oldAdminId) {
            return { ok: false, status: 409, code: "CARD_OWNER_CONFLICT" };
          }
        } catch {
          return { ok: false, status: 503, code: "OWNER_TRANSFER_OUTCOME_UNKNOWN" };
        }
        return { ok: false, status: 503, code: "OWNER_TRANSFER_ROLLED_BACK_OR_CONFLICT" };
      }
    },
  });
}
