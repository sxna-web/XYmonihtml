const ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const HASH_RE = /^[a-f0-9]{64}$/;
const marks = values => values.map(() => "?").join(", ");

export function canonicalOwnerTransferPayload(cardId, targetAdminId) {
  if (!ID_RE.test(cardId || "") || !ID_RE.test(targetAdminId || "")) {
    throw new TypeError("INVALID_CARD_OWNER_TRANSFER_PAYLOAD");
  }
  return JSON.stringify({ cardId, targetAdminId });
}

export function buildCardOwnerTransferStatements(db, input) {
  const {
    actorId, sessionId, requestId, idempotencyKey, payloadSha256, responseJson,
    cardId, oldAdminId, targetAdminId, expectedCardStatus, expectedManualDisabled, expectedCardExpiresAt,
    entitlements, mappings, historyEventIds, catalogEventIds,
  } = input || {};
  if (!db || typeof db.prepare !== "function" ||
      ![actorId, sessionId, requestId, cardId, oldAdminId, targetAdminId].every(v => ID_RE.test(v || "")) ||
      oldAdminId === targetAdminId ||
      typeof idempotencyKey !== "string" || !/^[A-Za-z0-9._:-]{8,128}$/.test(idempotencyKey) ||
      !HASH_RE.test(payloadSha256 || "") ||
      typeof responseJson !== "string" || responseJson.length > 4096 ||
      !["normal","used"].includes(expectedCardStatus) ||
      ![0,1].includes(expectedManualDisabled) ||
      !(expectedCardExpiresAt === null || typeof expectedCardExpiresAt === "string") ||
      !Array.isArray(entitlements) || !Array.isArray(mappings) ||
      !Array.isArray(historyEventIds) || !Array.isArray(catalogEventIds)) {
    throw new TypeError("INVALID_CARD_OWNER_TRANSFER_PLAN");
  }
  const entIds = entitlements.map(x => x.id);
  const groupIds = mappings.map(x => x.group_id);
  if (entitlements.length > 1000 || mappings.length > 100 ||
      entitlements.some(x => !ID_RE.test(x.id || "") || x.admin_user_id !== oldAdminId ||
        typeof x.device_id !== "string" || !x.device_id ||
        typeof x.status !== "string") ||
      new Set(entIds).size !== entIds.length ||
      mappings.some(x => !ID_RE.test(x.id || "") || x.admin_user_id !== oldAdminId ||
        x.card_id !== cardId || !ID_RE.test(x.group_id || "") || x.group_admin_user_id !== oldAdminId ||
        x.mode !== "card") ||
      new Set(mappings.map(x => x.id)).size !== mappings.length ||
      new Set(groupIds).size !== groupIds.length ||
      historyEventIds.length !== mappings.length ||
      historyEventIds.some(x => !ID_RE.test(x || "")) ||
      new Set(historyEventIds).size !== historyEventIds.length ||
      catalogEventIds.length !== groupIds.length ||
      catalogEventIds.some(x => !ID_RE.test(x || "")) ||
      new Set(catalogEventIds).size !== catalogEventIds.length) {
    throw new TypeError("INVALID_CARD_OWNER_TRANSFER_SNAPSHOT");
  }

  const entitlementChecks = entitlements.map(() =>
    "AND EXISTS (SELECT 1 FROM app_entitlements e WHERE e.id = ? AND e.card_id = ? AND e.admin_user_id = ? AND e.device_id IS ? AND e.starts_at IS ? AND e.expires_at IS ? AND e.purge_at IS ? AND e.status = ?)"
  ).join("\n");
  const mappingChecks = mappings.map(() =>
    "AND EXISTS (SELECT 1 FROM app_card_group_mappings m JOIN app_groups g ON g.id = m.group_id WHERE m.id = ? AND m.card_id = ? AND m.admin_user_id = ? AND m.group_id = ? AND m.status = 'active' AND g.admin_user_id = ? AND g.mode = 'card')"
  ).join("\n");
  const assertSql = `SELECT CASE WHEN
      EXISTS (SELECT 1 FROM app_cards c WHERE c.id = ? AND c.admin_user_id = ?
        AND c.status = ? AND COALESCE(c.manual_disabled,0)=?
        AND c.expires_at IS ?
        AND (c.expires_at IS NULL OR datetime(c.expires_at)>datetime('now')))
      AND EXISTS (SELECT 1 FROM app_users u WHERE u.id = ? AND u.status='active')
      AND EXISTS (SELECT 1 FROM user_sessions s
        JOIN app_users actor ON actor.id = s.user_id
        WHERE s.id = ? AND s.user_id = ? AND s.acting_as_user_id IS NULL
          AND s.revoked_at IS NULL AND datetime(s.expires_at)>datetime('now')
          AND actor.role='super_admin' AND actor.status='active')
      AND (SELECT COUNT(*) FROM app_entitlements e WHERE e.card_id = ?) = ${entitlements.length}
      AND (SELECT COUNT(*) FROM app_card_group_mappings m WHERE m.card_id = ? AND m.status='active') = ${mappings.length}
      ${entitlementChecks}
      ${mappingChecks}
    THEN 1 ELSE json_extract('card-owner-transfer-assert-failed', '$') END`;
  const assertBinds = [
    cardId, oldAdminId, expectedCardStatus, expectedManualDisabled, expectedCardExpiresAt,
    targetAdminId, sessionId, actorId, cardId, cardId,
    ...entitlements.flatMap(e => [e.id, cardId, oldAdminId, e.device_id, e.starts_at, e.expires_at, e.purge_at, e.status]),
    ...mappings.flatMap(m => [m.id, cardId, oldAdminId, m.group_id, oldAdminId]),
  ];

  const statements = [
    db.prepare(assertSql).bind(...assertBinds),
    db.prepare(`INSERT INTO app_card_owner_transfer_requests
      (actor_user_id,idempotency_key,card_id,target_admin_id,payload_sha256,response_json,created_at)
      VALUES(?,?,?,?,?,?,CURRENT_TIMESTAMP)`)
      .bind(actorId, idempotencyKey, cardId, targetAdminId, payloadSha256, responseJson),
    db.prepare("SELECT CASE WHEN changes()=1 THEN 1 ELSE json_extract('duplicate-owner-transfer-request','$') END"),
    db.prepare(`UPDATE app_card_group_mappings
      SET status='removed', removed_at=CURRENT_TIMESTAMP, updated_at=CURRENT_TIMESTAMP
      WHERE card_id=? AND admin_user_id=? AND status='active'`)
      .bind(cardId, oldAdminId),
    db.prepare(`SELECT CASE WHEN changes()=${mappings.length} THEN 1
      ELSE json_extract('card-owner-transfer-mapping-count-mismatch','$') END`),
  ];

  const beforeIds = groupIds.slice().sort();
  const afterIds = [];
  for (const [i, mapping] of mappings.entries()) {
    statements.push(db.prepare(`INSERT INTO app_card_group_mapping_history
      (event_id,admin_user_id,card_id,group_id,action,actor_user_id,request_id,before_json,after_json,created_at)
      VALUES(?,?,?,?, 'mapping_removed', ?, ?, ?, ?, CURRENT_TIMESTAMP)`)
      .bind(
        historyEventIds[i], oldAdminId, cardId, mapping.group_id, actorId, requestId,
        JSON.stringify({ active_group_ids: beforeIds, group_id: mapping.group_id, mapped: true }),
        JSON.stringify({ active_group_ids: afterIds, group_id: mapping.group_id, mapped: false }),
      ));
  }

  if (groupIds.length) {
    statements.push(db.prepare(`INSERT INTO app_admin_catalog_state
      (admin_user_id,current_generation,updated_at) VALUES(?,0,unixepoch())
      ON CONFLICT(admin_user_id) DO NOTHING`).bind(oldAdminId));
    for (const [i, groupId] of groupIds.slice().sort().entries()) {
      const eventId = catalogEventIds[i];
      const payload = JSON.stringify({
        reason: "card_owner_transferred", card_id: cardId,
        mapped: false, new_admin_user_id: targetAdminId,
      });
      statements.push(db.prepare(`INSERT INTO app_admin_catalog_events
        (event_id,admin_user_id,generation,event_kind,resource_type,group_id,node_id,
         payload_json,content_hash,created_at,delete_after)
        SELECT ?, admin_user_id, current_generation+1, 'upsert', 'group', ?, NULL,
          ?, '', unixepoch(), NULL
        FROM app_admin_catalog_state WHERE admin_user_id=?`)
        .bind(eventId, groupId, payload, oldAdminId));
    }
  }

  statements.push(
    db.prepare(`UPDATE app_cards SET admin_user_id=?
      WHERE id=? AND admin_user_id=? AND status=?
        AND COALESCE(manual_disabled,0)=? AND expires_at IS ?
        AND (expires_at IS NULL OR datetime(expires_at)>datetime('now'))`)
      .bind(targetAdminId, cardId, oldAdminId, expectedCardStatus, expectedManualDisabled, expectedCardExpiresAt),
    db.prepare("SELECT CASE WHEN changes()=1 THEN 1 ELSE json_extract('card-owner-transfer-owner-cas-failed','$') END"),
    db.prepare("UPDATE app_entitlements SET admin_user_id=? WHERE card_id=? AND admin_user_id=?")
      .bind(targetAdminId, cardId, oldAdminId),
    db.prepare(`SELECT CASE WHEN changes()=${entitlements.length} THEN 1
      ELSE json_extract('card-owner-transfer-entitlement-count-mismatch','$') END`),
    db.prepare(`INSERT INTO admin_audit_events
      (actor_user_id,effective_user_id,action,target_type,target_id,request_id,
       before_json,after_json,result,reason,detail)
      VALUES(?,?, 'app_card.owner_transfer','app_card',?,?, ?, ?, 'ok','','超级管理员转移 APP 卡密归属')`)
      .bind(actorId, oldAdminId, cardId, requestId,
        JSON.stringify({ admin_user_id: oldAdminId, entitlement_count: entitlements.length, mapping_count: mappings.length }),
        JSON.stringify({ admin_user_id: targetAdminId, entitlement_count: entitlements.length, mapping_count: mappings.length })),
    db.prepare(`SELECT c.id,c.admin_user_id,
      (SELECT COUNT(*) FROM app_entitlements e WHERE e.card_id=c.id AND e.admin_user_id=c.admin_user_id) AS entitlement_count
      FROM app_cards c WHERE c.id=?`).bind(cardId),
  );
  return Object.freeze(statements);
}
