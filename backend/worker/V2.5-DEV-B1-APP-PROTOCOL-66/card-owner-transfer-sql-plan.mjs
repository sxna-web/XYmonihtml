const ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const HASH_RE = /^[a-f0-9]{64}$/;

function marks(values) { return values.map(() => "?").join(", "); }

export function buildCardOwnerTransferStatements(db, input) {
  const {
    actorId, fromAdminId, toAdminId, cardId, requestId, idempotencyKey,
    payloadSha256, activeMappings, historyEventIds, catalogEventIds,
  } = input || {};
  if (!db || typeof db.prepare !== "function" ||
      !ID_RE.test(actorId || "") || !ID_RE.test(fromAdminId || "") ||
      !ID_RE.test(toAdminId || "") || fromAdminId === toAdminId ||
      !ID_RE.test(cardId || "") ||
      typeof requestId !== "string" || !requestId.trim() || requestId.length > 80 ||
      typeof idempotencyKey !== "string" || !/^[A-Za-z0-9._:-]{8,128}$/.test(idempotencyKey) ||
      !HASH_RE.test(payloadSha256 || "") || !Array.isArray(activeMappings) ||
      activeMappings.length > 100 ||
      !Array.isArray(historyEventIds) || !Array.isArray(catalogEventIds) ||
      historyEventIds.length !== activeMappings.length ||
      catalogEventIds.length !== activeMappings.length) {
    throw new TypeError("INVALID_CARD_OWNER_TRANSFER_PLAN");
  }
  const seen = new Set();
  for (const row of activeMappings) {
    if (!row || row.admin_user_id !== fromAdminId || row.card_id !== cardId ||
        row.status !== "active" || !ID_RE.test(row.group_id || "") ||
        seen.has(row.group_id)) throw new TypeError("INVALID_CARD_OWNER_TRANSFER_MAPPING");
    seen.add(row.group_id);
  }
  for (const ids of [historyEventIds, catalogEventIds]) {
    if (ids.some(id => !ID_RE.test(id || "")) || new Set(ids).size !== ids.length) {
      throw new TypeError("INVALID_CARD_OWNER_TRANSFER_EVENT_IDS");
    }
  }

  const groupIds = activeMappings.map(row => row.group_id).sort();
  const beforeJson = JSON.stringify({ admin_user_id: fromAdminId, group_ids: groupIds });
  const afterJson = JSON.stringify({ admin_user_id: toAdminId, group_ids: [] });
  const responseJson = JSON.stringify({
    card_id: cardId, from_admin_id: fromAdminId, to_admin_id: toAdminId,
    revoked_mapping_count: groupIds.length,
  });

  const stmts = [
    db.prepare(`SELECT CASE WHEN
      EXISTS (SELECT 1 FROM app_cards c
        WHERE c.id = ? AND c.admin_user_id = ?)
      AND EXISTS (SELECT 1 FROM app_users u
        WHERE u.id = ? AND u.role = 'user' AND u.status = 'active')
      AND EXISTS (SELECT 1 FROM admin_vip_activations v
        WHERE v.user_id = ? AND v.kind IN ('formal','trial')
          AND datetime(v.starts_at) <= datetime('now')
          AND datetime(v.ends_at) > datetime('now'))
      AND (SELECT COUNT(*) FROM app_card_group_mappings m
        WHERE m.admin_user_id = ? AND m.card_id = ? AND m.status = 'active') = ${groupIds.length}
      ${groupIds.map(() => `AND EXISTS (SELECT 1 FROM app_card_group_mappings m
        WHERE m.admin_user_id = ? AND m.card_id = ? AND m.group_id = ? AND m.status = 'active')`).join("\n")}
      AND NOT EXISTS (SELECT 1 FROM app_card_group_mappings m
        WHERE m.card_id = ? AND m.admin_user_id <> ? AND m.status = 'active')
    THEN 1 ELSE json_extract('assert-failed', '$') END`)
      .bind(cardId, fromAdminId, toAdminId, toAdminId, fromAdminId, cardId,
        ...groupIds.flatMap(id => [fromAdminId, cardId, id]), cardId, fromAdminId),

    db.prepare(`INSERT INTO app_card_owner_transfer_requests
      (actor_user_id, from_admin_user_id, idempotency_key, card_id, to_admin_user_id,
       payload_sha256, response_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
      ON CONFLICT(actor_user_id, idempotency_key) DO NOTHING`)
      .bind(actorId, fromAdminId, idempotencyKey, cardId, toAdminId, payloadSha256, responseJson),

    db.prepare(`SELECT CASE WHEN changes() = 1 THEN 1
      ELSE json_extract('duplicate-transfer-request', '$') END`),

    ...(groupIds.length ? [
      db.prepare(`INSERT INTO app_admin_catalog_state
        (admin_user_id, current_generation, updated_at)
        VALUES (?, 0, unixepoch())
        ON CONFLICT(admin_user_id) DO NOTHING`).bind(fromAdminId),
      db.prepare(`UPDATE app_card_group_mappings
        SET status = 'removed', removed_at = CURRENT_TIMESTAMP,
            updated_at = CURRENT_TIMESTAMP
        WHERE admin_user_id = ? AND card_id = ? AND status = 'active'`)
        .bind(fromAdminId, cardId),
      ...groupIds.map((groupId, index) => {
        const before = JSON.stringify({ active_group_ids: groupIds, group_id: groupId, mapped: true });
        const after = JSON.stringify({ active_group_ids: [], group_id: groupId, mapped: false });
        return db.prepare(`INSERT INTO app_card_group_mapping_history
          (event_id, admin_user_id, card_id, group_id, action, actor_user_id,
           request_id, before_json, after_json, created_at)
          VALUES (?, ?, ?, ?, 'mapping_removed', ?, ?, ?, ?, CURRENT_TIMESTAMP)`)
          .bind(historyEventIds[index], fromAdminId, cardId, groupId,
            actorId, requestId, before, after);
      }),
      ...groupIds.map((groupId, index) => db.prepare(`INSERT INTO app_admin_catalog_events
        (event_id, admin_user_id, generation, event_kind, resource_type,
         group_id, node_id, payload_json, content_hash, created_at, delete_after)
        SELECT ?, s.admin_user_id, s.current_generation + 1, 'upsert', 'group',
               ?, NULL, ?, '', ts.now, ts.now + 86400
          FROM app_admin_catalog_state s
          CROSS JOIN (SELECT unixepoch() AS now) ts
         WHERE s.admin_user_id = ?`)
        .bind(catalogEventIds[index], groupId,
          JSON.stringify({ reason: "card_owner_transferred", card_id: cardId, mapped: false, new_admin_user_id: toAdminId }),
          fromAdminId)),
    ] : []),

    db.prepare(`UPDATE app_cards
      SET admin_user_id = ?
      WHERE id = ? AND admin_user_id = ?
        AND NOT EXISTS (SELECT 1 FROM app_card_group_mappings m
          WHERE m.card_id = app_cards.id AND m.status = 'active')`)
      .bind(toAdminId, cardId, fromAdminId),

    db.prepare(`INSERT INTO admin_audit_events
      (actor_user_id, effective_user_id, action, target_type, target_id,
       request_id, before_json, after_json, result, reason, detail)
      VALUES (?, ?, 'super.app_card.owner_transfer', 'app_card', ?, ?, ?, ?, 'ok', '', '')`)
      .bind(actorId, actorId, cardId, requestId, beforeJson, afterJson),

    db.prepare(`SELECT id, admin_user_id, status FROM app_cards WHERE id = ? AND admin_user_id = ?`)
      .bind(cardId, toAdminId),
  ];
  return Object.freeze(stmts);
}

export function canonicalCardOwnerTransferPayload(cardId, fromAdminId, toAdminId) {
  if (!ID_RE.test(cardId || "") || !ID_RE.test(fromAdminId || "") ||
      !ID_RE.test(toAdminId || "") || fromAdminId === toAdminId) {
    throw new TypeError("INVALID_CARD_OWNER_TRANSFER_PAYLOAD");
  }
  return JSON.stringify({ cardId, fromAdminId, toAdminId, operation: "owner_transfer" });
}
