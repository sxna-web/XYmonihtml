var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// ../V2.5-DEV-B1-CORE-AUTH-47/authorization.mjs
var SCOPE_RANK = Object.freeze({ read: 1, operate: 2, manage: 3 });
var ACTIVE_WRITE_ACTIONS = /* @__PURE__ */ new Set(["create", "update", "associate", "disable", "generate"]);
function parseTime(value) {
  if (typeof value !== "string" || !value.trim())
    return NaN;
  return Date.parse(value);
}
__name(parseTime, "parseTime");
function classifyVip(activations, now = (/* @__PURE__ */ new Date()).toISOString()) {
  if (activations === null || activations === void 0 || activations?.unavailable === true) {
    return { state: "unavailable", active: false, kind: null, formalCutoff: null };
  }
  if (!Array.isArray(activations)) {
    return { state: "unavailable", active: false, kind: null, formalCutoff: null };
  }
  const nowMs = parseTime(now);
  if (!Number.isFinite(nowMs)) {
    return { state: "unavailable", active: false, kind: null, formalCutoff: null };
  }
  const normalized = [];
  for (const row of activations) {
    if (!row || !["trial", "formal"].includes(row.kind)) {
      return { state: "unavailable", active: false, kind: null, formalCutoff: null };
    }
    const start = parseTime(row.starts_at);
    const end = parseTime(row.ends_at);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
      return { state: "unavailable", active: false, kind: null, formalCutoff: null };
    }
    normalized.push({ kind: row.kind, start, end });
  }
  const activeFormal = normalized.filter((x) => x.kind === "formal" && x.start <= nowMs && x.end > nowMs);
  if (activeFormal.length) {
    return {
      state: "active_formal",
      active: true,
      kind: "formal",
      formalCutoff: null,
      until: new Date(Math.max(...activeFormal.map((x) => x.end))).toISOString()
    };
  }
  const activeTrial = normalized.filter((x) => x.kind === "trial" && x.start <= nowMs && x.end > nowMs);
  if (activeTrial.length) {
    return {
      state: "active_trial",
      active: true,
      kind: "trial",
      formalCutoff: null,
      until: new Date(Math.max(...activeTrial.map((x) => x.end))).toISOString()
    };
  }
  if (normalized.some((x) => x.start > nowMs)) {
    return { state: "pending", active: false, kind: null, formalCutoff: null };
  }
  const expiredFormal = normalized.filter((x) => x.kind === "formal" && x.end <= nowMs);
  if (expiredFormal.length) {
    const cutoff = Math.max(...expiredFormal.map((x) => x.end));
    return {
      state: "expired_formal",
      active: false,
      kind: "formal",
      formalCutoff: new Date(cutoff).toISOString()
    };
  }
  const expiredTrial = normalized.filter((x) => x.kind === "trial" && x.end <= nowMs);
  if (expiredTrial.length) {
    return { state: "expired_trial", active: false, kind: "trial", formalCutoff: null };
  }
  if (normalized.length)
    return { state: "pending", active: false, kind: null, formalCutoff: null };
  return { state: "none", active: false, kind: null, formalCutoff: null };
}
__name(classifyVip, "classifyVip");
function requiredScope(action) {
  if (action === "read")
    return "read";
  if (action === "delete_history")
    return "manage";
  if (ACTIVE_WRITE_ACTIONS.has(action) || action === "advanced_filters")
    return "operate";
  return null;
}
__name(requiredScope, "requiredScope");
function scopeAllows(granted, required) {
  return !required || (SCOPE_RANK[granted] || 0) >= (SCOPE_RANK[required] || 99);
}
__name(scopeAllows, "scopeAllows");
function decideActionAccess(input) {
  const x = input || {};
  if (!x.actorId || !x.effectiveId)
    return { allowed: false, code: "UNAUTHENTICATED" };
  const assisting = x.actorId !== x.effectiveId;
  const directSuper = x.isSuperAdmin === true && !assisting;
  const needed = requiredScope(x.action);
  if (directSuper)
    return { allowed: true, code: "SUPER_ADMIN", vipState: "bypassed" };
  if (assisting && !scopeAllows(x.scope, needed)) {
    return { allowed: false, code: "ASSIST_SCOPE_DENIED", requiredScope: needed };
  }
  if (x.action === "basic_convert" || x.action === "read") {
    return { allowed: true, code: "BASIC_ACCESS" };
  }
  const vip = classifyVip(x.vipActivations, x.now);
  if (vip.state === "unavailable")
    return { allowed: false, code: "VIP_STATUS_UNAVAILABLE", vipState: vip.state };
  if (ACTIVE_WRITE_ACTIONS.has(x.action) || x.action === "advanced_filters") {
    if (vip.active)
      return { allowed: true, code: "ACTIVE_VIP", vipState: vip.state };
    return { allowed: false, code: "VIP_REQUIRED", vipState: vip.state };
  }
  if (x.action === "delete_history") {
    if (!x.resourceOwned)
      return { allowed: false, code: "RESOURCE_NOT_OWNED", vipState: vip.state };
    if (vip.active)
      return { allowed: true, code: "ACTIVE_VIP_HISTORY_DELETE", vipState: vip.state };
    if (vip.state !== "expired_formal")
      return { allowed: false, code: "HISTORY_DELETE_NOT_ALLOWED", vipState: vip.state };
    const created = parseTime(x.resourceCreatedAt);
    const cutoff = parseTime(vip.formalCutoff);
    if (!Number.isFinite(created) || !Number.isFinite(cutoff) || created > cutoff) {
      return { allowed: false, code: "RESOURCE_AFTER_VIP_EXPIRY", vipState: vip.state };
    }
    return { allowed: true, code: "EXPIRED_FORMAL_HISTORY_DELETE", vipState: vip.state };
  }
  return { allowed: false, code: "UNKNOWN_ACTION" };
}
__name(decideActionAccess, "decideActionAccess");

// worker-auth-adapter.mjs
function actionFor(path, method) {
  const p = path.split("/").filter(Boolean);
  if (p[0] !== "api" || p[1] !== "user")
    return null;
  if (p[2] === "app-groups") {
    if (p.length === 3 && method === "POST")
      return "create";
    if (p.length === 4 && method === "PUT")
      return "update";
    if (p.length === 4 && method === "DELETE")
      return "delete_history";
    if (p.length === 5 && p[4] === "sources" && method === "POST")
      return "associate";
    if (p.length === 6 && p[4] === "sources" && method === "DELETE")
      return "associate";
    if (p.length === 5 && p[4] === "members" && method === "POST")
      return "associate";
  }
  if (p[2] === "app-links") {
    if (p.length === 3 && method === "POST")
      return "create";
    if (p.length === 4 && method === "DELETE")
      return "delete_history";
  }
  if (p[2] === "app-cards") {
    if (p.length === 5 && p[4] === "groups" && method === "PUT")
      return "associate";
    if (p.length === 3 && method === "POST")
      return "generate";
    if (p.length === 4 && method === "DELETE")
      return "disable";
    if (p.length === 5 && p[4] === "disable" && method === "POST")
      return "disable";
  }
  return null;
}
__name(actionFor, "actionFor");
function sqliteTimeToIso(value) {
  if (typeof value !== "string")
    return value;
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(?:\.\d+)?$/.test(value))
    return value.replace(" ", "T") + "Z";
  return value;
}
__name(sqliteTimeToIso, "sqliteTimeToIso");
async function authorizeAppManagementRequest({ db, path, method, ctx, now = (/* @__PURE__ */ new Date()).toISOString() }) {
  const action = actionFor(path, method);
  if (!action)
    return null;
  if (!ctx || ctx.legacy || !ctx.actorId || !ctx.effectiveId) {
    return { allowed: false, code: "UNAUTHENTICATED", action };
  }
  let resourceOwned = true;
  let resourceCreatedAt;
  let resourceId;
  let resourceTable;
  const parts = path.split("/").filter(Boolean);
  if (action === "delete_history") {
    resourceId = parts[3];
    resourceTable = parts[2] === "app-groups" ? "app_groups" : "app_links";
    try {
      const row = await db.prepare(
        `SELECT id, created_at FROM ${resourceTable} WHERE id = ? AND admin_user_id = ?`
      ).bind(resourceId, ctx.effectiveId).first();
      resourceOwned = !!row;
      resourceCreatedAt = sqliteTimeToIso(row?.created_at);
    } catch {
      return { allowed: false, code: "RESOURCE_CHECK_UNAVAILABLE", action };
    }
  }
  let activations;
  try {
    const result = await db.prepare(
      "SELECT kind, starts_at, ends_at FROM admin_vip_activations WHERE user_id = ? ORDER BY starts_at, ends_at"
    ).bind(ctx.effectiveId).all();
    activations = result?.results;
    if (!Array.isArray(activations))
      activations = { unavailable: true };
  } catch {
    activations = { unavailable: true };
  }
  const vip = classifyVip(activations, now);
  const decision = decideActionAccess({
    actorId: ctx.actorId,
    effectiveId: ctx.effectiveId,
    isSuperAdmin: ctx.isSuper === true,
    scope: ctx.scope || null,
    action,
    vipActivations: activations,
    now,
    resourceOwned,
    resourceCreatedAt
  });
  return {
    ...decision,
    action,
    vipState: decision.vipState || vip.state,
    formalCutoff: vip.state === "expired_formal" ? vip.formalCutoff : null,
    resourceId: resourceId || null,
    resourceTable: resourceTable || null
  };
}
__name(authorizeAppManagementRequest, "authorizeAppManagementRequest");

// ../V2.5-DEV-B1-APP-PROTOCOL-66/card-group-admin-handler.mjs
var HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store",
  "x-content-type-options": "nosniff"
};
function reply(status, body) {
  return new Response(JSON.stringify(body), { status, headers: HEADERS });
}
__name(reply, "reply");
function createCardGroupAdminHandler({ service, resolveSession: resolveSession2 }) {
  if (!service || typeof service.get !== "function" || typeof service.getHistory !== "function" || typeof service.replace !== "function" || typeof resolveSession2 !== "function") {
    throw new TypeError("CARD_GROUP_ADMIN_HANDLER_DEPENDENCIES_REQUIRED");
  }
  return /* @__PURE__ */ __name(async function handle(request) {
    const url = new URL(request.url);
    const match = url.pathname.match(/^\/api\/user\/app-cards\/([A-Za-z0-9_-]{1,128})\/groups(\/history)?$/);
    if (!match || !["GET", "PUT"].includes(request.method) || match[2] && request.method !== "GET") {
      return reply(404, { ok: false, code: "NOT_FOUND" });
    }
    let session;
    try {
      session = await resolveSession2(request);
    } catch {
      return reply(401, { ok: false, code: "UNAUTHENTICATED" });
    }
    if (!session || !/^[A-Za-z0-9_-]{1,128}$/.test(session.effectiveId || "") || !/^[A-Za-z0-9_-]{1,128}$/.test(session.actorId || "") || typeof session.requestId !== "string" || !session.requestId) {
      return reply(401, { ok: false, code: "UNAUTHENTICATED" });
    }
    const cardId = match[1];
    const delegated = session.actorId !== session.effectiveId;
    const scopeId = session.scopeId || session.session?.scopeId || null;
    if (request.method === "GET") {
      if (delegated && !["read", "operate", "manage"].includes(session.scope)) {
        return reply(403, { ok: false, code: "SCOPE_INSUFFICIENT" });
      }
      const result2 = match[2] ? await service.getHistory({
        adminId: session.effectiveId,
        cardId,
        limit: url.searchParams.has("limit") ? Number(url.searchParams.get("limit")) : 50,
        cursor: url.searchParams.has("cursor") ? url.searchParams.get("cursor") : null
      }) : await service.get({ adminId: session.effectiveId, cardId });
      if (match[2] && result2.ok) {
        return reply(200, {
          ok: true,
          cardId: result2.cardId,
          events: result2.events,
          next_cursor: result2.nextCursor
        });
      }
      return reply(result2.ok ? 200 : result2.status || 403, result2);
    }
    let body;
    try {
      const raw = await request.text();
      if (new TextEncoder().encode(raw).byteLength > 16384) {
        return reply(413, { ok: false, code: "REQUEST_TOO_LARGE" });
      }
      body = JSON.parse(raw);
    } catch {
      return reply(400, { ok: false, code: "INVALID_JSON" });
    }
    if (!body || !Array.isArray(body.groupIds)) {
      return reply(400, { ok: false, code: "INVALID_GROUP_IDS" });
    }
    if (delegated && (!["operate", "manage"].includes(session.scope) || !/^[A-Za-z0-9_-]{1,128}$/.test(scopeId || ""))) {
      return reply(403, { ok: false, code: "SCOPE_INSUFFICIENT" });
    }
    const idempotencyKey = request.headers.get("idempotency-key")?.trim() || "";
    if (!/^[A-Za-z0-9._:-]{8,128}$/.test(idempotencyKey)) {
      return reply(400, { ok: false, code: "IDEMPOTENCY_KEY_REQUIRED" });
    }
    const result = await service.replace({
      adminId: session.effectiveId,
      actorId: session.actorId,
      scope: session.scope || null,
      scopeId,
      isSuperAdmin: session.isSuperAdmin === true,
      idempotencyKey,
      requestId: session.requestId,
      cardId,
      groupIds: body.groupIds
    });
    return reply(result.ok ? 200 : result.status || 403, result);
  }, "handle");
}
__name(createCardGroupAdminHandler, "createCardGroupAdminHandler");

// ../V2.5-DEV-B1-APP-PROTOCOL-66/card-group-admin-service.mjs
var ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
var MAX_GROUPS_PER_CARD = 100;
function fail(code, status = 400) {
  return { ok: false, status, code };
}
__name(fail, "fail");
function safeGroup(group) {
  return {
    id: group.id,
    name: group.name,
    mode: group.mode,
    enabled: group.enabled === true || group.enabled === 1
  };
}
__name(safeGroup, "safeGroup");
function validCard(card, adminId) {
  return !!card && card.id && card.admin_user_id === adminId && typeof card.status === "string";
}
__name(validCard, "validCard");
function encodeHistoryCursor(event) {
  const raw = JSON.stringify({ createdAt: event.created_at, eventId: event.event_id });
  return btoa(raw).replaceAll("+", "-").replaceAll("/", "_").split("=")[0];
}
__name(encodeHistoryCursor, "encodeHistoryCursor");
function decodeHistoryCursor(cursor) {
  if (cursor === null || cursor === void 0)
    return null;
  if (typeof cursor !== "string" || !/^[A-Za-z0-9_-]{1,512}$/.test(cursor))
    return void 0;
  try {
    const padded = cursor.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - cursor.length % 4) % 4);
    const parsed = JSON.parse(atob(padded));
    if (!parsed || typeof parsed.createdAt !== "string" || !parsed.createdAt || parsed.createdAt.length > 64 || /[\u0000-\u001f\u007f]/.test(parsed.createdAt) || !ID_RE.test(parsed.eventId || ""))
      return void 0;
    if (encodeHistoryCursor({ created_at: parsed.createdAt, event_id: parsed.eventId }) !== cursor)
      return void 0;
    return { createdAt: parsed.createdAt, eventId: parsed.eventId };
  } catch {
    return void 0;
  }
}
__name(decodeHistoryCursor, "decodeHistoryCursor");
function createCardGroupAdminService({ storage }) {
  if (!storage || typeof storage.accessForAdmin !== "function" || typeof storage.loadCardGroupState !== "function" || typeof storage.loadCardGroupHistory !== "function" || typeof storage.replaceCardGroupsAtomically !== "function") {
    throw new TypeError("CARD_GROUP_STORAGE_ADAPTER_REQUIRED");
  }
  async function loadState(adminId, cardId) {
    if (!ID_RE.test(adminId || "") || !ID_RE.test(cardId || "")) {
      return fail("INVALID_CARD_SCOPE", 400);
    }
    const access = await storage.accessForAdmin(adminId);
    if (!access || access.canRead !== true)
      return fail("APP_CARD_READ_FORBIDDEN", 403);
    const state = await storage.loadCardGroupState(adminId, cardId);
    if (!state || !validCard(state.card, adminId))
      return fail("CARD_NOT_FOUND", 404);
    if (!Array.isArray(state.groups) || !Array.isArray(state.mappings)) {
      return fail("CARD_GROUP_STATE_UNAVAILABLE", 503);
    }
    const groupById = /* @__PURE__ */ new Map();
    for (const group of state.groups) {
      if (!group || !ID_RE.test(group.id || "") || group.admin_user_id !== adminId || group.mode !== "card" || typeof group.name !== "string" || !group.name.trim() || groupById.has(group.id)) {
        return fail("CARD_GROUP_SCOPE_INVALID", 503);
      }
      groupById.set(group.id, group);
    }
    const mapped = [];
    const seen = /* @__PURE__ */ new Set();
    for (const mapping of state.mappings) {
      if (!mapping || mapping.admin_user_id !== adminId || mapping.card_id !== cardId || !groupById.has(mapping.group_id) || mapping.status !== "active" || seen.has(mapping.group_id)) {
        return fail("CARD_MAPPING_SCOPE_INVALID", 503);
      }
      seen.add(mapping.group_id);
      mapped.push(safeGroup(groupById.get(mapping.group_id)));
    }
    return {
      ok: true,
      card: {
        id: state.card.id,
        status: state.card.status,
        manual_disabled: state.card.manual_disabled === 1 || state.card.manual_disabled === true,
        is_expired: state.card.is_expired === true || state.card.is_expired === 1
      },
      groups: [...groupById.values()].map(safeGroup),
      mappings: mapped
    };
  }
  __name(loadState, "loadState");
  return Object.freeze({
    async get({ adminId, cardId }) {
      return loadState(adminId, cardId);
    },
    async getHistory({ adminId, cardId, limit = 50, cursor = null }) {
      const decodedCursor = decodeHistoryCursor(cursor);
      if (!ID_RE.test(adminId || "") || !ID_RE.test(cardId || "") || !Number.isInteger(limit) || limit < 1 || limit > 100 || decodedCursor === void 0)
        return fail("INVALID_CARD_HISTORY_SCOPE", 400);
      const access = await storage.accessForAdmin(adminId);
      if (!access || access.canRead !== true)
        return fail("APP_CARD_READ_FORBIDDEN", 403);
      const events = await storage.loadCardGroupHistory(adminId, cardId, limit + 1, decodedCursor);
      if (events === null)
        return fail("CARD_NOT_FOUND", 404);
      if (!Array.isArray(events))
        return fail("CARD_GROUP_HISTORY_UNAVAILABLE", 503);
      const hasMore = events.length > limit;
      const pageEvents = hasMore ? events.slice(0, limit) : events;
      const safeEvents = [];
      for (const event of pageEvents) {
        if (!event || event.admin_user_id !== adminId || event.card_id !== cardId || !ID_RE.test(event.event_id || "") || !ID_RE.test(event.group_id || "") || !["mapping_added", "mapping_removed"].includes(event.action) || !ID_RE.test(event.actor_user_id || "") || typeof event.request_id !== "string" || !event.request_id || event.request_id.length > 80 || typeof event.created_at !== "string" || !event.created_at)
          return fail("CARD_GROUP_HISTORY_INVALID", 503);
        let before, after;
        try {
          before = JSON.parse(event.before_json);
          after = JSON.parse(event.after_json);
        } catch {
          return fail("CARD_GROUP_HISTORY_INVALID", 503);
        }
        const validSnapshot = /* @__PURE__ */ __name((snapshot) => snapshot && snapshot.group_id === event.group_id && Array.isArray(snapshot.active_group_ids) && snapshot.active_group_ids.length <= MAX_GROUPS_PER_CARD && snapshot.active_group_ids.every((id) => ID_RE.test(id || "")) && new Set(snapshot.active_group_ids).size === snapshot.active_group_ids.length && typeof snapshot.mapped === "boolean" && snapshot.mapped === snapshot.active_group_ids.includes(event.group_id), "validSnapshot");
        if (!validSnapshot(before) || !validSnapshot(after) || event.action === "mapping_added" && (before.mapped || !after.mapped) || event.action === "mapping_removed" && (!before.mapped || after.mapped)) {
          return fail("CARD_GROUP_HISTORY_INVALID", 503);
        }
        safeEvents.push({
          eventId: event.event_id,
          groupId: event.group_id,
          action: event.action,
          actorUserId: event.actor_user_id,
          requestId: event.request_id,
          createdAt: event.created_at,
          before,
          after
        });
      }
      return {
        ok: true,
        cardId,
        events: safeEvents,
        nextCursor: hasMore && safeEvents.length ? encodeHistoryCursor(pageEvents[pageEvents.length - 1]) : null
      };
    },
    async replace({ adminId, actorId, scope = null, scopeId = null, isSuperAdmin = false, idempotencyKey, requestId: requestId2, cardId, groupIds }) {
      if (!ID_RE.test(adminId || "") || !ID_RE.test(actorId || "") || !ID_RE.test(cardId || "") || typeof idempotencyKey !== "string" || !/^[A-Za-z0-9._:-]{8,128}$/.test(idempotencyKey) || typeof requestId2 !== "string" || !requestId2.trim() || requestId2.length > 80 || typeof isSuperAdmin !== "boolean") {
        return fail("INVALID_CARD_SCOPE", 400);
      }
      if (isSuperAdmin && actorId !== adminId) {
        return fail("INVALID_SUPER_ADMIN_CONTEXT", 403);
      }
      if (actorId !== adminId && (!["operate", "manage"].includes(scope) || !ID_RE.test(scopeId || ""))) {
        return fail("SCOPE_INSUFFICIENT", 403);
      }
      if (!Array.isArray(groupIds) || groupIds.length > MAX_GROUPS_PER_CARD || groupIds.some((id) => !ID_RE.test(id || "")) || new Set(groupIds).size !== groupIds.length) {
        return fail("INVALID_GROUP_IDS", 400);
      }
      const access = await storage.accessForAdmin(adminId);
      if (!access || access.canRead !== true)
        return fail("APP_CARD_READ_FORBIDDEN", 403);
      if (access.canWrite !== true)
        return fail("VIP_READ_ONLY", 403);
      const state = await loadState(adminId, cardId);
      if (!state.ok)
        return state;
      if (!["normal", "used"].includes(state.card.status) || state.card.manual_disabled || state.card.is_expired === true) {
        return fail("CARD_NOT_WRITABLE", 409);
      }
      const allowed = new Set(state.groups.filter((g) => g.enabled).map((g) => g.id));
      if (groupIds.some((id) => !allowed.has(id)))
        return fail("CARD_GROUP_NOT_AVAILABLE", 409);
      const result = await storage.replaceCardGroupsAtomically({
        adminId,
        actorId,
        scope,
        scopeId,
        isSuperAdmin,
        idempotencyKey,
        requestId: requestId2,
        cardId,
        groupIds: [...groupIds],
        expectedGroupIds: state.mappings.map((group) => group.id)
      });
      if (!result || result.ok !== true || !Array.isArray(result.mappings)) {
        const code = result?.code || "CARD_GROUP_WRITE_CONFLICT";
        return fail(code, code === "VIP_READ_ONLY" ? 403 : 409);
      }
      const output = [];
      const seen = /* @__PURE__ */ new Set();
      for (const row of result.mappings) {
        if (!row || row.admin_user_id !== adminId || row.card_id !== cardId || typeof row.group_id !== "string" || seen.has(row.group_id) || !allowed.has(row.group_id)) {
          return fail("CARD_GROUP_WRITE_RESULT_INVALID", 503);
        }
        seen.add(row.group_id);
        const group = state.groups.find((g) => g.id === row.group_id);
        output.push(safeGroup(group));
      }
      if (seen.size !== groupIds.length || groupIds.some((id) => !seen.has(id))) {
        return fail("CARD_GROUP_WRITE_RESULT_INCOMPLETE", 503);
      }
      return { ok: true, cardId, groups: output };
    }
  });
}
__name(createCardGroupAdminService, "createCardGroupAdminService");

// ../V2.5-DEV-B1-APP-PROTOCOL-66/card-group-admin-sql-plan.mjs
var ID_RE2 = /^[A-Za-z0-9_-]{1,128}$/;
var HASH_RE = /^[a-f0-9]{64}$/;
function marks(values) {
  return values.map(() => "?").join(", ");
}
__name(marks, "marks");
var CARD_GROUP_READ_SQL = Object.freeze({
  card: `SELECT id, admin_user_id, status, manual_disabled,
      CASE WHEN expires_at IS NOT NULL AND datetime(expires_at) <= datetime('now')
           THEN 1 ELSE 0 END AS is_expired
    FROM app_cards
    WHERE id = ? AND admin_user_id = ?
    LIMIT 1`,
  cardOwner: `SELECT id, admin_user_id FROM app_cards WHERE id = ? LIMIT 1`,
  groups: `SELECT id, admin_user_id, name, mode, enabled
    FROM app_groups
    WHERE admin_user_id = ? AND mode = 'card'
    ORDER BY sort ASC, id ASC`,
  mappings: `SELECT id, card_id, admin_user_id, group_id, status
    FROM app_card_group_mappings
    WHERE admin_user_id = ? AND card_id = ? AND status = 'active'
    ORDER BY created_at ASC, id ASC`,
  idempotency: `SELECT payload_sha256, response_json
    FROM app_card_group_admin_requests
    WHERE admin_user_id = ? AND idempotency_key = ?
    LIMIT 1`,
  history: `SELECT event_id, admin_user_id, card_id, group_id, action,
      actor_user_id, request_id, before_json, after_json, created_at
    FROM app_card_group_mapping_history
    WHERE admin_user_id = ? AND card_id = ?
      AND (? IS NULL OR created_at < ?
        OR (created_at = ? AND event_id < ?))
    ORDER BY created_at DESC, event_id DESC
    LIMIT ?`
});
function buildCardGroupReadStatements(db, { adminId, cardId }) {
  if (!db || typeof db.prepare !== "function" || !ID_RE2.test(adminId || "") || !ID_RE2.test(cardId || "")) {
    throw new TypeError("INVALID_CARD_GROUP_READ_SCOPE");
  }
  return Object.freeze([
    db.prepare(CARD_GROUP_READ_SQL.card).bind(cardId, adminId),
    db.prepare(CARD_GROUP_READ_SQL.groups).bind(adminId),
    db.prepare(CARD_GROUP_READ_SQL.mappings).bind(adminId, cardId)
  ]);
}
__name(buildCardGroupReadStatements, "buildCardGroupReadStatements");
function buildCardGroupReplaceStatements(db, input) {
  const {
    adminId,
    actorId,
    scopeId = null,
    isSuperAdmin = false,
    idempotencyKey,
    requestId: requestId2,
    cardId,
    groupIds,
    expectedGroupIds,
    payloadSha256,
    beforeJson = "[]",
    mappingIds,
    catalogEventIds = [],
    historyEventIds = null
  } = input || {};
  if (!db || typeof db.prepare !== "function" || !ID_RE2.test(adminId || "") || !ID_RE2.test(actorId || "") || !ID_RE2.test(cardId || "") || typeof isSuperAdmin !== "boolean" || actorId !== adminId && !ID_RE2.test(scopeId || "") || isSuperAdmin && actorId !== adminId || typeof idempotencyKey !== "string" || !/^[A-Za-z0-9._:-]{8,128}$/.test(idempotencyKey) || typeof requestId2 !== "string" || !requestId2.trim() || requestId2.length > 80 || !Array.isArray(groupIds) || !Array.isArray(expectedGroupIds) || !Array.isArray(mappingIds) || mappingIds.length !== groupIds.length || mappingIds.some((id) => !ID_RE2.test(id || "")) || new Set(mappingIds).size !== mappingIds.length || !Array.isArray(catalogEventIds) || catalogEventIds.some((id) => !ID_RE2.test(id || "")) || new Set(catalogEventIds).size !== catalogEventIds.length || historyEventIds !== null && (!Array.isArray(historyEventIds) || historyEventIds.some((id) => !ID_RE2.test(id || "")) || new Set(historyEventIds).size !== historyEventIds.length) || !HASH_RE.test(payloadSha256 || "") || groupIds.length > 100 || expectedGroupIds.length > 100 || [...groupIds, ...expectedGroupIds].some((id) => !ID_RE2.test(id || "")) || new Set(groupIds).size !== groupIds.length || new Set(expectedGroupIds).size !== expectedGroupIds.length || typeof beforeJson !== "string" || beforeJson.length > 16384) {
    throw new TypeError("INVALID_CARD_GROUP_REPLACE_PLAN");
  }
  const desired = [...groupIds].sort();
  const expected = [...expectedGroupIds].sort();
  const expectedChecks = expected.map(
    () => "AND EXISTS (SELECT 1 FROM app_card_group_mappings m WHERE m.admin_user_id = ? AND m.card_id = ? AND m.status = 'active' AND m.group_id = ?)"
  ).join("\n");
  const desiredCountSql = desired.length ? `(SELECT COUNT(*) FROM app_groups g WHERE g.admin_user_id = ? AND g.mode = 'card' AND g.enabled = 1 AND g.id IN (${marks(desired)})) = ${desired.length}` : "1 = 1";
  const desiredBinds = desired.length ? [adminId, ...desired] : [];
  const assertSql = `SELECT CASE WHEN
      (? = 1 OR EXISTS (SELECT 1 FROM admin_vip_activations v
        WHERE v.user_id = ? AND v.kind IN ('formal','trial')
          AND datetime(v.starts_at) <= datetime('now')
          AND datetime(v.ends_at) > datetime('now')))
      AND EXISTS (SELECT 1 FROM app_cards c
        WHERE c.id = ? AND c.admin_user_id = ?
          AND c.status IN ('normal','used')
          AND COALESCE(c.manual_disabled,0) = 0
          AND (c.expires_at IS NULL OR datetime(c.expires_at) > datetime('now')))
      AND (SELECT COUNT(*) FROM app_card_group_mappings m
        WHERE m.admin_user_id = ? AND m.card_id = ? AND m.status = 'active') = ${expected.length}
      ${expectedChecks}
      AND ${desiredCountSql}
      AND (? = ? OR EXISTS (SELECT 1 FROM admin_user_scopes s
        WHERE s.id = ? AND s.admin_user_id = ? AND s.target_user_id = ?
          AND s.revoked_at IS NULL
          AND (s.expires_at IS NULL OR datetime(s.expires_at) > datetime('now'))
          AND s.scope IN ('operate','manage')))
    THEN 1 ELSE json_extract('assert-failed', '$') END`;
  const afterJson = JSON.stringify({ groupIds: desired });
  const changed = expected.length !== desired.length || expected.some((id, index) => id !== desired[index]);
  const affectedGroupIds = changed ? [...expected.filter((id) => !desired.includes(id)), ...desired.filter((id) => !expected.includes(id))].sort() : [];
  if (catalogEventIds.length !== affectedGroupIds.length) {
    throw new TypeError("INVALID_CATALOG_EVENT_IDS");
  }
  const resolvedHistoryEventIds = historyEventIds ?? catalogEventIds.map((id) => `hist_${id}`);
  if (resolvedHistoryEventIds.length !== affectedGroupIds.length) {
    throw new TypeError("INVALID_MAPPING_HISTORY_EVENT_IDS");
  }
  const catalogEvents = affectedGroupIds.length ? [
    db.prepare(`INSERT INTO app_admin_catalog_state
      (admin_user_id, current_generation, updated_at)
      VALUES (?, 0, unixepoch())
      ON CONFLICT(admin_user_id) DO NOTHING`).bind(adminId),
    ...affectedGroupIds.map((groupId, index) => {
      const payload = JSON.stringify({
        reason: "card_group_mapping_changed",
        card_id: cardId,
        mapped: desired.includes(groupId)
      });
      return db.prepare(`INSERT INTO app_admin_catalog_events
        (event_id, admin_user_id, generation, event_kind, resource_type,
         group_id, node_id, payload_json, content_hash, created_at, delete_after)
        SELECT ?, admin_user_id, current_generation + 1, 'upsert', 'group',
               ?, NULL, ?, '', unixepoch(), NULL
          FROM app_admin_catalog_state
         WHERE admin_user_id = ?`).bind(catalogEventIds[index], groupId, payload, adminId);
    })
  ] : [];
  const historyEvents = affectedGroupIds.map((groupId, index) => {
    const wasMapped = expected.includes(groupId);
    const willBeMapped = desired.includes(groupId);
    const before = JSON.stringify({ active_group_ids: expected, group_id: groupId, mapped: wasMapped });
    const after = JSON.stringify({ active_group_ids: desired, group_id: groupId, mapped: willBeMapped });
    return db.prepare(`INSERT INTO app_card_group_mapping_history
      (event_id, admin_user_id, card_id, group_id, action, actor_user_id,
       request_id, before_json, after_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)`).bind(
      resolvedHistoryEventIds[index],
      adminId,
      cardId,
      groupId,
      willBeMapped ? "mapping_added" : "mapping_removed",
      actorId,
      requestId2,
      before,
      after
    );
  });
  const batch = [
    db.prepare(assertSql).bind(
      isSuperAdmin ? 1 : 0,
      adminId,
      cardId,
      adminId,
      adminId,
      cardId,
      ...expected.flatMap((id) => [adminId, cardId, id]),
      ...desiredBinds,
      actorId,
      adminId,
      scopeId || "",
      actorId,
      adminId
    ),
    db.prepare(`INSERT INTO app_card_group_admin_requests
      (admin_user_id, idempotency_key, payload_sha256, response_json, created_at)
      VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
      ON CONFLICT(admin_user_id, idempotency_key) DO NOTHING`).bind(adminId, idempotencyKey, payloadSha256, afterJson),
    db.prepare(`SELECT CASE WHEN changes() = 1 THEN 1
      ELSE json_extract('duplicate-request', '$') END`),
    db.prepare(desired.length ? `UPDATE app_card_group_mappings
          SET status = 'removed', removed_at = CURRENT_TIMESTAMP,
              updated_at = CURRENT_TIMESTAMP
          WHERE admin_user_id = ? AND card_id = ? AND status = 'active'
            AND group_id NOT IN (${marks(desired)})` : `UPDATE app_card_group_mappings
          SET status = 'removed', removed_at = CURRENT_TIMESTAMP,
              updated_at = CURRENT_TIMESTAMP
          WHERE admin_user_id = ? AND card_id = ? AND status = 'active'`).bind(adminId, cardId, ...desired),
    ...desired.map((groupId) => db.prepare(`INSERT INTO app_card_group_mappings
        (id, card_id, admin_user_id, group_id, status, created_at, updated_at, removed_at)
      VALUES (?, ?, ?, ?, 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, NULL)
      ON CONFLICT(admin_user_id, card_id, group_id) DO UPDATE SET
        admin_user_id = excluded.admin_user_id,
        status = 'active', updated_at = CURRENT_TIMESTAMP, removed_at = NULL
      WHERE app_card_group_mappings.admin_user_id = excluded.admin_user_id`).bind(mappingIds[groupIds.indexOf(groupId)], cardId, adminId, groupId)),
    ...catalogEvents,
    ...historyEvents,
    db.prepare(`INSERT INTO admin_audit_events
      (actor_user_id, effective_user_id, action, target_type, target_id,
       request_id, before_json, after_json, result, reason, detail)
      VALUES (?, ?, 'app_card_groups.replace', 'app_card', ?, ?, ?, ?, 'ok', '', '')`).bind(actorId, adminId, cardId, requestId2, beforeJson, afterJson),
    db.prepare(CARD_GROUP_READ_SQL.mappings).bind(adminId, cardId)
  ];
  return Object.freeze(batch);
}
__name(buildCardGroupReplaceStatements, "buildCardGroupReplaceStatements");
function canonicalCardGroupPayload(cardId, groupIds) {
  if (!ID_RE2.test(cardId || "") || !Array.isArray(groupIds) || groupIds.some((id) => !ID_RE2.test(id || "")) || new Set(groupIds).size !== groupIds.length) {
    throw new TypeError("INVALID_CARD_GROUP_PAYLOAD");
  }
  return JSON.stringify({ cardId, groupIds: [...groupIds].sort() });
}
__name(canonicalCardGroupPayload, "canonicalCardGroupPayload");

// ../V2.5-DEV-B1-APP-PROTOCOL-66/card-group-admin-d1-adapter.mjs
var ID_RE3 = /^[A-Za-z0-9_-]{1,128}$/;
function rows(result) {
  return Array.isArray(result?.results) ? result.results : [];
}
__name(rows, "rows");
function activeIds(mappings) {
  return mappings.filter((row) => row?.status === "active").map((row) => row.group_id).sort();
}
__name(activeIds, "activeIds");
function sameIds(a, b) {
  return Array.isArray(a) && Array.isArray(b) && a.length === b.length && [...a].sort().every((id, i) => id === [...b].sort()[i]);
}
__name(sameIds, "sameIds");
function safeMappingRows(adminId, cardId, groupIds) {
  return groupIds.map((group_id) => ({
    admin_user_id: adminId,
    card_id: cardId,
    group_id,
    status: "active"
  }));
}
__name(safeMappingRows, "safeMappingRows");
async function sha256Hex(value) {
  if (!globalThis.crypto?.subtle)
    throw new Error("WEB_CRYPTO_UNAVAILABLE");
  const digest = await globalThis.crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value)
  );
  return [...new Uint8Array(digest)].map((v) => v.toString(16).padStart(2, "0")).join("");
}
__name(sha256Hex, "sha256Hex");
function createCardGroupD1Adapter({ db, resolveAccess }) {
  if (!db || typeof db.prepare !== "function" || typeof db.batch !== "function" || typeof resolveAccess !== "function") {
    throw new TypeError("CARD_GROUP_D1_ADAPTER_DEPENDENCIES_REQUIRED");
  }
  async function accessForAdmin(adminId) {
    try {
      const access = await resolveAccess(adminId);
      return {
        canRead: access?.canRead === true,
        canWrite: access?.canWrite === true,
        isSuperAdmin: access?.isSuperAdmin === true
      };
    } catch {
      return { canRead: false, canWrite: false, isSuperAdmin: false };
    }
  }
  __name(accessForAdmin, "accessForAdmin");
  async function loadCardGroupState(adminId, cardId) {
    if (!ID_RE3.test(adminId || "") || !ID_RE3.test(cardId || ""))
      return null;
    const stmts = buildCardGroupReadStatements(db, { adminId, cardId });
    const [card, groupResult, mappingResult] = await Promise.all([
      stmts[0].first(),
      stmts[1].all(),
      stmts[2].all()
    ]);
    if (!card || card.id !== cardId || card.admin_user_id !== adminId)
      return null;
    return {
      card,
      groups: rows(groupResult),
      mappings: rows(mappingResult)
    };
  }
  __name(loadCardGroupState, "loadCardGroupState");
  async function loadCardGroupHistory(adminId, cardId, limit = 50, cursor = null) {
    if (!ID_RE3.test(adminId || "") || !ID_RE3.test(cardId || "") || !Number.isInteger(limit) || limit < 1 || limit > 101 || cursor !== null && (!cursor || typeof cursor.createdAt !== "string" || cursor.createdAt.length > 64 || !ID_RE3.test(cursor.eventId || "")))
      return null;
    const access = await accessForAdmin(adminId);
    if (access.canRead !== true)
      return null;
    const card = await db.prepare(CARD_GROUP_READ_SQL.cardOwner).bind(cardId).first();
    if (!card || card.id !== cardId || card.admin_user_id !== adminId && access.isSuperAdmin !== true)
      return null;
    const createdAt = cursor?.createdAt ?? null;
    const eventId = cursor?.eventId ?? null;
    const result = await db.prepare(CARD_GROUP_READ_SQL.history).bind(adminId, cardId, createdAt, createdAt, createdAt, eventId, limit).all();
    return rows(result);
  }
  __name(loadCardGroupHistory, "loadCardGroupHistory");
  async function findRequest(adminId, idempotencyKey) {
    return db.prepare(CARD_GROUP_READ_SQL.idempotency).bind(adminId, idempotencyKey).first();
  }
  __name(findRequest, "findRequest");
  async function hasActiveDelegatedScope({ adminId, actorId, scope, scopeId }) {
    if (actorId === adminId)
      return true;
    if (!["operate", "manage"].includes(scope) || !ID_RE3.test(scopeId || ""))
      return false;
    const row = await db.prepare(`SELECT id FROM admin_user_scopes
      WHERE id = ? AND admin_user_id = ? AND target_user_id = ?
        AND scope IN ('operate','manage') AND revoked_at IS NULL
        AND (expires_at IS NULL OR datetime(expires_at) > datetime('now'))
      LIMIT 1`).bind(scopeId, adminId, actorId).first();
    return !!row;
  }
  __name(hasActiveDelegatedScope, "hasActiveDelegatedScope");
  function idempotentResult(adminId, cardId, record, digest) {
    if (!record)
      return null;
    if (record.payload_sha256 !== digest) {
      return { ok: false, code: "IDEMPOTENCY_CONFLICT" };
    }
    let saved;
    try {
      saved = JSON.parse(record.response_json);
    } catch {
      return { ok: false, code: "IDEMPOTENCY_RECORD_INVALID" };
    }
    if (!saved || !Array.isArray(saved.groupIds) || saved.groupIds.length > 100 || saved.groupIds.some((id) => !ID_RE3.test(id || "")) || new Set(saved.groupIds).size !== saved.groupIds.length) {
      return { ok: false, code: "IDEMPOTENCY_RECORD_INVALID" };
    }
    return {
      ok: true,
      mappings: safeMappingRows(adminId, cardId, saved.groupIds),
      idempotent: true
    };
  }
  __name(idempotentResult, "idempotentResult");
  async function classifyBatchFailure(input, originalError) {
    try {
      const prior = await findRequest(input.adminId, input.idempotencyKey);
      if (prior) {
        const replay = idempotentResult(input.adminId, input.cardId, prior, input.payloadSha256);
        if (replay)
          return replay;
      }
    } catch {
      return { ok: false, code: "IDEMPOTENCY_RECOVERY_UNAVAILABLE" };
    }
    const access = await accessForAdmin(input.adminId);
    if (access.canWrite !== true)
      return { ok: false, code: "VIP_READ_ONLY" };
    try {
      const state = await loadCardGroupState(input.adminId, input.cardId);
      if (!state)
        return { ok: false, code: "CARD_NOT_FOUND" };
      const card = state.card;
      if (!["normal", "used"].includes(card.status) || card.manual_disabled === true || card.manual_disabled === 1 || card.is_expired === true || card.is_expired === 1) {
        return { ok: false, code: "CARD_NOT_WRITABLE" };
      }
      if (!sameIds(activeIds(state.mappings), input.expectedGroupIds)) {
        return { ok: false, code: "CARD_MAPPING_CONFLICT" };
      }
      const enabled = new Set(state.groups.filter((group) => group.admin_user_id === input.adminId && group.mode === "card" && (group.enabled === true || group.enabled === 1)).map((group) => group.id));
      if (input.groupIds.some((id) => !enabled.has(id))) {
        return { ok: false, code: "CARD_GROUP_NOT_AVAILABLE" };
      }
    } catch {
      return { ok: false, code: "CARD_GROUP_STATE_UNAVAILABLE" };
    }
    return {
      ok: false,
      code: originalError?.message === "WEB_CRYPTO_UNAVAILABLE" ? "CRYPTO_UNAVAILABLE" : "DB_BATCH_ABORTED"
    };
  }
  __name(classifyBatchFailure, "classifyBatchFailure");
  return Object.freeze({
    accessForAdmin,
    loadCardGroupState,
    loadCardGroupHistory,
    async replaceCardGroupsAtomically(input) {
      const {
        adminId,
        actorId,
        scope = null,
        scopeId = null,
        isSuperAdmin = false,
        idempotencyKey,
        requestId: requestId2,
        cardId,
        groupIds,
        expectedGroupIds
      } = input || {};
      if (!ID_RE3.test(adminId || "") || !ID_RE3.test(actorId || "") || !ID_RE3.test(cardId || "") || actorId !== adminId && (!["operate", "manage"].includes(scope) || !ID_RE3.test(scopeId || "")) || isSuperAdmin && actorId !== adminId || typeof idempotencyKey !== "string" || !/^[A-Za-z0-9._:-]{8,128}$/.test(idempotencyKey) || typeof requestId2 !== "string" || !requestId2.trim() || requestId2.length > 80 || typeof isSuperAdmin !== "boolean" || !Array.isArray(groupIds) || !Array.isArray(expectedGroupIds) || groupIds.length > 100 || expectedGroupIds.length > 100 || [...groupIds, ...expectedGroupIds].some((id) => !ID_RE3.test(id || "")) || new Set(groupIds).size !== groupIds.length || new Set(expectedGroupIds).size !== expectedGroupIds.length) {
        return { ok: false, code: "INVALID_CARD_GROUP_REPLACE" };
      }
      const access = await accessForAdmin(adminId);
      if (!access.canRead)
        return { ok: false, code: "APP_CARD_READ_FORBIDDEN" };
      if (!access.canWrite)
        return { ok: false, code: "VIP_READ_ONLY" };
      try {
        if (!await hasActiveDelegatedScope({ adminId, actorId, scope, scopeId })) {
          return { ok: false, code: "SCOPE_INSUFFICIENT" };
        }
      } catch {
        return { ok: false, code: "SCOPE_CHECK_UNAVAILABLE" };
      }
      let payload;
      let digest;
      try {
        payload = canonicalCardGroupPayload(cardId, groupIds);
        digest = await sha256Hex(payload);
      } catch {
        return { ok: false, code: "CRYPTO_UNAVAILABLE" };
      }
      const inputWithDigest = { ...input, payloadSha256: digest };
      let prior;
      try {
        prior = await findRequest(adminId, idempotencyKey);
      } catch {
        return { ok: false, code: "IDEMPOTENCY_READ_UNAVAILABLE" };
      }
      if (prior)
        return idempotentResult(adminId, cardId, prior, digest);
      let state;
      try {
        state = await loadCardGroupState(adminId, cardId);
      } catch {
        return { ok: false, code: "CARD_GROUP_STATE_UNAVAILABLE" };
      }
      if (!state)
        return { ok: false, code: "CARD_NOT_FOUND" };
      if (!sameIds(activeIds(state.mappings), expectedGroupIds)) {
        return { ok: false, code: "CARD_MAPPING_CONFLICT" };
      }
      const card = state.card;
      if (!["normal", "used"].includes(card.status) || card.manual_disabled === true || card.manual_disabled === 1 || card.is_expired === true || card.is_expired === 1) {
        return { ok: false, code: "CARD_NOT_WRITABLE" };
      }
      const allowed = new Set(state.groups.filter((group) => group.admin_user_id === adminId && group.mode === "card" && (group.enabled === true || group.enabled === 1)).map((group) => group.id));
      if (groupIds.some((id) => !allowed.has(id))) {
        return { ok: false, code: "CARD_GROUP_NOT_AVAILABLE" };
      }
      const beforeJson = JSON.stringify(activeIds(state.mappings));
      let batch;
      try {
        const mappingIds = groupIds.map(() => {
          if (typeof globalThis.crypto?.randomUUID !== "function")
            throw new Error("WEB_CRYPTO_UNAVAILABLE");
          return `cgm_${globalThis.crypto.randomUUID().replace(/-/g, "")}`;
        });
        const expectedSorted = [...expectedGroupIds].sort();
        const desiredSorted = [...groupIds].sort();
        const changed = expectedSorted.length !== desiredSorted.length || expectedSorted.some((id, index) => id !== desiredSorted[index]);
        const affectedGroupIds = changed ? [
          ...expectedGroupIds.filter((id) => !groupIds.includes(id)),
          ...groupIds.filter((id) => !expectedGroupIds.includes(id))
        ].sort() : [];
        const catalogEventIds = affectedGroupIds.map(() => {
          if (typeof globalThis.crypto?.randomUUID !== "function")
            throw new Error("WEB_CRYPTO_UNAVAILABLE");
          return `evt_${globalThis.crypto.randomUUID().replace(/-/g, "")}`;
        });
        const historyEventIds = affectedGroupIds.map(() => {
          if (typeof globalThis.crypto?.randomUUID !== "function")
            throw new Error("WEB_CRYPTO_UNAVAILABLE");
          return `cgh_${globalThis.crypto.randomUUID().replace(/-/g, "")}`;
        });
        batch = buildCardGroupReplaceStatements(db, {
          ...inputWithDigest,
          scopeId,
          isSuperAdmin,
          expectedGroupIds,
          beforeJson,
          mappingIds,
          catalogEventIds,
          historyEventIds
        });
        const results = await db.batch(batch);
        const last = Array.isArray(results) ? results[results.length - 1] : null;
        const mappingRows = rows(last);
        if (mappingRows.length !== groupIds.length || mappingRows.some((row) => row.admin_user_id !== adminId || row.card_id !== cardId || row.status !== "active" || !groupIds.includes(row.group_id))) {
          return { ok: false, code: "CARD_GROUP_WRITE_RESULT_INVALID" };
        }
        return { ok: true, mappings: mappingRows };
      } catch (error) {
        return classifyBatchFailure(inputWithDigest, error);
      }
    }
  });
}
__name(createCardGroupD1Adapter, "createCardGroupD1Adapter");

// ../V2.5-DEV-B1-APP-PROTOCOL-66/card-owner-transfer-sql-plan.mjs
var ID_RE4 = /^[A-Za-z0-9_-]{1,128}$/;
var HASH_RE2 = /^[a-f0-9]{64}$/;
function canonicalOwnerTransferPayload(cardId, targetAdminId) {
  if (!ID_RE4.test(cardId || "") || !ID_RE4.test(targetAdminId || "")) {
    throw new TypeError("INVALID_CARD_OWNER_TRANSFER_PAYLOAD");
  }
  return JSON.stringify({ cardId, targetAdminId });
}
__name(canonicalOwnerTransferPayload, "canonicalOwnerTransferPayload");
function buildCardOwnerTransferStatements(db, input) {
  const {
    actorId,
    sessionId,
    requestId: requestId2,
    idempotencyKey,
    payloadSha256,
    responseJson,
    cardId,
    oldAdminId,
    targetAdminId,
    expectedCardStatus,
    expectedManualDisabled,
    expectedCardExpiresAt,
    entitlements,
    mappings,
    historyEventIds,
    catalogEventIds
  } = input || {};
  if (!db || typeof db.prepare !== "function" || ![actorId, sessionId, requestId2, cardId, oldAdminId, targetAdminId].every((v) => ID_RE4.test(v || "")) || oldAdminId === targetAdminId || typeof idempotencyKey !== "string" || !/^[A-Za-z0-9._:-]{8,128}$/.test(idempotencyKey) || !HASH_RE2.test(payloadSha256 || "") || typeof responseJson !== "string" || responseJson.length > 4096 || !["normal", "used"].includes(expectedCardStatus) || ![0, 1].includes(expectedManualDisabled) || !(expectedCardExpiresAt === null || typeof expectedCardExpiresAt === "string") || !Array.isArray(entitlements) || !Array.isArray(mappings) || !Array.isArray(historyEventIds) || !Array.isArray(catalogEventIds)) {
    throw new TypeError("INVALID_CARD_OWNER_TRANSFER_PLAN");
  }
  const entIds = entitlements.map((x) => x.id);
  const groupIds = mappings.map((x) => x.group_id);
  if (entitlements.length > 1e3 || mappings.length > 100 || entitlements.some((x) => !ID_RE4.test(x.id || "") || x.admin_user_id !== oldAdminId || typeof x.device_id !== "string" || !x.device_id || typeof x.status !== "string") || new Set(entIds).size !== entIds.length || mappings.some((x) => !ID_RE4.test(x.id || "") || x.admin_user_id !== oldAdminId || x.card_id !== cardId || !ID_RE4.test(x.group_id || "") || x.group_admin_user_id !== oldAdminId || x.mode !== "card") || new Set(mappings.map((x) => x.id)).size !== mappings.length || new Set(groupIds).size !== groupIds.length || historyEventIds.length !== mappings.length || historyEventIds.some((x) => !ID_RE4.test(x || "")) || new Set(historyEventIds).size !== historyEventIds.length || catalogEventIds.length !== groupIds.length || catalogEventIds.some((x) => !ID_RE4.test(x || "")) || new Set(catalogEventIds).size !== catalogEventIds.length) {
    throw new TypeError("INVALID_CARD_OWNER_TRANSFER_SNAPSHOT");
  }
  const entitlementChecks = entitlements.map(
    () => "AND EXISTS (SELECT 1 FROM app_entitlements e WHERE e.id = ? AND e.card_id = ? AND e.admin_user_id = ? AND e.device_id IS ? AND e.starts_at IS ? AND e.expires_at IS ? AND e.purge_at IS ? AND e.status = ?)"
  ).join("\n");
  const mappingChecks = mappings.map(
    () => "AND EXISTS (SELECT 1 FROM app_card_group_mappings m JOIN app_groups g ON g.id = m.group_id WHERE m.id = ? AND m.card_id = ? AND m.admin_user_id = ? AND m.group_id = ? AND m.status = 'active' AND g.admin_user_id = ? AND g.mode = 'card')"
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
    cardId,
    oldAdminId,
    expectedCardStatus,
    expectedManualDisabled,
    expectedCardExpiresAt,
    targetAdminId,
    sessionId,
    actorId,
    cardId,
    cardId,
    ...entitlements.flatMap((e) => [e.id, cardId, oldAdminId, e.device_id, e.starts_at, e.expires_at, e.purge_at, e.status]),
    ...mappings.flatMap((m) => [m.id, cardId, oldAdminId, m.group_id, oldAdminId])
  ];
  const statements = [
    db.prepare(assertSql).bind(...assertBinds),
    db.prepare(`INSERT INTO app_card_owner_transfer_requests
      (actor_user_id,idempotency_key,card_id,target_admin_id,payload_sha256,response_json,created_at)
      VALUES(?,?,?,?,?,?,CURRENT_TIMESTAMP)`).bind(actorId, idempotencyKey, cardId, targetAdminId, payloadSha256, responseJson),
    db.prepare("SELECT CASE WHEN changes()=1 THEN 1 ELSE json_extract('duplicate-owner-transfer-request','$') END"),
    db.prepare(`UPDATE app_card_group_mappings
      SET status='removed', removed_at=CURRENT_TIMESTAMP, updated_at=CURRENT_TIMESTAMP
      WHERE card_id=? AND admin_user_id=? AND status='active'`).bind(cardId, oldAdminId),
    db.prepare(`SELECT CASE WHEN changes()=${mappings.length} THEN 1
      ELSE json_extract('card-owner-transfer-mapping-count-mismatch','$') END`)
  ];
  const beforeIds = groupIds.slice().sort();
  const afterIds = [];
  for (const [i, mapping] of mappings.entries()) {
    statements.push(db.prepare(`INSERT INTO app_card_group_mapping_history
      (event_id,admin_user_id,card_id,group_id,action,actor_user_id,request_id,before_json,after_json,created_at)
      VALUES(?,?,?,?, 'mapping_removed', ?, ?, ?, ?, CURRENT_TIMESTAMP)`).bind(
      historyEventIds[i],
      oldAdminId,
      cardId,
      mapping.group_id,
      actorId,
      requestId2,
      JSON.stringify({ active_group_ids: beforeIds, group_id: mapping.group_id, mapped: true }),
      JSON.stringify({ active_group_ids: afterIds, group_id: mapping.group_id, mapped: false })
    ));
  }
  if (groupIds.length) {
    statements.push(db.prepare(`INSERT INTO app_admin_catalog_state
      (admin_user_id,current_generation,updated_at) VALUES(?,0,unixepoch())
      ON CONFLICT(admin_user_id) DO NOTHING`).bind(oldAdminId));
    for (const [i, groupId] of groupIds.slice().sort().entries()) {
      const eventId = catalogEventIds[i];
      const payload = JSON.stringify({
        reason: "card_owner_transferred",
        card_id: cardId,
        mapped: false,
        new_admin_user_id: targetAdminId
      });
      statements.push(db.prepare(`INSERT INTO app_admin_catalog_events
        (event_id,admin_user_id,generation,event_kind,resource_type,group_id,node_id,
         payload_json,content_hash,created_at,delete_after)
        SELECT ?, admin_user_id, current_generation+1, 'upsert', 'group', ?, NULL,
          ?, '', unixepoch(), NULL
        FROM app_admin_catalog_state WHERE admin_user_id=?`).bind(eventId, groupId, payload, oldAdminId));
    }
  }
  statements.push(
    db.prepare(`UPDATE app_cards SET admin_user_id=?
      WHERE id=? AND admin_user_id=? AND status=?
        AND COALESCE(manual_disabled,0)=? AND expires_at IS ?
        AND (expires_at IS NULL OR datetime(expires_at)>datetime('now'))`).bind(targetAdminId, cardId, oldAdminId, expectedCardStatus, expectedManualDisabled, expectedCardExpiresAt),
    db.prepare("SELECT CASE WHEN changes()=1 THEN 1 ELSE json_extract('card-owner-transfer-owner-cas-failed','$') END"),
    db.prepare("UPDATE app_entitlements SET admin_user_id=? WHERE card_id=? AND admin_user_id=?").bind(targetAdminId, cardId, oldAdminId),
    db.prepare(`SELECT CASE WHEN changes()=${entitlements.length} THEN 1
      ELSE json_extract('card-owner-transfer-entitlement-count-mismatch','$') END`),
    db.prepare(`INSERT INTO admin_audit_events
      (actor_user_id,effective_user_id,action,target_type,target_id,request_id,
       before_json,after_json,result,reason,detail)
      VALUES(?,?, 'app_card.owner_transfer','app_card',?,?, ?, ?, 'ok','','\u8D85\u7EA7\u7BA1\u7406\u5458\u8F6C\u79FB APP \u5361\u5BC6\u5F52\u5C5E')`).bind(
      actorId,
      oldAdminId,
      cardId,
      requestId2,
      JSON.stringify({ admin_user_id: oldAdminId, entitlement_count: entitlements.length, mapping_count: mappings.length }),
      JSON.stringify({ admin_user_id: targetAdminId, entitlement_count: entitlements.length, mapping_count: mappings.length })
    ),
    db.prepare(`SELECT c.id,c.admin_user_id,
      (SELECT COUNT(*) FROM app_entitlements e WHERE e.card_id=c.id AND e.admin_user_id=c.admin_user_id) AS entitlement_count
      FROM app_cards c WHERE c.id=?`).bind(cardId)
  );
  return Object.freeze(statements);
}
__name(buildCardOwnerTransferStatements, "buildCardOwnerTransferStatements");

// ../V2.5-DEV-B1-APP-PROTOCOL-66/card-owner-transfer-d1-adapter.mjs
var ID_RE5 = /^[A-Za-z0-9_-]{1,128}$/;
var KEY_RE = /^[A-Za-z0-9._:-]{8,128}$/;
var rows2 = /* @__PURE__ */ __name((result) => Array.isArray(result?.results) ? result.results : [], "rows");
async function sha256Hex2(value) {
  if (!globalThis.crypto?.subtle)
    throw new Error("WEB_CRYPTO_UNAVAILABLE");
  const bytes = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(bytes)].map((x) => x.toString(16).padStart(2, "0")).join("");
}
__name(sha256Hex2, "sha256Hex");
function newId(prefix) {
  if (typeof globalThis.crypto?.randomUUID !== "function")
    throw new Error("WEB_CRYPTO_UNAVAILABLE");
  return prefix + globalThis.crypto.randomUUID().replaceAll("-", "");
}
__name(newId, "newId");
function normalizeEntitlement(row) {
  return {
    id: row.id,
    admin_user_id: row.admin_user_id,
    device_id: row.device_id,
    starts_at: row.starts_at ?? null,
    expires_at: row.expires_at ?? null,
    purge_at: row.purge_at ?? null,
    status: row.status
  };
}
__name(normalizeEntitlement, "normalizeEntitlement");
function createCardOwnerTransferAdapter({ db }) {
  if (!db || typeof db.prepare !== "function" || typeof db.batch !== "function") {
    throw new TypeError("CARD_OWNER_TRANSFER_DB_REQUIRED");
  }
  async function readRequest(actorId, key) {
    return db.prepare(`SELECT payload_sha256,response_json FROM app_card_owner_transfer_requests
      WHERE actor_user_id=? AND idempotency_key=? LIMIT 1`).bind(actorId, key).first();
  }
  __name(readRequest, "readRequest");
  function replay(record, digest) {
    if (!record)
      return null;
    if (record.payload_sha256 !== digest)
      return { ok: false, status: 409, code: "IDEMPOTENCY_CONFLICT" };
    let result;
    try {
      result = JSON.parse(record.response_json);
    } catch {
      return { ok: false, status: 503, code: "IDEMPOTENCY_RECORD_INVALID" };
    }
    if (!result || result.ok !== true || typeof result.cardId !== "string" || typeof result.oldAdminId !== "string" || typeof result.newAdminId !== "string" || !Number.isInteger(result.entitlementCount) || !Number.isInteger(result.revokedMappingCount)) {
      return { ok: false, status: 503, code: "IDEMPOTENCY_RECORD_INVALID" };
    }
    return { ...result, idempotent: true };
  }
  __name(replay, "replay");
  return Object.freeze({
    async transfer({ actorId, sessionId, requestId: requestId2, idempotencyKey, cardId, targetAdminId }) {
      if (![actorId, sessionId, requestId2, cardId, targetAdminId].every((v) => ID_RE5.test(v || "")) || !KEY_RE.test(idempotencyKey || "")) {
        return { ok: false, status: 400, code: "INVALID_CARD_OWNER_TRANSFER" };
      }
      let payloadSha256;
      try {
        payloadSha256 = await sha256Hex2(canonicalOwnerTransferPayload(cardId, targetAdminId));
      } catch {
        return { ok: false, status: 503, code: "CRYPTO_UNAVAILABLE" };
      }
      try {
        const prior = await readRequest(actorId, idempotencyKey);
        if (prior)
          return replay(prior, payloadSha256);
      } catch {
        return { ok: false, status: 503, code: "OWNER_TRANSFER_IDEMPOTENCY_UNAVAILABLE" };
      }
      const requiredTables = [
        "app_cards",
        "app_users",
        "user_sessions",
        "app_entitlements",
        "app_groups",
        "app_card_group_mappings",
        "app_card_group_mapping_history",
        "app_admin_catalog_state",
        "app_admin_catalog_events",
        "app_card_owner_transfer_requests",
        "admin_audit_events"
      ];
      try {
        const tableResult = await db.prepare(
          "SELECT name FROM sqlite_master WHERE type='table' AND name IN (" + requiredTables.map(() => "?").join(",") + ")"
        ).bind(...requiredTables).all();
        const present = new Set(rows2(tableResult).map((x) => x.name));
        const missing = requiredTables.filter((x) => !present.has(x));
        if (missing.length)
          return { ok: false, status: 503, code: "OWNER_TRANSFER_SCHEMA_NOT_READY", missing };
      } catch {
        return { ok: false, status: 503, code: "OWNER_TRANSFER_SCHEMA_CHECK_UNAVAILABLE" };
      }
      let card, target, entitlements, mappings;
      try {
        card = await db.prepare(`SELECT id,admin_user_id,status,manual_disabled,expires_at,
          CASE WHEN expires_at IS NOT NULL AND datetime(expires_at)<=datetime('now') THEN 1 ELSE 0 END AS is_expired
          FROM app_cards WHERE id=? LIMIT 1`).bind(cardId).first();
        if (!card)
          return { ok: false, status: 404, code: "CARD_NOT_FOUND" };
        if (!["normal", "used"].includes(card.status) || card.manual_disabled === 1 || card.manual_disabled === true || card.is_expired === 1 || card.is_expired === true) {
          return { ok: false, status: 409, code: "CARD_NOT_TRANSFERABLE" };
        }
        if (card.admin_user_id === targetAdminId) {
          return { ok: false, status: 409, code: "CARD_ALREADY_OWNED_BY_TARGET" };
        }
        target = await db.prepare("SELECT id,status FROM app_users WHERE id=? LIMIT 1").bind(targetAdminId).first();
        if (!target || target.status !== "active") {
          return { ok: false, status: 409, code: "TARGET_ADMIN_NOT_ACTIVE" };
        }
        entitlements = rows2(await db.prepare(`SELECT id,admin_user_id,device_id,starts_at,expires_at,purge_at,status
          FROM app_entitlements WHERE card_id=? ORDER BY id`).bind(cardId).all()).map(normalizeEntitlement);
        if (entitlements.length > 1e3)
          return { ok: false, status: 409, code: "CARD_ENTITLEMENT_LIMIT_EXCEEDED" };
        if (entitlements.some((e) => e.admin_user_id !== card.admin_user_id)) {
          return { ok: false, status: 409, code: "CARD_ENTITLEMENT_OWNER_MISMATCH" };
        }
        mappings = rows2(await db.prepare(`SELECT m.id,m.card_id,m.admin_user_id,m.group_id,m.status,
            g.admin_user_id AS group_admin_user_id,g.mode
          FROM app_card_group_mappings m LEFT JOIN app_groups g ON g.id=m.group_id
          WHERE m.card_id=? AND m.status='active'
          ORDER BY m.group_id,m.id`).bind(cardId).all());
        if (mappings.length > 100)
          return { ok: false, status: 409, code: "CARD_MAPPING_LIMIT_EXCEEDED" };
        if (mappings.some((m) => m.admin_user_id !== card.admin_user_id || m.group_admin_user_id !== card.admin_user_id || m.mode !== "card")) {
          return { ok: false, status: 409, code: "CARD_MAPPING_OWNER_MISMATCH" };
        }
      } catch {
        return { ok: false, status: 503, code: "OWNER_TRANSFER_STATE_UNAVAILABLE" };
      }
      const oldAdminId = card.admin_user_id;
      if (!ID_RE5.test(oldAdminId || ""))
        return { ok: false, status: 503, code: "CARD_OWNER_INVALID" };
      const sortedMappings = mappings.slice().sort((a, b) => a.group_id.localeCompare(b.group_id));
      const groupIds = sortedMappings.map((m) => m.group_id);
      let response;
      let statements;
      try {
        response = {
          ok: true,
          cardId,
          oldAdminId,
          newAdminId: targetAdminId,
          entitlementCount: entitlements.length,
          revokedMappingCount: mappings.length,
          requestId: requestId2
        };
        statements = buildCardOwnerTransferStatements(db, {
          actorId,
          sessionId,
          requestId: requestId2,
          idempotencyKey,
          payloadSha256,
          responseJson: JSON.stringify(response),
          cardId,
          oldAdminId,
          targetAdminId,
          expectedCardStatus: card.status,
          expectedManualDisabled: card.manual_disabled === 1 || card.manual_disabled === true ? 1 : 0,
          expectedCardExpiresAt: card.expires_at ?? null,
          entitlements,
          mappings: sortedMappings,
          historyEventIds: sortedMappings.map(() => newId("cgh_")),
          catalogEventIds: groupIds.map(() => newId("evt_"))
        });
      } catch {
        return { ok: false, status: 503, code: "OWNER_TRANSFER_PLAN_UNAVAILABLE" };
      }
      try {
        const result = await db.batch(statements);
        const finalRows = rows2(result?.[result.length - 1]);
        const final = finalRows[0];
        if (!final || final.id !== cardId || final.admin_user_id !== targetAdminId || Number(final.entitlement_count) !== entitlements.length) {
          try {
            const saved = await readRequest(actorId, idempotencyKey);
            const recovered = replay(saved, payloadSha256);
            if (recovered)
              return recovered;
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
          if (recovered)
            return recovered;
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
    }
  });
}
__name(createCardOwnerTransferAdapter, "createCardOwnerTransferAdapter");

// Worker.js
var VERSION = "2.5.0-rc1";
var CANON_VERSION = "v1.0-1";
var MAX_BODY = 32 * 1024;
var MAX_SUB_BYTES = 1024 * 1024;
var MAX_NODES_PER_SOURCE = 500;
var MAX_SYNC_SOURCES = 12;
var FETCH_TIMEOUT_MS = 1e4;
var MAX_LOG_ERROR = 500;
var LEASE_MS = 30 * 60 * 1e3;
var PBKDF2_ITERATIONS = 1e5;
var PBKDF2_MAX_SUPPORTED = 1e5;
var PBKDF2_MIN_ITERATIONS = 1e5;
var ALLOWED_OVERRIDE_FIELDS = /* @__PURE__ */ new Set(["name", "protocol", "server", "port", "tier", "enabled", "app_visible"]);
var ALLOWED_SCOPES = /* @__PURE__ */ new Set(["read", "operate", "manage"]);
var ALLOWED_PROTOCOLS = /* @__PURE__ */ new Set(["vless", "vmess", "trojan", "ss"]);
var SORTABLE_COLUMNS = /* @__PURE__ */ new Set(["name", "created_at", "updated_at", "port", "tier"]);
var JSON_HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store",
  "x-content-type-options": "nosniff"
};
function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), { status, headers: { ...JSON_HEADERS, ...headers } });
}
__name(json, "json");
function fail2(message, status = 400, extra = {}, headers = {}) {
  return json({ ok: false, error: message, ...extra }, status, headers);
}
__name(fail2, "fail");
function s(v, max = 500) {
  return String(v ?? "").trim().slice(0, max);
}
__name(s, "s");
function num(v, def = null) {
  const n = Number(v);
  return Number.isFinite(n) ? n : def;
}
__name(num, "num");
function validId(v) {
  return /^[A-Za-z0-9_-]{1,80}$/.test(String(v || ""));
}
__name(validId, "validId");
function isPlainObject(v) {
  return !!v && typeof v === "object" && !Array.isArray(v);
}
__name(isPlainObject, "isPlainObject");
function parseBool01(v) {
  if (v === true || v === 1 || v === "1")
    return 1;
  if (v === false || v === 0 || v === "0")
    return 0;
  return null;
}
__name(parseBool01, "parseBool01");
function intParam(raw, { min, max, def, name = "\u53C2\u6570" }) {
  if (raw === void 0 || raw === null || raw === "")
    return { value: def };
  const str = String(raw).trim();
  if (!/^-?\d{1,9}$/.test(str))
    return { error: `${name}\u5FC5\u987B\u662F\u6574\u6570` };
  const n = Number(str);
  if (!Number.isInteger(n) || n < min || n > max)
    return { error: `${name}\u5FC5\u987B\u5728 ${min}-${max} \u4E4B\u95F4` };
  return { value: n };
}
__name(intParam, "intParam");
function parsePaging(params) {
  const get = /* @__PURE__ */ __name((k) => params && typeof params.get === "function" ? params.get(k) : params?.[k], "get");
  const limit = intParam(get("limit"), { min: 1, max: 500, def: 50, name: "limit" });
  if (limit.error)
    return limit;
  const offset = intParam(get("offset"), { min: 0, max: 1e6, def: 0, name: "offset" });
  if (offset.error)
    return offset;
  return { limit: limit.value, offset: offset.value };
}
__name(parsePaging, "parsePaging");
async function sha256Hex3(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((x) => x.toString(16).padStart(2, "0")).join("");
}
__name(sha256Hex3, "sha256Hex");
function timingSafeEqual(a, b) {
  const aa = String(a ?? ""), bb = String(b ?? "");
  let diff = aa.length ^ bb.length;
  const n = Math.max(aa.length, bb.length);
  for (let i = 0; i < n; i++)
    diff |= (aa.charCodeAt(i) || 0) ^ (bb.charCodeAt(i) || 0);
  return diff === 0;
}
__name(timingSafeEqual, "timingSafeEqual");
function newId2() {
  return crypto.randomUUID().replace(/-/g, "");
}
__name(newId2, "newId");
async function appFreeGroupAlreadyExists(db, adminId, exceptGroupId = null) {
  const row = exceptGroupId ? await db.prepare("SELECT id FROM app_groups WHERE admin_user_id = ? AND mode = 'free' AND id <> ? LIMIT 1").bind(adminId, exceptGroupId).first() : await db.prepare("SELECT id FROM app_groups WHERE admin_user_id = ? AND mode = 'free' LIMIT 1").bind(adminId).first();
  return !!row;
}
__name(appFreeGroupAlreadyExists, "appFreeGroupAlreadyExists");
function appFreeGroupUniquenessGuard(db, adminId, exceptGroupId = null) {
  return exceptGroupId ? assertStmt(
    db,
    "NOT EXISTS (SELECT 1 FROM app_groups WHERE admin_user_id = ? AND mode = 'free' AND id <> ?)",
    [adminId, exceptGroupId]
  ) : assertStmt(
    db,
    "NOT EXISTS (SELECT 1 FROM app_groups WHERE admin_user_id = ? AND mode = 'free')",
    [adminId]
  );
}
__name(appFreeGroupUniquenessGuard, "appFreeGroupUniquenessGuard");
function appCatalogEventStatements(db, adminId, events) {
  if (!validId(adminId) || !Array.isArray(events) || !events.length)
    return [];
  const statements = [
    db.prepare(`INSERT INTO app_admin_catalog_state
      (admin_user_id, current_generation, updated_at)
      VALUES (?, 0, unixepoch())
      ON CONFLICT(admin_user_id) DO NOTHING`).bind(adminId)
  ];
  for (const event of events) {
    if (!event || !validId(event.groupId) || !["upsert", "tombstone"].includes(event.kind)) {
      throw new TypeError("INVALID_APP_CATALOG_EVENT");
    }
    const payload = jsonText(event.payload || {});
    statements.push(db.prepare(`WITH clock(now) AS (SELECT unixepoch())
      INSERT INTO app_admin_catalog_events
        (event_id, admin_user_id, generation, event_kind, resource_type,
         group_id, node_id, payload_json, content_hash, created_at, delete_after)
      SELECT ?, c.admin_user_id, c.current_generation + 1, ?, 'group',
             ?, NULL, ?, '', clock.now,
             CASE WHEN ? = 'tombstone' THEN clock.now + 86400 ELSE NULL END
        FROM app_admin_catalog_state c CROSS JOIN clock
       WHERE c.admin_user_id = ?`).bind(newId2(), event.kind, event.groupId, payload, event.kind, adminId));
  }
  return statements;
}
__name(appCatalogEventStatements, "appCatalogEventStatements");
async function bumpAppCatalogForAdmin(db, adminId, payload) {
  try {
    const plan = await appCatalogAdminGroupsEventPlan(db, adminId, payload || { card_groups_changed: true });
    if (!plan) return;
    await db.batch([plan.guard, ...plan.statements]).catch(() => {
    });
  } catch {
  }
}
async function appCatalogAdminGroupsEventPlan(db, adminId, payload) {
  const rows3 = await db.prepare(
    "SELECT id AS group_id, admin_user_id FROM app_groups WHERE admin_user_id = ? ORDER BY id"
  ).bind(adminId).all();
  const groups = (rows3.results || []).map((row) => ({
    group_id: row.group_id,
    admin_user_id: row.admin_user_id
  }));
  const snapshot = JSON.stringify(groups);
  const guard = assertStmt(
    db,
    `(SELECT COUNT(*) FROM app_groups WHERE admin_user_id = ?) = ?
     AND NOT EXISTS (
       SELECT 1 FROM app_groups g
        WHERE g.admin_user_id = ?
          AND NOT EXISTS (
            SELECT 1 FROM json_each(?) j
             WHERE json_extract(j.value, '$.group_id') = g.id
               AND json_extract(j.value, '$.admin_user_id') = g.admin_user_id
          )
     )`,
    [adminId, groups.length, adminId, snapshot]
  );
  const statements = appCatalogEventStatements(db, adminId, groups.map((group) => ({
    kind: "upsert",
    groupId: group.group_id,
    payload: { ...payload || {} }
  })));
  return { guard, statements, groupCount: groups.length };
}
__name(appCatalogAdminGroupsEventPlan, "appCatalogAdminGroupsEventPlan");
async function appCatalogGroupSourceEventPlan(db, adminId, groupId, sourceId, attached) {
  const current = await db.prepare(
    "SELECT 1 AS ok FROM app_group_sources WHERE group_id = ? AND source_id = ?"
  ).bind(groupId, sourceId).first();
  const wasAttached = !!current;
  const guard = assertStmt(
    db,
    `EXISTS (SELECT 1 FROM app_groups WHERE id = ? AND admin_user_id = ?)
     AND (SELECT COUNT(*) FROM app_group_sources WHERE group_id = ? AND source_id = ?) = ?`,
    [groupId, adminId, groupId, sourceId, wasAttached ? 1 : 0]
  );
  if (wasAttached === !!attached)
    return { guard, statements: [], changed: false, nodeEventCount: 0 };
  const nodes = attached ? await db.prepare(
    `SELECT n.id AS node_id, n.fingerprint
           FROM node_records n
           JOIN subscription_sources s ON s.id = n.source_id
          WHERE n.source_id = ? AND n.enabled = 1 AND s.enabled = 1
            AND NOT EXISTS (
              SELECT 1 FROM source_approvals a
               WHERE a.source_id = s.id AND a.status <> 'approved'
            )
          ORDER BY n.id`
  ).bind(sourceId).all() : await db.prepare(
    `SELECT n.id AS node_id, n.fingerprint
           FROM node_records n
          WHERE n.source_id = ?
            AND NOT EXISTS (
              SELECT 1 FROM app_admin_catalog_events e
               WHERE e.admin_user_id = ? AND e.group_id = ? AND e.node_id = n.id
                 AND e.resource_type = 'node' AND e.event_kind = 'tombstone'
                 AND e.generation = (
                   SELECT MAX(e2.generation) FROM app_admin_catalog_events e2
                    WHERE e2.admin_user_id = e.admin_user_id
                      AND e2.group_id = e.group_id AND e2.node_id = e.node_id
                      AND e2.resource_type = 'node'
                 )
            )
          ORDER BY n.id`
  ).bind(sourceId, adminId, groupId).all();
  const nodeEvents = (nodes.results || []).filter((node) => validId(node.node_id)).map((node) => ({
    kind: attached ? "upsert" : "tombstone",
    groupId,
    nodeId: node.node_id,
    payload: {
      source_id: sourceId,
      fingerprint: node.fingerprint,
      reason: attached ? "source_attached_to_group" : "source_detached_from_group"
    }
  }));
  const groupEvents = appCatalogEventStatements(db, adminId, [{
    kind: "upsert",
    groupId,
    payload: { source_changed: true, source_id: sourceId, attached: !!attached }
  }]);
  return {
    guard,
    statements: [
      ...groupEvents,
      ...appCatalogBulkNodeEventStatements(db, adminId, nodeEvents)
    ],
    changed: true,
    nodeEventCount: nodeEvents.length
  };
}
__name(appCatalogGroupSourceEventPlan, "appCatalogGroupSourceEventPlan");
async function appCatalogSourceEventPlan(db, sourceId, payload) {
  const rows3 = await db.prepare(
    `SELECT DISTINCT g.id AS group_id, g.admin_user_id
       FROM app_group_sources gs
       JOIN app_groups g ON g.id = gs.group_id
      WHERE gs.source_id = ?
      ORDER BY g.admin_user_id, g.id`
  ).bind(sourceId).all();
  const groups = (rows3.results || []).map((row) => ({
    group_id: row.group_id,
    admin_user_id: row.admin_user_id
  }));
  const snapshot = JSON.stringify(groups);
  const guard = assertStmt(
    db,
    `(SELECT COUNT(*) FROM app_group_sources gs
        JOIN app_groups g ON g.id = gs.group_id WHERE gs.source_id = ?) = ?
     AND NOT EXISTS (
       SELECT 1 FROM app_group_sources gs
        JOIN app_groups g ON g.id = gs.group_id
       WHERE gs.source_id = ?
         AND NOT EXISTS (
           SELECT 1 FROM json_each(?) j
            WHERE json_extract(j.value, '$.group_id') = g.id
              AND json_extract(j.value, '$.admin_user_id') = g.admin_user_id
         )
     )`,
    [sourceId, groups.length, sourceId, snapshot]
  );
  const source = await db.prepare(
    "SELECT enabled FROM subscription_sources WHERE id = ?"
  ).bind(sourceId).first();
  const approval = await db.prepare(
    "SELECT status FROM source_approvals WHERE source_id = ?"
  ).bind(sourceId).first();
  const nextEnabled = payload?.source_enabled ?? payload?.enabled ?? source?.enabled ?? 0;
  const nextApproval = payload?.source_approval ?? payload?.approval_status ?? approval?.status ?? "approved";
  const explicitlyUnassigned = Object.prototype.hasOwnProperty.call(payload || {}, "next_owner") && payload.next_owner === null;
  const visible = !!source && Number(nextEnabled) === 1 && nextApproval === "approved" && payload?.source_archived !== true && !explicitlyUnassigned;
  const byAdmin = /* @__PURE__ */ new Map();
  const add = /* @__PURE__ */ __name((adminId, event) => {
    if (!byAdmin.has(adminId))
      byAdmin.set(adminId, []);
    byAdmin.get(adminId).push(event);
  }, "add");
  for (const group of groups) {
    add(group.admin_user_id, {
      kind: "upsert",
      groupId: group.group_id,
      payload: { ...payload || {}, source_id: sourceId }
    });
  }
  const nodes = await db.prepare(
    "SELECT id AS node_id, fingerprint FROM node_records WHERE source_id = ? AND enabled = 1 ORDER BY id"
  ).bind(sourceId).all();
  const nodeRows = nodes.results || [];
  let nodeEventCount = 0;
  for (const group of groups) {
    let visibleNodes = nodeRows;
    if (!visible) {
      const pending = await db.prepare(
        `SELECT n.id AS node_id, n.fingerprint
           FROM node_records n
          WHERE n.source_id = ?
            AND NOT EXISTS (
              SELECT 1 FROM app_admin_catalog_events e
               WHERE e.admin_user_id = ? AND e.group_id = ? AND e.node_id = n.id
                 AND e.resource_type = 'node' AND e.event_kind = 'tombstone'
                 AND e.generation = (
                   SELECT MAX(e2.generation) FROM app_admin_catalog_events e2
                    WHERE e2.admin_user_id = e.admin_user_id
                      AND e2.group_id = e.group_id AND e2.node_id = e.node_id
                      AND e2.resource_type = 'node'
                 )
            )`
      ).bind(sourceId, group.admin_user_id, group.group_id).all();
      visibleNodes = pending.results || [];
    }
    for (const node of visibleNodes) {
      if (!validId(node.node_id))
        continue;
      add(group.admin_user_id, {
        kind: visible ? "upsert" : "tombstone",
        groupId: group.group_id,
        nodeId: node.node_id,
        payload: {
          source_id: sourceId,
          fingerprint: node.fingerprint,
          reason: visible ? "source_visible" : "source_not_visible"
        }
      });
      nodeEventCount++;
    }
  }
  const statements = [];
  for (const [adminId, events] of byAdmin) {
    const groupEvents = events.filter((event) => event.kind === "upsert" && !event.nodeId);
    const nodeEvents = events.filter((event) => !!event.nodeId);
    statements.push(...appCatalogEventStatements(db, adminId, groupEvents));
    statements.push(...appCatalogBulkNodeEventStatements(db, adminId, nodeEvents));
  }
  return {
    guard,
    statements,
    groupCount: groups.length,
    nodeEventCount,
    sourceVisible: visible
  };
}
__name(appCatalogSourceEventPlan, "appCatalogSourceEventPlan");
function appCatalogNodeEventStatements(db, adminId, events) {
  if (!validId(adminId) || !Array.isArray(events) || !events.length)
    return [];
  const statements = [
    db.prepare(`INSERT INTO app_admin_catalog_state
      (admin_user_id, current_generation, updated_at)
      VALUES (?, 0, unixepoch())
      ON CONFLICT(admin_user_id) DO NOTHING`).bind(adminId)
  ];
  for (const event of events) {
    if (!event || !validId(event.groupId) || !validId(event.nodeId) || !["upsert", "tombstone"].includes(event.kind)) {
      throw new TypeError("INVALID_APP_CATALOG_NODE_EVENT");
    }
    const payload = jsonText(event.payload || {});
    statements.push(db.prepare(`WITH clock(now) AS (SELECT unixepoch())
      INSERT INTO app_admin_catalog_events
        (event_id, admin_user_id, generation, event_kind, resource_type,
         group_id, node_id, payload_json, content_hash, created_at, delete_after)
      SELECT ?, c.admin_user_id, c.current_generation + 1, ?, 'node',
             ?, ?, ?, '', clock.now,
             CASE WHEN ? = 'tombstone' THEN clock.now + 86400 ELSE NULL END
        FROM app_admin_catalog_state c CROSS JOIN clock
       WHERE c.admin_user_id = ?`).bind(newId2(), event.kind, event.groupId, event.nodeId, payload, event.kind, adminId));
  }
  return statements;
}
__name(appCatalogNodeEventStatements, "appCatalogNodeEventStatements");
function appCatalogBulkNodeEventStatements(db, adminId, events) {
  if (!validId(adminId) || !Array.isArray(events) || !events.length)
    return [];
  if (events.length > 1e4)
    throw new RangeError("APP_CATALOG_NODE_EVENT_BATCH_TOO_LARGE");
  const normalized = events.map((event) => {
    if (!event || !validId(event.groupId) || !validId(event.nodeId) || !["upsert", "tombstone"].includes(event.kind)) {
      throw new TypeError("INVALID_APP_CATALOG_BULK_NODE_EVENT");
    }
    return {
      event_id: newId2(),
      kind: event.kind,
      group_id: event.groupId,
      node_id: event.nodeId,
      payload_json: jsonText(event.payload || {})
    };
  });
  return [
    db.prepare(`INSERT INTO app_admin_catalog_state
      (admin_user_id, current_generation, updated_at)
      VALUES (?, 0, unixepoch())
      ON CONFLICT(admin_user_id) DO NOTHING`).bind(adminId),
    db.prepare(`WITH base AS (
        SELECT current_generation FROM app_admin_catalog_state WHERE admin_user_id = ?
      ), items AS (
        SELECT CAST(j.key AS INTEGER) AS ord,
               json_extract(j.value, '$.event_id') AS event_id,
               json_extract(j.value, '$.kind') AS event_kind,
               json_extract(j.value, '$.group_id') AS group_id,
               json_extract(j.value, '$.node_id') AS node_id,
               json_extract(j.value, '$.payload_json') AS payload_json
          FROM json_each(?) j
      )
      INSERT INTO app_admin_catalog_events
        (event_id, admin_user_id, generation, event_kind, resource_type,
         group_id, node_id, payload_json, content_hash, created_at, delete_after)
      SELECT items.event_id, ?, base.current_generation + items.ord + 1,
             items.event_kind, 'node', items.group_id, items.node_id,
             items.payload_json, '', unixepoch(),
             CASE WHEN items.event_kind = 'tombstone' THEN unixepoch() + 86400 ELSE NULL END
        FROM items CROSS JOIN base
       ORDER BY items.ord`).bind(adminId, JSON.stringify(normalized), adminId)
  ];
}
__name(appCatalogBulkNodeEventStatements, "appCatalogBulkNodeEventStatements");
async function appCatalogSourceNodeEventPlan(db, sourceId, taskId, disableMissing) {
  const groupRows = await db.prepare(
    `SELECT DISTINCT g.id AS group_id, g.admin_user_id
       FROM app_group_sources gs
       JOIN app_groups g ON g.id = gs.group_id
      WHERE gs.source_id = ?
      ORDER BY g.admin_user_id, g.id`
  ).bind(sourceId).all();
  const groups = (groupRows.results || []).map((row) => ({
    group_id: row.group_id,
    admin_user_id: row.admin_user_id
  }));
  const snapshot = JSON.stringify(groups);
  const guard = assertStmt(
    db,
    `(SELECT COUNT(*) FROM app_group_sources gs
        JOIN app_groups g ON g.id = gs.group_id WHERE gs.source_id = ?) = ?
     AND NOT EXISTS (
       SELECT 1 FROM app_group_sources gs
        JOIN app_groups g ON g.id = gs.group_id
       WHERE gs.source_id = ?
         AND NOT EXISTS (
           SELECT 1 FROM json_each(?) j
            WHERE json_extract(j.value, '$.group_id') = g.id
              AND json_extract(j.value, '$.admin_user_id') = g.admin_user_id
         )
     )`,
    [sourceId, groups.length, sourceId, snapshot]
  );
  const staged = await db.prepare(
    `SELECT s.seq, COALESCE(n.id, json_extract(s.payload, '$.id')) AS node_id,
            json_extract(s.payload, '$.fp') AS fingerprint
       FROM sync_task_stage s
       LEFT JOIN node_records n
         ON n.source_id = ? AND n.fingerprint = json_extract(s.payload, '$.fp')
      WHERE s.task_id = ?
        AND (
          n.id IS NULL OR n.enabled IS NOT 1
          OR n.source_name IS NOT json_extract(s.payload, '$.sn')
          OR n.name IS NOT json_extract(s.payload, '$.n')
          OR n.protocol IS NOT json_extract(s.payload, '$.p')
          OR n.server IS NOT json_extract(s.payload, '$.h')
          OR n.port IS NOT json_extract(s.payload, '$.o')
          OR n.uri IS NOT json_extract(s.payload, '$.u')
          OR n.tier IS NOT json_extract(s.payload, '$.t')
        )
      ORDER BY s.seq`
  ).bind(sourceId, taskId).all();
  const stagedNodes = staged.results || [];
  const byAdmin = /* @__PURE__ */ new Map();
  const add = /* @__PURE__ */ __name((adminId, event) => {
    if (!byAdmin.has(adminId))
      byAdmin.set(adminId, []);
    byAdmin.get(adminId).push(event);
  }, "add");
  let tombstoneCount = 0;
  for (const group of groups) {
    for (const node of stagedNodes) {
      if (!validId(node.node_id))
        continue;
      add(group.admin_user_id, {
        kind: "upsert",
        groupId: group.group_id,
        nodeId: node.node_id,
        payload: { source_id: sourceId, fingerprint: node.fingerprint, sync_refresh: true }
      });
    }
    if (disableMissing) {
      const missing = await db.prepare(
        `SELECT n.id AS node_id, n.fingerprint
           FROM node_records n
          WHERE n.source_id = ?
            AND n.fingerprint NOT IN (
              SELECT json_extract(payload, '$.fp')
                FROM sync_task_stage WHERE task_id = ?
            )
            AND NOT EXISTS (
              SELECT 1 FROM app_admin_catalog_events e
               WHERE e.admin_user_id = ? AND e.group_id = ? AND e.node_id = n.id
                 AND e.resource_type = 'node' AND e.event_kind = 'tombstone'
                 AND e.generation = (
                   SELECT MAX(e2.generation) FROM app_admin_catalog_events e2
                    WHERE e2.admin_user_id = e.admin_user_id
                      AND e2.group_id = e.group_id AND e2.node_id = e.node_id
                      AND e2.resource_type = 'node'
                 )
            )`
      ).bind(sourceId, taskId, group.admin_user_id, group.group_id).all();
      for (const node of missing.results || []) {
        if (!validId(node.node_id))
          continue;
        add(group.admin_user_id, {
          kind: "tombstone",
          groupId: group.group_id,
          nodeId: node.node_id,
          payload: { source_id: sourceId, fingerprint: node.fingerprint, reason: "missing_from_source_sync" }
        });
        tombstoneCount++;
      }
    }
  }
  const statements = [];
  for (const [adminId, events] of byAdmin) {
    statements.push(...appCatalogBulkNodeEventStatements(db, adminId, events));
  }
  return {
    guard,
    statements,
    groupCount: groups.length,
    upsertCount: stagedNodes.length * groups.length,
    tombstoneCount
  };
}
__name(appCatalogSourceNodeEventPlan, "appCatalogSourceNodeEventPlan");
async function appCatalogNodeEventPlan(db, sourceId, nodeId, payload, kind = "tombstone") {
  const rows3 = await db.prepare(
    `SELECT DISTINCT g.id AS group_id, g.admin_user_id
       FROM app_group_sources gs
       JOIN app_groups g ON g.id = gs.group_id
      WHERE gs.source_id = ?
      ORDER BY g.admin_user_id, g.id`
  ).bind(sourceId).all();
  const groups = (rows3.results || []).map((row) => ({
    group_id: row.group_id,
    admin_user_id: row.admin_user_id
  }));
  const snapshot = JSON.stringify(groups);
  const guard = assertStmt(
    db,
    `(SELECT COUNT(*) FROM app_group_sources gs
        JOIN app_groups g ON g.id = gs.group_id WHERE gs.source_id = ?) = ?
     AND NOT EXISTS (
       SELECT 1 FROM app_group_sources gs
        JOIN app_groups g ON g.id = gs.group_id
       WHERE gs.source_id = ?
         AND NOT EXISTS (
           SELECT 1 FROM json_each(?) j
            WHERE json_extract(j.value, '$.group_id') = g.id
              AND json_extract(j.value, '$.admin_user_id') = g.admin_user_id
         )
     )`,
    [sourceId, groups.length, sourceId, snapshot]
  );
  const byAdmin = /* @__PURE__ */ new Map();
  for (const group of groups) {
    if (!byAdmin.has(group.admin_user_id))
      byAdmin.set(group.admin_user_id, []);
    byAdmin.get(group.admin_user_id).push({
      kind,
      groupId: group.group_id,
      nodeId,
      payload: { ...payload || {}, source_id: sourceId, node_id: nodeId }
    });
  }
  const statements = [];
  for (const [adminId, events] of byAdmin) {
    statements.push(...appCatalogNodeEventStatements(db, adminId, events));
  }
  return { guard, statements, groupCount: groups.length };
}
__name(appCatalogNodeEventPlan, "appCatalogNodeEventPlan");
function requestId(req) {
  const given = s(req.headers.get("x-request-id"), 80);
  return validId(given) ? given : newId2();
}
__name(requestId, "requestId");
function allowedOrigins(env) {
  return String(env.ADMIN_ORIGIN || "").split(",").map((x) => x.trim()).filter(Boolean);
}
__name(allowedOrigins, "allowedOrigins");
function corsHeaders(req, env) {
  const origin = req.headers.get("Origin");
  const list = allowedOrigins(env);
  const h = { vary: "Origin" };
  if (origin && list.includes(origin)) {
    h["access-control-allow-origin"] = origin;
    h["access-control-allow-methods"] = "GET,POST,PUT,PATCH,DELETE,OPTIONS";
    h["access-control-allow-headers"] = "Content-Type,Authorization,X-Request-Id,X-Effective-User,Idempotency-Key";
    h["access-control-max-age"] = "86400";
  }
  return h;
}
__name(corsHeaders, "corsHeaders");
function originAllowed(req, env) {
  const origin = req.headers.get("Origin");
  if (!origin)
    return true;
  return allowedOrigins(env).includes(origin);
}
__name(originAllowed, "originAllowed");
function b64(bytes) {
  let out = "";
  for (const b of bytes)
    out += String.fromCharCode(b);
  return btoa(out);
}
__name(b64, "b64");
function unb64(str) {
  const bin = atob(str);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}
__name(unb64, "unb64");
async function pbkdf2(password, saltBytes, iterations) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: saltBytes, iterations },
    key,
    256
  );
  return new Uint8Array(bits);
}
__name(pbkdf2, "pbkdf2");
async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await pbkdf2(password, salt, PBKDF2_ITERATIONS);
  return `pbkdf2$sha256$${PBKDF2_ITERATIONS}$${b64(salt)}$${b64(hash)}`;
}
__name(hashPassword, "hashPassword");
async function verifyPassword(password, stored) {
  const parts = String(stored || "").split("$");
  if (parts.length !== 5 || parts[0] !== "pbkdf2" || parts[1] !== "sha256")
    return false;
  const iterations = Number(parts[2]);
  if (!Number.isInteger(iterations) || iterations < PBKDF2_MIN_ITERATIONS)
    return false;
  if (iterations > PBKDF2_MAX_SUPPORTED) {
    try {
      console.warn(`[auth] stored hash uses ${iterations} iterations, above platform max ${PBKDF2_MAX_SUPPORTED}`);
    } catch {
    }
    return false;
  }
  let salt, expected;
  try {
    salt = unb64(parts[3]);
    expected = unb64(parts[4]);
  } catch {
    return false;
  }
  const actual = await pbkdf2(password, salt, iterations);
  return timingSafeEqual(b64(actual), b64(expected));
}
__name(verifyPassword, "verifyPassword");
function newSessionToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return b64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
__name(newSessionToken, "newSessionToken");
function sessionError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}
__name(sessionError, "sessionError");
function requiredSecret(env, name, minLength = 32) {
  const value = String(env?.[name] || "");
  if (value.length < minLength)
    throw sessionError("SECRET_NOT_CONFIGURED", `Worker Secret \u672A\u914D\u7F6E\u6216\u957F\u5EA6\u4E0D\u8DB3\uFF1A${name}`);
  return value;
}
__name(requiredSecret, "requiredSecret");
async function sessionTokenHash(token, env) {
  return sha256Hex3(`${requiredSecret(env, "SESSION_PEPPER", 32)}|${token}`);
}
__name(sessionTokenHash, "sessionTokenHash");
var SCOPE_RANK2 = { read: 1, operate: 2, manage: 3 };
function scopeSatisfies(granted, needed) {
  return (SCOPE_RANK2[granted] || 0) >= (SCOPE_RANK2[needed] || 99);
}
__name(scopeSatisfies, "scopeSatisfies");
async function resolveSession(req, env) {
  const header = req.headers.get("Authorization") || "";
  if (!header)
    return null;
  if (!/^Bearer\s+/i.test(header))
    throw sessionError("INVALID_SESSION", "Authorization \u683C\u5F0F\u65E0\u6548");
  const token = header.replace(/^Bearer\s+/i, "").trim();
  if (!token)
    throw sessionError("INVALID_SESSION", "Bearer Token \u4E3A\u7A7A");
  const adminToken = String(env.ADMIN_TOKEN || "");
  if (adminToken.length >= 32 && timingSafeEqual(token, adminToken)) {
    return { actorId: "legacy-admin", effectiveId: "legacy-admin", isSuper: true, session: null, legacy: true };
  }
  const tokenHash = await sessionTokenHash(token, env);
  const row = await env.DB.prepare(
    `SELECT s.id, s.user_id, s.acting_as_user_id, s.scope_id, s.expires_at, s.revoked_at,
            u.id AS u_id, u.username, u.role, u.status, u.display_name
       FROM user_sessions s
       LEFT JOIN app_users u ON u.id = s.user_id
      WHERE s.token_hash = ?`
  ).bind(tokenHash).first();
  if (!row)
    throw sessionError("INVALID_SESSION", "\u4F1A\u8BDD\u65E0\u6548\u3001\u5DF2\u64A4\u9500\u6216\u5DF2\u8FC7\u671F");
  if (row.revoked_at)
    throw sessionError("INVALID_SESSION", "\u4F1A\u8BDD\u65E0\u6548\u3001\u5DF2\u64A4\u9500\u6216\u5DF2\u8FC7\u671F");
  if (!row.u_id)
    throw sessionError("INVALID_SESSION", "\u4F1A\u8BDD\u65E0\u6548\u3001\u5DF2\u64A4\u9500\u6216\u5DF2\u8FC7\u671F");
  if (row.status !== "active")
    throw sessionError("INVALID_SESSION", "\u4F1A\u8BDD\u65E0\u6548\u3001\u5DF2\u64A4\u9500\u6216\u5DF2\u8FC7\u671F");
  const alive = await env.DB.prepare("SELECT 1 AS ok WHERE datetime(?) > datetime('now')").bind(row.expires_at).first();
  if (!alive)
    throw sessionError("INVALID_SESSION", "\u4F1A\u8BDD\u65E0\u6548\u3001\u5DF2\u64A4\u9500\u6216\u5DF2\u8FC7\u671F");
  const isSuper = row.role === "super_admin";
  let effectiveId = row.user_id;
  let scope = null;
  if (row.acting_as_user_id) {
    if (!isSuper)
      throw sessionError("INVALID_SESSION", "\u4F1A\u8BDD\u65E0\u6548\u3001\u5DF2\u64A4\u9500\u6216\u5DF2\u8FC7\u671F");
    if (!row.scope_id)
      throw sessionError("INVALID_SESSION", "\u4F1A\u8BDD\u65E0\u6548\u3001\u5DF2\u64A4\u9500\u6216\u5DF2\u8FC7\u671F");
    const grant = await env.DB.prepare(
      `SELECT scope FROM admin_user_scopes
        WHERE id = ? AND admin_user_id = ? AND target_user_id = ?
          AND revoked_at IS NULL
          AND (expires_at IS NULL OR datetime(expires_at) > datetime('now'))`
    ).bind(row.scope_id, row.user_id, row.acting_as_user_id).first();
    if (!grant)
      throw sessionError("INVALID_SESSION", "\u4F1A\u8BDD\u65E0\u6548\u3001\u5DF2\u64A4\u9500\u6216\u5DF2\u8FC7\u671F");
    effectiveId = row.acting_as_user_id;
    scope = grant.scope;
  }
  await env.DB.prepare(
    "UPDATE user_sessions SET last_seen_at = CURRENT_TIMESTAMP WHERE id = ? AND (last_seen_at IS NULL OR datetime(last_seen_at) < datetime('now','-10 minutes'))"
  ).bind(row.id).run().catch(() => {
  });
  // Owner rule (2026-12-06): an active session slides forward so the same browser is not asked
  // to log in again. Only extend when less than 30 days remain.
  await env.DB.prepare(
    "UPDATE user_sessions SET expires_at = datetime('now', ?) WHERE id = ? AND datetime(expires_at) < datetime('now', ?)"
  ).bind(`+${Math.min(24 * 365, Math.max(24, num(env.SESSION_TTL_HOURS, 2160)))} hours`, row.id, "+30 days").run().catch(() => {
  });
  return {
    actorId: row.user_id,
    effectiveId,
    scope,
    isSuper,
    session: {
      id: row.id,
      userId: row.user_id,
      actingAs: row.acting_as_user_id || null,
      scopeId: row.scope_id || null,
      username: row.username,
      role: row.role
    },
    legacy: false
  };
}
__name(resolveSession, "resolveSession");
function requireScope(ctx, need) {
  if (!ctx)
    return fail2("\u672A\u767B\u5F55", 401);
  if (ctx.actorId === ctx.effectiveId)
    return null;
  if (!ctx.isSuper)
    return fail2("\u9700\u8981\u6743\u9650", 403);
  const have = ctx.scope || null;
  if (!have)
    return fail2("\u534F\u52A9\u4F1A\u8BDD\u7F3A\u5C11\u6709\u6548\u6388\u6743", 403);
  if (!scopeSatisfies(have, need)) {
    return fail2(`\u534F\u52A9\u6743\u9650\u4E0D\u8DB3\uFF1A\u5F53\u524D ${have}\uFF0C\u6B64\u64CD\u4F5C\u9700\u8981 ${need}`, 403, { code: "SCOPE_INSUFFICIENT" });
  }
  return null;
}
__name(requireScope, "requireScope");
function scopeGuardStmt(db, ctx) {
  if (!ctx || ctx.actorId === ctx.effectiveId || !ctx.session?.scopeId)
    return null;
  return db.prepare(
    `SELECT CASE WHEN EXISTS (
        SELECT 1 FROM admin_user_scopes
         WHERE id = ? AND admin_user_id = ? AND target_user_id = ?
           AND revoked_at IS NULL
           AND (expires_at IS NULL OR datetime(expires_at) > datetime('now')))
      THEN 1 ELSE json_extract('scope-revoked', '$') END`
  ).bind(ctx.session.scopeId, ctx.actorId, ctx.effectiveId);
}
__name(scopeGuardStmt, "scopeGuardStmt");
async function userBatch(db, ctx, stmts) {
  const guard = scopeGuardStmt(db, ctx);
  return db.batch(guard ? [...stmts, guard] : stmts);
}
__name(userBatch, "userBatch");
function jsonText(value) {
  if (value === void 0 || value === null)
    return "";
  try {
    return JSON.stringify(value).slice(0, 4e3);
  } catch {
    return "";
  }
}
__name(jsonText, "jsonText");
function auditStmt(db, ctx, { action, targetType = "", targetId = "", before = null, after = null, result = "ok", reason = "", detail = "" }) {
  return db.prepare(
    `INSERT INTO admin_audit_events
       (actor_user_id, effective_user_id, action, target_type, target_id, request_id, before_json, after_json, result, reason, detail)
     VALUES (?,?,?,?,?,?,?,?,?,?,?)`
  ).bind(
    ctx.actorId || null,
    ctx.effectiveId || null,
    s(action, 100),
    s(targetType, 40),
    s(targetId, 120),
    s(ctx.requestId || "", 80),
    jsonText(before),
    jsonText(after),
    s(result, 20) || "ok",
    s(reason, 500),
    s(detail, 1e3)
  );
}
__name(auditStmt, "auditStmt");
async function auditDenied(db, ctx, action, reason, targetType = "", targetId = "") {
  try {
    await auditStmt(db, { ...ctx, requestId: ctx.requestId }, { action, targetType, targetId, result: "denied", reason }).run();
  } catch (e) {
    try {
      console.error(`[audit] denied-event write failed request=${ctx?.requestId || "-"} action=${action}`);
    } catch {
    }
  }
}
__name(auditDenied, "auditDenied");
var USERNAME_RE = /^[a-z0-9][a-z0-9_.-]{2,31}$/;
async function routeAuth(req, env, url, ctx) {
  const db = env.DB;
  const method = req.method;
  const path = url.pathname;
  if (path === "/api/auth/register" && method === "POST") {
    if (String(env.ALLOW_REGISTRATION || "") !== "1") {
      return fail2("\u672A\u5F00\u653E\u81EA\u52A9\u6CE8\u518C\uFF0C\u8BF7\u8054\u7CFB\u7BA1\u7406\u5458\u5F00\u901A\u8D26\u53F7", 403);
    }
    const body = await readJson(req);
    const username = s(body.username, 32).toLowerCase();
    const password = String(body.password ?? "");
    if (!USERNAME_RE.test(username))
      return fail2("\u7528\u6237\u540D\u9700\u4E3A 3-32 \u4F4D\u5C0F\u5199\u5B57\u6BCD/\u6570\u5B57/_.-\uFF0C\u4E14\u4EE5\u5B57\u6BCD\u6216\u6570\u5B57\u5F00\u5934", 400);
    if (password.length < 10 || password.length > 200)
      return fail2("\u5BC6\u7801\u957F\u5EA6\u9700\u4E3A 10-200 \u4F4D", 400);
    const exists = await db.prepare("SELECT id FROM app_users WHERE username = ?").bind(username).first();
    if (exists)
      return fail2("\u7528\u6237\u540D\u4E0D\u53EF\u7528", 409);
    // Owner rule (2026-12-05): clearing the browser or switching browsers must not reset the
    // guest allowance or allow unlimited accounts. Registration is capped per client IP.
    const regIpHash = await sha256Hex3(`${clientIp(req)}|${env.SESSION_PEPPER || ""}`);
    const regLimit = Math.max(1, num(env.REGISTER_IP_DAILY_LIMIT, 3));
    const regRecent = await db.prepare(
      "SELECT COUNT(*) AS n FROM register_ip_log WHERE ip_hash = ? AND created_at > datetime('now','-1 day')"
    ).bind(regIpHash).first().catch(() => ({ n: 0 }));
    if (Number(regRecent?.n || 0) >= regLimit)
      return fail2("\u540C\u4E00\u7F51\u7EDC\u4ECA\u5929\u6CE8\u518C\u5DF2\u8FBE\u4E0A\u9650\uFF0C\u8BF7\u660E\u5929\u518D\u8BD5\u6216\u8054\u7CFB\u7BA1\u7406\u5458", 429, { code: "REGISTER_IP_LIMITED" });
    const id = newId2();
    const hash = await hashPassword(password);
    await db.batch([
      db.prepare("INSERT INTO app_users(id, username, display_name, password_hash, role, status) VALUES(?,?,?,?,?,?)").bind(id, username, s(body.display_name, 60), hash, "user", "active"),
      db.prepare("INSERT INTO register_ip_log(ip_hash, user_id) VALUES(?,?)").bind(regIpHash, id),
      auditStmt(db, { actorId: id, effectiveId: id, requestId: ctx.requestId }, {
        action: "auth.register",
        targetType: "user",
        targetId: id,
        after: { username }
      })
    ]);
    await grantTrial(db, id).catch(() => {
    });
    return json({ ok: true, data: { id, username, role: "user", trial_days: VIP_TRIAL_DAYS } }, 201);
  }
  if (path === "/api/auth/bootstrap" && method === "POST") {
    if (!ctx || !ctx.isSuper || !ctx.legacy)
      return fail2("\u9700\u8981 ADMIN_TOKEN", 401);
    let stage = "init";
    try {
      stage = "read_body";
      const body = await readJson(req);
      stage = "validate";
      const username = s(body.username, 32).toLowerCase() || "admin";
      const password = String(body.password ?? "");
      if (!USERNAME_RE.test(username))
        return fail2("\u7528\u6237\u540D\u683C\u5F0F\u4E0D\u6B63\u786E", 400);
      if (password.length < 12)
        return fail2("\u8D85\u7EA7\u7BA1\u7406\u5458\u5BC6\u7801\u81F3\u5C11 12 \u4F4D", 400);
      const id = newId2();
      stage = "hash_password";
      const hash = await hashPassword(password);
      stage = "insert_user";
      const ins = await db.prepare(
        `INSERT INTO app_users(id, username, display_name, password_hash, role, status)
         SELECT ?,?,?,?, 'super_admin', 'active'
          WHERE NOT EXISTS (SELECT 1 FROM app_users)`
      ).bind(id, username, s(body.display_name, 60) || "\u603B\u7BA1\u7406\u5458", hash).run();
      if (!ins.meta?.changes)
        return fail2("\u5DF2\u5B58\u5728\u7528\u6237\uFF0Cbootstrap \u5DF2\u5173\u95ED", 409);
      stage = "write_audit";
      await db.batch([
        auditStmt(db, { actorId: "legacy-admin", effectiveId: id, requestId: ctx.requestId }, {
          action: "auth.bootstrap",
          targetType: "user",
          targetId: id,
          after: { username, role: "super_admin" },
          detail: "\u901A\u8FC7 ADMIN_TOKEN \u5B8C\u6210\u4E00\u6B21\u6027\u521D\u59CB\u5316"
        })
      ]);
      return json({ ok: true, data: { id, username, role: "super_admin" } }, 201);
    } catch (e) {
      try {
        console.error("[worker] request failed", String(ctxWithReq && ctxWithReq.requestId || ""), String(url && url.pathname || ""), String(e && e.name || ""), String(e && e.message || ""), String(e && e.stack || "").slice(0, 600));
      } catch {
      }
      try {
        if (env.DB) {
          const payload = JSON.stringify({
            at: new Date().toISOString(),
            path: String(url && url.pathname || ""),
            method: String(req.method || ""),
            name: String(e && e.name || ""),
            message: String(e && e.message || "").slice(0, 500),
            stack: String(e && e.stack || "").slice(0, 800)
          });
          await env.DB.prepare(
            "INSERT INTO app_settings(key,value,updated_at) VALUES('last_worker_error',?,CURRENT_TIMESTAMP) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=CURRENT_TIMESTAMP"
          ).bind(payload).run();
        }
      } catch {
      }
      if (String(env.DIAGNOSTICS || "") === "1") {
        return json({
          ok: false,
          error: `\u521D\u59CB\u5316\u5931\u8D25\uFF08\u8BCA\u65AD\u6A21\u5F0F\uFF0C\u505C\u5728\u7B2C ${stage} \u6B65\uFF09`,
          stage,
          code: String(e?.name || "Error"),
          detail: String(e?.message || e || "").slice(0, 300)
        }, 500);
      }
      throw e;
    }
  }
  if (path === "/api/auth/login" && method === "POST") {
    const body = await readJson(req);
    const username = s(body.username, 32).toLowerCase();
    const password = String(body.password ?? "");
    if (!USERNAME_RE.test(username) || !password) {
      return fail2("\u7528\u6237\u540D\u6216\u5BC6\u7801\u4E0D\u6B63\u786E", 401);
    }
    const row = await db.prepare(
      "SELECT id, username, password_hash, role, status, failed_login_count, locked_until FROM app_users WHERE username = ?"
    ).bind(username).first();
    const generic = fail2("\u7528\u6237\u540D\u6216\u5BC6\u7801\u4E0D\u6B63\u786E", 401);
    if (!row) {
      await pbkdf2(password, new Uint8Array(16), PBKDF2_MIN_ITERATIONS).catch(() => {
      });
      return generic;
    }
    if (row.locked_until) {
      const locked = await db.prepare("SELECT 1 AS ok WHERE datetime(?) > datetime('now')").bind(row.locked_until).first();
      if (locked)
        return fail2("\u8D26\u53F7\u6682\u65F6\u9501\u5B9A\uFF0C\u8BF7\u7A0D\u540E\u518D\u8BD5", 423);
    }
    if (row.status !== "active")
      return fail2("\u8D26\u53F7\u5DF2\u505C\u7528", 403);
    const okPassword = await verifyPassword(password, row.password_hash);
    if (!okPassword) {
      const failed = Number(row.failed_login_count || 0) + 1;
      if (failed >= 5) {
        await db.prepare("UPDATE app_users SET failed_login_count = 0, locked_until = datetime('now','+15 minutes'), updated_at = CURRENT_TIMESTAMP WHERE id = ?").bind(row.id).run();
      } else {
        await db.prepare("UPDATE app_users SET failed_login_count = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?").bind(failed, row.id).run();
      }
      await auditDenied(db, { actorId: row.id, effectiveId: row.id, requestId: ctx.requestId }, "auth.login.failed", "\u5BC6\u7801\u9519\u8BEF", "user", row.id);
      return generic;
    }
    const token = newSessionToken();
    const tokenHash = await sessionTokenHash(token, env);
    const ttlHours = Math.min(24 * 365, Math.max(24, num(env.SESSION_TTL_HOURS, 2160)));
    const sessionId = newId2();
    await db.batch([
      db.prepare(
        "INSERT INTO user_sessions(id, user_id, token_hash, expires_at, user_agent) VALUES(?,?,?,datetime('now', ?),?)"
      ).bind(sessionId, row.id, tokenHash, `+${ttlHours} hours`, s(req.headers.get("user-agent"), 200)),
      db.prepare("UPDATE app_users SET failed_login_count = 0, locked_until = NULL, last_login_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?").bind(row.id),
      auditStmt(db, { actorId: row.id, effectiveId: row.id, requestId: ctx.requestId }, {
        action: "auth.login",
        targetType: "session",
        targetId: sessionId
      })
    ]);
    return json({
      ok: true,
      data: { token, expires_in_hours: ttlHours, user: { id: row.id, username: row.username, role: row.role } }
    });
  }
  if (path === "/api/auth/me" && method === "GET") {
    if (!ctx || ctx.legacy)
      return fail2("\u672A\u767B\u5F55", 401);
    const user = await db.prepare("SELECT id, username, display_name, role, status, created_at, last_login_at FROM app_users WHERE id = ?").bind(ctx.actorId).first();
    try {
      const emailRow = await db.prepare(
        "SELECT email FROM app_user_emails WHERE user_id = ? AND verified = 1 LIMIT 1"
      ).bind(ctx.actorId).first();
      if (user && emailRow && emailRow.email)
        user.email = String(emailRow.email);
    } catch {
    }
    return json({
      ok: true,
      data: {
        user,
        vip: await vipStatus(db, ctx.actorId),
        effective_user_id: ctx.effectiveId,
        impersonating: ctx.actorId !== ctx.effectiveId,
        session_id: ctx.session?.id || null
      }
    });
  }
  if (path === "/api/auth/password" && method === "PUT") {
    if (!ctx || ctx.legacy)
      return fail2("\u672A\u767B\u5F55", 401);
    const body = await readJson(req);
    const current = String(body.current_password ?? "");
    const next = String(body.new_password ?? "");
    if (next.length < 10 || next.length > 200)
      return fail2("\u65B0\u5BC6\u7801\u957F\u5EA6\u9700\u4E3A 10-200 \u4F4D", 400);
    if (next === current)
      return fail2("\u65B0\u5BC6\u7801\u4E0D\u80FD\u4E0E\u5F53\u524D\u5BC6\u7801\u76F8\u540C", 400);
    const me = await db.prepare("SELECT id, password_hash FROM app_users WHERE id = ?").bind(ctx.actorId).first();
    if (!me)
      return fail2("\u7528\u6237\u4E0D\u5B58\u5728", 404);
    if (!await verifyPassword(current, me.password_hash)) {
      await auditDenied(db, ctx, "auth.password.change", "\u5F53\u524D\u5BC6\u7801\u9519\u8BEF", "user", ctx.actorId);
      return fail2("\u5F53\u524D\u5BC6\u7801\u4E0D\u6B63\u786E", 403);
    }
    const hash = await hashPassword(next);
    await db.batch([
      db.prepare("UPDATE app_users SET password_hash = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?").bind(hash, ctx.actorId),
      // 保留当前会话，撤销其他会话，避免旧 token 继续可用
      db.prepare("UPDATE user_sessions SET revoked_at = CURRENT_TIMESTAMP WHERE user_id = ? AND id <> ? AND revoked_at IS NULL").bind(ctx.actorId, ctx.session?.id || ""),
      auditStmt(db, ctx, { action: "auth.password.change", targetType: "user", targetId: ctx.actorId, detail: "\u7528\u6237\u81EA\u52A9\u4FEE\u6539\u5BC6\u7801\uFF0C\u5176\u4ED6\u4F1A\u8BDD\u5DF2\u64A4\u9500" })
    ]);
    return json({ ok: true, data: { changed: true, other_sessions_revoked: true } });
  }
  if (path === "/api/auth/password/forgot" && method === "POST") {
    return passwordForgotRoute(req, env, url, ctx);
  }
  if (path === "/api/auth/password/reset" && method === "POST") {
    return passwordResetRoute(req, env, url, ctx);
  }
  if ((path === "/api/auth/logout" || path === "/api/auth/revoke-session") && method === "POST") {
    if (!ctx || ctx.legacy)
      return fail2("\u672A\u767B\u5F55", 401);
    const body = path === "/api/auth/revoke-session" ? await readJson(req) : {};
    const target = s(body.session_id, 80);
    if (target) {
      const row = await db.prepare("SELECT id, user_id FROM user_sessions WHERE id = ?").bind(target).first();
      if (!row)
        return fail2("\u4F1A\u8BDD\u4E0D\u5B58\u5728", 404);
      if (row.user_id !== ctx.actorId && !ctx.isSuper) {
        await auditDenied(db, ctx, "auth.session.revoke", "\u975E\u672C\u4EBA\u4F1A\u8BDD", "session", target);
        return fail2("\u65E0\u6743\u64A4\u9500\u8BE5\u4F1A\u8BDD", 403);
      }
      await db.batch([
        db.prepare("UPDATE user_sessions SET revoked_at = CURRENT_TIMESTAMP WHERE id = ? AND revoked_at IS NULL").bind(target),
        auditStmt(db, ctx, { action: "auth.session.revoke", targetType: "session", targetId: target, reason: s(body.reason, 200) })
      ]);
      return json({ ok: true });
    }
    await db.batch([
      db.prepare("UPDATE user_sessions SET revoked_at = CURRENT_TIMESTAMP WHERE id = ?").bind(ctx.session.id),
      auditStmt(db, ctx, { action: "auth.logout", targetType: "session", targetId: ctx.session.id })
    ]);
    return json({ ok: true });
  }
  return fail2("\u63A5\u53E3\u4E0D\u5B58\u5728", 404);
}
__name(routeAuth, "routeAuth");
var AUTH_EMAIL_RE = /^[A-Za-z0-9.!#$%&'*+\/=?^_`{|}~-]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;
var AUTH_CODE_TTL_MINUTES = 10;
var AUTH_CODE_MAX_ATTEMPTS = 5;
function normalizeEmail(value) {
  return String(value ?? "").trim().toLowerCase();
}
__name(normalizeEmail, "normalizeEmail");
function validEmail(email) {
  return email.length >= 3 && email.length <= 254 && AUTH_EMAIL_RE.test(email);
}
__name(validEmail, "validEmail");
function randomAuthCode() {
  const buf = new Uint32Array(1);
  for (let i = 0; i < 16; i++) {
    crypto.getRandomValues(buf);
    if (buf[0] < 4294000000)
      return String(buf[0] % 1e6).padStart(6, "0");
  }
  return String(crypto.getRandomValues(buf)[0] % 1e6).padStart(6, "0");
}
__name(randomAuthCode, "randomAuthCode");
async function authCodeHash(env, { id, purpose, email, code }) {
  const pepper = requiredSecret(env, "SESSION_PEPPER", 32);
  return sha256Hex3(`auth-code-v1|${pepper}|${purpose}|${id}|${email}|${code}`);
}
__name(authCodeHash, "authCodeHash");
async function issueAuthCode(db, env, { userId, purpose, email }) {
  const id = newId2();
  const code = randomAuthCode();
  const codeHash = await authCodeHash(env, { id, purpose, email, code });
  await db.batch([
    db.prepare("UPDATE app_auth_codes SET used_at = CURRENT_TIMESTAMP WHERE user_id = ? AND purpose = ? AND used_at IS NULL").bind(userId, purpose),
    db.prepare(
      `INSERT INTO app_auth_codes(id, user_id, purpose, code_hash, email, expires_at, attempts, created_at)
       VALUES(?,?,?,?,?, datetime('now', ?), 0, CURRENT_TIMESTAMP)`
    ).bind(id, userId, purpose, codeHash, email, `+${AUTH_CODE_TTL_MINUTES} minutes`)
  ]);
  return { id, code };
}
__name(issueAuthCode, "issueAuthCode");
async function matchAuthCode(db, env, { userId, purpose, email, code }) {
  const row = await db.prepare(
    `SELECT id, code_hash, attempts FROM app_auth_codes
      WHERE user_id = ? AND purpose = ? AND email = ?
        AND used_at IS NULL AND attempts < ?
        AND datetime(expires_at) > datetime('now')
      ORDER BY datetime(created_at) DESC, id DESC LIMIT 1`
  ).bind(userId, purpose, email, AUTH_CODE_MAX_ATTEMPTS).first();
  if (!row)
    return null;
  const expected = await authCodeHash(env, { id: row.id, purpose, email, code });
  if (!timingSafeEqual(expected, String(row.code_hash || ""))) {
    await db.prepare("UPDATE app_auth_codes SET attempts = attempts + 1 WHERE id = ? AND used_at IS NULL").bind(row.id).run();
    return null;
  }
  return row;
}
__name(matchAuthCode, "matchAuthCode");
async function takeRateLimit(db, bucket, limit, windowModifier) {
  await db.prepare(
    `INSERT INTO rate_limits(bucket, count, updated_at) VALUES(?, 1, CURRENT_TIMESTAMP)
     ON CONFLICT(bucket) DO UPDATE SET
       count = CASE WHEN datetime(rate_limits.updated_at) <= datetime('now', ?)
                    THEN 1 ELSE rate_limits.count + 1 END,
       updated_at = CASE WHEN datetime(rate_limits.updated_at) <= datetime('now', ?)
                    THEN CURRENT_TIMESTAMP ELSE rate_limits.updated_at END`
  ).bind(bucket, windowModifier, windowModifier).run();
  const row = await db.prepare("SELECT count FROM rate_limits WHERE bucket = ?").bind(bucket).first();
  return Number(row?.count || 0) <= limit;
}
__name(takeRateLimit, "takeRateLimit");
async function authEmailRateLimitOk(db, env, { scope, userId, email }) {
  const pepper = requiredSecret(env, "SESSION_PEPPER", 32);
  const emailHash = await sha256Hex3(`auth-email-rate-v1|${pepper}|${email}`);
  const buckets = [];
  if (userId) {
    buckets.push([`auth:${scope}:user:${userId}:minute`, 1, "-60 seconds"]);
    buckets.push([`auth:${scope}:user:${userId}:daily`, 5, "-1 day"]);
  }
  buckets.push([`auth:${scope}:email:${emailHash}:minute`, 1, "-60 seconds"]);
  buckets.push([`auth:${scope}:email:${emailHash}:daily`, 5, "-1 day"]);
  for (const [bucket, limit, windowModifier] of buckets) {
    if (!await takeRateLimit(db, bucket, limit, windowModifier))
      return false;
  }
  return true;
}
__name(authEmailRateLimitOk, "authEmailRateLimitOk");
async function sendAuthEmail(env, { to, subject, html, text }) {
  const key = String(env.RESEND_API_KEY || "");
  if (!key)
    throw new Error("RESEND_API_KEY_NOT_CONFIGURED");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      signal: controller.signal,
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify({
        from: "星跃 <no-reply@xingchi.work>",
        to: [to],
        subject,
        html,
        text
      })
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      throw new Error(`RESEND_HTTP_${res.status}${detail ? `:${detail.slice(0, 200)}` : ""}`);
    }
    return true;
  } finally {
    clearTimeout(timer);
  }
}
__name(sendAuthEmail, "sendAuthEmail");
function authCodeEmailContent(purpose, code) {
  const isReset = purpose === "password_reset";
  const subject = isReset ? "星跃密码重置验证码" : "星跃邮箱绑定验证码";
  const action = isReset ? "重置账号密码" : "绑定账号邮箱";
  const text = `您好，\n\n您正在${action}，验证码：${code}\n\n验证码 ${AUTH_CODE_TTL_MINUTES} 分钟内有效，最多尝试 ${AUTH_CODE_MAX_ATTEMPTS} 次，仅可使用一次。\n如非本人操作，请忽略本邮件，您的账号不会被更改。\n\n星跃`;
  const html = `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;font-size:15px;line-height:1.7;color:#1f2937;padding:8px 4px">
  <p>您好，</p>
  <p>您正在${action}，验证码为：</p>
  <p style="font-size:28px;font-weight:700;letter-spacing:6px;color:#0f172a;margin:16px 0">${code}</p>
  <p>验证码 ${AUTH_CODE_TTL_MINUTES} 分钟内有效，最多尝试 ${AUTH_CODE_MAX_ATTEMPTS} 次，仅可使用一次。</p>
  <p style="color:#6b7280">如非本人操作，请忽略本邮件，您的账号不会被更改。</p>
  <p style="color:#6b7280">星跃</p>
</div>`;
  return { subject, text, html };
}
__name(authCodeEmailContent, "authCodeEmailContent");
async function passwordForgotRoute(req, env, url, ctx) {
  const db = env.DB;
  if (req.method !== "POST")
    return fail2("接口不存在", 404);
  const body = await readJson(req);
  const email = normalizeEmail(body.email);
  if (!validEmail(email))
    return fail2("邮箱格式不正确", 400);
  const okResponse = json({ ok: true, data: { sent: true } });
  let allowed = false;
  try {
    allowed = await authEmailRateLimitOk(db, env, { scope: "password-forgot", userId: null, email });
  } catch (e) {
    if (e?.code === "SECRET_NOT_CONFIGURED")
      throw e;
  }
  if (!allowed)
    return okResponse;
  const row = await db.prepare(
    `SELECT e.user_id, u.status FROM app_user_emails e
       JOIN app_users u ON u.id = e.user_id
      WHERE e.email = ? AND e.verified = 1`
  ).bind(email).first();
  if (!row || row.status !== "active")
    return okResponse;
  try {
    const issued = await issueAuthCode(db, env, { userId: row.user_id, purpose: "password_reset", email });
    const content = authCodeEmailContent("password_reset", issued.code);
    await sendAuthEmail(env, { to: email, ...content });
  } catch (e) {
    try {
      console.error(`[auth] password forgot email failed request=${ctx?.requestId || "-"} code=${String(e?.message || "Error").slice(0, 120)}`);
    } catch {
    }
  }
  return okResponse;
}
__name(passwordForgotRoute, "passwordForgotRoute");
async function passwordResetRoute(req, env, url, ctx) {
  const db = env.DB;
  if (req.method !== "POST")
    return fail2("接口不存在", 404);
  const body = await readJson(req);
  const email = normalizeEmail(body.email);
  const code = s(body.code, 6);
  const next = String(body.new_password ?? "");
  if (!validEmail(email))
    return fail2("邮箱格式不正确", 400);
  if (!/^\d{6}$/.test(code))
    return fail2("验证码需为 6 位数字", 400);
  if (next.length < 10 || next.length > 200)
    return fail2("新密码长度需为 10-200 位", 400);
  const account = await db.prepare(
    `SELECT e.user_id, u.status FROM app_user_emails e
       JOIN app_users u ON u.id = e.user_id
      WHERE e.email = ? AND e.verified = 1`
  ).bind(email).first();
  if (!account || account.status !== "active")
    return fail2("验证码无效或已过期，请重新获取", 400, { code: "AUTH_CODE_INVALID" });
  const row = await matchAuthCode(db, env, { userId: account.user_id, purpose: "password_reset", email, code });
  if (!row)
    return fail2("验证码无效或已过期，请重新获取", 400, { code: "AUTH_CODE_INVALID" });
  const hash = await hashPassword(next);
  const userCtx = { actorId: account.user_id, effectiveId: account.user_id, requestId: ctx?.requestId || "" };
  let results;
  try {
    results = await db.batch([
      assertStmt(db, "EXISTS (SELECT 1 FROM app_users WHERE id = ? AND status = 'active')", [account.user_id]),
      db.prepare("UPDATE app_auth_codes SET used_at = CURRENT_TIMESTAMP WHERE id = ? AND used_at IS NULL AND attempts < ?").bind(row.id, AUTH_CODE_MAX_ATTEMPTS),
      db.prepare("UPDATE app_users SET password_hash = ?, failed_login_count = 0, locked_until = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'active'").bind(hash, account.user_id),
      db.prepare("UPDATE user_sessions SET revoked_at = CURRENT_TIMESTAMP WHERE user_id = ? AND revoked_at IS NULL").bind(account.user_id),
      auditStmt(db, userCtx, {
        action: "auth.password.reset",
        targetType: "user",
        targetId: account.user_id,
        detail: "通过邮箱验证码重置密码，全部会话已撤销"
      })
    ]);
  } catch (e) {
    if (/assert-failed|malformed JSON/i.test(String(e?.message || "")))
      return fail2("账号状态已变化，请重新获取验证码", 409, { code: "ACCOUNT_STATE_CHANGED" });
    throw e;
  }
  if (!results[1]?.meta?.changes)
    return fail2("验证码已失效，请重新获取", 409, { code: "AUTH_CODE_INVALID" });
  return json({ ok: true, data: { reset: true, sessions_revoked: true } });
}
__name(passwordResetRoute, "passwordResetRoute");
async function userEmailBindRoute(req, env, url, ctx) {
  if (req.method !== "POST")
    return fail2("接口不存在", 404);
  if (!ctx || ctx.legacy)
    return fail2("未登录", 401);
  if (ctx.actorId !== ctx.effectiveId)
    return fail2("需要本人登录会话", 403, { code: "SELF_SESSION_REQUIRED" });
  if (url.pathname === "/api/user/email/bind/start")
    return userEmailBindStart(req, env, ctx);
  if (url.pathname === "/api/user/email/bind/confirm")
    return userEmailBindConfirm(req, env, ctx);
  return fail2("接口不存在", 404);
}
__name(userEmailBindRoute, "userEmailBindRoute");
async function userEmailBindStart(req, env, ctx) {
  const db = env.DB;
  const body = await readJson(req);
  const email = normalizeEmail(body.email);
  if (!validEmail(email))
    return fail2("邮箱格式不正确", 400);
  const userId = ctx.actorId;
  const bound = await db.prepare("SELECT user_id, verified FROM app_user_emails WHERE email = ?").bind(email).first();
  if (bound && bound.user_id !== userId)
    return fail2("该邮箱已被其他账号绑定", 409, { code: "EMAIL_ALREADY_BOUND" });
  if (bound && bound.user_id === userId && Number(bound.verified) === 1)
    return json({ ok: true, data: { email, already_bound: true, verified: true } });
  let allowed = false;
  try {
    allowed = await authEmailRateLimitOk(db, env, { scope: "email-bind", userId, email });
  } catch (e) {
    if (e?.code === "SECRET_NOT_CONFIGURED")
      throw e;
  }
  if (!allowed)
    return fail2("验证码发送过于频繁，请稍后再试", 429, { code: "EMAIL_RATE_LIMITED" });
  const issued = await issueAuthCode(db, env, { userId, purpose: "bind_email", email });
  const content = authCodeEmailContent("bind_email", issued.code);
  try {
    await sendAuthEmail(env, { to: email, ...content });
  } catch (e) {
    await db.prepare("UPDATE app_auth_codes SET used_at = CURRENT_TIMESTAMP WHERE id = ? AND used_at IS NULL").bind(issued.id).run().catch(() => {
    });
    if (String(e?.message || "") === "RESEND_API_KEY_NOT_CONFIGURED")
      return fail2("邮件服务未配置，请联系管理员", 503, { code: "EMAIL_SERVICE_NOT_CONFIGURED" });
    return fail2("验证码邮件发送失败，请稍后重试", 502, { code: "EMAIL_SEND_FAILED" });
  }
  return json({ ok: true, data: { email, sent: true, expires_in_minutes: AUTH_CODE_TTL_MINUTES } });
}
__name(userEmailBindStart, "userEmailBindStart");
async function userEmailBindConfirm(req, env, ctx) {
  const db = env.DB;
  const body = await readJson(req);
  const email = normalizeEmail(body.email);
  const code = s(body.code, 6);
  if (!validEmail(email))
    return fail2("邮箱格式不正确", 400);
  if (!/^\d{6}$/.test(code))
    return fail2("验证码需为 6 位数字", 400);
  const userId = ctx.actorId;
  const bound = await db.prepare("SELECT user_id FROM app_user_emails WHERE email = ?").bind(email).first();
  if (bound && bound.user_id !== userId)
    return fail2("该邮箱已被其他账号绑定", 409, { code: "EMAIL_ALREADY_BOUND" });
  const row = await matchAuthCode(db, env, { userId, purpose: "bind_email", email, code });
  if (!row)
    return fail2("验证码无效或已过期，请重新获取", 400, { code: "AUTH_CODE_INVALID" });
  let results;
  try {
    results = await userBatch(db, ctx, [
      db.prepare("UPDATE app_auth_codes SET used_at = CURRENT_TIMESTAMP WHERE id = ? AND used_at IS NULL AND attempts < ?").bind(row.id, AUTH_CODE_MAX_ATTEMPTS),
      db.prepare(
        `INSERT INTO app_user_emails(user_id, email, verified, created_at, updated_at)
         VALUES(?,?,1,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)
         ON CONFLICT(user_id) DO UPDATE SET
           email = excluded.email, verified = 1, updated_at = CURRENT_TIMESTAMP`
      ).bind(userId, email),
      auditStmt(db, ctx, {
        action: "auth.email.bind",
        targetType: "user",
        targetId: userId,
        after: { email, verified: true },
        detail: "用户通过邮箱验证码完成邮箱绑定"
      })
    ]);
  } catch (e) {
    if (/UNIQUE|constraint/i.test(String(e?.message || "")))
      return fail2("该邮箱已被其他账号绑定", 409, { code: "EMAIL_ALREADY_BOUND" });
    throw e;
  }
  if (!results[0]?.meta?.changes)
    return fail2("验证码已失效，请重新获取", 409, { code: "AUTH_CODE_INVALID" });
  return json({ ok: true, data: { email, verified: true } });
}
__name(userEmailBindConfirm, "userEmailBindConfirm");
async function readJson(req, { allowEmpty = false, maxBytes = MAX_BODY, requireContentType = false } = {}) {
  const ct = req.headers.get("content-type") || "";
  if (requireContentType && !ct || ct && !/^application\/json(?:\s*;|$)/i.test(ct)) {
    throw new Error("\u8BF7\u6C42\u5FC5\u987B\u4F7F\u7528 application/json");
  }
  const declared = Number(req.headers.get("content-length") || 0);
  if (Number.isFinite(declared) && declared > maxBytes)
    throw new Error(`\u8BF7\u6C42\u4F53\u8D85\u8FC7 ${Math.floor(maxBytes / 1024)} KiB \u9650\u5236`);
  let raw = "";
  if (req.body) {
    const reader = req.body.getReader();
    const chunks = [];
    let total = 0;
    try {
      while (true) {
        const { done, value: value2 } = await reader.read();
        if (done)
          break;
        total += value2.byteLength;
        if (total > maxBytes) {
          try {
            await reader.cancel();
          } catch {
          }
          throw new Error(`\u8BF7\u6C42\u4F53\u8D85\u8FC7 ${Math.floor(maxBytes / 1024)} KiB \u9650\u5236`);
        }
        chunks.push(value2);
      }
    } finally {
      try {
        reader.releaseLock();
      } catch {
      }
    }
    const all = new Uint8Array(total);
    let offset = 0;
    for (const c of chunks) {
      all.set(c, offset);
      offset += c.byteLength;
    }
    try {
      raw = new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(all);
    } catch {
      throw new Error("\u8BF7\u6C42\u4F53\u4E0D\u662F\u5408\u6CD5\u7684 UTF-8");
    }
    if (new TextEncoder().encode(raw).byteLength > maxBytes)
      throw new Error(`\u8BF7\u6C42\u4F53\u8D85\u8FC7 ${Math.floor(maxBytes / 1024)} KiB \u9650\u5236`);
  }
  if (!raw.trim()) {
    if (allowEmpty)
      return {};
    throw new Error("\u8BF7\u6C42\u4F53\u4E0D\u80FD\u4E3A\u7A7A");
  }
  let value;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new Error("JSON \u683C\u5F0F\u65E0\u6548");
  }
  if (!isPlainObject(value))
    throw new Error("JSON \u5185\u5BB9\u5FC5\u987B\u662F\u5BF9\u8C61");
  return value;
}
__name(readJson, "readJson");
function decodeMaybeBase64(text) {
  const t = String(text || "").trim();
  if (!t)
    return "";
  if (/^(vless|vmess|trojan|ss):\/\//im.test(t))
    return t;
  try {
    const clean = t.replace(/\s+/g, "").replace(/-/g, "+").replace(/_/g, "/");
    const bin = atob(clean);
    const decoded = new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
    if (/(vless|vmess|trojan|ss):\/\//i.test(decoded))
      return decoded;
  } catch {
  }
  return t;
}
__name(decodeMaybeBase64, "decodeMaybeBase64");
function isBlockedHost(host) {
  const h = String(host || "").toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (!h || h === "localhost" || h.endsWith(".localhost") || h.endsWith(".local") || h.endsWith(".internal") || h.endsWith(".test") || h.endsWith(".invalid"))
    return true;
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(h))
    return true;
  if (h.includes(":")) {
    if (h === "::" || h === "::1" || /^f[cd]/i.test(h) || /^fe[89ab]/i.test(h) || /^ff/i.test(h) || /^::ffff:/i.test(h))
      return true;
    return true;
  }
  return false;
}
__name(isBlockedHost, "isBlockedHost");
function validateSubscriptionUrl(raw) {
  if (typeof raw !== "string" || raw.length > 2048)
    throw new Error("\u8BA2\u9605\u5730\u5740\u957F\u5EA6\u4E0D\u5408\u6CD5");
  let u;
  try {
    u = new URL(raw);
  } catch {
    throw new Error("\u8BA2\u9605\u5730\u5740\u4E0D\u662F\u6709\u6548 URL");
  }
  if (u.protocol !== "https:")
    throw new Error("\u4EC5\u5141\u8BB8 HTTPS \u8BA2\u9605\u5730\u5740");
  if (u.username || u.password)
    throw new Error("\u8BA2\u9605\u5730\u5740\u4E0D\u80FD\u5305\u542B\u7528\u6237\u540D\u6216\u5BC6\u7801");
  if (u.port && u.port !== "443")
    throw new Error("\u8BA2\u9605\u5730\u5740\u4EC5\u5141\u8BB8 HTTPS \u9ED8\u8BA4\u7AEF\u53E3 443");
  if (u.hash)
    throw new Error("\u8BA2\u9605\u5730\u5740\u4E0D\u80FD\u5305\u542B\u7247\u6BB5(#)");
  const host = u.hostname.toLowerCase();
  if (!host || host.length > 253)
    throw new Error("\u8BA2\u9605\u5730\u5740\u4E3B\u673A\u540D\u4E0D\u5408\u6CD5");
  if (host.includes("%") || host.includes("\\"))
    throw new Error("\u8BA2\u9605\u5730\u5740\u4E3B\u673A\u540D\u4E0D\u5408\u6CD5");
  if (isBlockedHost(host))
    throw new Error("\u8BA2\u9605\u5730\u5740\u4E3B\u673A\u5C5E\u4E8E\u672C\u5730\u3001\u4FDD\u7559\u5730\u5740\u6216 IP \u5B57\u9762\u91CF");
  const labels = host.split(".");
  if (labels.every((l) => /^[0-9]+$/.test(l)))
    throw new Error("\u8BA2\u9605\u5730\u5740\u4E0D\u80FD\u4F7F\u7528 IP \u5F62\u5F0F");
  if (labels.length < 2)
    throw new Error("\u8BA2\u9605\u5730\u5740\u5FC5\u987B\u662F\u5B8C\u6574\u57DF\u540D");
  if (labels.some((l) => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(l)))
    throw new Error("\u8BA2\u9605\u5730\u5740\u4E3B\u673A\u540D\u4E0D\u5408\u6CD5");
  const tld = labels[labels.length - 1];
  if (!/^[a-z]{2,24}$/i.test(tld))
    throw new Error("\u8BA2\u9605\u5730\u5740\u5FC5\u987B\u5305\u542B\u6709\u6548\u9876\u7EA7\u57DF\u540D");
  return u;
}
__name(validateSubscriptionUrl, "validateSubscriptionUrl");
function parseQuotaHeaders(headers) {
  const out = {};
  try {
    const raw = headers.get("subscription-userinfo") || "";
    for (const part of String(raw).split(";")) {
      const m = part.trim().match(/^([a-z_]+)\s*=\s*(-?\d+)$/i);
      if (!m)
        continue;
      const v = Number(m[2]);
      if (!Number.isSafeInteger(v) || v < 0)
        continue;
      out[m[1].toLowerCase()] = v;
    }
    if (Number.isFinite(out.expire) && out.expire > 1e11)
      out.expire = Math.floor(out.expire / 1e3);
    let title = s(headers.get("profile-title"), 200);
    if (/^base64:/i.test(title)) {
      try {
        title = s(b64urlDecode(title.slice(7)), 200);
      } catch {
        title = "";
      }
    }
    if (title)
      out.title = title;
  } catch {
  }
  return out;
}
__name(parseQuotaHeaders, "parseQuotaHeaders");
async function resolveOwnConvertLink(db, env, rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    const m = parsed.pathname.match(/^\/c\/([A-Za-z0-9]{6,40})$/);
    if (!m) return null;
    const row = await db.prepare("SELECT payload, payload_hash FROM convert_links WHERE id = ?").bind(m[1]).first();
    if (!row) return null;
    let sealed = row.payload;
    if (row.payload_hash) {
      const shared = await db.prepare("SELECT payload FROM convert_payloads WHERE hash = ?").bind(row.payload_hash).first();
      if (!shared) return null;
      sealed = shared.payload;
    }
    const data = await openJson(env, sealed);
    const wanted = parsed.searchParams.get("t");
    const text = (wanted && data.formats && data.formats[wanted]) || (data.formats && (data.formats.v2ray || data.formats.list || data.formats.clash));
    return text || null;
  } catch {
    return null;
  }
}
async function fetchSubscriptionCached(url, forceRefresh) {
  const cache = typeof caches !== "undefined" ? caches.default : null;
  const key = (() => { try { return new Request(url); } catch { return null; } })();
  if (forceRefresh && cache && key) {
    try {
      await cache.delete(key);
    } catch {
    }
  }
  if (cache && key && !forceRefresh) {
    try {
      const hit = await cache.match(key);
      if (hit) return { text: await hit.text(), quota: null };
    } catch {
    }
  }
  const fetched = await fetchSubscription(url);
  if (cache && key && fetched && fetched.text) {
    try {
      const res = new Response(fetched.text, { headers: { "cache-control": "public, max-age=300" } });
      await cache.put(key, res);
    } catch {
    }
  }
  return fetched;
}
async function fetchSubscription(url) {
  const u = validateSubscriptionUrl(url);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(u.toString(), {
      method: "GET",
      redirect: "manual",
      signal: controller.signal,
      headers: {
        accept: "text/plain, application/octet-stream, */*",
        "user-agent": "StarJump-Subscription-Sync/1.0"
      }
    });
    if (res.status >= 300 && res.status < 400)
      throw new Error("\u8BA2\u9605\u670D\u52A1\u5668\u91CD\u5B9A\u5411\u88AB\u62D2\u7EDD");
    if (!res.ok)
      throw new Error(`\u8BA2\u9605\u8BF7\u6C42\u5931\u8D25\uFF0CHTTP ${res.status}`);
    const len = Number(res.headers.get("content-length") || 0);
    if (len > MAX_SUB_BYTES)
      throw new Error("\u8BA2\u9605\u5185\u5BB9\u8D85\u8FC7 1 MiB \u9650\u5236");
    if (!res.body)
      throw new Error("\u8BA2\u9605\u54CD\u5E94\u4E3A\u7A7A");
    const reader = res.body.getReader();
    const chunks = [];
    let total = 0;
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done)
          break;
        total += value.byteLength;
        if (total > MAX_SUB_BYTES)
          throw new Error("\u8BA2\u9605\u5185\u5BB9\u8D85\u8FC7 1 MiB \u9650\u5236");
        chunks.push(value);
      }
    } finally {
      try {
        reader.releaseLock();
      } catch {
      }
    }
    const all = new Uint8Array(total);
    let offset = 0;
    for (const c of chunks) {
      all.set(c, offset);
      offset += c.byteLength;
    }
    return { text: new TextDecoder("utf-8", { fatal: false }).decode(all), quota: parseQuotaHeaders(res.headers) };
  } catch (e) {
    if (e?.name === "AbortError")
      throw new Error("\u8BA2\u9605\u8BF7\u6C42\u8D85\u65F6\uFF0810 \u79D2\uFF09");
    throw e;
  } finally {
    clearTimeout(timer);
  }
}
__name(fetchSubscription, "fetchSubscription");
function safeDecode(v) {
  try {
    return decodeURIComponent(v);
  } catch {
    return v;
  }
}
__name(safeDecode, "safeDecode");
function b64urlDecode(input) {
  const clean = String(input || "").replace(/\s+/g, "").replace(/-/g, "+").replace(/_/g, "/");
  const pad = clean.length % 4 ? "=".repeat(4 - clean.length % 4) : "";
  const bin = atob(clean + pad);
  return new TextDecoder("utf-8", { fatal: false }).decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}
__name(b64urlDecode, "b64urlDecode");
function parseVmess(uri) {
  const raw = uri.slice("vmess://".length).split("#")[0];
  const o = JSON.parse(b64urlDecode(raw));
  const server = s(o.add, 253);
  const port = Number(o.port);
  const uuid = s(o.id, 64);
  if (!server || !Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error("VMess \u5730\u5740\u6216\u7AEF\u53E3\u65E0\u6548");
  return {
    protocol: "vmess",
    server,
    port,
    name: s(safeDecode(uri.split("#")[1] || o.ps || "VMess"), 160) || "VMess",
    identityMaterial: `vmess:${server.toLowerCase()}:${port}:${uuid}`
  };
}
__name(parseVmess, "parseVmess");
function parseSs(uri) {
  const hashAt = uri.indexOf("#");
  const name = hashAt >= 0 ? s(safeDecode(uri.slice(hashAt + 1)), 160) : "";
  let raw = (hashAt >= 0 ? uri.slice(5, hashAt) : uri.slice(5)).split("?")[0];
  let credential = "";
  let hostpart = "";
  if (raw.includes("@")) {
    const at = raw.lastIndexOf("@");
    const auth = raw.slice(0, at);
    hostpart = raw.slice(at + 1);
    credential = safeDecode(auth);
    if (!credential.includes(":")) {
      try {
        credential = b64urlDecode(auth);
      } catch {
      }
    }
  } else {
    const decoded = b64urlDecode(raw);
    if (!decoded.includes("@"))
      throw new Error("Shadowsocks URI \u683C\u5F0F\u4E0D\u652F\u6301");
    const at = decoded.lastIndexOf("@");
    credential = decoded.slice(0, at);
    hostpart = decoded.slice(at + 1);
  }
  const hp = new URL("http://" + hostpart);
  const server = hp.hostname.replace(/^\[|\]$/g, "");
  const port = Number(hp.port || 0);
  if (!server || !Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error("Shadowsocks \u5730\u5740\u6216\u7AEF\u53E3\u65E0\u6548");
  const [method, ...rest] = credential.split(":");
  const password = rest.join(":");
  return {
    protocol: "ss",
    server,
    port,
    name: name || "Shadowsocks",
    identityMaterial: `ss:${server.toLowerCase()}:${port}:${s(method, 40)}:${s(password, 200)}`
  };
}
__name(parseSs, "parseSs");
function parseNodeUri(uri) {
  const head = String(uri).slice(0, 8).toLowerCase();
  if (head.startsWith("vmess://"))
    return parseVmess(uri);
  if (head.startsWith("ss://"))
    return parseSs(uri);
  const u = new URL(uri);
  const protocol = u.protocol.replace(":", "").toLowerCase();
  if (!["vless", "trojan"].includes(protocol))
    throw new Error(`\u4E0D\u652F\u6301\u7684\u534F\u8BAE\uFF1A${protocol}`);
  const server = u.hostname.replace(/^\[|\]$/g, "");
  const port = Number(u.port || 443);
  if (!server || !Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error("\u8282\u70B9\u5730\u5740\u6216\u7AEF\u53E3\u65E0\u6548");
  const name = s(safeDecode(u.hash.replace(/^#/, "")), 160) || protocol.toUpperCase();
  const secret = safeDecode(u.username || "");
  return {
    protocol,
    server,
    port,
    name,
    identityMaterial: protocol === "vless" ? `vless:${server.toLowerCase()}:${port}:${s(secret, 100)}` : `trojan:${server.toLowerCase()}:${port}:${s(secret, 200)}`
  };
}
__name(parseNodeUri, "parseNodeUri");
async function parseSubscription(content, source) {
  const decoded = decodeMaybeBase64(content);
  const lines = decoded.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
  const uris = lines.filter((x) => /^(vless|vmess|trojan|ss):\/\//i.test(x));
  if (!uris.length)
    throw new Error("\u672A\u8BC6\u522B\u5230\u652F\u6301\u7684\u8282\u70B9 URI\uFF08\u5F53\u524D\u4E0D\u652F\u6301 Clash YAML\uFF09");
  if (uris.length > MAX_NODES_PER_SOURCE)
    throw new Error(`\u5355\u6E90\u8282\u70B9\u6570\u8D85\u8FC7 ${MAX_NODES_PER_SOURCE} \u6761\u4E0A\u9650`);
  const out = [];
  const seenFp = /* @__PURE__ */ new Set();
  let malformed = 0;
  for (const uri of uris) {
    try {
      const parsed = parseNodeUri(uri);
      const fingerprint = await sha256Hex3(uri.trim());
      if (seenFp.has(fingerprint))
        continue;
      seenFp.add(fingerprint);
      const identityKey = await sha256Hex3(parsed.identityMaterial);
      out.push({
        name: parsed.name,
        protocol: parsed.protocol,
        server: parsed.server,
        port: parsed.port,
        uri: uri.trim(),
        fingerprint,
        identityKey,
        tier: source.tier || "free"
      });
    } catch {
      malformed += 1;
    }
  }
  if (!out.length)
    throw new Error("\u8BA2\u9605\u4E2D\u6CA1\u6709\u53EF\u89E3\u6790\u7684 VLESS/VMess/Trojan/SS \u8282\u70B9");
  return { nodes: out, malformed };
}
__name(parseSubscription, "parseSubscription");
function stableJson(value) {
  if (value === null || typeof value !== "object")
    return JSON.stringify(value ?? null);
  if (Array.isArray(value))
    return "[" + value.map(stableJson).join(",") + "]";
  const keys = Object.keys(value).sort();
  return "{" + keys.map((k) => JSON.stringify(k) + ":" + stableJson(value[k])).join(",") + "}";
}
__name(stableJson, "stableJson");
function maskSubscriptionUrl(raw) {
  try {
    const u = new URL(raw);
    return `${u.protocol}//${u.host}/\u2022\u2022\u2022`;
  } catch {
    return "https://\u2022\u2022\u2022/\u2022\u2022\u2022";
  }
}
__name(maskSubscriptionUrl, "maskSubscriptionUrl");
var FENCE_SQL = `EXISTS (SELECT 1 FROM subscription_sync_state st
  WHERE st.source_id = ? AND st.generation = ? AND st.lease_owner = ?
    AND st.lease_token_hash = ? AND st.lease_expires_at > ?
    AND (? IS NULL OR EXISTS (
      SELECT 1 FROM source_ownership so
       WHERE so.source_id = st.source_id AND so.user_id = ?
    )))`;
function fenceBinds(lease) {
  const ownerUserId = lease.ownerUserId || null;
  return [lease.sourceId, lease.generation, lease.owner, lease.tokenHash, Date.now(), ownerUserId, ownerUserId];
}
__name(fenceBinds, "fenceBinds");
function fenceAssert(db, lease) {
  return db.prepare(`SELECT CASE WHEN ${FENCE_SQL} THEN 1 ELSE json_extract('fence-lost', '$') END`).bind(...fenceBinds(lease));
}
__name(fenceAssert, "fenceAssert");
function assertStmt(db, conditionSql, binds) {
  return db.prepare(`SELECT CASE WHEN (${conditionSql}) THEN 1 ELSE json_extract('assert-failed', '$') END`).bind(...binds);
}
__name(assertStmt, "assertStmt");
async function acquireLease(db, sourceId, actorUserId, triggerKind, ownerUserId = null) {
  const owner = newId2();
  const token = newSessionToken();
  const tokenHash = await sha256Hex3(token);
  const nowMs = Date.now();
  const expires = nowMs + LEASE_MS;
  const res = await db.prepare(
    `INSERT INTO subscription_sync_state(source_id, generation, lease_owner, lease_token_hash, lease_expires_at, updated_at)
     VALUES(?, 1, ?, ?, ?, CURRENT_TIMESTAMP)
     ON CONFLICT(source_id) DO UPDATE SET
       generation = subscription_sync_state.generation + 1,
       lease_owner = excluded.lease_owner,
       lease_token_hash = excluded.lease_token_hash,
       lease_expires_at = excluded.lease_expires_at,
       updated_at = CURRENT_TIMESTAMP
     WHERE subscription_sync_state.lease_expires_at <= ?`
  ).bind(sourceId, owner, tokenHash, expires, nowMs).run();
  if (!res.meta?.changes)
    return null;
  const state = await db.prepare(
    "SELECT generation, lease_owner, lease_token_hash, lease_expires_at FROM subscription_sync_state WHERE source_id = ?"
  ).bind(sourceId).first();
  if (!state || state.lease_owner !== owner || state.lease_token_hash !== tokenHash)
    return null;
  if (Number(state.lease_expires_at) <= Date.now())
    return null;
  if (ownerUserId) {
    const currentOwner = await db.prepare(
      "SELECT 1 AS ok FROM source_ownership WHERE source_id = ? AND user_id = ?"
    ).bind(sourceId, ownerUserId).first();
    if (!currentOwner) {
      await db.prepare(
        "UPDATE subscription_sync_state SET lease_expires_at = 0, updated_at = CURRENT_TIMESTAMP WHERE source_id = ? AND generation = ? AND lease_owner = ?"
      ).bind(sourceId, state.generation, owner).run();
      return null;
    }
  }
  const taskId = newId2();
  await db.batch([
    // 先删掉将被取代任务的暂存（含完整 URI），再改状态
    db.prepare(
      `DELETE FROM sync_task_stage WHERE task_id IN (
         SELECT id FROM sync_tasks WHERE source_id = ? AND id <> ? AND status IN ('staging','staged'))`
    ).bind(sourceId, taskId),
    db.prepare(
      `INSERT INTO sync_tasks(id, source_id, generation, lease_owner, lease_token_hash, actor_user_id, trigger_kind, status)
       VALUES(?,?,?,?,?,?,?,'staging')`
    ).bind(taskId, sourceId, state.generation, owner, tokenHash, actorUserId || null, triggerKind),
    db.prepare(
      `UPDATE sync_tasks SET status='abandoned', error_message='superseded by newer generation', updated_at=CURRENT_TIMESTAMP
        WHERE source_id = ? AND id <> ? AND status IN ('staging','staged')`
    ).bind(sourceId, taskId)
  ]);
  return { taskId, sourceId, generation: state.generation, owner, tokenHash, expires, ownerUserId };
}
__name(acquireLease, "acquireLease");
async function stageNodes(db, lease, records) {
  const CHUNK = 20;
  const stageSql = `INSERT INTO sync_task_stage(task_id, seq, node_key, payload)
    SELECT ?,?,?,? WHERE ${FENCE_SQL}`;
  let seq = 0;
  for (let i = 0; i < records.length; i += CHUNK) {
    const stmts = [fenceAssert(db, lease)];
    for (const record of records.slice(i, i + CHUNK)) {
      stmts.push(db.prepare(stageSql).bind(lease.taskId, seq, record.k, stableJson(record), ...fenceBinds(lease)));
      seq += 1;
    }
    const results = await db.batch(stmts);
    for (let j = 1; j < results.length; j++) {
      if (!results[j].meta?.changes)
        throw new Error("stage \u5199\u5165\u88AB fencing \u62D2\u7EDD\uFF08\u79DF\u7EA6\u5DF2\u5931\u6548\uFF09");
    }
  }
  const upd = await db.prepare(
    `UPDATE sync_tasks SET staged_count = ?, node_count = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ? AND status = 'staging' AND ${FENCE_SQL}`
  ).bind(seq, seq, lease.taskId, ...fenceBinds(lease)).run();
  if (!upd.meta?.changes)
    throw new Error("\u4EFB\u52A1\u72B6\u6001\u5F02\u5E38\uFF0C\u65E0\u6CD5\u8BB0\u5F55\u6682\u5B58\u8BA1\u6570");
  return seq;
}
__name(stageNodes, "stageNodes");
async function sealTask(db, lease, expectedCount) {
  const rows3 = await db.prepare(
    "SELECT seq, node_key, payload FROM sync_task_stage WHERE task_id = ? ORDER BY seq ASC"
  ).bind(lease.taskId).all();
  const list = rows3.results || [];
  if (list.length !== expectedCount)
    throw new Error(`\u6682\u5B58\u6570\u91CF\u4E0D\u4E00\u81F4\uFF1A\u671F\u671B ${expectedCount}\uFF0C\u5B9E\u9645 ${list.length}`);
  const material = list.map((r) => `${r.seq}	${r.node_key}	${r.payload}`).join("\n");
  const stageHash = await sha256Hex3(material);
  await db.batch([
    fenceAssert(db, lease),
    db.prepare("INSERT INTO sync_task_manifests(task_id, node_count, stage_hash, canonicalization_version) VALUES(?,?,?,?)").bind(lease.taskId, list.length, stageHash, CANON_VERSION),
    assertStmt(db, "EXISTS (SELECT 1 FROM sync_task_manifests WHERE task_id=? AND stage_hash=?)", [lease.taskId, stageHash]),
    db.prepare(
      `UPDATE sync_tasks SET status='staged', manifest_hash=?, node_count=?, staged_count=?, updated_at=CURRENT_TIMESTAMP
        WHERE id = ? AND status = 'staging' AND ${FENCE_SQL}`
    ).bind(stageHash, list.length, list.length, lease.taskId, ...fenceBinds(lease)),
    fenceAssert(db, lease)
  ]);
  return stageHash;
}
__name(sealTask, "sealTask");
async function commitTask(db, lease, source, meta) {
  const rows3 = await db.prepare(
    "SELECT seq, node_key, payload FROM sync_task_stage WHERE task_id = ? ORDER BY seq ASC"
  ).bind(lease.taskId).all();
  const list = rows3.results || [];
  if (list.length !== meta.records)
    throw new Error("\u63D0\u4EA4\u524D\u6821\u9A8C\u5931\u8D25\uFF1Astage \u8BB0\u5F55\u6570\u53D8\u5316");
  const stageHash = await sha256Hex3(list.map((r) => `${r.seq}	${r.node_key}	${r.payload}`).join("\n"));
  if (stageHash !== meta.manifestHash)
    throw new Error("\u63D0\u4EA4\u524D\u6821\u9A8C\u5931\u8D25\uFF1A\u6458\u8981\u4E0D\u5339\u914D");
  const taskStatusSql = "EXISTS (SELECT 1 FROM sync_tasks WHERE id=? AND status='staged' AND manifest_hash=?)";
  const stageStatusBinds = [lease.taskId, meta.manifestHash];
  const upsertFromStage = `INSERT INTO node_records
      (id, source_id, source_name, name, protocol, server, port, uri, fingerprint, tier, enabled, last_seen, created_at, updated_at)
    SELECT json_extract(payload,'$.id'), ?, json_extract(payload,'$.sn'), json_extract(payload,'$.n'),
           json_extract(payload,'$.p'), json_extract(payload,'$.h'), json_extract(payload,'$.o'),
           json_extract(payload,'$.u'), json_extract(payload,'$.fp'), json_extract(payload,'$.t'),
           1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
      FROM sync_task_stage
     WHERE task_id = ? AND ${FENCE_SQL}
    ON CONFLICT(source_id, fingerprint) DO UPDATE SET
      source_name=excluded.source_name, name=excluded.name, protocol=excluded.protocol,
      server=excluded.server, port=excluded.port, uri=excluded.uri, tier=excluded.tier,
      enabled=1, last_seen=CURRENT_TIMESTAMP, updated_at=CURRENT_TIMESTAMP`;
  const aliasFromStage = `INSERT INTO node_identity_aliases(source_id, identity_key, fingerprint)
    SELECT ?, json_extract(payload,'$.k'), json_extract(payload,'$.fp')
      FROM sync_task_stage
     WHERE task_id = ? AND ${FENCE_SQL}
    ON CONFLICT(source_id, identity_key) DO UPDATE SET
      fingerprint=excluded.fingerprint, updated_at=CURRENT_TIMESTAMP`;
  const integritySql = `((SELECT COUNT(*) FROM node_records n WHERE n.source_id = ?
      AND n.fingerprint IN (SELECT json_extract(payload,'$.fp') FROM sync_task_stage WHERE task_id = ?))
    = (SELECT COUNT(*) FROM sync_task_stage WHERE task_id = ?))`;
  const visibleSyncChange = Number(meta.added || 0) + Number(meta.updated || 0) > 0 || !!meta.disableMissing && Number(meta.missing || 0) > 0;
  const catalogPlan = visibleSyncChange ? await appCatalogSourceNodeEventPlan(db, source.id, lease.taskId, !!meta.disableMissing) : null;
  await db.batch([
    fenceAssert(db, lease),
    assertStmt(db, taskStatusSql, stageStatusBinds),
    ...catalogPlan ? [catalogPlan.guard] : [],
    db.prepare(upsertFromStage).bind(source.id, lease.taskId, ...fenceBinds(lease)),
    db.prepare(aliasFromStage).bind(source.id, lease.taskId, ...fenceBinds(lease)),
    assertStmt(db, integritySql, [source.id, lease.taskId, lease.taskId]),
    meta.disableMissing ? db.prepare(
      `UPDATE node_records SET enabled = 0, updated_at = CURRENT_TIMESTAMP
          WHERE source_id = ? AND ${FENCE_SQL}
            AND fingerprint NOT IN (
              SELECT json_extract(payload, '$.fp') FROM sync_task_stage WHERE task_id = ?
            )`
    ).bind(source.id, ...fenceBinds(lease), lease.taskId) : db.prepare("SELECT 1 WHERE 1"),
    ...catalogPlan?.statements || [],
    db.prepare(
      `INSERT INTO node_sync_logs(source_id, source_name, status, total_nodes, added_nodes, updated_nodes, error_message, trigger_kind, duration_ms, missing_nodes)
       SELECT ?,?, 'success', ?, ?, ?, '', ?, ?, ? WHERE ${FENCE_SQL}`
    ).bind(
      source.id,
      s(source.name, 100),
      meta.records,
      meta.added,
      meta.updated,
      s(meta.triggerKind || "manual", 20),
      Number(meta.durationMs || 0),
      Number(meta.missing || 0),
      ...fenceBinds(lease)
    ),
    auditStmt(db, meta.ctx, {
      action: "sync.commit",
      targetType: "source",
      targetId: source.id,
      after: {
        task_id: lease.taskId,
        generation: lease.generation,
        nodes: meta.records,
        added: meta.added,
        updated: meta.updated,
        missing: meta.missing,
        malformed: meta.malformed,
        manifest: meta.manifestHash
      },
      detail: "\u5355\u6279\u539F\u5B50\u63D0\u4EA4\uFF08set-based upsert\uFF09"
    }),
    db.prepare(
      `UPDATE sync_tasks SET status='committed', committed_at=CURRENT_TIMESTAMP, updated_at=CURRENT_TIMESTAMP,
              missing_count=?, manifest_hash=?
        WHERE id = ? AND status = 'staged' AND ${FENCE_SQL}`
    ).bind(meta.missing, meta.manifestHash, lease.taskId, ...fenceBinds(lease)),
    db.prepare("DELETE FROM sync_task_stage WHERE task_id = ?").bind(lease.taskId),
    db.prepare(
      `UPDATE subscription_sync_state SET lease_expires_at = 0, last_success_at = CURRENT_TIMESTAMP,
              last_manifest_hash = ?, last_task_id = ?, updated_at = CURRENT_TIMESTAMP
        WHERE source_id = ? AND generation = ? AND lease_owner = ?`
    ).bind(meta.manifestHash, lease.taskId, lease.sourceId, lease.generation, lease.owner)
  ]);
}
__name(commitTask, "commitTask");
async function failTask(db, lease, message, ctx) {
  const clean = s(message, MAX_LOG_ERROR) || "\u540C\u6B65\u5931\u8D25";
  try {
    await db.batch([
      // 先清暂存（payload 含完整 URI），再标记失败；同一批次保证一致
      db.prepare("DELETE FROM sync_task_stage WHERE task_id = ?").bind(lease.taskId),
      db.prepare(
        `UPDATE sync_tasks SET status='failed', error_message=?, updated_at=CURRENT_TIMESTAMP
          WHERE id = ? AND generation = ?`
      ).bind(clean, lease.taskId, lease.generation),
      db.prepare(
        `UPDATE subscription_sync_state SET lease_expires_at = 0, updated_at = CURRENT_TIMESTAMP
          WHERE source_id = ? AND generation = ? AND lease_owner = ?`
      ).bind(lease.sourceId, lease.generation, lease.owner),
      auditStmt(db, ctx || { actorId: "scheduled", effectiveId: null, requestId: "" }, {
        action: "sync.failed",
        targetType: "source",
        targetId: lease.sourceId,
        result: "failed",
        reason: clean.slice(0, 200),
        detail: `task=${lease.taskId}; generation=${lease.generation}`
      })
    ]);
  } catch {
  }
}
__name(failTask, "failTask");
function toSqlTime(unixSeconds) {
  if (!Number.isFinite(unixSeconds) || unixSeconds <= 0)
    return null;
  const ms = unixSeconds * 1e3;
  if (Math.abs(ms) > 864e13)
    return null;
  const d = new Date(ms);
  if (!Number.isFinite(d.getTime()))
    return null;
  return d.toISOString().replace("T", " ").slice(0, 19);
}
__name(toSqlTime, "toSqlTime");
async function recordQuotaSuccess(db, sourceId, quota) {
  const q = quota || {};
  const total = Number.isFinite(q.total) ? q.total : null;
  const upload = Number.isFinite(q.upload) ? q.upload : null;
  const download = Number.isFinite(q.download) ? q.download : null;
  const expiresAt = toSqlTime(q.expire);
  const title = q.title ? s(q.title, 200) : null;
  const used = upload !== null && download !== null ? upload + download : null;
  const remaining = total !== null && total > 0 && used !== null ? Math.max(0, total - used) : null;
  const supplied = [total, upload, download, expiresAt, title].filter((v) => v !== null).length;
  if (supplied === 0) {
    await db.prepare(
      `INSERT INTO source_quota(source_id, status, last_attempt_at, error_message)
       VALUES(?, 'none', CURRENT_TIMESTAMP, '\u672C\u6B21\u54CD\u5E94\u672A\u63D0\u4F9B\u989D\u5EA6\u4FE1\u606F')
       ON CONFLICT(source_id) DO UPDATE SET
         status = 'none',
         last_attempt_at = CURRENT_TIMESTAMP,
         error_message = '\u672C\u6B21\u54CD\u5E94\u672A\u63D0\u4F9B\u989D\u5EA6\u4FE1\u606F',
         updated_at = CURRENT_TIMESTAMP`
    ).bind(sourceId).run();
    return "none";
  }
  const status = total !== null && used !== null && expiresAt !== null ? "ok" : "partial";
  await db.prepare(
    `INSERT INTO source_quota(source_id, profile_title, total_bytes, upload_bytes, download_bytes, used_bytes, remaining_bytes, expires_at, status, last_success_at, last_attempt_at, error_message)
     VALUES(?,?,?,?,?,?,?,?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, '')
     ON CONFLICT(source_id) DO UPDATE SET
       profile_title   = COALESCE(excluded.profile_title, source_quota.profile_title),
       total_bytes     = COALESCE(excluded.total_bytes, source_quota.total_bytes),
       upload_bytes    = COALESCE(excluded.upload_bytes, source_quota.upload_bytes),
       download_bytes  = COALESCE(excluded.download_bytes, source_quota.download_bytes),
       used_bytes      = COALESCE(excluded.used_bytes, source_quota.used_bytes),
       remaining_bytes = COALESCE(excluded.remaining_bytes, source_quota.remaining_bytes),
       expires_at      = COALESCE(excluded.expires_at, source_quota.expires_at),
       status = excluded.status, last_success_at = CURRENT_TIMESTAMP, last_attempt_at = CURRENT_TIMESTAMP,
       error_message = '', updated_at = CURRENT_TIMESTAMP`
  ).bind(sourceId, title, total, upload, download, used, remaining, expiresAt, status).run();
  return status;
}
__name(recordQuotaSuccess, "recordQuotaSuccess");
async function recordQuotaFailure(db, sourceId, message) {
  await db.prepare(
    `INSERT INTO source_quota(source_id, status, last_attempt_at, error_message)
     VALUES(?, 'unavailable', CURRENT_TIMESTAMP, ?)
     ON CONFLICT(source_id) DO UPDATE SET
       status = CASE WHEN source_quota.last_success_at IS NULL THEN 'unavailable' ELSE 'stale' END,
       last_attempt_at = CURRENT_TIMESTAMP,
       error_message = excluded.error_message,
       updated_at = CURRENT_TIMESTAMP`
  ).bind(sourceId, s(message, 200)).run();
}
__name(recordQuotaFailure, "recordQuotaFailure");
async function syncSource(db, source, opts = {}) {
  const { actorUserId, triggerKind, ctx, env } = opts;
  const startedAt = Date.now();
  const lease = await acquireLease(db, source.id, actorUserId, triggerKind, source.owner_user_id ?? opts.ownerUserId ?? null);
  if (!lease) {
    return { source_id: source.id, source_name: source.name, status: "busy", error: "\u8BE5\u8BA2\u9605\u6E90\u5DF2\u6709\u540C\u6B65\u4EFB\u52A1\u5728\u6267\u884C" };
  }
  let quotaRecorded = false;
  try {
    try {
      await db.prepare(
        `INSERT INTO admin_audit_events(actor_user_id, effective_user_id, action, target_type, target_id, request_id, detail, result)
         VALUES(?,?, 'sync.start', 'source', ?, ?, ?, 'ok')`
      ).bind(
        ctx?.actorId || null,
        ctx?.effectiveId || null,
        source.id,
        s(ctx?.requestId, 80),
        `task=${lease.taskId}; generation=${lease.generation}; trigger=${triggerKind}`
      ).run();
    } catch {
    }
    const fetched = await fetchSubscription(source.url);
    try {
      await recordQuotaSuccess(db, source.id, fetched.quota);
      quotaRecorded = true;
    } catch {
    }
    const parsed = await parseSubscription(fetched.text, source);
    const existing = await db.prepare("SELECT id, fingerprint FROM node_records WHERE source_id = ?").bind(source.id).all();
    const byFingerprint = new Map((existing.results || []).map((r) => [r.fingerprint, r.id]));
    const aliases = await db.prepare("SELECT identity_key, fingerprint FROM node_identity_aliases WHERE source_id = ?").bind(source.id).all();
    const aliasMap = new Map((aliases.results || []).map((r) => [r.identity_key, r.fingerprint]));
    const records = [];
    const seen = /* @__PURE__ */ new Set();
    let added = 0, updated = 0;
    for (const node of parsed.nodes) {
      let id = byFingerprint.get(node.fingerprint);
      let targetFp = node.fingerprint;
      if (!id) {
        const aliasFp = aliasMap.get(node.identityKey);
        if (aliasFp && byFingerprint.has(aliasFp)) {
          targetFp = aliasFp;
          id = byFingerprint.get(aliasFp);
        }
      }
      if (id)
        updated += 1;
      else {
        id = newId2();
        added += 1;
      }
      seen.add(targetFp);
      records.push({
        v: CANON_VERSION,
        k: node.identityKey,
        n: node.name,
        p: node.protocol,
        h: node.server,
        o: node.port,
        t: node.tier,
        fp: targetFp,
        id,
        u: node.uri,
        sn: s(source.name, 100)
      });
    }
    const previousCount = byFingerprint.size;
    const missing = [...byFingerprint.keys()].filter((fp) => !seen.has(fp)).length;
    const suspiciousShrink = previousCount >= 10 && records.length < Math.ceil(previousCount * 0.5);
    const disableMissing = String(opts.env?.SYNC_DISABLE_MISSING || "") === "1" && !suspiciousShrink;
    await stageNodes(db, lease, records);
    const manifestHash = await sealTask(db, lease, records.length);
    await commitTask(db, lease, source, {
      records: records.length,
      added,
      updated,
      missing,
      malformed: parsed.malformed,
      triggerKind: triggerKind || "manual",
      durationMs: Date.now() - startedAt,
      manifestHash,
      ctx,
      disableMissing,
      suspiciousShrink
    });
    return {
      source_id: source.id,
      source_name: source.name,
      status: "success",
      total_nodes: records.length,
      added_nodes: added,
      updated_nodes: updated,
      missing_nodes: missing,
      disabled_missing: disableMissing ? missing : 0,
      suspicious_shrink: suspiciousShrink,
      manifest_hash: manifestHash,
      task_id: lease.taskId,
      generation: lease.generation
    };
  } catch (e) {
    if (!quotaRecorded) {
      try {
        await recordQuotaFailure(db, source.id, e?.message || "\u8BA2\u9605\u83B7\u53D6\u5931\u8D25");
      } catch {
      }
    }
    await failTask(db, lease, e?.message, ctx);
    return {
      source_id: source.id,
      source_name: source.name,
      status: "failed",
      total_nodes: 0,
      added_nodes: 0,
      updated_nodes: 0,
      error: s(e?.message || "\u540C\u6B65\u5931\u8D25", MAX_LOG_ERROR),
      task_id: lease.taskId,
      generation: lease.generation
    };
  }
}
__name(syncSource, "syncSource");
async function runSync(db, sources, opts) {
  const results = [];
  for (const source of sources) {
    try {
      results.push(await syncSource(db, source, opts));
    } catch (e) {
      results.push({ source_id: source.id, source_name: source.name, status: "failed", error: s(e?.message, MAX_LOG_ERROR) });
    }
  }
  const success = results.filter((r) => r.status === "success").length;
  const failed = results.filter((r) => r.status === "failed").length;
  const busy = results.filter((r) => r.status === "busy").length;
  return { results, success, failed, busy, total: results.length };
}
__name(runSync, "runSync");
function isMaskedUrl(v) {
  return typeof v === "string" && /^https?:\/\/[^/]+\/•••$/.test(v.trim());
}
__name(isMaskedUrl, "isMaskedUrl");
async function loadSourceForCtx(db, ctx, sourceId) {
  const row = await db.prepare("SELECT * FROM subscription_sources WHERE id = ?").bind(sourceId).first();
  if (!row)
    return null;
  if (ctx.isSuper && ctx.actorId === ctx.effectiveId)
    return row;
  const own = await db.prepare("SELECT 1 AS ok FROM source_ownership WHERE source_id = ? AND user_id = ?").bind(sourceId, ctx.effectiveId).first();
  return own ? row : null;
}
__name(loadSourceForCtx, "loadSourceForCtx");
function sourceOwnerFence(db, ctx, sourceId) {
  if (ctx.isSuper && ctx.actorId === ctx.effectiveId)
    return { guard: null, sql: "", binds: [] };
  return {
    guard: assertStmt(
      db,
      "EXISTS (SELECT 1 FROM source_ownership WHERE source_id = ? AND user_id = ?)",
      [sourceId, ctx.effectiveId]
    ),
    sql: " AND EXISTS (SELECT 1 FROM source_ownership so WHERE so.source_id = subscription_sources.id AND so.user_id = ?)",
    binds: [ctx.effectiveId]
  };
}
__name(sourceOwnerFence, "sourceOwnerFence");
async function loadSubscriptionNode(db, ctx, nodeId) {
  const row = await db.prepare("SELECT * FROM node_records WHERE id = ?").bind(nodeId).first();
  if (!row)
    return null;
  if (ctx.isSuper && ctx.actorId === ctx.effectiveId)
    return row;
  const own = await db.prepare("SELECT 1 AS ok FROM source_ownership WHERE source_id = ? AND user_id = ?").bind(row.source_id, ctx.effectiveId).first();
  return own ? row : null;
}
__name(loadSubscriptionNode, "loadSubscriptionNode");
async function loadManualNode(db, ctx, nodeId) {
  return db.prepare("SELECT * FROM user_manual_nodes WHERE id = ? AND user_id = ?").bind(nodeId, ctx.effectiveId).first();
}
__name(loadManualNode, "loadManualNode");
async function loadAnyNode(db, ctx, nodeId) {
  const manual = await loadManualNode(db, ctx, nodeId);
  if (manual)
    return { kind: "manual", row: manual };
  const sub = await loadSubscriptionNode(db, ctx, nodeId);
  if (sub)
    return { kind: "subscription", row: sub };
  return null;
}
__name(loadAnyNode, "loadAnyNode");
function nodeOwnerAssertStmt(db, ctx, nodeId, kind = "subscription") {
  if (kind === "manual") {
    return assertStmt(
      db,
      "EXISTS (SELECT 1 FROM user_manual_nodes WHERE id = ? AND user_id = ?)",
      [nodeId, ctx.effectiveId]
    );
  }
  if (ctx.isSuper && ctx.actorId === ctx.effectiveId) {
    return assertStmt(db, "EXISTS (SELECT 1 FROM node_records WHERE id = ?)", [nodeId]);
  }
  return assertStmt(
    db,
    "EXISTS (SELECT 1 FROM node_records n JOIN source_ownership so ON so.source_id = n.source_id WHERE n.id = ? AND so.user_id = ?)",
    [nodeId, ctx.effectiveId]
  );
}
__name(nodeOwnerAssertStmt, "nodeOwnerAssertStmt");
function overrideMap(rows3) {
  const out = {};
  for (const r of rows3 || [])
    out[r.field_name] = r.override_value;
  return out;
}
__name(overrideMap, "overrideMap");
function composeEffective(row, ov, kind) {
  const base = kind === "manual" ? { id: row.id, name: row.name, protocol: row.protocol, server: row.server, port: row.port, tier: row.tier, enabled: row.enabled } : { id: row.id, name: row.name, protocol: row.protocol, server: row.server, port: row.port, tier: row.tier, enabled: row.enabled };
  const out = { ...base };
  if (ov.name !== void 0)
    out.name = ov.name;
  if (ov.protocol !== void 0)
    out.protocol = ov.protocol;
  if (ov.server !== void 0)
    out.server = ov.server;
  if (ov.port !== void 0)
    out.port = Number(ov.port);
  if (ov.tier !== void 0)
    out.tier = ov.tier;
  if (ov.enabled !== void 0)
    out.enabled = Number(ov.enabled);
  return out;
}
__name(composeEffective, "composeEffective");
async function userSourcesRoute(req, env, url, ctx) {
  const db = env.DB;
  const method = req.method;
  const path = url.pathname;
  const seg = path.split("/").filter(Boolean);
  if (seg.length === 3 && method === "GET") {
    const rows3 = ctx.isSuper && ctx.actorId === ctx.effectiveId ? await db.prepare(
      `SELECT s.*, so.user_id AS owner_user_id, ap.status AS approval_status
           FROM subscription_sources s
           LEFT JOIN source_ownership so ON so.source_id = s.id
           LEFT JOIN source_approvals ap ON ap.source_id = s.id
          ORDER BY s.priority ASC, s.created_at ASC`
    ).all() : await db.prepare(
      `SELECT s.*, so.user_id AS owner_user_id, ap.status AS approval_status
           FROM subscription_sources s
           JOIN source_ownership so ON so.source_id = s.id AND so.user_id = ?
           LEFT JOIN source_approvals ap ON ap.source_id = s.id
          ORDER BY s.priority ASC, s.created_at ASC`
    ).bind(ctx.effectiveId).all();
    return json({
      ok: true,
      data: (rows3.results || []).map((r) => ({
        id: r.id,
        name: r.name,
        url: maskSubscriptionUrl(r.url),
        tier: r.tier,
        enabled: r.enabled,
        priority: r.priority,
        remark: r.remark,
        created_at: r.created_at,
        updated_at: r.updated_at,
        owner_user_id: r.owner_user_id ?? null,
        // 未分配必须为 null，不能伪装成管理员所有
        approval_status: r.approval_status ?? "approved"
      }))
    });
  }
  if (seg.length === 3 && method === "POST") {
    const body = await readJson(req);
    const name = s(body.name, 120);
    const rawUrl = s(body.url, 2048);
    const tier = s(body.tier, 30) || "free";
    const priority = num(body.priority, 100);
    if (!name)
      return fail2("\u6765\u6E90\u540D\u79F0\u4E0D\u80FD\u4E3A\u7A7A", 400);
    if (!/^[A-Za-z0-9_-]{1,30}$/.test(tier))
      return fail2("tier \u683C\u5F0F\u4E0D\u6B63\u786E", 400);
    if (!Number.isInteger(priority) || priority < 0 || priority > 1e5)
      return fail2("priority \u5FC5\u987B\u4E3A 0-100000 \u7684\u6574\u6570", 400);
    try {
      validateSubscriptionUrl(rawUrl);
    } catch (e) {
      return fail2(e.message, 400);
    }
    const id2 = newId2();
    const ownerId = ctx.effectiveId;
    const adminDirect = ctx.isSuper && ctx.actorId === ctx.effectiveId;
    const approvalStatus = adminDirect ? "approved" : "pending";
    const enabled = adminDirect && body.enabled !== false ? 1 : 0;
    await userBatch(db, ctx, [
      db.prepare("INSERT INTO subscription_sources(id, name, url, tier, enabled, priority, remark) VALUES(?,?,?,?,?,?,?)").bind(id2, name, rawUrl, tier, enabled, priority, s(body.remark, 500)),
      db.prepare("INSERT INTO source_ownership(source_id, user_id, assigned_by) VALUES(?,?,?)").bind(id2, ownerId, ctx.actorId),
      db.prepare(
        `INSERT INTO source_approvals(source_id, status, requested_by, reviewed_by, reviewed_at)
         VALUES(?,?,?,?, CASE WHEN ? = 'approved' THEN CURRENT_TIMESTAMP ELSE NULL END)`
      ).bind(id2, approvalStatus, ctx.actorId, adminDirect ? ctx.actorId : null, approvalStatus),
      auditStmt(db, ctx, {
        action: "source.create",
        targetType: "source",
        targetId: id2,
        after: { name, tier, priority, owner: ownerId, approval: approvalStatus },
        detail: adminDirect ? "\u7BA1\u7406\u5458\u76F4\u5EFA\uFF0C\u81EA\u52A8\u6279\u51C6" : "\u666E\u901A\u7528\u6237\u521B\u5EFA\uFF0C\u5F85\u7BA1\u7406\u5458\u5BA1\u6838"
      })
    ]);
    return json({ ok: true, data: { id: id2, approval_status: approvalStatus, enabled } }, 201);
  }
  const id = seg[3];
  if (!id || !validId(id))
    return fail2("\u6765\u6E90 ID \u65E0\u6548", 400);
  const source = await loadSourceForCtx(db, ctx, id);
  if (!source) {
    await auditDenied(db, ctx, "source.access", "\u6765\u6E90\u4E0D\u5B58\u5728\u6216\u65E0\u6743\u9650", "source", id);
    return fail2("\u8BA2\u9605\u6E90\u4E0D\u5B58\u5728", 404);
  }
  if (seg.length === 5 && seg[4] === "enabled" && method === "PATCH") {
    const body = await readJson(req);
    const enabled = parseBool01(body.enabled);
    if (enabled === null)
      return fail2("enabled \u53EA\u80FD\u662F true/false/1/0", 400);
    if (enabled === 1) {
      const ap = await db.prepare("SELECT status FROM source_approvals WHERE source_id = ?").bind(id).first();
      if (ap && ap.status !== "approved") {
        return fail2("\u8BE5\u8BA2\u9605\u6E90\u5C1A\u672A\u901A\u8FC7\u5BA1\u6838\uFF0C\u4E0D\u80FD\u542F\u7528", 409, { code: "SOURCE_NOT_APPROVED", approval_status: ap.status });
      }
    }
    const ownerFence = sourceOwnerFence(db, ctx, id);
    const approvalGuard = enabled === 1 ? assertStmt(
      db,
      "NOT EXISTS (SELECT 1 FROM source_approvals WHERE source_id = ? AND (status IS NULL OR status <> 'approved'))",
      [id]
    ) : null;
    const stmts = [];
    if (ownerFence.guard)
      stmts.push(ownerFence.guard);
    if (approvalGuard)
      stmts.push(approvalGuard);
    const catalogPlan = Number(source.enabled) !== enabled ? await appCatalogSourceEventPlan(db, id, { source_enabled: enabled }) : null;
    if (catalogPlan)
      stmts.push(catalogPlan.guard);
    stmts.push(
      db.prepare(
        `UPDATE subscription_sources SET enabled = ?, updated_at = CURRENT_TIMESTAMP
          WHERE id = ?${ownerFence.sql}
            AND (? <> 1 OR NOT EXISTS (
              SELECT 1 FROM source_approvals ap
               WHERE ap.source_id = subscription_sources.id
                 AND (ap.status IS NULL OR ap.status <> 'approved')
            ))`
      ).bind(enabled, id, ...ownerFence.binds, enabled),
      ...catalogPlan?.statements || [],
      auditStmt(db, ctx, { action: "source.enabled", targetType: "source", targetId: id, before: { enabled: source.enabled }, after: { enabled } })
    );
    try {
      const changed = await userBatch(db, ctx, stmts);
      const updateIndex = Number(!!ownerFence.guard) + Number(!!approvalGuard);
      if (!changed[updateIndex]?.meta?.changes) {
        return fail2("\u6765\u6E90\u72B6\u6001\u6216\u5F52\u5C5E\u521A\u521A\u53D1\u751F\u53D8\u5316\uFF0C\u8BF7\u5237\u65B0\u540E\u91CD\u8BD5", 409, { code: "SOURCE_STATE_CHANGED" });
      }
    } catch (e) {
      if (/assert-failed|malformed JSON/i.test(String(e?.message || ""))) {
        return fail2("\u6765\u6E90\u5F52\u5C5E\u6216\u5BA1\u6838\u72B6\u6001\u5DF2\u53D8\u5316\uFF0C\u8BF7\u5237\u65B0\u540E\u91CD\u8BD5", 409, { code: "SOURCE_STATE_CHANGED" });
      }
      throw e;
    }
    return json({ ok: true, data: { id, enabled } });
  }
  if (seg.length === 4 && method === "PUT") {
    const body = await readJson(req);
    let rawUrl = s(body.url, 2048);
    if (isMaskedUrl(rawUrl))
      rawUrl = source.url;
    const name = s(body.name, 120);
    const tier = s(body.tier, 30) || "free";
    const priority = num(body.priority, 100);
    if (!name)
      return fail2("\u6765\u6E90\u540D\u79F0\u4E0D\u80FD\u4E3A\u7A7A", 400);
    if (!/^[A-Za-z0-9_-]{1,30}$/.test(tier))
      return fail2("tier \u683C\u5F0F\u4E0D\u6B63\u786E", 400);
    if (!Number.isInteger(priority) || priority < 0 || priority > 1e5)
      return fail2("priority \u5FC5\u987B\u4E3A 0-100000 \u7684\u6574\u6570", 400);
    try {
      validateSubscriptionUrl(rawUrl);
    } catch (e) {
      return fail2(e.message, 400);
    }
    const urlChanged = rawUrl !== source.url;
    const adminDirect = ctx.isSuper && ctx.actorId === ctx.effectiveId;
    const requiresReview = urlChanged && !adminDirect;
    const ownerFence = sourceOwnerFence(db, ctx, id);
    const updateSql = urlChanged ? `UPDATE subscription_sources SET name=?, url=?, tier=?, priority=?, remark=?, enabled=?, updated_at=CURRENT_TIMESTAMP WHERE id=?${ownerFence.sql}` : `UPDATE subscription_sources SET name=?, url=?, tier=?, priority=?, remark=?, updated_at=CURRENT_TIMESTAMP WHERE id=?${ownerFence.sql}`;
    const stmts = [];
    if (ownerFence.guard)
      stmts.push(ownerFence.guard);
    stmts.push(db.prepare(updateSql));
    if (urlChanged) {
      stmts[stmts.length - 1] = stmts[stmts.length - 1].bind(name, rawUrl, tier, priority, s(body.remark, 500), requiresReview ? 0 : source.enabled, id, ...ownerFence.binds);
      if (requiresReview) {
        stmts.push(
          db.prepare(
            `INSERT INTO source_approvals(source_id, status, requested_by, reviewed_by, reviewed_at, reason)
             VALUES(?, 'pending', ?, NULL, NULL, '\u8BA2\u9605\u5730\u5740\u53D8\u66F4\uFF0C\u9700\u91CD\u65B0\u5BA1\u6838')
             ON CONFLICT(source_id) DO UPDATE SET
               status='pending', requested_by=excluded.requested_by, reviewed_by=NULL,
               reviewed_at=NULL, reason=excluded.reason, created_at=CURRENT_TIMESTAMP`
          ).bind(id, ctx.actorId)
        );
      } else if (adminDirect) {
        stmts.push(
          db.prepare(
            `INSERT INTO source_approvals(source_id, status, requested_by, reviewed_by, reviewed_at, reason)
             VALUES(?, 'approved', ?, ?, CURRENT_TIMESTAMP, '\u7BA1\u7406\u5458\u76F4\u63A5\u4FEE\u6539\u5730\u5740')
             ON CONFLICT(source_id) DO UPDATE SET
               status='approved', reviewed_by=excluded.reviewed_by,
               reviewed_at=CURRENT_TIMESTAMP, reason=excluded.reason`
          ).bind(id, ctx.actorId, ctx.actorId)
        );
      }
    } else {
      stmts[stmts.length - 1] = stmts[stmts.length - 1].bind(name, rawUrl, tier, priority, s(body.remark, 500), id, ...ownerFence.binds);
    }
    const catalogPlan = source.name !== name || source.tier !== tier || Number(source.priority) !== priority || urlChanged || String(source.remark || "") !== s(body.remark, 500) ? await appCatalogSourceEventPlan(db, id, {
      source_updated: true,
      source_name: name,
      tier,
      enabled: urlChanged && requiresReview ? 0 : Number(source.enabled),
      approval_status: urlChanged && requiresReview ? "pending" : adminDirect && urlChanged ? "approved" : void 0
    }) : null;
    if (catalogPlan)
      stmts.push(catalogPlan.guard, ...catalogPlan.statements);
    stmts.push(auditStmt(db, ctx, {
      action: requiresReview ? "source.update.re_review" : "source.update",
      targetType: "source",
      targetId: id,
      before: { name: source.name, tier: source.tier, priority: source.priority, url: maskSubscriptionUrl(source.url), enabled: source.enabled },
      after: { name, tier, priority, url: maskSubscriptionUrl(rawUrl), enabled: requiresReview ? 0 : source.enabled },
      detail: requiresReview ? "\u8BA2\u9605\u5730\u5740\u53D8\u66F4\uFF1A\u5DF2\u505C\u7528\u5E76\u91CD\u65B0\u8FDB\u5165\u5F85\u5BA1\u6838" : urlChanged ? "\u7BA1\u7406\u5458\u76F4\u63A5\u4FEE\u6539\u5730\u5740\uFF0C\u4FDD\u6301\u5DF2\u6279\u51C6" : "\u4EC5\u4FEE\u6539\u975E\u5B89\u5168\u5B57\u6BB5",
      reason: requiresReview ? "url_changed" : ""
    }));
    try {
      const changed = await userBatch(db, ctx, stmts);
      const updateIndex = Number(!!ownerFence.guard);
      if (!changed[updateIndex]?.meta?.changes) {
        return fail2("\u6765\u6E90\u72B6\u6001\u6216\u5F52\u5C5E\u521A\u521A\u53D1\u751F\u53D8\u5316\uFF0C\u8BF7\u5237\u65B0\u540E\u91CD\u8BD5", 409, { code: "SOURCE_STATE_CHANGED" });
      }
    } catch (e) {
      if (/assert-failed|malformed JSON/i.test(String(e?.message || ""))) {
        return fail2("\u6765\u6E90\u5F52\u5C5E\u6216\u534F\u52A9\u6388\u6743\u5DF2\u53D8\u5316\uFF0C\u8BF7\u5237\u65B0\u540E\u91CD\u8BD5", 409, { code: "SOURCE_STATE_CHANGED" });
      }
      throw e;
    }
    return json({
      ok: true,
      data: {
        id,
        url_changed: urlChanged,
        approval_status: requiresReview ? "pending" : adminDirect && urlChanged ? "approved" : void 0,
        enabled: requiresReview ? 0 : source.enabled,
        requires_review: requiresReview
      }
    });
  }
  if (seg.length === 5 && seg[4] === "sync" && method === "POST") {
    const scopeDenied = requireScope(ctx, "operate");
    if (scopeDenied)
      return scopeDenied;
    const own = await db.prepare("SELECT user_id FROM source_ownership WHERE source_id = ?").bind(id).first();
    if (!own) {
      await auditDenied(db, ctx, "source.sync", "\u672A\u5206\u914D\u6765\u6E90\u4E0D\u53EF\u540C\u6B65", "source", id);
      return fail2("\u8BE5\u6765\u6E90\u5C1A\u672A\u5206\u914D\u5F52\u5C5E\uFF0C\u4E0D\u80FD\u540C\u6B65", 409, { code: "SOURCE_UNASSIGNED" });
    }
    const directSuper = ctx.isSuper && ctx.actorId === ctx.effectiveId;
    if (!directSuper && own.user_id !== ctx.effectiveId) {
      await auditDenied(db, ctx, "source.sync", "\u6765\u6E90\u5F52\u5C5E\u5DF2\u53D8\u5316", "source", id);
      return fail2("\u8BA2\u9605\u6E90\u4E0D\u5B58\u5728", 404);
    }
    const ap = await db.prepare("SELECT status FROM source_approvals WHERE source_id = ?").bind(id).first();
    if (ap && ap.status !== "approved") {
      return fail2("\u8BE5\u6765\u6E90\u5C1A\u672A\u901A\u8FC7\u5BA1\u6838\uFF0C\u4E0D\u80FD\u540C\u6B65", 409, { code: "SOURCE_NOT_APPROVED", approval_status: ap.status });
    }
    if (Number(source.enabled) !== 1) {
      return fail2("\u8BE5\u6765\u6E90\u5DF2\u505C\u7528\uFF0C\u4E0D\u80FD\u540C\u6B65", 409, { code: "SOURCE_DISABLED" });
    }
    const result = await syncSource(db, {
      id: source.id,
      name: source.name,
      url: source.url,
      tier: source.tier,
      owner_user_id: own.user_id
    }, { actorUserId: ctx.actorId, triggerKind: "manual", ctx, env });
    return json({ ok: result.status === "success", data: result });
  }
  if (seg.length === 4 && method === "DELETE") {
    const nodes = await db.prepare("SELECT COUNT(*) AS n FROM node_records WHERE source_id = ?").bind(id).first();
    const tasks = await db.prepare(
      "SELECT COUNT(*) AS n FROM sync_tasks WHERE source_id = ? AND status IN ('staging','staged')"
    ).bind(id).first();
    const ownerFence = sourceOwnerFence(db, ctx, id);
    const catalogPlan = await appCatalogSourceEventPlan(db, id, { source_archived: true, source_enabled: 0, ownership_removed: true });
    const stmts = [];
    if (ownerFence.guard)
      stmts.push(ownerFence.guard);
    stmts.push(catalogPlan.guard);
    stmts.push(
      db.prepare(`UPDATE subscription_sources SET enabled = 0, updated_at = CURRENT_TIMESTAMP WHERE id = ?${ownerFence.sql}`).bind(id, ...ownerFence.binds),
      // 解除归属：用户列表里消失，但来源与节点保留在库里（备份给超管），不会物理删除
      db.prepare("DELETE FROM source_ownership WHERE source_id = ? AND user_id = ?").bind(id, ctx.effectiveId),
      ...catalogPlan.statements,
      auditStmt(db, ctx, {
        action: "source.archive",
        targetType: "source",
        targetId: id,
        result: "ok",
        reason: "\u7528\u6237\u5220\u9664\uFF1A\u89E3\u9664\u5F52\u5C5E\u5E76\u505C\u7528\uFF0C\u6570\u636E\u4FDD\u7559\u4E3A\u8D85\u7BA1\u5907\u4EFD",
        detail: `history_nodes=${Number(nodes?.n || 0)}; pending_tasks=${Number(tasks?.n || 0)}`
      })
    );
    try {
      await userBatch(db, ctx, stmts);
    } catch (e) {
      if (/assert-failed|malformed JSON/i.test(String(e?.message || ""))) {
        return fail2("\u6765\u6E90\u5F52\u5C5E\u6216\u534F\u52A9\u6388\u6743\u5DF2\u53D8\u5316\uFF0C\u8BF7\u5237\u65B0\u540E\u91CD\u8BD5", 409, { code: "SOURCE_STATE_CHANGED" });
      }
      throw e;
    }
    return json({
      ok: true,
      data: { id, archived: true, node_count: Number(nodes?.n || 0) },
      message: "\u5DF2\u4ECE\u4F60\u7684\u5217\u8868\u79FB\u9664\u5E76\u505C\u7528\uFF1B\u8BA2\u9605\u6E90\u4E0E\u8282\u70B9\u4F5C\u4E3A\u5907\u4EFD\u4FDD\u7559\u5728\u8D85\u7BA1\u540E\u53F0"
    });
  }
  return fail2("\u4E0D\u652F\u6301\u7684\u8BA2\u9605\u6E90\u64CD\u4F5C", 405);
}
__name(userSourcesRoute, "userSourcesRoute");
async function userConvertGroupsRoute(req, env, url, ctx) {
  const db = env.DB;
  if (req.method !== "GET")
    return fail2("\u63A5\u53E3\u4E0D\u5B58\u5728", 404);
  const rows3 = await db.prepare(
    `SELECT group_name, COUNT(*) AS links, SUM(hits) AS hits, MIN(created_at) AS first_at, MAX(COALESCE(last_used_at, created_at)) AS last_at
       FROM convert_links WHERE owner_user_id = ? GROUP BY group_name ORDER BY last_at DESC`
  ).bind(ctx.effectiveId).all();
  return json({ ok: true, data: rows3.results || [] });
}
__name(userConvertGroupsRoute, "userConvertGroupsRoute");
function buildNodeListQuery(ctx, params) {
  const cte = `
    WITH eff AS (
      SELECT n.id AS id, 'subscription' AS node_kind, n.source_id AS source_id, n.source_name AS source_name,
             COALESCE(ovn.override_value, n.name) AS name,
             COALESCE(ovp.override_value, n.protocol) AS protocol,
             COALESCE(ovs.override_value, n.server) AS server,
             CASE WHEN ovr.override_value IS NOT NULL THEN CAST(ovr.override_value AS INTEGER) ELSE n.port END AS port,
             COALESCE(ovt.override_value, n.tier) AS tier,
             CASE WHEN ove.override_value IS NOT NULL THEN CAST(ove.override_value AS INTEGER) ELSE n.enabled END AS enabled,
             COALESCE(ova.override_value, '1') AS app_visible,
             n.last_seen AS last_seen, n.created_at AS created_at, n.updated_at AS updated_at
        FROM node_records n
        JOIN source_ownership so ON so.source_id = n.source_id AND so.user_id = ?
        LEFT JOIN node_overrides ovn ON ovn.user_id = ? AND ovn.node_id = n.id AND ovn.field_name = 'name'
        LEFT JOIN node_overrides ovp ON ovp.user_id = ? AND ovp.node_id = n.id AND ovp.field_name = 'protocol'
        LEFT JOIN node_overrides ovs ON ovs.user_id = ? AND ovs.node_id = n.id AND ovs.field_name = 'server'
        LEFT JOIN node_overrides ovr ON ovr.user_id = ? AND ovr.node_id = n.id AND ovr.field_name = 'port'
        LEFT JOIN node_overrides ovt ON ovt.user_id = ? AND ovt.node_id = n.id AND ovt.field_name = 'tier'
        LEFT JOIN node_overrides ove ON ove.user_id = ? AND ove.node_id = n.id AND ove.field_name = 'enabled'
        LEFT JOIN node_overrides ova ON ova.user_id = ? AND ova.node_id = n.id AND ova.field_name = 'app_visible'
      UNION ALL
      SELECT m.id, 'manual', NULL, '', m.name, m.protocol, m.server, m.port, m.tier, m.enabled, NULL,
             m.updated_at, m.created_at, m.updated_at
        FROM user_manual_nodes m WHERE m.user_id = ?
    )`;
  const uid = ctx.effectiveId;
  const binds = [uid, uid, uid, uid, uid, uid, uid, uid, uid];
  const where = [];
  const whereBinds = [];
  if (s(params.source_id, 80)) {
    where.push("source_id = ?");
    whereBinds.push(s(params.source_id, 80));
  }
  if (s(params.protocol, 20)) {
    where.push("protocol = ?");
    whereBinds.push(s(params.protocol, 20).toLowerCase());
  }
  if (s(params.tier, 30)) {
    where.push("tier = ?");
    whereBinds.push(s(params.tier, 30));
  }
  if (params.enabled === "0" || params.enabled === "1") {
    where.push("enabled = ?");
    whereBinds.push(Number(params.enabled));
  }
  if (s(params.kind, 20)) {
    where.push("node_kind = ?");
    whereBinds.push(s(params.kind, 20));
  }
  if (s(params.q, 100)) {
    where.push(`(name LIKE ? OR server LIKE ? OR source_name LIKE ?
      OR EXISTS (SELECT 1 FROM node_user_metadata md
                  WHERE md.user_id = ? AND md.node_kind = eff.node_kind AND md.node_id = eff.id AND md.remark LIKE ?))`);
    const like = `%${s(params.q, 100)}%`;
    whereBinds.push(like, like, like, uid, like);
  }
  if (s(params.group_id, 80)) {
    where.push(`EXISTS (SELECT 1 FROM node_group_members g
      WHERE g.user_id = ? AND g.group_id = ? AND g.node_kind = eff.node_kind AND g.node_id = eff.id)`);
    whereBinds.push(uid, s(params.group_id, 80));
  }
  if (params.favorite === "1") {
    where.push(`EXISTS (SELECT 1 FROM node_user_metadata md
      WHERE md.user_id = ? AND md.node_kind = eff.node_kind AND md.node_id = eff.id AND md.favorite = 1)`);
    whereBinds.push(uid);
  }
  const sortKey = s(params.sort, 40).split(":")[0] || "updated_at";
  const dir = (s(params.sort, 40).split(":")[1] || "desc").toLowerCase() === "asc" ? "ASC" : "DESC";
  const sortCol = SORTABLE_COLUMNS.has(sortKey) ? sortKey : "updated_at";
  const whereSql = where.length ? " WHERE " + where.join(" AND ") : "";
  const selectSql = `${cte}
    SELECT eff.*,
      (SELECT remark FROM node_user_metadata md WHERE md.user_id = ? AND md.node_kind = eff.node_kind AND md.node_id = eff.id) AS remark,
      (SELECT favorite FROM node_user_metadata md WHERE md.user_id = ? AND md.node_kind = eff.node_kind AND md.node_id = eff.id) AS favorite,
      (SELECT sort_order FROM node_user_metadata md WHERE md.user_id = ? AND md.node_kind = eff.node_kind AND md.node_id = eff.id) AS sort_order
    FROM eff${whereSql}
    ORDER BY ${sortCol} ${dir}, id ASC
    LIMIT ? OFFSET ?`;
  const countSql = `${cte} SELECT COUNT(*) AS total FROM eff${whereSql}`;
  return {
    selectSql,
    selectBinds: [...binds, uid, uid, uid, ...whereBinds, 0, 0],
    countSql,
    countBinds: [...binds, ...whereBinds]
  };
}
__name(buildNodeListQuery, "buildNodeListQuery");
async function userNodesRoute(req, env, url, ctx) {
  const db = env.DB;
  const method = req.method;
  const seg = url.pathname.split("/").filter(Boolean);
  if (seg.length === 3 && method === "GET") {
    const p = Object.fromEntries(url.searchParams.entries());
    const paging = parsePaging(p);
    if (paging.error)
      return fail2(paging.error, 400);
    const { limit, offset } = paging;
    const q = buildNodeListQuery(ctx, p);
    const total = await db.prepare(q.countSql).bind(...q.countBinds).first();
    const rows3 = await db.prepare(q.selectSql).bind(...q.selectBinds.slice(0, -2), limit, offset).all();
    return json({ ok: true, data: rows3.results || [], total: Number(total?.total || 0), limit, offset });
  }
  if (seg[3] === "manual") {
    if (seg.length === 4 && method === "POST") {
      const body = await readJson(req);
      const built = buildManualNode(body);
      if (built.error)
        return fail2(built.error, 400);
      const id3 = newId2();
      await userBatch(db, ctx, [
        db.prepare(
          `INSERT INTO user_manual_nodes(id, user_id, name, protocol, server, port, uri, tier, enabled, remark)
           VALUES(?,?,?,?,?,?,?,?,?,?)`
        ).bind(
          id3,
          ctx.effectiveId,
          built.node.name,
          built.node.protocol,
          built.node.server,
          built.node.port,
          built.node.uri,
          built.node.tier,
          built.node.enabled,
          built.node.remark
        ),
        auditStmt(db, ctx, { action: "manual_node.create", targetType: "manual_node", targetId: id3, after: built.node })
      ]);
      return json({ ok: true, data: { id: id3 } }, 201);
    }
    const id2 = seg[4];
    if (!id2 || !validId(id2))
      return fail2("\u8282\u70B9 ID \u65E0\u6548", 400);
    const existing = await loadManualNode(db, ctx, id2);
    if (!existing) {
      await auditDenied(db, ctx, "manual_node.access", "\u624B\u52A8\u8282\u70B9\u4E0D\u5B58\u5728\u6216\u65E0\u6743\u9650", "manual_node", id2);
      return fail2("\u8282\u70B9\u4E0D\u5B58\u5728", 404);
    }
    if (seg.length === 5 && method === "PUT") {
      const body = await readJson(req);
      const built = buildManualNode({ ...existing, ...body }, existing);
      if (built.error)
        return fail2(built.error, 400);
      try {
        const updated = await userBatch(db, ctx, [
          nodeOwnerAssertStmt(db, ctx, id2, "manual"),
          db.prepare(
            `UPDATE user_manual_nodes SET name=?, protocol=?, server=?, port=?, uri=?, tier=?, enabled=?, remark=?,
                    updated_at=CURRENT_TIMESTAMP WHERE id=? AND user_id=?`
          ).bind(
            built.node.name,
            built.node.protocol,
            built.node.server,
            built.node.port,
            built.node.uri,
            built.node.tier,
            built.node.enabled,
            built.node.remark,
            id2,
            ctx.effectiveId
          ),
          auditStmt(db, ctx, {
            action: "manual_node.update",
            targetType: "manual_node",
            targetId: id2,
            before: pickNode(existing),
            after: built.node
          })
        ]);
        if (!updated[1]?.meta?.changes)
          return fail2("\u624B\u52A8\u8282\u70B9\u521A\u521A\u53D1\u751F\u53D8\u5316\uFF0C\u8BF7\u5237\u65B0\u540E\u91CD\u8BD5", 409, { code: "NODE_OWNERSHIP_CHANGED" });
      } catch (e) {
        if (/assert-failed|malformed JSON/i.test(String(e?.message || ""))) {
          return fail2("\u624B\u52A8\u8282\u70B9\u5F52\u5C5E\u521A\u521A\u53D1\u751F\u53D8\u5316\uFF0C\u8BF7\u5237\u65B0\u540E\u91CD\u8BD5", 409, { code: "NODE_OWNERSHIP_CHANGED" });
        }
        throw e;
      }
      return json({ ok: true, data: { id: id2 } });
    }
    if (seg.length === 5 && method === "DELETE") {
      try {
        const deleted = await userBatch(db, ctx, [
          nodeOwnerAssertStmt(db, ctx, id2, "manual"),
          db.prepare("DELETE FROM user_manual_nodes WHERE id = ? AND user_id = ?").bind(id2, ctx.effectiveId),
          db.prepare("DELETE FROM node_user_metadata WHERE user_id = ? AND node_kind = 'manual' AND node_id = ?").bind(ctx.effectiveId, id2),
          db.prepare("DELETE FROM node_group_members WHERE user_id = ? AND node_kind = 'manual' AND node_id = ?").bind(ctx.effectiveId, id2),
          auditStmt(db, ctx, { action: "manual_node.delete", targetType: "manual_node", targetId: id2, before: pickNode(existing) })
        ]);
        if (!deleted[1]?.meta?.changes)
          return fail2("\u624B\u52A8\u8282\u70B9\u521A\u521A\u53D1\u751F\u53D8\u5316\uFF0C\u8BF7\u5237\u65B0\u540E\u91CD\u8BD5", 409, { code: "NODE_OWNERSHIP_CHANGED" });
      } catch (e) {
        if (/assert-failed|malformed JSON/i.test(String(e?.message || ""))) {
          return fail2("\u624B\u52A8\u8282\u70B9\u5F52\u5C5E\u521A\u521A\u53D1\u751F\u53D8\u5316\uFF0C\u8BF7\u5237\u65B0\u540E\u91CD\u8BD5", 409, { code: "NODE_OWNERSHIP_CHANGED" });
        }
        throw e;
      }
      return json({ ok: true, data: { id: id2 } });
    }
    if (seg.length === 6 && seg[5] === "enabled" && method === "PATCH") {
      const body = await readJson(req);
      const enabled = parseBool01(body.enabled);
      if (enabled === null)
        return fail2("enabled \u53EA\u80FD\u662F true/false/1/0", 400);
      try {
        const changed = await userBatch(db, ctx, [
          nodeOwnerAssertStmt(db, ctx, id2, "manual"),
          db.prepare("UPDATE user_manual_nodes SET enabled = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND user_id = ?").bind(enabled, id2, ctx.effectiveId),
          auditStmt(db, ctx, {
            action: "manual_node.enabled",
            targetType: "manual_node",
            targetId: id2,
            before: { enabled: existing.enabled },
            after: { enabled }
          })
        ]);
        if (!changed[1]?.meta?.changes)
          return fail2("\u624B\u52A8\u8282\u70B9\u542F\u505C\u72B6\u6001\u521A\u521A\u53D1\u751F\u53D8\u5316\uFF0C\u8BF7\u5237\u65B0\u540E\u91CD\u8BD5", 409, { code: "NODE_OWNERSHIP_CHANGED" });
      } catch (e) {
        if (/assert-failed|malformed JSON/i.test(String(e?.message || ""))) {
          return fail2("\u624B\u52A8\u8282\u70B9\u5F52\u5C5E\u521A\u521A\u53D1\u751F\u53D8\u5316\uFF0C\u8BF7\u5237\u65B0\u540E\u91CD\u8BD5", 409, { code: "NODE_OWNERSHIP_CHANGED" });
        }
        throw e;
      }
      return json({ ok: true, data: { id: id2, enabled } });
    }
    return fail2("\u4E0D\u652F\u6301\u7684\u624B\u52A8\u8282\u70B9\u64CD\u4F5C", 405);
  }
  const id = seg[3];
  if (!id || !validId(id))
    return fail2("\u8282\u70B9 ID \u65E0\u6548", 400);
  if (seg.length === 4 && method === "GET") {
    const node = await loadSubscriptionNode(db, ctx, id);
    if (!node) {
      const manual = await loadManualNode(db, ctx, id);
      if (!manual) {
        await auditDenied(db, ctx, "node.access", "\u8282\u70B9\u4E0D\u5B58\u5728\u6216\u65E0\u6743\u9650", "node", id);
        return fail2("\u8282\u70B9\u4E0D\u5B58\u5728", 404);
      }
      return json({ ok: true, data: { kind: "manual", node: manual, effective: manual } });
    }
    const ovRows = await db.prepare("SELECT field_name, override_value, updated_at FROM node_overrides WHERE user_id = ? AND node_id = ?").bind(ctx.effectiveId, id).all();
    const ov = overrideMap(ovRows.results);
    return json({ ok: true, data: { kind: "subscription", node, effective: composeEffective(node, ov, "subscription"), overrides: ov } });
  }
  if (seg.length === 5 && seg[4] === "effective" && method === "GET") {
    const node = await loadSubscriptionNode(db, ctx, id);
    if (!node)
      return fail2("\u8282\u70B9\u4E0D\u5B58\u5728", 404);
    const ovRows = await db.prepare("SELECT field_name, override_value FROM node_overrides WHERE user_id = ? AND node_id = ?").bind(ctx.effectiveId, id).all();
    const ov = overrideMap(ovRows.results);
    return json({ ok: true, data: { effective: composeEffective(node, ov, "subscription"), overrides: ov } });
  }
  if (seg.length === 5 && seg[4] === "enabled" && method === "PATCH") {
    const body = await readJson(req);
    const enabled = parseBool01(body.enabled);
    if (enabled === null)
      return fail2("enabled \u53EA\u80FD\u662F true/false/1/0", 400);
    const node = await loadSubscriptionNode(db, ctx, id);
    if (node) {
      try {
        const changed = await userBatch(db, ctx, [
          nodeOwnerAssertStmt(db, ctx, id, "subscription"),
          db.prepare(
            `INSERT INTO node_overrides(user_id, node_id, field_name, override_value, updated_by)
             VALUES(?,?, 'enabled', ?, ?)
             ON CONFLICT(user_id, node_id, field_name) DO UPDATE SET
               override_value=excluded.override_value, updated_by=excluded.updated_by, updated_at=CURRENT_TIMESTAMP`
          ).bind(ctx.effectiveId, id, String(enabled), ctx.actorId),
          auditStmt(db, ctx, {
            action: "node.override.enabled",
            targetType: "node",
            targetId: id,
            before: { enabled: node.enabled },
            after: { enabled }
          })
        ]);
        if (!changed[1]?.meta?.changes)
          return fail2("\u8282\u70B9\u542F\u505C\u72B6\u6001\u521A\u521A\u53D1\u751F\u53D8\u5316\uFF0C\u8BF7\u5237\u65B0\u540E\u91CD\u8BD5", 409, { code: "NODE_OWNERSHIP_CHANGED" });
      } catch (e) {
        if (/assert-failed|malformed JSON/i.test(String(e?.message || ""))) {
          return fail2("\u8282\u70B9\u5F52\u5C5E\u521A\u521A\u53D1\u751F\u53D8\u5316\uFF0C\u8BF7\u5237\u65B0\u540E\u91CD\u8BD5", 409, { code: "NODE_OWNERSHIP_CHANGED" });
        }
        throw e;
      }
      return json({ ok: true, data: { id, enabled } });
    }
    const manual = await loadManualNode(db, ctx, id);
    if (!manual)
      return fail2("\u8282\u70B9\u4E0D\u5B58\u5728", 404);
    try {
      const changed = await userBatch(db, ctx, [
        nodeOwnerAssertStmt(db, ctx, id, "manual"),
        db.prepare("UPDATE user_manual_nodes SET enabled = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND user_id = ?").bind(enabled, id, ctx.effectiveId),
        auditStmt(db, ctx, { action: "manual_node.enabled", targetType: "manual_node", targetId: id, before: { enabled: manual.enabled }, after: { enabled } })
      ]);
      if (!changed[1]?.meta?.changes)
        return fail2("\u624B\u52A8\u8282\u70B9\u542F\u505C\u72B6\u6001\u521A\u521A\u53D1\u751F\u53D8\u5316\uFF0C\u8BF7\u5237\u65B0\u540E\u91CD\u8BD5", 409, { code: "NODE_OWNERSHIP_CHANGED" });
    } catch (e) {
      if (/assert-failed|malformed JSON/i.test(String(e?.message || ""))) {
        return fail2("\u624B\u52A8\u8282\u70B9\u5F52\u5C5E\u521A\u521A\u53D1\u751F\u53D8\u5316\uFF0C\u8BF7\u5237\u65B0\u540E\u91CD\u8BD5", 409, { code: "NODE_OWNERSHIP_CHANGED" });
      }
      throw e;
    }
    return json({ ok: true, data: { id, enabled } });
  }
  return fail2("\u4E0D\u652F\u6301\u7684\u8282\u70B9\u64CD\u4F5C", 405);
}
__name(userNodesRoute, "userNodesRoute");
function pickNode(row) {
  return {
    name: row.name,
    protocol: row.protocol,
    server: row.server,
    port: row.port,
    tier: row.tier,
    enabled: row.enabled,
    remark: row.remark
  };
}
__name(pickNode, "pickNode");
function buildManualNode(input, existing = null) {
  const name = s(input.name, 160);
  const protocol = s(input.protocol, 20).toLowerCase();
  const server = s(input.server, 255);
  const port = num(input.port, null);
  const tier = s(input.tier, 30) || (existing?.tier || "free");
  const uri = s(input.uri, 4e3) || (existing?.uri || "");
  const remark = s(input.remark, 500);
  let enabled = existing ? existing.enabled : 1;
  if (input.enabled !== void 0) {
    const parsed = parseBool01(input.enabled);
    if (parsed === null)
      return { error: "enabled \u53EA\u80FD\u662F true/false/1/0" };
    enabled = parsed;
  }
  if (!name)
    return { error: "\u8282\u70B9\u540D\u79F0\u4E0D\u80FD\u4E3A\u7A7A" };
  if (!ALLOWED_PROTOCOLS.has(protocol))
    return { error: "\u534F\u8BAE\u5FC5\u987B\u662F vless/vmess/trojan/ss" };
  if (!server || /[\s]/.test(server) || server.length > 253)
    return { error: "\u670D\u52A1\u5668\u5730\u5740\u4E0D\u5408\u6CD5" };
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    return { error: "\u7AEF\u53E3\u5FC5\u987B\u662F 1-65535 \u7684\u6574\u6570" };
  if (!/^[A-Za-z0-9_-]{1,30}$/.test(tier))
    return { error: "tier \u683C\u5F0F\u4E0D\u6B63\u786E" };
  if (uri && uri.length > 4e3)
    return { error: "uri \u8FC7\u957F" };
  if (uri && !/^(vless|vmess|trojan|ss):\/\//i.test(uri))
    return { error: "uri \u5FC5\u987B\u662F vless/vmess/trojan/ss \u94FE\u63A5" };
  return { node: { name, protocol, server, port, tier, uri, remark, enabled } };
}
__name(buildManualNode, "buildManualNode");
async function userOverridesRoute(req, env, url, ctx) {
  const db = env.DB;
  const method = req.method;
  const seg = url.pathname.split("/").filter(Boolean);
  const nodeId = seg[3];
  if (!nodeId || !validId(nodeId))
    return fail2("\u8282\u70B9 ID \u65E0\u6548", 400);
  const node = await loadSubscriptionNode(db, ctx, nodeId);
  if (!node) {
    await auditDenied(db, ctx, "node.override.access", "\u8282\u70B9\u4E0D\u5B58\u5728\u6216\u65E0\u6743\u9650", "node", nodeId);
    return fail2("\u8282\u70B9\u4E0D\u5B58\u5728", 404);
  }
  if (seg.length === 5 && seg[4] === "overrides" && method === "GET") {
    const rows3 = await db.prepare(
      "SELECT field_name, override_value, updated_by, updated_at, reason FROM node_overrides WHERE user_id = ? AND node_id = ?"
    ).bind(ctx.effectiveId, nodeId).all();
    return json({ ok: true, data: rows3.results || [] });
  }
  const field = seg[5];
  if (seg.length === 6 && seg[4] === "overrides") {
    if (!ALLOWED_OVERRIDE_FIELDS.has(field))
      return fail2("\u8BE5\u5B57\u6BB5\u4E0D\u5141\u8BB8\u8986\u76D6", 400);
    if (method === "PUT") {
      const body = await readJson(req);
      const checked = validateOverrideValue(field, body.value ?? body[field]);
      if (checked.error)
        return fail2(checked.error, 400);
      const before = composeEffective(node, overrideMap(
        (await db.prepare("SELECT field_name, override_value FROM node_overrides WHERE user_id = ? AND node_id = ?").bind(ctx.effectiveId, nodeId).all()).results
      ), "subscription");
      try {
        await userBatch(db, ctx, [
          nodeOwnerAssertStmt(db, ctx, nodeId, "subscription"),
          db.prepare(
            `INSERT INTO node_overrides(user_id, node_id, field_name, override_value, updated_by, reason)
             VALUES(?,?,?,?,?,?)
             ON CONFLICT(user_id, node_id, field_name) DO UPDATE SET
               override_value=excluded.override_value, updated_by=excluded.updated_by,
               updated_at=CURRENT_TIMESTAMP, reason=excluded.reason`
          ).bind(ctx.effectiveId, nodeId, field, checked.value, ctx.actorId, s(body.reason, 200)),
          auditStmt(db, ctx, {
            action: "node.override.set",
            targetType: "node",
            targetId: nodeId,
            before: { [field]: before[field] },
            after: { [field]: checked.value },
            reason: s(body.reason, 200)
          })
        ]);
      } catch (e) {
        if (/assert-failed|malformed JSON/i.test(String(e?.message || ""))) {
          return fail2("\u8282\u70B9\u5F52\u5C5E\u521A\u521A\u53D1\u751F\u53D8\u5316\uFF0C\u8BF7\u5237\u65B0\u540E\u91CD\u8BD5", 409, { code: "NODE_OWNERSHIP_CHANGED" });
        }
        throw e;
      }
      return json({ ok: true, data: { node_id: nodeId, field, value: checked.value } });
    }
    if (method === "DELETE") {
      const existing = await db.prepare(
        "SELECT override_value FROM node_overrides WHERE user_id = ? AND node_id = ? AND field_name = ?"
      ).bind(ctx.effectiveId, nodeId, field).first();
      if (!existing)
        return fail2("\u8BE5\u5B57\u6BB5\u6CA1\u6709\u8986\u76D6\u8BB0\u5F55", 404);
      try {
        await userBatch(db, ctx, [
          nodeOwnerAssertStmt(db, ctx, nodeId, "subscription"),
          db.prepare("DELETE FROM node_overrides WHERE user_id = ? AND node_id = ? AND field_name = ?").bind(ctx.effectiveId, nodeId, field),
          auditStmt(db, ctx, {
            action: "node.override.remove",
            targetType: "node",
            targetId: nodeId,
            before: { [field]: existing.override_value },
            after: { [field]: node[field] }
          })
        ]);
      } catch (e) {
        if (/assert-failed|malformed JSON/i.test(String(e?.message || ""))) {
          return fail2("\u8282\u70B9\u5F52\u5C5E\u521A\u521A\u53D1\u751F\u53D8\u5316\uFF0C\u8BF7\u5237\u65B0\u540E\u91CD\u8BD5", 409, { code: "NODE_OWNERSHIP_CHANGED" });
        }
        throw e;
      }
      return json({ ok: true, data: { node_id: nodeId, field, restored: node[field] } });
    }
  }
  return fail2("\u4E0D\u652F\u6301\u7684\u8986\u76D6\u64CD\u4F5C", 405);
}
__name(userOverridesRoute, "userOverridesRoute");
function validateOverrideValue(field, raw) {
  switch (field) {
    case "name": {
      const v = s(raw, 160);
      if (!v)
        return { error: "\u540D\u79F0\u4E0D\u80FD\u4E3A\u7A7A" };
      return { value: v };
    }
    case "protocol": {
      const v = s(raw, 20).toLowerCase();
      if (!ALLOWED_PROTOCOLS.has(v))
        return { error: "\u534F\u8BAE\u5FC5\u987B\u662F vless/vmess/trojan/ss" };
      return { value: v };
    }
    case "server": {
      const v = s(raw, 253);
      if (!v || /[\s]/.test(v))
        return { error: "\u670D\u52A1\u5668\u5730\u5740\u4E0D\u5408\u6CD5" };
      return { value: v };
    }
    case "port": {
      const v = Number(raw);
      if (!Number.isInteger(v) || v < 1 || v > 65535)
        return { error: "\u7AEF\u53E3\u5FC5\u987B\u662F 1-65535 \u7684\u6574\u6570" };
      return { value: String(v) };
    }
    case "tier": {
      const v = s(raw, 30);
      if (!/^[A-Za-z0-9_-]{1,30}$/.test(v))
        return { error: "tier \u683C\u5F0F\u4E0D\u6B63\u786E" };
      return { value: v };
    }
    case "enabled": {
      const v = raw === true || raw === 1 || raw === "1" ? "1" : raw === false || raw === 0 || raw === "0" ? "0" : null;
      if (v === null)
        return { error: "enabled \u53EA\u80FD\u662F 0/1 \u6216\u5E03\u5C14\u503C" };
      return { value: v };
    }
    case "app_visible": {
      const v = raw === true || raw === 1 || raw === "1" ? "1" : raw === false || raw === 0 || raw === "0" ? "0" : null;
      if (v === null)
        return { error: "app_visible \u53EA\u80FD\u662F 0/1 \u6216\u5E03\u5C14\u503C" };
      return { value: v };
    }
    default:
      return { error: "\u8BE5\u5B57\u6BB5\u4E0D\u5141\u8BB8\u8986\u76D6" };
  }
}
__name(validateOverrideValue, "validateOverrideValue");
async function userGroupsRoute(req, env, url, ctx) {
  const db = env.DB;
  const method = req.method;
  // 1.4.72：VIP 到期后节点分组只读；续费后恢复。
  if (method !== "GET" && !(ctx.isSuper && ctx.actorId === ctx.effectiveId) && !await vipActiveNow(db, ctx.effectiveId)) {
    return fail2("\u540E\u53F0 VIP \u5DF2\u8FC7\u671F\uFF0C\u5F53\u524D\u53EA\u80FD\u67E5\u770B\u5206\u7EC4\uFF0C\u4E0D\u80FD\u65B0\u5EFA\u6216\u4FEE\u6539\u3002\u7EED\u8D39\u540E\u7ACB\u5373\u6062\u590D\u3002", 403, { code: "VIP_REQUIRED" });
  }
  const seg = url.pathname.split("/").filter(Boolean);
  if (seg.length === 3 && method === "GET") {
    const rows3 = await db.prepare(
      `SELECT g.*, (SELECT COUNT(*) FROM node_group_members m WHERE m.user_id = g.user_id AND m.group_id = g.id) AS member_count
         FROM node_groups g WHERE g.user_id = ? ORDER BY g.sort_order ASC, g.created_at ASC`
    ).bind(ctx.effectiveId).all();
    return json({ ok: true, data: rows3.results || [] });
  }
  if (seg.length === 3 && method === "POST") {
    const body = await readJson(req);
    const name = s(body.name, 60);
    if (!name)
      return fail2("\u5206\u7EC4\u540D\u79F0\u4E0D\u80FD\u4E3A\u7A7A", 400);
    const sortOrder = num(body.sort_order, 0);
    if (!Number.isInteger(sortOrder) || Math.abs(sortOrder) > 1e6)
      return fail2("sort_order \u4E0D\u5408\u6CD5", 400);
    const id = newId2();
    await userBatch(db, ctx, [
      db.prepare("INSERT INTO node_groups(id, user_id, name, sort_order, remark) VALUES(?,?,?,?,?)").bind(id, ctx.effectiveId, name, sortOrder, s(body.remark, 200)),
      auditStmt(db, ctx, { action: "group.create", targetType: "group", targetId: id, after: { name, sort_order: sortOrder } })
    ]);
    return json({ ok: true, data: { id } }, 201);
  }
  const groupId = seg[3];
  if (!groupId || !validId(groupId))
    return fail2("\u5206\u7EC4 ID \u65E0\u6548", 400);
  const group = await db.prepare("SELECT * FROM node_groups WHERE id = ? AND user_id = ?").bind(groupId, ctx.effectiveId).first();
  if (!group) {
    await auditDenied(db, ctx, "group.access", "\u5206\u7EC4\u4E0D\u5B58\u5728\u6216\u65E0\u6743\u9650", "group", groupId);
    return fail2("\u5206\u7EC4\u4E0D\u5B58\u5728", 404);
  }
  if (seg.length === 4 && method === "PUT") {
    const body = await readJson(req);
    const name = s(body.name, 60) || group.name;
    const sortOrder = body.sort_order === void 0 ? group.sort_order : num(body.sort_order, group.sort_order);
    if (!Number.isInteger(sortOrder))
      return fail2("sort_order \u4E0D\u5408\u6CD5", 400);
    const remark = body.remark === void 0 ? group.remark : s(body.remark, 200);
    let updated;
    try {
      updated = await userBatch(db, ctx, [
        assertStmt(db, "EXISTS (SELECT 1 FROM node_groups WHERE id = ? AND user_id = ?)", [groupId, ctx.effectiveId]),
        db.prepare("UPDATE node_groups SET name=?, sort_order=?, remark=?, updated_at=CURRENT_TIMESTAMP WHERE id=? AND user_id=?").bind(name, sortOrder, remark, groupId, ctx.effectiveId),
        auditStmt(db, ctx, {
          action: "group.update",
          targetType: "group",
          targetId: groupId,
          before: { name: group.name, sort_order: group.sort_order },
          after: { name, sort_order: sortOrder }
        })
      ]);
    } catch (e) {
      if (/assert-failed|malformed JSON/i.test(String(e?.message || "")))
        return fail2("\u5206\u7EC4\u5DF2\u53D8\u5316", 409);
      throw e;
    }
    if (!updated[1]?.meta?.changes)
      return fail2("\u5206\u7EC4\u5DF2\u53D8\u5316", 409);
    return json({ ok: true, data: { id: groupId } });
  }
  if (seg.length === 4 && method === "DELETE") {
    let deleted;
    try {
      deleted = await userBatch(db, ctx, [
        assertStmt(db, "EXISTS (SELECT 1 FROM node_groups WHERE id = ? AND user_id = ?)", [groupId, ctx.effectiveId]),
        db.prepare("DELETE FROM node_group_members WHERE group_id = ? AND user_id = ?").bind(groupId, ctx.effectiveId),
        db.prepare("DELETE FROM node_groups WHERE id = ? AND user_id = ?").bind(groupId, ctx.effectiveId),
        auditStmt(db, ctx, { action: "group.delete", targetType: "group", targetId: groupId, before: { name: group.name } })
      ]);
    } catch (e) {
      if (/assert-failed|malformed JSON/i.test(String(e?.message || "")))
        return fail2("\u5206\u7EC4\u5DF2\u53D8\u5316", 409);
      throw e;
    }
    if (!deleted[2]?.meta?.changes)
      return fail2("\u5206\u7EC4\u5DF2\u53D8\u5316", 409);
    return json({ ok: true, data: { id: groupId } });
  }
  if (seg.length === 5 && seg[4] === "members") {
    if (method === "GET") {
      const rows = await db.prepare(
        `SELECT m.node_kind, m.node_id,
                COALESCE(n.name, mn.name) AS name,
                COALESCE(n.protocol, mn.protocol) AS protocol,
                COALESCE(n.server, mn.server) AS server,
                COALESCE(n.port, mn.port) AS port,
                COALESCE(n.enabled, mn.enabled, 1) AS enabled,
                n.source_name AS source_name
           FROM node_group_members m
           LEFT JOIN node_records n ON m.node_kind = 'subscription' AND n.id = m.node_id
           LEFT JOIN user_manual_nodes mn ON m.node_kind = 'manual' AND mn.id = m.node_id
          WHERE m.user_id = ? AND m.group_id = ?
          ORDER BY name ASC`
      ).bind(ctx.effectiveId, groupId).all();
      return json({ ok: true, data: rows.results || [] });
    }
    if (method === "POST") {
      const body = await readJson(req);
      const kind = s(body.node_kind, 20);
      const nodeId = s(body.node_id, 80);
      if (!["subscription", "manual"].includes(kind))
        return fail2("node_kind \u5FC5\u987B\u662F subscription \u6216 manual", 400);
      if (!validId(nodeId))
        return fail2("node_id \u65E0\u6548", 400);
      const owned = kind === "subscription" ? await loadSubscriptionNode(db, ctx, nodeId) : await loadManualNode(db, ctx, nodeId);
      if (!owned) {
        await auditDenied(db, ctx, "group.member.add", "\u8282\u70B9\u4E0D\u5B58\u5728\u6216\u4E0D\u5C5E\u4E8E\u5F53\u524D\u7528\u6237", "node", nodeId);
        return fail2("\u8282\u70B9\u4E0D\u5B58\u5728", 404);
      }
      try {
        await userBatch(db, ctx, [
          assertStmt(db, "EXISTS (SELECT 1 FROM node_groups WHERE id = ? AND user_id = ?)", [groupId, ctx.effectiveId]),
          nodeOwnerAssertStmt(db, ctx, nodeId, kind),
          db.prepare("INSERT OR IGNORE INTO node_group_members(user_id, group_id, node_kind, node_id) VALUES(?,?,?,?)").bind(ctx.effectiveId, groupId, kind, nodeId),
          auditStmt(db, ctx, { action: "group.member.add", targetType: "group", targetId: groupId, after: { node_kind: kind, node_id: nodeId } })
        ]);
      } catch (e) {
        if (/assert-failed|malformed JSON/i.test(String(e?.message || ""))) {
          return fail2("\u5206\u7EC4\u6216\u8282\u70B9\u5F52\u5C5E\u521A\u521A\u53D1\u751F\u53D8\u5316\uFF0C\u8BF7\u5237\u65B0\u540E\u91CD\u8BD5", 409, { code: "GROUP_MEMBER_STATE_CHANGED" });
        }
        throw e;
      }
      return json({ ok: true, data: { group_id: groupId, node_kind: kind, node_id: nodeId } }, 201);
    }
    if (method === "DELETE") {
      const kind = s(url.searchParams.get("node_kind"), 20);
      const nodeId = s(url.searchParams.get("node_id"), 80);
      if (!["subscription", "manual"].includes(kind) || !validId(nodeId))
        return fail2("\u53C2\u6570\u65E0\u6548", 400);
      const removed = await userBatch(db, ctx, [
        assertStmt(db, "EXISTS (SELECT 1 FROM node_groups WHERE id = ? AND user_id = ?)", [groupId, ctx.effectiveId]),
        db.prepare("DELETE FROM node_group_members WHERE user_id = ? AND group_id = ? AND node_kind = ? AND node_id = ?").bind(ctx.effectiveId, groupId, kind, nodeId),
        auditStmt(db, ctx, { action: "group.member.remove", targetType: "group", targetId: groupId, before: { node_kind: kind, node_id: nodeId } })
      ]);
      if (!removed[1]?.meta?.changes)
        return fail2("\u5206\u7EC4\u6210\u5458\u5DF2\u53D8\u5316", 409);
      return json({ ok: true, data: { group_id: groupId, node_kind: kind, node_id: nodeId } });
    }
  }
  return fail2("\u4E0D\u652F\u6301\u7684\u5206\u7EC4\u64CD\u4F5C", 405);
}
__name(userGroupsRoute, "userGroupsRoute");
async function userMetadataRoute(req, env, url, ctx) {
  const db = env.DB;
  if (req.method !== "PUT")
    return fail2("\u53EA\u652F\u6301 PUT", 405);
  const seg = url.pathname.split("/").filter(Boolean);
  const nodeId = seg[3];
  if (!nodeId || !validId(nodeId))
    return fail2("\u8282\u70B9 ID \u65E0\u6548", 400);
  const found = await loadAnyNode(db, ctx, nodeId);
  if (!found) {
    await auditDenied(db, ctx, "node.metadata", "\u8282\u70B9\u4E0D\u5B58\u5728\u6216\u65E0\u6743\u9650", "node", nodeId);
    return fail2("\u8282\u70B9\u4E0D\u5B58\u5728", 404);
  }
  const body = await readJson(req);
  const prev = await db.prepare(
    "SELECT remark, favorite, sort_order FROM node_user_metadata WHERE user_id = ? AND node_kind = ? AND node_id = ?"
  ).bind(ctx.effectiveId, found.kind, nodeId).first();
  const remark = body.remark === void 0 ? prev?.remark ?? "" : s(body.remark, 500);
  let favorite = prev?.favorite ?? 0;
  if (body.favorite !== void 0) {
    const parsed = parseBool01(body.favorite);
    if (parsed === null)
      return fail2("favorite \u53EA\u80FD\u662F true/false/1/0", 400);
    favorite = parsed;
  }
  const sortOrder = body.sort_order === void 0 ? prev?.sort_order ?? 0 : num(body.sort_order, NaN);
  if (!Number.isInteger(sortOrder) || Math.abs(sortOrder) > 1e6)
    return fail2("sort_order \u4E0D\u5408\u6CD5", 400);
  try {
    await userBatch(db, ctx, [
      nodeOwnerAssertStmt(db, ctx, nodeId, found.kind),
      db.prepare(
        `INSERT INTO node_user_metadata(user_id, node_kind, node_id, remark, favorite, sort_order)
         VALUES(?,?,?,?,?,?)
         ON CONFLICT(user_id, node_kind, node_id) DO UPDATE SET
           remark=excluded.remark, favorite=excluded.favorite, sort_order=excluded.sort_order, updated_at=CURRENT_TIMESTAMP`
      ).bind(ctx.effectiveId, found.kind, nodeId, remark, favorite, sortOrder),
      auditStmt(db, ctx, {
        action: "node.metadata",
        targetType: "node",
        targetId: nodeId,
        after: { node_kind: found.kind, remark, favorite, sort_order: sortOrder }
      })
    ]);
  } catch (e) {
    if (/assert-failed|malformed JSON/i.test(String(e?.message || ""))) {
      return fail2("\u8282\u70B9\u5F52\u5C5E\u521A\u521A\u53D1\u751F\u53D8\u5316\uFF0C\u8BF7\u5237\u65B0\u540E\u91CD\u8BD5", 409, { code: "NODE_OWNERSHIP_CHANGED" });
    }
    throw e;
  }
  return json({ ok: true, data: { node_id: nodeId, node_kind: found.kind, remark, favorite, sort_order: sortOrder } });
}
__name(userMetadataRoute, "userMetadataRoute");
async function superRoute(req, env, url, ctx) {
  const db = env.DB;
  const method = req.method;
  const seg = url.pathname.split("/").filter(Boolean);
  if (!ctx || !ctx.isSuper) {
    await auditDenied(db, ctx || { actorId: null, effectiveId: null, requestId: "" }, "super.access", "\u975E\u8D85\u7EA7\u7BA1\u7406\u5458", "path", url.pathname);
    return fail2("\u9700\u8981\u8D85\u7EA7\u7BA1\u7406\u5458\u6743\u9650", 403);
  }
  const selfEnd = url.pathname === "/api/super/impersonation/end" && req.method === "POST" && !!ctx.session;
  if (ctx.actorId !== ctx.effectiveId && !selfEnd) {
    await auditDenied(db, ctx, "super.access", "\u534F\u52A9\u4F1A\u8BDD\u4E0D\u5F97\u8BBF\u95EE\u603B\u540E\u53F0", "path", url.pathname);
    return fail2("\u534F\u52A9\u4F1A\u8BDD\u4E0D\u80FD\u8BBF\u95EE\u603B\u7BA1\u7406\u5458\u63A5\u53E3", 403, { code: "IMPERSONATION_FORBIDDEN" });
  }
  if (seg[2] === "users" && seg.length === 3) {
    if (method === "GET") {
      const paging = parsePaging(url.searchParams);
      if (paging.error)
        return fail2(paging.error, 400);
      const total = await db.prepare("SELECT COUNT(*) AS total FROM app_users").first();
      const rows3 = await db.prepare(
        `SELECT u.id, u.username, u.display_name, u.role, u.status, u.created_at, u.last_login_at,
                (SELECT COUNT(*) FROM source_ownership so WHERE so.user_id = u.id) AS source_count,
                (SELECT e.email FROM app_user_emails e WHERE e.user_id = u.id AND e.verified = 1 LIMIT 1) AS email,
                (SELECT MAX(a.ends_at) FROM admin_vip_activations a WHERE a.user_id = u.id) AS vip_until,
                (SELECT COUNT(*) FROM app_cards c WHERE c.admin_user_id = u.id) AS card_total,
                (SELECT COUNT(*) FROM app_cards c WHERE c.admin_user_id = u.id AND c.status = 'normal' AND c.activated_at IS NULL) AS card_pending,
                (SELECT COUNT(*) FROM app_cards c WHERE c.admin_user_id = u.id AND c.status = 'inactive' AND c.inactive_reason = 'admin_vip_expired') AS card_inactive,
                (SELECT COUNT(DISTINCT ent.device_id) FROM app_entitlements ent WHERE ent.admin_user_id = u.id AND ent.status = 'active' AND datetime(ent.expires_at) > datetime('now')) AS active_devices
           FROM app_users u ORDER BY u.created_at ASC LIMIT ? OFFSET ?`
      ).bind(paging.limit, paging.offset).all();
      return json({ ok: true, data: rows3.results || [], total: Number(total?.total || 0), limit: paging.limit, offset: paging.offset });
    }
    if (method === "POST") {
      const body = await readJson(req);
      const username = s(body.username, 32).toLowerCase();
      const password = String(body.password ?? "");
      const role = s(body.role, 20) || "user";
      if (!USERNAME_RE.test(username))
        return fail2("\u7528\u6237\u540D\u683C\u5F0F\u4E0D\u6B63\u786E", 400);
      if (password.length < 10)
        return fail2("\u5BC6\u7801\u81F3\u5C11 10 \u4F4D", 400);
      if (!["user", "super_admin"].includes(role))
        return fail2("role \u4E0D\u5408\u6CD5", 400);
      if (await db.prepare("SELECT id FROM app_users WHERE username = ?").bind(username).first()) {
        return fail2("\u7528\u6237\u540D\u5DF2\u5B58\u5728", 409);
      }
      const id = newId2();
      const hash = await hashPassword(password);
      await userBatch(db, ctx, [
        db.prepare("INSERT INTO app_users(id, username, display_name, password_hash, role, status) VALUES(?,?,?,?,?, 'active')").bind(id, username, s(body.display_name, 60), hash, role),
        auditStmt(db, ctx, { action: "super.user.create", targetType: "user", targetId: id, after: { username, role } })
      ]);
      if (role === "user")
        await grantTrial(db, id).catch(() => {
        });
      return json({ ok: true, data: { id, username, role, trial_days: role === "user" ? VIP_TRIAL_DAYS : 0 } }, 201);
    }
  }
  if (seg[2] === "users" && seg.length === 5 && seg[4] === "vip" && method === "POST") {
    const targetId = seg[3];
    if (!validId(targetId))
      return fail2("用户 ID 无效", 400);
    const target = await db.prepare("SELECT id, username, display_name, status FROM app_users WHERE id = ?").bind(targetId).first();
    if (!target)
      return fail2("用户不存在", 404);
    const body = await readJson(req);
    const days = num(body.days, 0);
    if (!Number.isInteger(days) || days < 1 || days > VIP_MAX_DAYS)
      return fail2("天数必须是 1-3650 的整数", 400);
    const note = s(body.note, 100);
    const cur = await db.prepare(
      "SELECT MAX(ends_at) AS until FROM admin_vip_activations WHERE user_id = ?"
    ).bind(targetId).first();
    const baseMs = Math.max(vipMs(cur && cur.until) || 0, Date.now());
    const endsMs = baseMs + days * 864e5;
    const endsText = new Date(endsMs).toISOString().slice(0, 19).replace("T", " ");
    const grantId = newId2();
    await userBatch(db, ctx, [
      db.prepare(
        "INSERT INTO admin_vip_activations(id, user_id, card_id, days, kind, starts_at, ends_at) VALUES(?,?,NULL,?,'formal',CURRENT_TIMESTAMP,?)"
      ).bind(grantId, targetId, days, endsText),
      auditStmt(db, ctx, {
        action: "super.user.vip.grant",
        targetType: "user",
        targetId,
        before: { until: (cur && cur.until) || null },
        after: { until: endsText, days },
        detail: note ? `超管直接续费：${note}` : "超管直接续费"
      })
    ]);
    let restored = 0;
    try {
      restored = await restoreCardsForAdmin(db, targetId);
    } catch {
      restored = 0;
    }
    if (restored > 0) {
      await sendVipNotice(db, env, targetId, "restored", {
        count: restored,
        untilMs: endsMs,
        graceMs: endsMs + VIP_GRACE_DAYS * 864e5
      }).catch(() => {
      });
    }
    return json({ ok: true, data: { user_id: targetId, username: target.username, until: endsText, days, restored_cards: restored } });
  }
  if (seg[2] === "users" && seg.length === 4 && method === "PUT") {
    const targetId = seg[3];
    if (!validId(targetId))
      return fail2("\u7528\u6237 ID \u65E0\u6548", 400);
    const target = await db.prepare("SELECT id, role, status, display_name FROM app_users WHERE id = ?").bind(targetId).first();
    if (!target)
      return fail2("\u7528\u6237\u4E0D\u5B58\u5728", 404);
    const body = await readJson(req);
    const status = s(body.status, 20) || target.status;
    const role = s(body.role, 20) || target.role;
    if (!["active", "disabled", "locked"].includes(status))
      return fail2("status \u4E0D\u5408\u6CD5", 400);
    if (!["user", "super_admin"].includes(role))
      return fail2("role \u4E0D\u5408\u6CD5", 400);
    const losingSuper = target.role === "super_admin" && (role !== "super_admin" || status !== "active");
    const stmts = [
      assertStmt(db, "EXISTS (SELECT 1 FROM app_users WHERE id = ? AND role = ? AND status = ?)", [targetId, target.role, target.status]),
      db.prepare("UPDATE app_users SET status=?, role=?, display_name=?, updated_at=CURRENT_TIMESTAMP WHERE id=? AND role=? AND status=?").bind(status, role, s(body.display_name, 60) || target.display_name, targetId, target.role, target.status),
      auditStmt(db, ctx, {
        action: "super.user.update",
        targetType: "user",
        targetId,
        before: { role: target.role, status: target.status },
        after: { role, status }
      })
    ];
    if (status !== "active") {
      stmts.push(db.prepare("UPDATE user_sessions SET revoked_at = CURRENT_TIMESTAMP WHERE user_id = ? AND revoked_at IS NULL").bind(targetId));
    }
    if (body.password) {
      const pw = String(body.password);
      if (pw.length < 10)
        return fail2("\u5BC6\u7801\u81F3\u5C11 10 \u4F4D", 400);
      stmts.push(db.prepare("UPDATE app_users SET password_hash=? WHERE id=?").bind(await hashPassword(pw), targetId));
      stmts.push(db.prepare("UPDATE user_sessions SET revoked_at=CURRENT_TIMESTAMP WHERE user_id=? AND revoked_at IS NULL").bind(targetId));
    }
    if (losingSuper) {
      stmts.unshift(assertStmt(
        db,
        "EXISTS (SELECT 1 FROM app_users WHERE role='super_admin' AND status='active' AND id <> ?)",
        [targetId]
      ));
    }
    try {
      const updated = await userBatch(db, ctx, stmts);
      const updateIndex = losingSuper ? 1 : 0;
      if (!updated[updateIndex]?.meta?.changes)
        return fail2("\u7528\u6237\u72B6\u6001\u521A\u521A\u53D1\u751F\u53D8\u5316\uFF0C\u8BF7\u5237\u65B0\u540E\u91CD\u8BD5", 409, { code: "USER_STATE_CHANGED" });
    } catch (e) {
      if (/assert-failed|malformed JSON/i.test(String(e?.message || ""))) {
        if (losingSuper) {
          await auditDenied(db, ctx, "super.user.update", "\u6700\u540E\u4E00\u4E2A\u603B\u7BA1\u7406\u5458\u4E0D\u53EF\u964D\u7EA7/\u505C\u7528\u6216\u7528\u6237\u72B6\u6001\u5DF2\u53D8\u5316", "user", targetId);
          return fail2("\u7BA1\u7406\u5458\u72B6\u6001\u5DF2\u53D8\u5316\uFF0C\u6216\u8FD9\u662F\u6700\u540E\u4E00\u4E2A\u6709\u6548\u603B\u7BA1\u7406\u5458\uFF1B\u8BF7\u5237\u65B0\u540E\u91CD\u8BD5", 409, { code: "USER_STATE_CHANGED" });
        }
        return fail2("\u7528\u6237\u72B6\u6001\u521A\u521A\u53D1\u751F\u53D8\u5316\uFF0C\u8BF7\u5237\u65B0\u540E\u91CD\u8BD5", 409, { code: "USER_STATE_CHANGED" });
      }
      throw e;
    }
    return json({ ok: true, data: { id: targetId, status, role } });
  }
  if (seg[2] === "users" && seg.length === 5 && seg[4] === "password" && method === "PUT") {
    const targetId = seg[3];
    if (!validId(targetId))
      return fail2("用户 ID 无效", 400);
    const body = await readJson(req);
    const next = String(body.new_password ?? "");
    if (next.length < 10 || next.length > 200)
      return fail2("新密码长度需为 10-200 位", 400);
    const target = await db.prepare("SELECT id, role, status FROM app_users WHERE id = ?").bind(targetId).first();
    if (!target)
      return fail2("用户不存在", 404);
    const hash = await hashPassword(next);
    let results;
    try {
      results = await userBatch(db, ctx, [
        assertStmt(db, "EXISTS (SELECT 1 FROM app_users WHERE id = ? AND role = ? AND status = ?)", [targetId, target.role, target.status]),
        db.prepare("UPDATE app_users SET password_hash = ?, failed_login_count = 0, locked_until = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ?").bind(hash, targetId),
        db.prepare("UPDATE user_sessions SET revoked_at = CURRENT_TIMESTAMP WHERE user_id = ? AND revoked_at IS NULL").bind(targetId),
        auditStmt(db, ctx, {
          action: "super.user.password.reset",
          targetType: "user",
          targetId,
          before: { password_reset: false },
          after: { password_reset: true },
          detail: "超级管理员重置用户密码，全部会话已撤销（不记录密码内容）"
        })
      ]);
    } catch (e) {
      if (/assert-failed|malformed JSON/i.test(String(e?.message || "")))
        return fail2("用户状态刚刚发生变化，请刷新后重试", 409, { code: "USER_STATE_CHANGED" });
      throw e;
    }
    if (!results[1]?.meta?.changes)
      return fail2("用户状态刚刚发生变化，请刷新后重试", 409, { code: "USER_STATE_CHANGED" });
    return json({ ok: true, data: { id: targetId, password_reset: true, sessions_revoked: true } });
  }
  if (seg[2] === "users" && seg.length === 5 && seg[4] === "overview" && method === "GET") {
    const targetId = s(seg[3], 80);
    if (!validId(targetId))
      return fail2("\u7528\u6237 ID \u65E0\u6548", 400);
    if (!await db.prepare("SELECT 1 AS ok FROM app_users WHERE id = ?").bind(targetId).first())
      return fail2("\u7528\u6237\u4E0D\u5B58\u5728", 404);
    const counts = await db.prepare(
      `SELECT
        (SELECT COUNT(*) FROM subscription_sources s JOIN source_ownership so ON so.source_id=s.id WHERE so.user_id=?) AS sources,
        (SELECT COUNT(*) FROM node_records n JOIN source_ownership so ON so.source_id=n.source_id WHERE so.user_id=?) AS subscription_nodes,
        (SELECT COUNT(*) FROM user_manual_nodes WHERE user_id=?) AS manual_nodes,
        (SELECT COUNT(*) FROM node_groups WHERE user_id=?) AS groups,
        (SELECT COUNT(*) FROM node_overrides WHERE user_id=?) AS overrides`
    ).bind(targetId, targetId, targetId, targetId, targetId).first();
    return json({ ok: true, data: counts || {} });
  }
  if (seg[2] === "users" && seg.length === 5 && seg[4] === "nodes" && method === "GET") {
    const targetId = s(seg[3], 80);
    if (!validId(targetId))
      return fail2("\u7528\u6237 ID \u65E0\u6548", 400);
    if (!await db.prepare("SELECT 1 AS ok FROM app_users WHERE id = ?").bind(targetId).first())
      return fail2("\u7528\u6237\u4E0D\u5B58\u5728", 404);
    const p = Object.fromEntries(url.searchParams.entries());
    const paging = parsePaging(p);
    if (paging.error)
      return fail2(paging.error, 400);
    const { limit, offset } = paging;
    const listCtx = { ...ctx, effectiveId: targetId };
    const q = buildNodeListQuery(listCtx, p);
    const total = await db.prepare(q.countSql).bind(...q.countBinds).first();
    const rows3 = await db.prepare(q.selectSql).bind(...q.selectBinds.slice(0, -2), limit, offset).all();
    return json({ ok: true, data: rows3.results || [], total: Number(total?.total || 0), limit, offset, user_id: targetId });
  }
  if (seg[2] === "audit" && method === "GET") {
    const limitR = intParam(url.searchParams.get("limit"), { min: 1, max: 200, def: 50, name: "limit" });
    if (limitR.error)
      return fail2(limitR.error, 400);
    const limit = limitR.value;
    const actor = s(url.searchParams.get("actor_user_id"), 80);
    const rows3 = actor ? await db.prepare("SELECT * FROM admin_audit_events WHERE actor_user_id = ? ORDER BY id DESC LIMIT ?").bind(actor, limit).all() : await db.prepare("SELECT * FROM admin_audit_events ORDER BY id DESC LIMIT ?").bind(limit).all();
    return json({ ok: true, data: rows3.results || [] });
  }
  if (seg[2] === "users" && seg.length === 5 && seg[4] === "scopes" && method === "POST") {
    const targetId = s(seg[3], 80);
    const body = await readJson(req);
    const scope = s(body.scope, 20);
    if (!ALLOWED_SCOPES.has(scope))
      return fail2("scope \u5FC5\u987B\u662F read/operate/manage", 400);
    const target = await db.prepare("SELECT id FROM app_users WHERE id = ?").bind(targetId).first();
    if (!target)
      return fail2("\u76EE\u6807\u7528\u6237\u4E0D\u5B58\u5728", 404);
    let permanent = false;
    let expiresModifier = "+24 hours";
    if (body.permanent === true) {
      if (!s(body.reason, 200))
        return fail2("\u6C38\u4E45\u6388\u6743\u5FC5\u987B\u586B\u5199 reason", 400);
      permanent = true;
    } else if (body.expires_in_hours !== void 0) {
      const hours = Number(body.expires_in_hours);
      if (!Number.isInteger(hours) || hours < 1 || hours > 720) {
        return fail2("expires_in_hours \u5FC5\u987B\u662F 1-720 \u7684\u6574\u6570\uFF1B\u6C38\u4E45\u6388\u6743\u8BF7\u663E\u5F0F\u4F20 permanent=true", 400);
      }
      expiresModifier = `+${hours} hours`;
    }
    const activeDup = await db.prepare(
      `SELECT id FROM admin_user_scopes
        WHERE admin_user_id = ? AND target_user_id = ? AND scope = ? AND revoked_at IS NULL
          AND (expires_at IS NULL OR datetime(expires_at) > datetime('now'))`
    ).bind(ctx.actorId, targetId, scope).first();
    if (activeDup)
      return fail2("\u5DF2\u5B58\u5728\u6709\u6548\u7684\u76F8\u540C\u6388\u6743\uFF0C\u8BF7\u5148\u64A4\u9500\u6216\u7B49\u5F85\u8FC7\u671F", 409, { code: "SCOPE_ALREADY_ACTIVE" });
    const id = newId2();
    try {
      await userBatch(db, ctx, [
        assertStmt(db, "EXISTS (SELECT 1 FROM app_users WHERE id = ?)", [targetId]),
        // 先把这个 (admin,target,scope) 下“已过期但未撤销”的记录置为 revoked，释放唯一索引
        db.prepare(
          `UPDATE admin_user_scopes SET revoked_at = CURRENT_TIMESTAMP
          WHERE admin_user_id = ? AND target_user_id = ? AND scope = ? AND revoked_at IS NULL
            AND expires_at IS NOT NULL AND datetime(expires_at) <= datetime('now')`
        ).bind(ctx.actorId, targetId, scope),
        db.prepare(
          `INSERT INTO admin_user_scopes(id, admin_user_id, target_user_id, scope, granted_by, reason, expires_at)
         VALUES(?,?,?,?,?,?, CASE WHEN ? = 1 THEN NULL ELSE datetime('now', ?) END)`
        ).bind(id, ctx.actorId, targetId, scope, ctx.actorId, s(body.reason, 200), permanent ? 1 : 0, expiresModifier),
        auditStmt(db, ctx, {
          action: "super.scope.grant",
          targetType: "user",
          targetId,
          after: { scope, permanent, expires: permanent ? null : expiresModifier, reason: s(body.reason, 200) },
          detail: permanent ? "\u6C38\u4E45\u6388\u6743" : "\u9650\u65F6\u6388\u6743"
        })
      ]);
    } catch (e) {
      if (/assert-failed|malformed JSON/i.test(String(e?.message || ""))) {
        return fail2("\u76EE\u6807\u7528\u6237\u72B6\u6001\u521A\u521A\u53D1\u751F\u53D8\u5316\uFF0C\u8BF7\u5237\u65B0\u540E\u91CD\u8BD5", 409, { code: "TARGET_USER_CHANGED" });
      }
      if (/UNIQUE|constraint/i.test(String(e?.message || ""))) {
        return fail2("\u5E76\u53D1\u6388\u6743\u51B2\u7A81\uFF1A\u5DF2\u5B58\u5728\u76F8\u540C\u6709\u6548\u6388\u6743", 409, { code: "SCOPE_ALREADY_ACTIVE" });
      }
      throw e;
    }
    return json({ ok: true, data: { id, target_user_id: targetId, scope, permanent, expires: permanent ? null : expiresModifier } }, 201);
  }
  if (seg[2] === "scopes" && seg.length === 4 && method === "DELETE") {
    const scopeId = s(seg[3], 80);
    const row = await db.prepare("SELECT * FROM admin_user_scopes WHERE id = ?").bind(scopeId).first();
    if (!row)
      return fail2("\u6388\u6743\u4E0D\u5B58\u5728", 404);
    if (row.revoked_at)
      return json({ ok: true, data: { id: scopeId, revoked: true, already: true } });
    try {
      const revoked = await userBatch(db, ctx, [
        assertStmt(db, "EXISTS (SELECT 1 FROM admin_user_scopes WHERE id = ? AND revoked_at IS NULL)", [scopeId]),
        db.prepare("UPDATE admin_user_scopes SET revoked_at = CURRENT_TIMESTAMP WHERE id = ? AND revoked_at IS NULL").bind(scopeId),
        db.prepare("UPDATE user_sessions SET revoked_at = CURRENT_TIMESTAMP WHERE scope_id = ? AND revoked_at IS NULL").bind(scopeId),
        auditStmt(db, ctx, {
          action: "super.scope.revoke",
          targetType: "user",
          targetId: row.target_user_id,
          before: { scope: row.scope }
        })
      ]);
      if (!revoked[1]?.meta?.changes)
        return fail2("\u6388\u6743\u5DF2\u53D8\u5316", 409);
    } catch (e) {
      if (/assert-failed|malformed JSON/i.test(String(e?.message || "")))
        return fail2("\u6388\u6743\u5DF2\u53D8\u5316\uFF0C\u8BF7\u5237\u65B0\u540E\u91CD\u8BD5", 409);
      throw e;
    }
    return json({ ok: true, data: { id: scopeId, revoked: true } });
  }
  if (seg[2] === "source-quotas" && method === "GET") {
    const paging = parsePaging(url.searchParams);
    if (paging.error)
      return fail2(paging.error, 400);
    const q = s(url.searchParams.get("q"), 100);
    const filter = s(url.searchParams.get("filter"), 20) || "all";
    const sort = s(url.searchParams.get("sort"), 20) || "expires";
    if (!["all", "expiring", "low"].includes(filter))
      return fail2("filter \u53EA\u80FD\u662F all/expiring/low", 400);
    if (!["expires", "remaining", "name", "updated"].includes(sort))
      return fail2("sort \u53EA\u80FD\u662F expires/remaining/name/updated", 400);
    const where = [], binds = [];
    if (q) {
      where.push("(s.name LIKE ? OR s.remark LIKE ? OR q.profile_title LIKE ?)");
      binds.push(`%${q}%`, `%${q}%`, `%${q}%`);
    }
    if (filter === "expiring") {
      where.push("q.expires_at IS NOT NULL AND datetime(q.expires_at) <= datetime('now', '+7 days')");
    }
    if (filter === "low") {
      where.push("q.total_bytes > 0 AND q.remaining_bytes IS NOT NULL AND q.remaining_bytes * 10 <= q.total_bytes");
    }
    const whereSql = where.length ? " WHERE " + where.join(" AND ") : "";
    const orderSql = sort === "remaining" ? "ORDER BY q.remaining_bytes IS NULL, q.remaining_bytes ASC, s.name ASC" : sort === "name" ? "ORDER BY s.name ASC" : sort === "updated" ? "ORDER BY q.last_success_at IS NULL, q.last_success_at DESC, s.name ASC" : "ORDER BY q.expires_at IS NULL, q.expires_at ASC, s.name ASC";
    const total = await db.prepare(
      `SELECT COUNT(*) AS total FROM subscription_sources s LEFT JOIN source_quota q ON q.source_id = s.id${whereSql}`
    ).bind(...binds).first();
    const rows3 = await db.prepare(
      `SELECT s.id AS source_id, s.name, s.remark, s.enabled, s.priority, s.tier,
              q.profile_title, q.total_bytes, q.upload_bytes, q.download_bytes, q.used_bytes,
              q.remaining_bytes, q.expires_at, q.status, q.last_success_at, q.last_attempt_at, q.error_message
         FROM subscription_sources s LEFT JOIN source_quota q ON q.source_id = s.id
         ${whereSql} ${orderSql} LIMIT ? OFFSET ?`
    ).bind(...binds, paging.limit, paging.offset).all();
    const now = Date.now();
    const data = (rows3.results || []).map((r) => ({
      ...r,
      has_data: r.last_success_at !== null && r.last_success_at !== void 0,
      days_left: (() => {
        if (!r.expires_at)
          return null;
        const t = Date.parse(String(r.expires_at).replace(" ", "T") + "Z");
        return Number.isFinite(t) ? Math.ceil((t - now) / 864e5) : null;
      })()
    }));
    return json({ ok: true, data, total: Number(total?.total || 0), limit: paging.limit, offset: paging.offset });
  }
  if (seg[2] === "sources" && seg.length === 5 && seg[4] === "quota" && method === "GET") {
    const sourceId = s(seg[3], 80);
    if (!validId(sourceId))
      return fail2("\u6765\u6E90 ID \u65E0\u6548", 400);
    const row = await db.prepare(
      `SELECT s.id AS source_id, s.name, s.remark, s.enabled, s.priority, s.tier,
              q.profile_title, q.total_bytes, q.upload_bytes, q.download_bytes, q.used_bytes,
              q.remaining_bytes, q.expires_at, q.status, q.last_success_at, q.last_attempt_at, q.error_message
         FROM subscription_sources s LEFT JOIN source_quota q ON q.source_id = s.id
        WHERE s.id = ?`
    ).bind(sourceId).first();
    if (!row)
      return fail2("\u8BA2\u9605\u6E90\u4E0D\u5B58\u5728", 404);
    const now = Date.now();
    return json({
      ok: true,
      data: {
        ...row,
        has_data: row.last_success_at !== null && row.last_success_at !== void 0,
        days_left: (() => {
          if (!row.expires_at)
            return null;
          const t = Date.parse(String(row.expires_at).replace(" ", "T") + "Z");
          return Number.isFinite(t) ? Math.ceil((t - now) / 864e5) : null;
        })()
      }
    });
  }
  if (seg[2] === "app-entitlements" && seg.length === 3 && method === "GET") {
    const paging = parsePaging(url.searchParams);
    if (paging.error)
      return fail2(paging.error, 400);
    const status = s(url.searchParams.get("status"), 20);
    const where = status ? " WHERE status = ?" : "";
    const binds = status ? [status] : [];
    const total = await db.prepare(`SELECT COUNT(*) AS total FROM app_entitlements${where}`).bind(...binds).first();
    const rows3 = await db.prepare(
      `SELECT e.id, e.admin_user_id, e.device_id, e.status, e.starts_at, e.expires_at, e.purge_at,
              u.username AS admin_name,
              CAST(ROUND((julianday(e.expires_at) - julianday('now'))) AS INTEGER) AS days_left
         FROM app_entitlements e LEFT JOIN app_users u ON u.id = e.admin_user_id
         ${where} ORDER BY e.created_at DESC LIMIT ? OFFSET ?`
    ).bind(...binds, paging.limit, paging.offset).all();
    return json({ ok: true, data: rows3.results || [], total: Number(total?.total || 0), limit: paging.limit, offset: paging.offset });
  }
  if (seg[2] === "convert-links" && seg.length === 3 && method === "GET") {
    const paging = parsePaging(url.searchParams);
    if (paging.error)
      return fail2(paging.error, 400);
    const group = s(url.searchParams.get("group"), 60);
    const where = group ? " WHERE group_name = ?" : "";
    const binds = group ? [group] : [];
    const total = await db.prepare(`SELECT COUNT(*) AS total FROM convert_links${where}`).bind(...binds).first();
    const rows3 = await db.prepare(
      `SELECT id, targets, group_name, owner_user_id, hits, created_at, last_used_at, expires_at, revoked_at,
              (SELECT COUNT(*) FROM convert_links) AS _all
         FROM convert_links${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`
    ).bind(...binds, paging.limit, paging.offset).all();
    const groups = await db.prepare(
      "SELECT group_name, COUNT(*) AS n FROM convert_links GROUP BY group_name ORDER BY n DESC"
    ).all();
    return json({
      ok: true,
      data: (rows3.results || []).map((r) => {
        const { _all, ...rest } = r;
        return rest;
      }),
      groups: groups.results || [],
      total: Number(total?.total || 0),
      limit: paging.limit,
      offset: paging.offset
    });
  }
  if (seg[2] === "convert-links" && seg.length === 5 && seg[4] === "group" && method === "PATCH") {
    const id = s(seg[3], 40);
    const body = await readJson(req);
    const group = s(body.group, 60);
    if (!/^[A-Za-z0-9_-]{1,40}$/.test(group) && !/^[\u4e00-\u9fa5A-Za-z0-9 _-]{1,30}$/.test(group)) {
      return fail2("\u5206\u7EC4\u540D\u53EA\u80FD\u662F 1-30 \u4F4D\u4E2D\u82F1\u6587/\u6570\u5B57/\u7A7A\u683C/\u4E0B\u5212\u7EBF", 400);
    }
    const row = await db.prepare("SELECT id, group_name FROM convert_links WHERE id = ?").bind(id).first();
    if (!row)
      return fail2("\u94FE\u63A5\u4E0D\u5B58\u5728", 404);
    try {
      const changed = await userBatch(db, ctx, [
        assertStmt(db, "EXISTS (SELECT 1 FROM convert_links WHERE id = ? AND group_name = ?)", [id, row.group_name]),
        db.prepare("UPDATE convert_links SET group_name = ? WHERE id = ? AND group_name = ?").bind(group, id, row.group_name),
        auditStmt(db, ctx, {
          action: "convert.regroup",
          targetType: "convert_link",
          targetId: id,
          before: { group: row.group_name },
          after: { group }
        })
      ]);
      if (!changed[1]?.meta?.changes)
        return fail2("\u8F6C\u6362\u94FE\u63A5\u521A\u521A\u53D1\u751F\u53D8\u5316\uFF0C\u8BF7\u5237\u65B0\u540E\u91CD\u8BD5", 409);
    } catch (e) {
      if (/assert-failed|malformed JSON/i.test(String(e?.message || "")))
        return fail2("\u8F6C\u6362\u94FE\u63A5\u521A\u521A\u53D1\u751F\u53D8\u5316\uFF0C\u8BF7\u5237\u65B0\u540E\u91CD\u8BD5", 409);
      throw e;
    }
    return json({ ok: true, data: { id, group } });
  }
  if (seg[2] === "convert-groups" && seg.length === 4 && seg[3] === "rename" && method === "POST") {
    const body = await readJson(req);
    const from = s(body.from, 60), to = s(body.to, 60);
    if (!from || !to)
      return fail2("\u539F\u5206\u7EC4\u540D\u548C\u65B0\u5206\u7EC4\u540D\u90FD\u8981\u586B", 400);
    if (!/^[\u4e00-\u9fa5A-Za-z0-9 _-]{1,30}$/.test(to))
      return fail2("\u65B0\u5206\u7EC4\u540D\u4E0D\u5408\u6CD5", 400);
    const count = await db.prepare("SELECT COUNT(*) AS n FROM convert_links WHERE group_name = ?").bind(from).first();
    if (!Number(count?.n || 0))
      return json({ ok: true, data: { from, to, links: 0 } });
    try {
      const renamed = await db.batch([
        assertStmt(db, "EXISTS (SELECT 1 FROM convert_links WHERE group_name = ?)", [from]),
        db.prepare("UPDATE convert_links SET group_name = ? WHERE group_name = ?").bind(to, from),
        auditStmt(db, ctx, {
          action: "convert.group.rename",
          targetType: "convert_group",
          targetId: from,
          before: { from },
          after: { to, links: Number(count.n) }
        })
      ]);
      const changed = Number(renamed[1]?.meta?.changes || 0);
      return json({ ok: true, data: { from, to, links: changed } });
    } catch (e) {
      if (/assert-failed|malformed JSON/i.test(String(e?.message || "")))
        return fail2("\u8F6C\u6362\u5206\u7EC4\u521A\u521A\u53D1\u751F\u53D8\u5316\uFF0C\u8BF7\u5237\u65B0\u540E\u91CD\u8BD5", 409);
      throw e;
    }
  }
  if (seg[2] === "convert-links" && seg.length === 5 && seg[4] === "sources" && method === "GET") {
    const id = s(seg[3], 40);
    if (!/^[A-Za-z0-9]{6,40}$/.test(id))
      return fail2("\u94FE\u63A5 ID \u65E0\u6548", 400);
    const row = await db.prepare("SELECT payload, group_name, owner_user_id, owner_key, created_at, expires_at FROM convert_links WHERE id = ?").bind(id).first();
    if (!row)
      return fail2("\u94FE\u63A5\u4E0D\u5B58\u5728", 404);
    if (row.deleted_at)
      return fail2("\u94FE\u63A5\u5DF2\u5220\u9664", 410);
    let data;
    try {
      let sealedPayload = row.payload;
      if (row.payload_hash) {
        const shared = await db.prepare(
          "SELECT payload FROM convert_payloads WHERE hash = ?"
        ).bind(row.payload_hash).first();
        if (!shared)
          return fail2("\u94FE\u63A5\u5185\u5BB9\u4E0D\u5B58\u5728", 410);
        sealedPayload = shared.payload;
      }
      data = await openJson(env, sealedPayload);
    } catch (e) {
      console.error("convert link decode failed", id, row.payload_hash || "legacy", e && e.message);
      return fail2("\u65E0\u6CD5\u89E3\u5BC6\u8BE5\u8BB0\u5F55", 500);
    }
    const reveal = url.searchParams.get("reveal") === "1";
    const sources = (data.sources || []).map((x) => ({
      url: reveal ? x.url : maskSubscriptionUrl(x.url),
      nodes: x.nodes ?? null,
      error: x.error || null
    }));
    if (reveal) {
      await auditStmt(db, ctx, {
        action: "convert.sources.reveal",
        targetType: "convert_link",
        targetId: id,
        detail: `\u5B8C\u6574\u8BA2\u9605\u6E90 ${sources.length} \u6761`
      }).run().catch(() => {
      });
    }
    return json({
      ok: true,
      data: {
        id,
        group: row.group_name,
        owner: row.owner_user_id || row.owner_key || null,
        created_at: row.created_at,
        expires_at: row.expires_at,
        sources,
        revealed: reveal
      }
    });
  }
  if (seg[2] === "convert-links" && seg.length === 5 && seg[4] === "revoke" && method === "POST") {
    const id = s(seg[3], 40);
    if (!/^[A-Za-z0-9]{6,40}$/.test(id))
      return fail2("\u94FE\u63A5 ID \u65E0\u6548", 400);
    const row = await db.prepare("SELECT id, group_name, revoked_at FROM convert_links WHERE id = ?").bind(id).first();
    if (!row)
      return fail2("\u94FE\u63A5\u4E0D\u5B58\u5728", 404);
    if (row.revoked_at)
      return json({ ok: true, data: { id, revoked_at: row.revoked_at, already: true } });
    try {
      const revoked = await userBatch(db, ctx, [
        assertStmt(db, "EXISTS (SELECT 1 FROM convert_links WHERE id = ? AND revoked_at IS NULL)", [id]),
        db.prepare("UPDATE convert_links SET revoked_at = CURRENT_TIMESTAMP WHERE id = ? AND revoked_at IS NULL").bind(id),
        auditStmt(db, ctx, {
          action: "convert.revoke",
          targetType: "convert_link",
          targetId: id,
          before: { revoked_at: null },
          after: { revoked_at: "now" },
          detail: `group=${row.group_name}`
        })
      ]);
      if (!revoked[1]?.meta?.changes)
        return fail2("\u8F6C\u6362\u94FE\u63A5\u5DF2\u53D8\u5316", 409);
    } catch (e) {
      if (/assert-failed|malformed JSON/i.test(String(e?.message || "")))
        return fail2("\u8F6C\u6362\u94FE\u63A5\u5DF2\u53D8\u5316\uFF0C\u8BF7\u5237\u65B0\u540E\u91CD\u8BD5", 409);
      throw e;
    }
    return json({ ok: true, data: { id, revoked: true } });
  }
  if (seg[2] === "source-approvals" && method === "GET") {
    const status = s(url.searchParams.get("status"), 20) || "pending";
    if (!["pending", "approved", "rejected", "all"].includes(status))
      return fail2("status \u4E0D\u5408\u6CD5", 400);
    const rows3 = status === "all" ? await db.prepare(
      `SELECT a.*, s.name, s.url, s.tier, s.enabled, s.priority, s.created_at AS source_created_at
           FROM source_approvals a LEFT JOIN subscription_sources s ON s.id = a.source_id
          ORDER BY a.created_at DESC LIMIT 100`
    ).all() : await db.prepare(
      `SELECT a.*, s.name, s.url, s.tier, s.enabled, s.priority, s.created_at AS source_created_at
           FROM source_approvals a LEFT JOIN subscription_sources s ON s.id = a.source_id
          WHERE a.status = ? ORDER BY a.created_at DESC LIMIT 100`
    ).bind(status).all();
    return json({
      ok: true,
      data: (rows3.results || []).map((r) => ({ ...r, url: r.url ? maskSubscriptionUrl(r.url) : null }))
    });
  }
  if (seg[2] === "sources" && seg.length === 5 && (seg[4] === "approve" || seg[4] === "reject") && method === "POST") {
    const sourceId = s(seg[3], 80);
    if (!validId(sourceId))
      return fail2("\u6765\u6E90 ID \u65E0\u6548", 400);
    const body = await readJson(req, { allowEmpty: true });
    const source = await db.prepare("SELECT id, name FROM subscription_sources WHERE id = ?").bind(sourceId).first();
    if (!source)
      return fail2("\u8BA2\u9605\u6E90\u4E0D\u5B58\u5728", 404);
    const approval = await db.prepare("SELECT status FROM source_approvals WHERE source_id = ?").bind(sourceId).first();
    if (!approval)
      return fail2("\u8BE5\u8BA2\u9605\u6E90\u6CA1\u6709\u5F85\u5BA1\u6838\u8BB0\u5F55\uFF08\u65E2\u6709\u6765\u6E90\u9ED8\u8BA4\u5DF2\u6279\u51C6\uFF09", 409);
    const approve = seg[4] === "approve";
    const reason = s(body.reason, 200);
    if (!approve && !reason)
      return fail2("\u62D2\u7EDD\u5FC5\u987B\u586B\u5199\u539F\u56E0", 400);
    const catalogPlan = await appCatalogSourceEventPlan(db, sourceId, {
      source_approval: approve ? "approved" : "rejected",
      source_enabled: approve ? void 0 : 0
    });
    const stmts = [
      catalogPlan.guard,
      assertStmt(db, "EXISTS (SELECT 1 FROM source_approvals WHERE source_id = ? AND status = ?)", [sourceId, approval.status]),
      db.prepare(
        `UPDATE source_approvals SET status = ?, reviewed_by = ?, reviewed_at = CURRENT_TIMESTAMP, reason = ?
          WHERE source_id = ? AND status = ?`
      ).bind(approve ? "approved" : "rejected", ctx.actorId, reason, sourceId, approval.status)
    ];
    if (!approve) {
      stmts.push(
        db.prepare("UPDATE subscription_sources SET enabled = 0, updated_at = CURRENT_TIMESTAMP WHERE id = ?").bind(sourceId)
      );
    }
    stmts.push(...catalogPlan.statements);
    stmts.push(auditStmt(db, ctx, {
      action: approve ? "super.source.approve" : "super.source.reject",
      targetType: "source",
      targetId: sourceId,
      before: { approval: approval.status },
      after: { approval: approve ? "approved" : "rejected" },
      reason,
      detail: approve ? "\u5BA1\u6838\u901A\u8FC7\uFF08\u4E0D\u6539\u53D8\u542F\u7528\u72B6\u6001\uFF0C\u9700\u624B\u52A8\u542F\u7528\uFF09" : "\u5BA1\u6838\u62D2\u7EDD\u5E76\u505C\u7528"
    }));
    try {
      const reviewed = await userBatch(db, ctx, stmts);
      if (!reviewed[approve ? 1 : 1]?.meta?.changes)
        return fail2("\u5BA1\u6838\u72B6\u6001\u521A\u521A\u53D1\u751F\u53D8\u5316\uFF0C\u8BF7\u5237\u65B0\u540E\u91CD\u8BD5", 409, { code: "SOURCE_APPROVAL_CHANGED" });
    } catch (e) {
      if (/assert-failed|malformed JSON/i.test(String(e?.message || ""))) {
        return fail2("\u5BA1\u6838\u72B6\u6001\u521A\u521A\u53D1\u751F\u53D8\u5316\uFF0C\u8BF7\u5237\u65B0\u540E\u91CD\u8BD5", 409, { code: "SOURCE_APPROVAL_CHANGED" });
      }
      throw e;
    }
    return json({
      ok: true,
      data: { source_id: sourceId, approval_status: approve ? "approved" : "rejected", enabled_auto_changed: !approve }
    });
  }
  if (seg[2] === "sources" && seg.length === 3 && method === "GET") {
    const paging = parsePaging(url.searchParams);
    if (paging.error)
      return fail2(paging.error, 400);
    const q = s(url.searchParams.get("q"), 100);
    const assigned = s(url.searchParams.get("assigned"), 20) || "all";
    if (!["all", "assigned", "unassigned"].includes(assigned))
      return fail2("assigned \u53EA\u80FD\u662F all/assigned/unassigned", 400);
    const where = [], binds = [];
    if (q) {
      where.push("(s.name LIKE ? OR s.remark LIKE ?)");
      binds.push(`%${q}%`, `%${q}%`);
    }
    if (assigned === "assigned")
      where.push("so.user_id IS NOT NULL");
    if (assigned === "unassigned")
      where.push("so.user_id IS NULL");
    const whereSql = where.length ? " WHERE " + where.join(" AND ") : "";
    const total = await db.prepare(
      `SELECT COUNT(*) AS total FROM subscription_sources s
         LEFT JOIN source_ownership so ON so.source_id = s.id${whereSql}`
    ).bind(...binds).first();
    const rows3 = await db.prepare(
      `SELECT s.id AS source_id, s.name, s.url, s.remark, s.tier, s.enabled, s.priority,
              so.user_id AS owner_user_id, ap.status AS approval_status
         FROM subscription_sources s
         LEFT JOIN source_ownership so ON so.source_id = s.id
         LEFT JOIN source_approvals ap ON ap.source_id = s.id
         ${whereSql} ORDER BY s.priority ASC, s.created_at ASC LIMIT ? OFFSET ?`
    ).bind(...binds, paging.limit, paging.offset).all();
    return json({
      ok: true,
      data: (rows3.results || []).map((r) => ({ ...r, url: maskSubscriptionUrl(r.url || "") })),
      total: Number(total?.total || 0),
      limit: paging.limit,
      offset: paging.offset
    });
  }
  if (seg[2] === "sources" && seg.length === 5 && seg[4] === "assign" && method === "POST") {
    const sourceId = s(seg[3], 80);
    const body = await readJson(req);
    const targetId = s(body.user_id, 80);
    if (!validId(sourceId) || !validId(targetId))
      return fail2("\u53C2\u6570\u65E0\u6548", 400);
    const source = await db.prepare("SELECT id, name FROM subscription_sources WHERE id = ?").bind(sourceId).first();
    if (!source)
      return fail2("\u8BA2\u9605\u6E90\u4E0D\u5B58\u5728", 404);
    const target = await db.prepare("SELECT id, status FROM app_users WHERE id = ?").bind(targetId).first();
    if (!target)
      return fail2("\u7528\u6237\u4E0D\u5B58\u5728", 404);
    if (target.status !== "active")
      return fail2("\u76EE\u6807\u7528\u6237\u5DF2\u505C\u7528", 409);
    const previous = await db.prepare("SELECT user_id FROM source_ownership WHERE source_id = ?").bind(sourceId).first();
    const catalogPlan = previous?.user_id !== targetId ? await appCatalogSourceEventPlan(db, sourceId, {
      ownership_changed: true,
      previous_owner: previous?.user_id ?? null,
      next_owner: targetId
    }) : null;
    const stmts = [
      ...catalogPlan ? [catalogPlan.guard] : [],
      assertStmt(db, "EXISTS (SELECT 1 FROM subscription_sources WHERE id = ?)", [sourceId]),
      assertStmt(db, "EXISTS (SELECT 1 FROM app_users WHERE id = ? AND status = 'active')", [targetId]),
      previous ? assertStmt(db, "EXISTS (SELECT 1 FROM source_ownership WHERE source_id = ? AND user_id = ?)", [sourceId, previous.user_id]) : assertStmt(db, "NOT EXISTS (SELECT 1 FROM source_ownership WHERE source_id = ?)", [sourceId]),
      db.prepare(
        `INSERT INTO source_ownership(source_id, user_id, assigned_by) VALUES(?,?,?)
         ON CONFLICT(source_id) DO UPDATE SET user_id=excluded.user_id, assigned_by=excluded.assigned_by, assigned_at=CURRENT_TIMESTAMP`
      ).bind(sourceId, targetId, ctx.actorId),
      ...catalogPlan?.statements || [],
      auditStmt(db, ctx, {
        action: previous ? "super.source.reassign" : "super.source.assign",
        targetType: "source",
        targetId: sourceId,
        before: { owner: previous?.user_id ?? null },
        after: { owner: targetId }
      })
    ];
    try {
      await userBatch(db, ctx, stmts);
    } catch (e) {
      if (/malformed JSON|assert-failed/i.test(String(e?.message || ""))) {
        return fail2("\u6765\u6E90\u5F52\u5C5E\u5728\u64CD\u4F5C\u671F\u95F4\u5DF2\u53D8\u5316\uFF0C\u8BF7\u5237\u65B0\u540E\u91CD\u8BD5", 409, { code: "OWNERSHIP_CHANGED" });
      }
      throw e;
    }
    return json({ ok: true, data: { source_id: sourceId, user_id: targetId, previous_owner: previous?.user_id ?? null } });
  }
  if (seg[2] === "sources" && seg.length === 5 && seg[4] === "assign" && method === "DELETE") {
    const sourceId = s(seg[3], 80);
    if (!validId(sourceId))
      return fail2("\u6765\u6E90 ID \u65E0\u6548", 400);
    const source = await db.prepare("SELECT id, name, enabled FROM subscription_sources WHERE id = ?").bind(sourceId).first();
    if (!source)
      return fail2("\u8BA2\u9605\u6E90\u4E0D\u5B58\u5728", 404);
    const current = await db.prepare("SELECT user_id FROM source_ownership WHERE source_id = ?").bind(sourceId).first();
    if (!current)
      return fail2("\u8BE5\u6765\u6E90\u5F53\u524D\u672A\u5206\u914D", 404, { code: "SOURCE_UNASSIGNED" });
    const catalogPlan = await appCatalogSourceEventPlan(db, sourceId, {
      ownership_changed: true,
      previous_owner: current.user_id,
      next_owner: null,
      source_enabled: 0
    });
    try {
      const unassigned = await userBatch(db, ctx, [
        catalogPlan.guard,
        assertStmt(db, "EXISTS (SELECT 1 FROM subscription_sources WHERE id = ? AND enabled = ?)", [sourceId, source.enabled]),
        assertStmt(db, "EXISTS (SELECT 1 FROM source_ownership WHERE source_id = ? AND user_id = ?)", [sourceId, current.user_id]),
        db.prepare("DELETE FROM source_ownership WHERE source_id = ? AND user_id = ?").bind(sourceId, current.user_id),
        db.prepare("UPDATE subscription_sources SET enabled = 0, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND enabled = ?").bind(sourceId, source.enabled),
        ...catalogPlan.statements,
        auditStmt(db, ctx, {
          action: "super.source.unassign",
          targetType: "source",
          targetId: sourceId,
          before: { owner: current.user_id, enabled: source.enabled },
          after: { owner: null, enabled: 0 },
          detail: "\u89E3\u9664\u5F52\u5C5E\u5E76\u505C\u7528\uFF1B\u8282\u70B9\u3001\u8986\u76D6\u3001\u540C\u6B65\u8BB0\u5F55\u4E0E\u5BA1\u8BA1\u5168\u90E8\u4FDD\u7559"
        })
      ]);
      if (!unassigned[2]?.meta?.changes || !unassigned[3]?.meta?.changes) {
        return fail2("\u6765\u6E90\u5F52\u5C5E\u6216\u542F\u7528\u72B6\u6001\u521A\u521A\u53D1\u751F\u53D8\u5316\uFF0C\u8BF7\u5237\u65B0\u540E\u91CD\u8BD5", 409, { code: "OWNERSHIP_CHANGED" });
      }
    } catch (e) {
      if (/malformed JSON|assert-failed/i.test(String(e?.message || ""))) {
        return fail2("\u6765\u6E90\u5F52\u5C5E\u5728\u64CD\u4F5C\u671F\u95F4\u5DF2\u53D8\u5316\uFF0C\u8BF7\u5237\u65B0\u540E\u91CD\u8BD5", 409, { code: "OWNERSHIP_CHANGED" });
      }
      throw e;
    }
    return json({ ok: true, data: { source_id: sourceId, owner: null, enabled: 0 } });
  }
  if (seg[2] === "impersonation" && seg[3] === "start" && method === "POST") {
    const body = await readJson(req);
    const targetId = s(body.user_id, 80);
    if (!validId(targetId))
      return fail2("user_id \u65E0\u6548", 400);
    if (targetId === ctx.actorId)
      return fail2("\u65E0\u9700\u534F\u52A9\u81EA\u5DF1", 400);
    const target = await db.prepare("SELECT id, status FROM app_users WHERE id = ?").bind(targetId).first();
    if (!target)
      return fail2("\u76EE\u6807\u7528\u6237\u4E0D\u5B58\u5728", 404);
    if (target.status !== "active")
      return fail2("\u76EE\u6807\u7528\u6237\u5DF2\u505C\u7528", 409);
    let grant = await db.prepare(
      `SELECT id, scope FROM admin_user_scopes
        WHERE admin_user_id = ? AND target_user_id = ? AND revoked_at IS NULL
          AND (expires_at IS NULL OR datetime(expires_at) > datetime('now'))
        ORDER BY CASE scope WHEN 'manage' THEN 3 WHEN 'operate' THEN 2 ELSE 1 END DESC LIMIT 1`
    ).bind(ctx.actorId, targetId).first();
    if (!grant) {
      await auditDenied(db, ctx, "super.impersonation.start", "\u7F3A\u5C11\u6709\u6548\u6388\u6743", "user", targetId);
      return fail2("\u5C1A\u672A\u6388\u4E88\u8BE5\u7528\u6237\u7684\u534F\u52A9\u6743\u9650\uFF0C\u8BF7\u5148\u521B\u5EFA scope", 403);
    }
    const token = newSessionToken();
    const tokenHash = await sessionTokenHash(token, env);
    const minutes = Math.min(240, Math.max(5, num(env.IMPERSONATION_TTL_MINUTES, 30)));
    const sessionId = newId2();
    await userBatch(db, ctx, [
      db.prepare(
        `INSERT INTO user_sessions(id, user_id, token_hash, acting_as_user_id, scope_id, expires_at, user_agent)
         VALUES(?,?,?,?,?,datetime('now', ?),?)`
      ).bind(sessionId, ctx.actorId, tokenHash, targetId, grant.id, `+${minutes} minutes`, "impersonation"),
      auditStmt(db, { ...ctx, effectiveId: targetId }, {
        action: "super.impersonation.start",
        targetType: "user",
        targetId,
        after: { session_id: sessionId, scope: grant.scope, minutes, reason: s(body.reason, 200) }
      })
    ]);
    return json({
      ok: true,
      data: { token, expires_in_minutes: minutes, actor_user_id: ctx.actorId, effective_user_id: targetId, scope: grant.scope }
    });
  }
  if (seg[2] === "impersonation" && seg[3] === "end" && method === "POST") {
    const body = await readJson(req, { allowEmpty: true });
    const wanted = s(body.session_id, 80);
    let target = null;
    if (ctx.actorId !== ctx.effectiveId && ctx.session) {
      target = ctx.session.id;
    } else if (wanted) {
      const row = await db.prepare(
        "SELECT id, user_id, acting_as_user_id FROM user_sessions WHERE id = ? AND revoked_at IS NULL"
      ).bind(wanted).first();
      if (!row || row.user_id !== ctx.actorId || !row.acting_as_user_id) {
        return fail2("\u534F\u52A9\u4F1A\u8BDD\u4E0D\u5B58\u5728\u6216\u4E0D\u5C5E\u4E8E\u5F53\u524D\u8D26\u53F7", 404);
      }
      target = row.id;
    } else {
      return fail2("\u5F53\u524D\u4E0D\u662F\u534F\u52A9\u4F1A\u8BDD\uFF1B\u5982\u9700\u7ED3\u675F\u6307\u5B9A\u534F\u52A9\u4F1A\u8BDD\u8BF7\u4F20 session_id", 409, { code: "NOT_IMPERSONATING" });
    }
    const check = await db.prepare(
      "SELECT acting_as_user_id FROM user_sessions WHERE id = ? AND user_id = ? AND revoked_at IS NULL"
    ).bind(target, ctx.actorId).first();
    if (!check || !check.acting_as_user_id) {
      return fail2("\u76EE\u6807\u4E0D\u662F\u534F\u52A9\u4F1A\u8BDD\uFF0C\u62D2\u7EDD\u64A4\u9500", 409, { code: "NOT_IMPERSONATING" });
    }
    await db.batch([
      db.prepare("UPDATE user_sessions SET revoked_at = CURRENT_TIMESTAMP WHERE id = ? AND acting_as_user_id IS NOT NULL").bind(target),
      auditStmt(db, { ...ctx, effectiveId: check.acting_as_user_id }, {
        action: "super.impersonation.end",
        targetType: "session",
        targetId: target,
        detail: `effective=${check.acting_as_user_id}`
      })
    ]);
    return json({ ok: true, data: { ended: true, session_id: target } });
  }
  return fail2("\u63A5\u53E3\u4E0D\u5B58\u5728", 404);
}
__name(superRoute, "superRoute");
var CONVERT_TARGETS = /* @__PURE__ */ new Set(["clash", "v2ray", "singbox", "list", "surfboard", "surge", "loon", "qx"]);
var CONVERT_MAX_SOURCES = 8;
var CONVERT_MAX_NODES = 500;
var CONVERT_TTL_DAYS = 730;
var CONVERT_RATE_LIMIT = 20;
var CONVERT_GLOBAL_HOURLY = 500;
var CONVERT_GLOBAL_MINUTE = 20;
var CONVERT_MAX_TEXT = 2e4;
function yamlStr(v) {
  return JSON.stringify(String(v ?? "").replace(/\r?\n/g, " "));
}
__name(yamlStr, "yamlStr");
function parseNodeFull(uri) {
  const raw = String(uri || "").trim();
  if (/^vmess:\/\//i.test(raw)) {
    const b642 = raw.slice(8).split("#")[0];
    const o = JSON.parse(b64urlDecode(b642));
    const port2 = Number(o.port);
    if (!o.add || !Number.isInteger(port2))
      throw new Error("vmess \u7F3A\u5C11\u5730\u5740\u6216\u7AEF\u53E3");
    const net2 = String(o.net || "tcp").toLowerCase();
    const tls = String(o.tls || "").toLowerCase();
    return {
      protocol: "vmess",
      name: s(decodeURIComponentSafe2(raw.split("#")[1] || o.ps || o.add), 120),
      server: String(o.add),
      port: port2,
      uuid: String(o.id || ""),
      alterId: Number(o.aid || 0),
      cipher: String(o.scy || "auto"),
      network: net2,
      tls: tls === "tls",
      sni: String(o.sni || o.host || ""),
      host: String(o.host || ""),
      path: String(o.path || ""),
      uri: raw
    };
  }
  if (/^ss:\/\//i.test(raw)) {
    const u2 = parseSsFull(raw);
    return u2;
  }
  if (/^(hysteria2|hy2):\/\//i.test(raw)) {
    const u2 = new URL(raw.replace(/^hy2:/i, "hysteria2:"));
    const q2 = u2.searchParams;
    return {
      protocol: "hysteria2",
      name: s(decodeURIComponentSafe2(u2.hash.replace(/^#/, "")) || u2.hostname, 120),
      server: u2.hostname,
      port: Number(u2.port || 443),
      password: decodeURIComponentSafe2(u2.username || "") + (u2.password ? ":" + decodeURIComponentSafe2(u2.password) : ""),
      sni: q2.get("sni") || "",
      tls: true,
      insecure: q2.get("insecure") === "1" || q2.get("insecure") === "true",
      obfs: q2.get("obfs") || "",
      obfsPassword: q2.get("obfs-password") || "",
      network: "tcp",
      uri: raw
    };
  }
  if (/^tuic:\/\//i.test(raw)) {
    const u2 = new URL(raw);
    const q2 = u2.searchParams;
    return {
      protocol: "tuic",
      name: s(decodeURIComponentSafe2(u2.hash.replace(/^#/, "")) || u2.hostname, 120),
      server: u2.hostname,
      port: Number(u2.port || 443),
      uuid: decodeURIComponentSafe2(u2.username || ""),
      password: decodeURIComponentSafe2(u2.password || ""),
      sni: q2.get("sni") || "",
      alpn: q2.get("alpn") || "",
      tls: true,
      congestion: q2.get("congestion_control") || q2.get("congestion-controller") || "bbr",
      udpRelayMode: q2.get("udp_relay_mode") || "native",
      network: "tcp",
      uri: raw
    };
  }
  if (/^anytls:\/\//i.test(raw)) {
    const u2 = new URL(raw);
    const q2 = u2.searchParams;
    return {
      protocol: "anytls",
      name: s(decodeURIComponentSafe2(u2.hash.replace(/^#/, "")) || u2.hostname, 120),
      server: u2.hostname,
      port: Number(u2.port || 443),
      password: decodeURIComponentSafe2(u2.username || ""),
      sni: q2.get("sni") || "",
      insecure: q2.get("insecure") === "1",
      tls: true,
      network: "tcp",
      uri: raw
    };
  }
  const u = new URL(raw);
  const protocol = u.protocol.replace(":", "").toLowerCase();
  if (!["vless", "trojan"].includes(protocol))
    throw new Error("\u4E0D\u652F\u6301\u7684\u534F\u8BAE");
  const port = Number(u.port || 443);
  const q = u.searchParams;
  const net = (q.get("type") || "tcp").toLowerCase();
  const security = (q.get("security") || "").toLowerCase();
  return {
    protocol,
    name: s(decodeURIComponentSafe2(u.hash.replace(/^#/, "")) || u.hostname, 120),
    server: u.hostname,
    port,
    uuid: protocol === "vless" ? decodeURIComponentSafe2(u.username || "") : "",
    password: protocol === "trojan" ? decodeURIComponentSafe2(u.username || "") : "",
    network: net,
    tls: security === "tls" || security === "reality",
    reality: security === "reality",
    sni: q.get("sni") || q.get("host") || "",
    host: q.get("host") || "",
    path: q.get("path") || "",
    serviceName: q.get("serviceName") || "",
    flow: q.get("flow") || "",
    pbk: q.get("pbk") || "",
    sid: q.get("sid") || "",
    fp: q.get("fp") || "",
    uri: raw
  };
}
__name(parseNodeFull, "parseNodeFull");
function decodeURIComponentSafe2(v) {
  try {
    return decodeURIComponent(v);
  } catch {
    return v;
  }
}
__name(decodeURIComponentSafe2, "decodeURIComponentSafe2");
function parseSsFull(raw) {
  const hashAt = raw.indexOf("#");
  const name = hashAt >= 0 ? decodeURIComponentSafe2(raw.slice(hashAt + 1)) : "";
  let body = (hashAt >= 0 ? raw.slice(5, hashAt) : raw.slice(5)).split("?")[0];
  let credential = "", hostpart = "";
  if (body.includes("@")) {
    const at = body.lastIndexOf("@");
    const auth = body.slice(0, at);
    hostpart = body.slice(at + 1);
    credential = decodeURIComponentSafe2(auth);
    if (!credential.includes(":")) {
      try {
        credential = b64urlDecode(auth);
      } catch {
      }
    }
  } else {
    const decoded = b64urlDecode(body);
    const at = decoded.lastIndexOf("@");
    credential = decoded.slice(0, at);
    hostpart = decoded.slice(at + 1);
  }
  const [method, ...rest] = credential.split(":");
  const hp = new URL("http://" + hostpart);
  const port = Number(hp.port || 0);
  if (!method || !Number.isInteger(port) || port <= 0)
    throw new Error("ss \u89E3\u6790\u5931\u8D25");
  return {
    protocol: "ss",
    name: s(name || hp.hostname, 120),
    server: hp.hostname,
    port,
    cipher: method,
    password: rest.join(":"),
    network: "tcp",
    tls: false,
    uri: raw
  };
}
__name(parseSsFull, "parseSsFull");
function applyNodeFilters(nodes, filters) {
  if (!filters || typeof filters !== "object")
    return nodes;
  const include = (Array.isArray(filters.include) ? filters.include : []).map((x) => String(x).toLowerCase()).filter(Boolean);
  const exclude = (Array.isArray(filters.exclude) ? filters.exclude : []).map((x) => String(x).toLowerCase()).filter(Boolean);
  const rename = (Array.isArray(filters.rename) ? filters.rename : []).map((r) => ({ from: String(r?.from ?? ""), to: String(r?.to ?? "") })).filter((r) => r.from);
  let out = nodes.slice();
  if (include.length)
    out = out.filter((n) => include.some((k) => String(n.name).toLowerCase().includes(k)));
  if (exclude.length)
    out = out.filter((n) => !exclude.some((k) => String(n.name).toLowerCase().includes(k)));
  if (rename.length) {
    out = out.map((n) => {
      let name = String(n.name);
      for (const r of rename)
        name = name.split(r.from).join(r.to);
      return { ...n, name: s(name, 120) };
    });
  }
  const seen = /* @__PURE__ */ new Set();
  const uniq = [];
  for (const n of out) {
    if (!seen.has(n.name)) {
      seen.add(n.name);
      uniq.push(n);
    }
  }
  return uniq;
}
__name(applyNodeFilters, "applyNodeFilters");
function buildClash(nodes) {
  const lines = [
    "# StarJump \u8BA2\u9605\u8F6C\u6362",
    "mixed-port: 7890",
    "allow-lan: false",
    "mode: rule",
    "log-level: info",
    "proxies:"
  ];
  for (const n of nodes) {
    const parts = [`name: ${yamlStr(n.name)}`, `server: ${yamlStr(n.server)}`, `port: ${n.port}`];
    if (n.protocol === "vless") {
      parts.unshift("type: vless");
      parts.push(`uuid: ${yamlStr(n.uuid)}`, "udp: true");
      if (n.flow)
        parts.push(`flow: ${yamlStr(n.flow)}`);
      if (n.tls)
        parts.push("tls: true");
      if (n.sni)
        parts.push(`servername: ${yamlStr(n.sni)}`);
      if (n.reality) {
        parts.push("reality-opts:", `  public-key: ${yamlStr(n.pbk)}`, `  short-id: ${yamlStr(n.sid)}`);
        if (n.fp)
          parts.push(`client-fingerprint: ${yamlStr(n.fp)}`);
      }
      if (n.network === "ws") {
        parts.push("network: ws", "ws-opts:", `  path: ${yamlStr(n.path || "/")}`);
        if (n.host)
          parts.push("  headers:", `    Host: ${yamlStr(n.host)}`);
      } else if (n.network === "grpc") {
        parts.push("network: grpc", "grpc-opts:", `  grpc-service-name: ${yamlStr(n.serviceName || "")}`);
      }
    } else if (n.protocol === "vmess") {
      parts.unshift("type: vmess");
      parts.push(`uuid: ${yamlStr(n.uuid)}`, `alterId: ${n.alterId || 0}`, "cipher: auto", "udp: true");
      if (n.tls)
        parts.push("tls: true");
      if (n.sni)
        parts.push(`servername: ${yamlStr(n.sni)}`);
      if (n.network === "ws") {
        parts.push("network: ws", "ws-opts:", `  path: ${yamlStr(n.path || "/")}`);
        if (n.host)
          parts.push("  headers:", `    Host: ${yamlStr(n.host)}`);
      }
    } else if (n.protocol === "trojan") {
      parts.unshift("type: trojan");
      parts.push(`password: ${yamlStr(n.password)}`, "udp: true");
      if (n.sni)
        parts.push(`sni: ${yamlStr(n.sni)}`);
      if (n.network === "ws") {
        parts.push("network: ws", "ws-opts:", `  path: ${yamlStr(n.path || "/")}`);
        if (n.host)
          parts.push("  headers:", `    Host: ${yamlStr(n.host)}`);
      }
    } else if (n.protocol === "ss") {
      parts.unshift("type: ss");
      parts.push(`cipher: ${yamlStr(n.cipher)}`, `password: ${yamlStr(n.password)}`, "udp: true");
    } else if (n.protocol === "hysteria2") {
      parts.unshift("type: hysteria2");
      parts.push(`password: ${yamlStr(n.password)}`);
      if (n.sni)
        parts.push(`sni: ${yamlStr(n.sni)}`);
      if (n.insecure)
        parts.push("skip-cert-verify: true");
      if (n.obfs)
        parts.push(`obfs: ${yamlStr(n.obfs)}`, `obfs-password: ${yamlStr(n.obfsPassword)}`);
      parts.push('up: "50 Mbps"', 'down: "200 Mbps"');
    } else if (n.protocol === "tuic") {
      parts.unshift("type: tuic");
      parts.push(`uuid: ${yamlStr(n.uuid)}`, `password: ${yamlStr(n.password)}`);
      if (n.sni)
        parts.push(`sni: ${yamlStr(n.sni)}`);
      if (n.alpn)
        parts.push(`alpn: [${n.alpn.split(",").map((x) => yamlStr(x.trim())).join(", ")}]`);
      parts.push(`congestion-controller: ${yamlStr(n.congestion)}`, `udp-relay-mode: ${yamlStr(n.udpRelayMode)}`, "skip-cert-verify: true");
    } else if (n.protocol === "anytls") {
      parts.unshift("type: anytls");
      parts.push(`password: ${yamlStr(n.password)}`);
      if (n.sni)
        parts.push(`sni: ${yamlStr(n.sni)}`);
      parts.push("skip-cert-verify: true");
    }
    lines.push("  - { " + parts.join(", ") + " }");
  }
  const names = nodes.map((n) => yamlStr(n.name)).join(", ");
  lines.push("proxy-groups:");
  lines.push(`  - { name: "\u8282\u70B9\u9009\u62E9", type: select, proxies: ["\u81EA\u52A8\u9009\u62E9", ${names}] }`);
  lines.push(`  - { name: "\u81EA\u52A8\u9009\u62E9", type: url-test, proxies: [${names}], url: "http://www.gstatic.com/generate_204", interval: 300 }`);
  lines.push("rules:");
  lines.push("  - MATCH,\u8282\u70B9\u9009\u62E9");
  return lines.join("\n") + "\n";
}
__name(buildClash, "buildClash");
function buildSingbox(nodes) {
  const outbounds = nodes.map((n) => {
    if (n.protocol === "vless") {
      const o = { type: "vless", tag: n.name, server: n.server, server_port: n.port, uuid: n.uuid };
      if (n.flow)
        o.flow = n.flow;
      if (n.tls)
        o.tls = { enabled: true, server_name: n.sni || n.server };
      if (n.reality) {
        o.tls = o.tls || { enabled: true };
        o.tls.reality = { enabled: true, public_key: n.pbk, short_id: n.sid };
      }
      if (n.network === "ws")
        o.transport = { type: "ws", path: n.path || "/", headers: n.host ? { Host: n.host } : {} };
      if (n.network === "grpc")
        o.transport = { type: "grpc", service_name: n.serviceName || "" };
      return o;
    }
    if (n.protocol === "vmess") {
      const o = { type: "vmess", tag: n.name, server: n.server, server_port: n.port, uuid: n.uuid, security: n.cipher || "auto", alter_id: n.alterId || 0 };
      if (n.tls)
        o.tls = { enabled: true, server_name: n.sni || n.server };
      if (n.network === "ws")
        o.transport = { type: "ws", path: n.path || "/", headers: n.host ? { Host: n.host } : {} };
      return o;
    }
    if (n.protocol === "trojan") {
      const o = { type: "trojan", tag: n.name, server: n.server, server_port: n.port, password: n.password };
      if (n.sni)
        o.tls = { enabled: true, server_name: n.sni };
      return o;
    }
    if (n.protocol === "hysteria2") {
      const o = { type: "hysteria2", tag: n.name, server: n.server, server_port: n.port, password: n.password };
      o.tls = { enabled: true, server_name: n.sni || n.server, insecure: !!n.insecure };
      if (n.obfs)
        o.obfs = { type: n.obfs, password: n.obfsPassword };
      return o;
    }
    if (n.protocol === "tuic") {
      const o = { type: "tuic", tag: n.name, server: n.server, server_port: n.port, uuid: n.uuid, password: n.password };
      o.tls = { enabled: true, server_name: n.sni || n.server, insecure: true };
      o.congestion_control = n.congestion || "bbr";
      o.udp_relay_mode = n.udpRelayMode || "native";
      return o;
    }
    if (n.protocol === "anytls") {
      return {
        type: "anytls",
        tag: n.name,
        server: n.server,
        server_port: n.port,
        password: n.password,
        tls: { enabled: true, server_name: n.sni || n.server, insecure: true }
      };
    }
    return { type: "shadowsocks", tag: n.name, server: n.server, server_port: n.port, method: n.cipher, password: n.password };
  });
  const cfg = {
    log: { level: "info" },
    outbounds: [
      { type: "selector", tag: "\u8282\u70B9\u9009\u62E9", outbounds: ["\u81EA\u52A8\u9009\u62E9", ...nodes.map((n) => n.name)] },
      { type: "urltest", tag: "\u81EA\u52A8\u9009\u62E9", outbounds: nodes.map((n) => n.name), url: "http://www.gstatic.com/generate_204", interval: "5m" },
      ...outbounds,
      { type: "direct", tag: "DIRECT" }
    ],
    route: { rules: [{ action: "route", outbound: "\u8282\u70B9\u9009\u62E9" }], final: "\u8282\u70B9\u9009\u62E9" }
  };
  return JSON.stringify(cfg, null, 2) + "\n";
}
__name(buildSingbox, "buildSingbox");
function buildV2rayBase64(nodes) {
  const text = nodes.map((n) => n.uri).join("\n");
  return b64(new TextEncoder().encode(text));
}
__name(buildV2rayBase64, "buildV2rayBase64");
function buildNodeList(nodes) {
  return nodes.map((n) => n.uri).join("\n") + "\n";
}
__name(buildNodeList, "buildNodeList");
function surgeLine(n, style) {
  const head = `${n.name} = ${n.protocol}`;
  const parts = [n.server, String(n.port)];
  if (n.protocol === "vless")
    parts.push(`username=${n.uuid}`);
  if (n.protocol === "vmess")
    parts.push(`username=${n.uuid}`, "vmess-aead=true");
  if (n.protocol === "trojan")
    parts.push(`password=${n.password}`);
  if (n.protocol === "ss")
    parts.push(`encrypt-method=${n.cipher}`, `password=${n.password}`);
  if (n.tls)
    parts.push("tls=true");
  if (n.sni)
    parts.push(`sni=${n.sni}`);
  if (n.network === "ws") {
    parts.push("ws=true", `ws-path=${n.path || "/"}`);
    if (n.host)
      parts.push(`ws-headers=Host:${n.host}`);
  }
  if (style === "surfboard" && n.protocol === "ss")
    parts[0] = n.server;
  return `${head}, ${parts.join(", ")}`;
}
__name(surgeLine, "surgeLine");
function buildSurgeLike(nodes, style) {
  const usable = nodes.filter((n) => ["vless", "vmess", "trojan", "ss"].includes(n.protocol));
  const lines = ["[General]", "loglevel = notify", "", "[Proxy]"];
  for (const n of usable)
    lines.push(surgeLine(n, style));
  lines.push("", "[Proxy Group]", "PROXY = select, " + usable.map((n) => n.name).join(", ") + ", DIRECT");
  lines.push("", "[Rule]", "FINAL,PROXY");
  return lines.join("\n") + "\n";
}
__name(buildSurgeLike, "buildSurgeLike");
function buildLoon(nodes) {
  const usable = nodes.filter((n) => ["vless", "vmess", "trojan", "ss"].includes(n.protocol));
  const lines = ["[Proxy]"];
  for (const n of usable) {
    const p = [n.server, String(n.port)];
    if (n.protocol === "vless")
      p.push(n.uuid);
    if (n.protocol === "vmess")
      p.push(`"${n.uuid}"`);
    if (n.protocol === "trojan")
      p.push(n.password);
    if (n.protocol === "ss")
      p.push(n.cipher, `"${n.password}"`);
    const opts = [];
    if (n.tls)
      opts.push("over-tls=true", `tls-name=${n.sni || n.server}`, "skip-cert-verify=true");
    if (n.network === "ws")
      opts.push("transport=ws", `path=${n.path || "/"}`, `host=${n.host || n.sni || n.server}`);
    const proto = { vless: "VLESS", vmess: "VMess", trojan: "Trojan", ss: "Shadowsocks" }[n.protocol];
    lines.push(`${n.name} = ${proto}, ${p.concat(opts).join(", ")}`);
  }
  lines.push("", "[Proxy Group]", "PROXY = select, " + usable.map((n) => n.name).join(", ") + ", DIRECT");
  lines.push("", "[Rule]", "FINAL,PROXY");
  return lines.join("\n") + "\n";
}
__name(buildLoon, "buildLoon");
function buildQuantumultX(nodes) {
  const usable = nodes.filter((n) => ["vless", "vmess", "trojan", "ss"].includes(n.protocol));
  const lines = ["[server_local]"];
  for (const n of usable) {
    const parts = [`${n.protocol === "ss" ? "" : n.protocol}=${n.server}:${n.port}`];
    if (n.protocol === "ss")
      parts[0] = `shadowsocks=${n.server}:${n.port}`;
    if (n.protocol === "ss") {
      parts.push(`method=${n.cipher}`, `password=${n.password}`);
    } else if (n.protocol === "trojan") {
      parts.push(`password=${n.password}`, "over-tls=true");
    } else {
      parts.push(`method=none`, `password=${n.uuid}`);
    }
    if (n.tls)
      parts.push("tls-verification=false");
    if (n.network === "ws") {
      parts.push("obfs=wss");
      if (n.host)
        parts.push(`obfs-host=${n.host}`);
      parts.push(`obfs-uri=${n.path || "/"}`);
    }
    parts.push("fast-open=false", "udp-relay=false", `tag=${n.name}`);
    lines.push(parts.join(", "));
  }
  return lines.join("\n") + "\n";
}
__name(buildQuantumultX, "buildQuantumultX");
async function convertKey(env) {
  const secret = String(env.CONVERT_KEY || env.SESSION_PEPPER || "starjump-convert");
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt: new TextEncoder().encode("starjump-convert-v1"), iterations: 1e5 },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}
__name(convertKey, "convertKey");
async function sealJson(env, obj) {
  const key = await convertKey(env);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(JSON.stringify(obj)));
  const all = new Uint8Array(iv.length + ct.byteLength);
  all.set(iv, 0);
  all.set(new Uint8Array(ct), iv.length);
  return b64(all);
}
__name(sealJson, "sealJson");
async function openJson(env, sealed) {
  const raw = unb64(sealed);
  const iv = raw.slice(0, 12), ct = raw.slice(12);
  const key = await convertKey(env);
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ct);
  return JSON.parse(new TextDecoder().decode(pt));
}
__name(openJson, "openJson");
async function checkGlobalLimit(db, env) {
  const hourly = Math.max(1, num(env.CONVERT_HOURLY_LIMIT, CONVERT_GLOBAL_HOURLY));
  const perMin = Math.max(1, num(env.CONVERT_MINUTE_LIMIT, CONVERT_GLOBAL_MINUTE));
  const now = /* @__PURE__ */ new Date();
  const ymdh = now.toISOString().slice(0, 13).replace(/[-T:]/g, "");
  const ymdhm = now.toISOString().slice(0, 16).replace(/[-T:]/g, "");
  try {
    for (const [bucket, limit] of [[`g:h:${ymdh}`, hourly], [`g:m:${ymdhm}`, perMin]]) {
      await db.prepare(
        `INSERT INTO rate_limits(bucket, count) VALUES(?, 1)
         ON CONFLICT(bucket) DO UPDATE SET count = count + 1, updated_at = CURRENT_TIMESTAMP`
      ).bind(bucket).run();
      const row = await db.prepare("SELECT count FROM rate_limits WHERE bucket = ?").bind(bucket).first();
      if (Number(row?.count || 0) > limit)
        return { ok: false, limit, scope: bucket.startsWith("g:m:") ? "minute" : "hour" };
    }
    return { ok: true };
  } catch {
    return { ok: true };
  }
}
__name(checkGlobalLimit, "checkGlobalLimit");
async function resolveOwnerKey(env, ownerId, guestKey) {
  if (ownerId)
    return `u:${ownerId}`;
  const key = String(guestKey || "");
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(key)) {
    throw sessionError("GUEST_KEY_REQUIRED", "\u533F\u540D\u7528\u6237\u7F3A\u5C11\u6709\u6548 guest_key\uFF0C\u8BF7\u5237\u65B0\u9875\u9762\u540E\u91CD\u8BD5");
  }
  const pepper = requiredSecret(env, "SESSION_PEPPER", 32);
  const hash = await sha256Hex3(`${key}|${pepper}`);
  return `g:${hash.slice(0, 24)}`;
}
__name(resolveOwnerKey, "resolveOwnerKey");
function clientIp(req) {
  return s(req.headers.get("CF-Connecting-IP") || req.headers.get("x-forwarded-for") || "unknown", 60);
}
__name(clientIp, "clientIp");
async function convertDomains(db) {
  try {
    const row = await db.prepare("SELECT value FROM app_settings WHERE key = 'convert_domains'").first();
    if (!row || !row.value)
      return [];
    const list = JSON.parse(row.value);
    if (!Array.isArray(list))
      return [];
    return list.filter((x) => typeof x === "string" && /^https:\/\/[a-z0-9.-]+\.[a-z]{2,}$/i.test(x)).slice(0, 10);
  } catch {
    return [];
  }
}
__name(convertDomains, "convertDomains");
function convertDomainFor(id, domains, fallback) {
  if (!domains.length)
    return fallback;
  let n = 0;
  for (const ch of String(id))
    n = (n + ch.charCodeAt(0)) % 1e9;
  return domains[n % domains.length];
}
__name(convertDomainFor, "convertDomainFor");
async function superConvertDomainsRoute(req, env, ctx) {
  const db = env.DB;
  if (req.method === "GET") {
    return json({ ok: true, data: { domains: await convertDomains(db) } });
  }
  if (req.method !== "PUT")
    return fail2("接口不存在", 404);
  const body = await readJson(req);
  const raw = Array.isArray(body.domains) ? body.domains : [];
  if (raw.length > 10)
    return fail2("最多配置 10 个域名", 400);
  const list = [];
  for (const item of raw) {
    const v = String(item || "").trim().replace(/\/+$/, "").toLowerCase();
    if (!v)
      continue;
    if (!/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}$/.test(v))
      return fail2(`域名格式不正确：${v.slice(0, 80)}（需要 https://主机名，不能带路径）`, 400);
    if (!list.includes(v))
      list.push(v);
  }
  const before = await convertDomains(db);
  await db.batch([
    db.prepare(
      "INSERT INTO app_settings(key,value,updated_at) VALUES('convert_domains',?,CURRENT_TIMESTAMP) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=CURRENT_TIMESTAMP"
    ).bind(JSON.stringify(list)),
    auditStmt(db, ctx, {
      action: "super.convert_domains.update",
      targetType: "settings",
      targetId: "convert_domains",
      before: { domains: before },
      after: { domains: list },
      detail: "转换订阅域名"
    })
  ]);
  return json({ ok: true, data: { domains: list } });
}
__name(superConvertDomainsRoute, "superConvertDomainsRoute");
function normalizeWebAd(input) {
  const src = input && typeof input === "object" ? input : {};
  const rawItems = Array.isArray(src.items) ? src.items : (src.image || src.link || src.text ? [src] : []);
  const items = [];
  for (const item of rawItems.slice(0, 5)) {
    const it = item && typeof item === "object" ? item : {};
    const img = typeof it.image === "string" ? it.image.trim().slice(0, 500) : "";
    const link = typeof it.link === "string" ? it.link.trim().slice(0, 500) : "";
    const text = typeof it.text === "string" ? it.text.trim().slice(0, 200) : "";
    if (img && !/^https?:\/\//i.test(img))
      return { error: "广告图片必须是 http(s) 地址" };
    if (link && !/^https?:\/\//i.test(link))
      return { error: "广告链接必须是 http(s) 地址" };
    if (!img && !link && !text)
      continue;
    items.push({ image: img, link, text });
  }
  return { value: { enabled: src.enabled === true || src.enabled === 1 || src.enabled === "1", items } };
}
__name(normalizeWebAd, "normalizeWebAd");
async function webAdsConfig(db) {
  const empty = { enabled: false, items: [] };
  try {
    const row = await db.prepare("SELECT value FROM app_settings WHERE key = 'web_ads'").first();
    if (!row || !row.value)
      return { guest: { ...empty }, user: { ...empty } };
    const parsed = JSON.parse(row.value);
    const norm = (v) => {
      const n = normalizeWebAd(v || {});
      return n.value || { ...empty };
    };
    return { guest: norm(parsed.guest), user: norm(parsed.user) };
  } catch {
    return { guest: { ...empty }, user: { ...empty } };
  }
}
__name(webAdsConfig, "webAdsConfig");
async function superWebAdsRoute(req, env, ctx) {
  const db = env.DB;
  if (req.method === "GET")
    return json({ ok: true, data: await webAdsConfig(db) });
  if (req.method !== "PUT")
    return fail2("接口不存在", 404);
  const body = await readJson(req);
  const guest = normalizeWebAd(body.guest);
  if (guest.error)
    return fail2(`未注册广告：${guest.error}`, 400);
  const user = normalizeWebAd(body.user);
  if (user.error)
    return fail2(`注册用户广告：${user.error}`, 400);
  const before = await webAdsConfig(db);
  const next = { guest: guest.value, user: user.value };
  await db.batch([
    db.prepare(
      "INSERT INTO app_settings(key,value,updated_at) VALUES('web_ads',?,CURRENT_TIMESTAMP) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=CURRENT_TIMESTAMP"
    ).bind(JSON.stringify(next)),
    auditStmt(db, ctx, {
      action: "super.web_ads.update",
      targetType: "settings",
      targetId: "web_ads",
      before,
      after: next,
      detail: "转换页广告（未注册 / 注册用户）"
    })
  ]);
  return json({ ok: true, data: next });
}
__name(superWebAdsRoute, "superWebAdsRoute");
function appAdSlot(raw, allowClose) {
  const src = raw && typeof raw === "object" ? raw : {};
  const image = typeof src.image === "string" ? src.image.trim().slice(0, 500) : "";
  const link = typeof src.link === "string" ? src.link.trim().slice(0, 500) : "";
  const text = typeof src.text === "string" ? src.text.trim().slice(0, 200) : "";
  if (image && !/^https?:\/\//i.test(image))
    return { error: "广告图片必须是 http(s) 地址" };
  if (link && !/^https?:\/\//i.test(link))
    return { error: "广告链接必须是 http(s) 地址" };
  const enabled = src.enabled === true || src.enabled === 1 || src.enabled === "1";
  const slot = { enabled, image, link, text };
  if (allowClose) {
    const c = src.close && typeof src.close === "object" ? src.close : {};
    const mode = c.mode === "download" ? "download" : "seconds";
    const seconds = Math.max(1, Math.min(30, Number(c.seconds) || 5));
    slot.close = { mode, seconds };
  }
  return { value: slot };
}
__name(appAdSlot, "appAdSlot");
function emptyAdminAd() {
  return {
    enabled: true,
    popup_allowed: false,
    node_allowed: true,
    popup: { enabled: false, image: "", link: "", text: "", close: { mode: "seconds", seconds: 5 } },
    node: { enabled: false, image: "", link: "", text: "" }
  };
}
__name(emptyAdminAd, "emptyAdminAd");
async function superAppAds(db) {
  try {
    const row = await db.prepare("SELECT value FROM app_settings WHERE key = 'app_ads'").first();
    const parsed = row && row.value ? JSON.parse(row.value) : {};
    const popup = appAdSlot(parsed.popup, true).value;
    const node = appAdSlot(parsed.node, false).value;
    return { popup: popup || appAdSlot({}, true).value, node: node || appAdSlot({}, false).value };
  } catch {
    return { popup: appAdSlot({}, true).value, node: appAdSlot({}, false).value };
  }
}
__name(superAppAds, "superAppAds");
async function adminAppAd(db, adminId) {
  const base = emptyAdminAd();
  try {
    const row = await db.prepare("SELECT value FROM app_settings WHERE key = ?").bind(`app_ad_admin:${adminId}`).first();
    if (!row || !row.value)
      return base;
    const parsed = JSON.parse(row.value);
    return {
      ...base,
      enabled: parsed.enabled !== false,
      popup_allowed: parsed.popup_allowed === true,
      node_allowed: parsed.node_allowed !== false,
      popup: appAdSlot(parsed.popup, true).value || base.popup,
      node: appAdSlot(parsed.node, false).value || base.node
    };
  } catch {
    return base;
  }
}
__name(adminAppAd, "adminAppAd");
async function superAppAdsRoute(req, env, ctx) {
  const db = env.DB;
  if (req.method === "GET")
    return json({ ok: true, data: await superAppAds(db) });
  if (req.method !== "PUT")
    return fail2("接口不存在", 404);
  const body = await readJson(req);
  const popup = appAdSlot(body.popup, true);
  if (popup.error)
    return fail2(`弹窗广告：${popup.error}`, 400);
  const node = appAdSlot(body.node, false);
  if (node.error)
    return fail2(`节点位广告：${node.error}`, 400);
  const before = await superAppAds(db);
  const next = { popup: popup.value, node: node.value };
  await db.batch([
    db.prepare("INSERT INTO app_settings(key,value,updated_at) VALUES('app_ads',?,CURRENT_TIMESTAMP) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=CURRENT_TIMESTAMP").bind(JSON.stringify(next)),
    auditStmt(db, ctx, { action: "super.app_ads.update", targetType: "settings", targetId: "app_ads", before, after: next, detail: "APP 免费页超管广告" })
  ]);
  return json({ ok: true, data: next });
}
__name(superAppAdsRoute, "superAppAdsRoute");
async function superAppAdAdminsRoute(req, env, ctx, url) {
  const db = env.DB;
  const seg = url.pathname.split("/").filter(Boolean);
  if (seg.length === 4 && req.method === "GET") {
    const users = await db.prepare("SELECT id, username, display_name, status FROM app_users WHERE role = 'user' ORDER BY created_at ASC LIMIT 500").all();
    const rows = [];
    for (const u of users.results || []) {
      const ad = await adminAppAd(db, u.id);
      rows.push({
        id: u.id, username: u.username, display_name: u.display_name, status: u.status,
        enabled: ad.enabled, popup_allowed: ad.popup_allowed, node_allowed: ad.node_allowed,
        popup_ready: !!(ad.popup.image || ad.popup.text || ad.popup.link),
        node_ready: !!(ad.node.image || ad.node.text || ad.node.link)
      });
    }
    return json({ ok: true, data: rows });
  }
  if (seg.length === 5 && req.method === "PUT") {
    const adminId = s(seg[4], 80);
    if (!validId(adminId))
      return fail2("管理员 ID 无效", 400);
    const user = await db.prepare("SELECT id, username FROM app_users WHERE id = ? AND role = 'user'").bind(adminId).first();
    if (!user)
      return fail2("管理员不存在", 404);
    const body = await readJson(req);
    const cur = await adminAppAd(db, adminId);
    const next = {
      ...cur,
      enabled: typeof body.enabled === "boolean" ? body.enabled : cur.enabled,
      popup_allowed: typeof body.popup_allowed === "boolean" ? body.popup_allowed : cur.popup_allowed,
      node_allowed: typeof body.node_allowed === "boolean" ? body.node_allowed : cur.node_allowed
    };
    await db.batch([
      db.prepare("INSERT INTO app_settings(key,value,updated_at) VALUES(?,?,CURRENT_TIMESTAMP) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=CURRENT_TIMESTAMP").bind(`app_ad_admin:${adminId}`, JSON.stringify(next)),
      auditStmt(db, ctx, { action: "super.app_ad_admin.update", targetType: "user", targetId: adminId, before: { enabled: cur.enabled, popup_allowed: cur.popup_allowed, node_allowed: cur.node_allowed }, after: { enabled: next.enabled, popup_allowed: next.popup_allowed, node_allowed: next.node_allowed }, detail: "管理员的 APP 广告权限" })
    ]);
    return json({ ok: true, data: { id: adminId, enabled: next.enabled, popup_allowed: next.popup_allowed, node_allowed: next.node_allowed } });
  }
  return fail2("接口不存在", 404);
}
__name(superAppAdAdminsRoute, "superAppAdAdminsRoute");
async function userAppAdRoute(req, env, ctx) {
  const db = env.DB;
  if (req.method === "GET")
    return json({ ok: true, data: await adminAppAd(db, ctx.effectiveId) });
  if (req.method !== "PUT")
    return fail2("接口不存在", 404);
  const body = await readJson(req);
  const cur = await adminAppAd(db, ctx.effectiveId);
  const popup = appAdSlot(body.popup === void 0 ? cur.popup : body.popup, true);
  if (popup.error)
    return fail2(`弹窗广告：${popup.error}`, 400);
  const node = appAdSlot(body.node === void 0 ? cur.node : body.node, false);
  if (node.error)
    return fail2(`节点位广告：${node.error}`, 400);
  const next = { ...cur, popup: popup.value, node: node.value };
  await db.batch([
    db.prepare("INSERT INTO app_settings(key,value,updated_at) VALUES(?,?,CURRENT_TIMESTAMP) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=CURRENT_TIMESTAMP").bind(`app_ad_admin:${ctx.effectiveId}`, JSON.stringify(next)),
    auditStmt(db, ctx, { action: "app_ad.update", targetType: "user", targetId: ctx.effectiveId, after: { popup: popup.value.enabled, node: node.value.enabled }, detail: "管理员自己的 APP 广告内容" })
  ]);
  return json({ ok: true, data: next });
}
__name(userAppAdRoute, "userAppAdRoute");
var FREE_TIME_INITIAL_SECONDS = 5 * 3600;
var FREE_TIME_REWARD_SECONDS = 5 * 3600;
var FREE_TIME_DAILY_LIMIT = 2;
function freeTimeDateKey() {
  const d = new Date(Date.now() + 8 * 3600e3);
  return `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, "0")}${String(d.getUTCDate()).padStart(2, "0")}`;
}
__name(freeTimeDateKey, "freeTimeDateKey");
function freeTimeKey(deviceId, adminId) {
  return `free_time:${deviceId}:${adminId}`;
}
__name(freeTimeKey, "freeTimeKey");
async function readFreeTime(db, deviceId, adminId) {
  try {
    const row = await db.prepare("SELECT value FROM app_settings WHERE key = ?").bind(freeTimeKey(deviceId, adminId)).first();
    const t = row && row.value ? Date.parse(row.value) : NaN;
    return Number.isFinite(t) ? t : 0;
  } catch {
    return 0;
  }
}
__name(readFreeTime, "readFreeTime");
async function grantFreeTime(db, deviceId, adminId, seconds) {
  const cur = await readFreeTime(db, deviceId, adminId);
  const base = Math.max(cur, Date.now());
  const next = base + seconds * 1e3;
  await db.prepare(
    "INSERT INTO app_settings(key,value,updated_at) VALUES(?,?,CURRENT_TIMESTAMP) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=CURRENT_TIMESTAMP"
  ).bind(freeTimeKey(deviceId, adminId), new Date(next).toISOString()).run();
  return next;
}
__name(grantFreeTime, "grantFreeTime");
async function freeTimeState(db, deviceId, adminId) {
  const until = await readFreeTime(db, deviceId, adminId);
  const now = Date.now();
  const day = freeTimeDateKey();
  const countOf = async (kind) => {
    try {
      const row = await db.prepare("SELECT count FROM rate_limits WHERE bucket = ?").bind(`free:${kind}:${deviceId}:${adminId}:${day}`).first();
      return Number(row?.count || 0);
    } catch {
      return 0;
    }
  };
  return {
    expires_at: until ? new Date(until).toISOString() : null,
    remaining_seconds: Math.max(0, Math.floor((until - now) / 1000)),
    initial_seconds: FREE_TIME_INITIAL_SECONDS,
    reward_seconds: FREE_TIME_REWARD_SECONDS,
    daily_limit: FREE_TIME_DAILY_LIMIT,
    share_used_today: await countOf("share"),
    ad_used_today: await countOf("ad")
  };
}
__name(freeTimeState, "freeTimeState");
async function freeTimeRoute(req, env, url) {
  const db = env.DB;
  if (req.method === "GET") {
    const deviceId = s(url.searchParams.get("device_id"), 80);
    const adminId = s(url.searchParams.get("admin_id"), 80);
    if (!/^[A-Za-z0-9_-]{8,80}$/.test(deviceId) || !validId(adminId))
      return fail2("设备或管理员标识无效", 400);
    const cur = await readFreeTime(db, deviceId, adminId);
    if (!cur)
      await grantFreeTime(db, deviceId, adminId, FREE_TIME_INITIAL_SECONDS);
    return json({ ok: true, data: await freeTimeState(db, deviceId, adminId) });
  }
  if (req.method !== "POST")
    return fail2("接口不存在", 404);
  const body = await readJson(req);
  const kind = s(body.kind, 20);
  if (!["share", "ad"].includes(kind))
    return fail2("奖励类型无效", 400);
  const device = s(body.device_id, 80);
  const admin = s(body.admin_id, 80);
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(device) || !validId(admin))
    return fail2("设备或管理员标识无效", 400);
  const day = freeTimeDateKey();
  const bucket = `free:${kind}:${device}:${admin}:${day}`;
  try {
    const used = await db.prepare("SELECT count FROM rate_limits WHERE bucket = ?").bind(bucket).first();
    if (Number(used?.count || 0) >= FREE_TIME_DAILY_LIMIT)
      return fail2("今天的奖励次数已用完", 429, { code: "FREE_REWARD_LIMIT" });
    await db.prepare(
      `INSERT INTO rate_limits(bucket, count, updated_at) VALUES(?, 1, CURRENT_TIMESTAMP)
       ON CONFLICT(bucket) DO UPDATE SET count = count + 1, updated_at = CURRENT_TIMESTAMP`
    ).bind(bucket).run();
  } catch (e) {
    return fail2("奖励暂时不可用，请稍后再试", 503);
  }
  await grantFreeTime(db, device, admin, FREE_TIME_REWARD_SECONDS);
  return json({ ok: true, data: await freeTimeState(db, device, admin) });
}
__name(freeTimeRoute, "freeTimeRoute");
async function appAdsRoute(req, env, url) {
  const db = env.DB;
  const deviceId = s(url.searchParams.get("device_id"), 80);
  const adminId = s(url.searchParams.get("admin_id"), 80);
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(deviceId))
    return fail2("设备标识无效", 400);
  const superAds = await superAppAds(db);
  const out = { super: { popup: null, node: null }, admin: { popup: null, node: null } };
  if (superAds.popup.enabled && (superAds.popup.image || superAds.popup.text || superAds.popup.link))
    out.super.popup = superAds.popup;
  if (superAds.node.enabled && (superAds.node.image || superAds.node.text || superAds.node.link))
    out.super.node = superAds.node;
  if (validId(adminId)) {
    const ad = await adminAppAd(db, adminId);
    if (ad.enabled) {
      if (ad.popup_allowed && ad.popup.enabled && (ad.popup.image || ad.popup.text || ad.popup.link))
        out.admin.popup = ad.popup;
      if (ad.node_allowed && ad.node.enabled && (ad.node.image || ad.node.text || ad.node.link))
        out.admin.node = ad.node;
    }
  }
  return json({ ok: true, data: out });
}
__name(appAdsRoute, "appAdsRoute");
async function convertAdsRoute(req, env) {
  return json({ ok: true, data: await webAdsConfig(env.DB) });
}
__name(convertAdsRoute, "convertAdsRoute");
/** Per-admin storage budget (owner rule 2026-12-05). */
const STORAGE_WARN_BYTES = 30 * 1024 * 1024;
const STORAGE_CLEAN_BYTES = 35 * 1024 * 1024;
const STORAGE_CLEAN_TARGET_BYTES = 5 * 1024 * 1024;

const GUEST_QUOTA_BYTES = 500 * 1024;
const REGISTERED_QUOTA_BYTES = 1024 * 1024;
const REGISTERED_MAX_NODES = 500;

/** Quota tier for one administrator: VIP uses the 30/35 MB budget, others are much smaller. */
async function adminQuotaTier(db, adminId) {
  if (!adminId)
    return { tier: "guest", warn: GUEST_QUOTA_BYTES, clean: GUEST_QUOTA_BYTES, maxNodes: 0 };
  const vip = await vipStatus(db, adminId);
  if (vip.active)
    return { tier: "vip", warn: STORAGE_WARN_BYTES, clean: STORAGE_CLEAN_BYTES, maxNodes: 0 };
  return { tier: "registered", warn: Math.floor(REGISTERED_QUOTA_BYTES * 0.8), clean: REGISTERED_QUOTA_BYTES, maxNodes: REGISTERED_MAX_NODES };
}
async function adminNodeBytes(db, adminId) {
  const row = await db.prepare(
    "SELECT COALESCE(SUM(LENGTH(n.uri)),0) AS bytes FROM node_records n " +
    "JOIN source_ownership so ON so.source_id = n.source_id AND so.user_id = ?"
  ).bind(adminId).first().catch(() => ({ bytes: 0 }));
  return Number(row?.bytes || 0);
}
/** Sum this administrator's live conversion payloads (shared payloads counted once). */
async function refreshAdminStorage(db, adminId) {
  if (!adminId) return 0;
  const row = await db.prepare(
    `SELECT
       COALESCE((SELECT SUM(size_bytes) FROM convert_payloads WHERE hash IN (
          SELECT DISTINCT payload_hash FROM convert_links
           WHERE owner_user_id = ? AND payload_hash IS NOT NULL AND deleted_at IS NULL
       )),0)
       + COALESCE((SELECT SUM(LENGTH(payload)) FROM convert_links
           WHERE owner_user_id = ? AND payload_hash IS NULL AND deleted_at IS NULL),0) AS bytes`
  ).bind(adminId, adminId).first();
  const nodeBytes = await adminNodeBytes(db, adminId);
  const bytes = Number(row?.bytes || 0) + nodeBytes;
  await db.prepare(
    `INSERT INTO admin_storage_usage(admin_id, bytes, updated_at) VALUES(?,?,CURRENT_TIMESTAMP)
     ON CONFLICT(admin_id) DO UPDATE SET bytes = excluded.bytes, updated_at = CURRENT_TIMESTAMP`
  ).bind(adminId, bytes).run().catch(() => {});
  return bytes;
}

/**
 * Owner rule (2026-12-05): a conversion keeps its inputs. Subscription URLs are saved to the
 * administrator's own source list (deduplicated) and every converted node is written to the
 * built-in "conversion import" source, which is what the default group (all nodes) shows.
 */
async function saveConversionSources(db, adminId, urls) {
  if (!adminId) return 0;
  let saved = 0;
  for (const rawUrl of urls || []) {
    try {
      const existing = await db.prepare(
        "SELECT s.id FROM subscription_sources s JOIN source_ownership so ON so.source_id = s.id AND so.user_id = ? WHERE s.url = ? LIMIT 1"
      ).bind(adminId, rawUrl).first();
      if (existing) continue;
      const id = newId2().slice(0, 12);
      await db.prepare(
        "INSERT INTO subscription_sources(id, name, url, tier, enabled, priority, remark) VALUES(?,?,?,?,1,50,?)"
      ).bind(id, "转换自动保存", rawUrl, "free", "订阅转换时自动保存").run();
      await db.prepare("INSERT OR IGNORE INTO source_ownership(source_id, user_id) VALUES(?,?)").bind(id, adminId).run().catch(() => {
      });
      saved++;
    } catch {
    }
  }
  return saved;
}
async function archiveConvertedToDefault(db, adminId, nodes, batchId) {
  if (!adminId || !nodes || !nodes.length) return 0;
  const sourceId = `conv-${String(adminId).slice(0, 20)}`;
  try {
    const existing = await db.prepare("SELECT id FROM subscription_sources WHERE id = ?").bind(sourceId).first();
    if (!existing) {
      await db.prepare(
        "INSERT INTO subscription_sources(id, name, url, tier, enabled, priority, remark) VALUES(?,?,?,?,1,50,?)"
      ).bind(sourceId, "转换导入", "", "free", "订阅转换自动归档，默认分组可见").run();
      await db.prepare("INSERT OR IGNORE INTO source_ownership(source_id, user_id) VALUES(?,?)").bind(sourceId, adminId).run().catch(() => {
      });
    }
    let written = 0;
    for (const n of nodes.slice(0, 500)) {
      const uri = n.uri || "";
      if (!uri) continue;
      const fingerprint = (await sha256Hex3(uri)).slice(0, 32);
      const id = `cv-${fingerprint.slice(0, 20)}`;
      await db.prepare(
        "INSERT INTO node_records(id, source_id, source_name, name, protocol, server, port, uri, fingerprint, tier, enabled, last_seen) " +
        "VALUES(?,?,?,?,?,?,?,?,?,?,1,CURRENT_TIMESTAMP) " +
        "ON CONFLICT(source_id, fingerprint) DO UPDATE SET name = excluded.name, uri = excluded.uri, enabled = 1, updated_at = CURRENT_TIMESTAMP"
      ).bind(id, sourceId, "转换导入", s(n.name, 120), s(n.protocol, 20), s(n.server, 200), Number(n.port) || 0, uri, fingerprint, "free").run().catch(() => {
      });
      if (batchId) {
        await db.prepare(
          "INSERT OR IGNORE INTO conversion_batch_nodes(batch_id, node_id) VALUES(?,?)"
        ).bind(batchId, id).run().catch(() => {
        });
      }
      written++;
    }
    return written;
  } catch {
    return 0;
  }
}
/**
 * Owner rule (2026-12-05): over-quota accounts lose their oldest node data first, then the
 * oldest conversion links. Called by the cron and before creating a conversion link.
 */
async function enforceAdminQuota(db, adminId) {
  if (!adminId) return { trimmed_nodes: 0, freed_bytes: 0 };
  const tier = await adminQuotaTier(db, adminId);
  let trimmedNodes = 0;
  if (tier.maxNodes > 0) {
    const rows = await db.prepare(
      "SELECT n.id FROM node_records n JOIN source_ownership so ON so.source_id = n.source_id AND so.user_id = ? " +
      "ORDER BY n.updated_at ASC LIMIT 2000"
    ).bind(adminId).all().catch(() => ({ results: [] }));
    const total = (rows.results || []).length;
    if (total > tier.maxNodes) {
      const drop = (rows.results || []).slice(0, total - tier.maxNodes);
      for (const row of drop) {
        await db.prepare("DELETE FROM node_records WHERE id = ?").bind(row.id).run().catch(() => {
        });
      }
      trimmedNodes = drop.length;
    }
  }
  const used = await refreshAdminStorage(db, adminId);
  let freed = 0;
  if (used >= tier.clean) {
    freed = await pruneAdminStorage(db, adminId, Math.max(used - Math.floor(tier.clean * 0.8), 1024));
    await db.prepare("UPDATE admin_storage_usage SET warned_at = CURRENT_TIMESTAMP WHERE admin_id = ?").bind(adminId).run().catch(() => {
    });
  } else if (used >= tier.warn) {
    await db.prepare("UPDATE admin_storage_usage SET warned_at = COALESCE(warned_at, CURRENT_TIMESTAMP) WHERE admin_id = ?").bind(adminId).run().catch(() => {
    });
  }
  return { trimmed_nodes: trimmedNodes, freed_bytes: freed, tier: tier.tier };
}
async function guestStorageBytesByIp(db, ipHash) {
  const row = await db.prepare(
    "SELECT COALESCE(SUM(CASE WHEN payload_hash IS NULL THEN LENGTH(payload) ELSE size_bytes END),0) AS bytes " +
    "FROM convert_links WHERE owner_user_id IS NULL AND ip_hash = ? AND deleted_at IS NULL"
  ).bind(ipHash).first().catch(() => ({ bytes: 0 }));
  return Number(row?.bytes || 0);
}
async function pruneGuestStorageByIp(db, ipHash, target) {
  const rows = await db.prepare(
    "SELECT id FROM convert_links WHERE owner_user_id IS NULL AND ip_hash = ? AND deleted_at IS NULL " +
    "ORDER BY created_at ASC LIMIT 200"
  ).bind(ipHash).all().catch(() => ({ results: [] }));
  let freed = 0;
  for (const row of rows.results || []) {
    await db.prepare("DELETE FROM convert_links WHERE id = ?").bind(row.id).run().catch(() => {
    });
    freed++;
    if (freed >= target) break;
  }
  return freed;
}
async function guestStorageBytes(db, ownerKey) {
  const row = await db.prepare(
    "SELECT COALESCE(SUM(CASE WHEN payload_hash IS NULL THEN LENGTH(payload) ELSE size_bytes END),0) AS bytes " +
    "FROM convert_links WHERE owner_key = ? AND deleted_at IS NULL"
  ).bind(ownerKey).first().catch(() => ({ bytes: 0 }));
  return Number(row?.bytes || 0);
}
async function pruneGuestStorage(db, ownerKey, target) {
  const rows = await db.prepare(
    "SELECT id FROM convert_links WHERE owner_key = ? AND deleted_at IS NULL " +
    "ORDER BY created_at ASC LIMIT 200"
  ).bind(ownerKey).all().catch(() => ({ results: [] }));
  let freed = 0;
  for (const row of rows.results || []) {
    await db.prepare("DELETE FROM convert_links WHERE id = ?").bind(row.id).run().catch(() => {
    });
    freed++;
    if (freed >= target) break;
  }
  return freed;
}
/** Hard-delete the oldest links until at least [targetBytes] is freed (auto-cleanup only). */
async function pruneAdminStorage(db, adminId, targetBytes) {
  const rows = await db.prepare(
    `SELECT id, size_bytes, COALESCE(LENGTH(payload),0) AS legacy_size
       FROM convert_links
      WHERE owner_user_id = ? AND deleted_at IS NULL
      ORDER BY COALESCE(last_used_at, created_at) ASC, created_at ASC
      LIMIT 500`
  ).bind(adminId).all().catch(() => ({ results: [] }));
  let freed = 0;
  for (const row of rows.results || []) {
    await db.prepare("DELETE FROM convert_links WHERE id = ?").bind(row.id).run().catch(() => {
    });
    freed += Number(row.size_bytes || 0) || Number(row.legacy_size || 0);
    if (freed >= targetBytes) break;
  }
  await db.prepare(
    "DELETE FROM convert_payloads WHERE hash NOT IN (SELECT payload_hash FROM convert_links WHERE payload_hash IS NOT NULL)"
  ).run().catch(() => {
  });
  await db.prepare(
    `UPDATE admin_storage_usage SET cleaned_at = CURRENT_TIMESTAMP, warned_at = CURRENT_TIMESTAMP
      WHERE admin_id = ?`
  ).bind(adminId).run().catch(() => {
  });
  await refreshAdminStorage(db, adminId);
  return freed;
}

/**
 * Pick the subscription format from the client's User-Agent when the link has no ?t=.
 * `available` are the formats that were generated for this link; the first usable one wins.
 */
const CONVERT_REGION_RULES = [
  ["香港", ["香港", "hong kong", "hongkong", "hk", "港"]],
  ["台湾", ["台湾", "臺灣", "taiwan", "tw", "台北", "新北"]],
  ["日本", ["日本", "japan", "jp", "东京", "大阪", "埼玉"]],
  ["新加坡", ["新加坡", "singapore", "sg", "狮城"]],
  ["美国", ["美国", "united states", "usa", "ut", "洛杉矶", "圣何塞", "西雅图", "纽约"]],
  ["韩国", ["韩国", "korea", "kr", "首尔"]],
  ["英国", ["英国", "united kingdom", "uk", "伦敦"]],
  ["德国", ["德国", "germany", "de", "法兰克福"]],
  ["法国", ["法国", "france", "fr", "巴黎"]],
  ["加拿大", ["加拿大", "canada", "ca", "多伦多"]],
  ["澳大利亚", ["澳大利亚", "澳洲", "australia", "au", "悉尼"]],
  ["俄罗斯", ["俄罗斯", "russia", "ru", "莫斯科"]],
  ["马来西亚", ["马来西亚", "malaysia", "my", "吉隆坡"]],
  ["泰国", ["泰国", "thailand", "th", "曼谷"]],
  ["越南", ["越南", "vietnam", "vn", "河内"]],
  ["菲律宾", ["菲律宾", "philippines", "ph", "马尼拉"]],
  ["土耳其", ["土耳其", "turkey", "tr", "伊斯坦布尔"]],
  ["阿联酋", ["阿联酋", "迪拜", "uae", "ae", "dubai"]]
];
function convertRegionOf(node) {
  const text = `${node.name || ""} ${node.server || ""}`.toLowerCase();
  for (const [region, words] of CONVERT_REGION_RULES) {
    if (words.some((w) => text.includes(String(w).trim())))
      return region;
  }
  return "\u5176\u4ED6";
}
function renameNodesByRegion(nodes, template) {
  const tpl = String(template || "").trim() || "{region}\u661F\u8DC3{n2}";
  const counters = /* @__PURE__ */ new Map();
  return nodes.map((n) => {
    const region = convertRegionOf(n);
    const next = (counters.get(region) || 0) + 1;
    counters.set(region, next);
    const name = tpl
      .replace(/\{region\}/g, region)
      .replace(/\{n2\}/g, String(next).padStart(2, "0"))
      .replace(/\{n\}/g, String(next))
      .slice(0, 60) || `${region}\u661F\u8DC3${String(next).padStart(2, "0")}`;
    // Most URI formats carry the display name in the fragment, so the link text must be rewritten
    // too; otherwise the generated subscription still shows the old name.
    const uri = String(n.uri || "");
    let nextUri = uri;
    if (uri && !uri.startsWith("vmess://")) {
      const hash = uri.lastIndexOf("#");
      nextUri = (hash >= 0 ? uri.slice(0, hash) : uri) + "#" + encodeURIComponent(name);
    }
    return { ...n, name, uri: nextUri };
  });
}
function detectConvertTarget(userAgent, available) {
  const has = (t) => available.includes(t);
  const ua = String(userAgent || "").toLowerCase();
  const rules = [
    ["clash", /clash|mihomo|stash\b/],
    ["singbox", /sing-box|singbox|sfa\/|sfi\/|sft\//],
    ["surge", /surge/],
    ["surfboard", /surfboard/],
    ["loon", /loon/],
    ["qx", /quantumult/],
    ["v2ray", /shadowrocket|v2ray|nekobox|nekoray|swift|clash-verge/],
    ["list", /v2rayng|v2raytun/]
  ];
  for (const [t, re] of rules) if (re.test(ua) && has(t)) return t;
  return has("v2ray") ? "v2ray" : available[0] || "v2ray";
}
__name(detectConvertTarget, "detectConvertTarget");
async function convertRoute(req, env, url, ctx) {
  const db = env.DB;
  if (url.pathname.startsWith("/c/") && req.method === "GET") {
    const id = s(url.pathname.slice(3), 40);
    if (!/^[A-Za-z0-9]{6,40}$/.test(id))
      return fail2("\u94FE\u63A5\u65E0\u6548", 404);
    const row = await db.prepare(
      "SELECT payload, payload_hash, expires_at, revoked_at, deleted_at FROM convert_links WHERE id = ?"
    ).bind(id).first();
    if (!row)
      return fail2("\u94FE\u63A5\u4E0D\u5B58\u5728\u6216\u5DF2\u5931\u6548", 404);
    if (row.revoked_at)
      return fail2("\u94FE\u63A5\u5DF2\u88AB\u624B\u52A8\u5931\u6548", 410);
    const expired = await db.prepare("SELECT 1 AS ok WHERE datetime(?) <= datetime('now')").bind(row.expires_at).first();
    if (expired)
      return fail2("\u94FE\u63A5\u5DF2\u8FC7\u671F", 410);
    if (row.deleted_at)
      return fail2("\u94FE\u63A5\u5DF2\u5220\u9664", 410);
    let data;
    try {
      let sealedPayload = row.payload;
      if (row.payload_hash) {
        const shared = await db.prepare(
          "SELECT payload FROM convert_payloads WHERE hash = ?"
        ).bind(row.payload_hash).first();
        if (!shared)
          return fail2("\u94FE\u63A5\u5185\u5BB9\u4E0D\u5B58\u5728", 410);
        sealedPayload = shared.payload;
      }
      data = await openJson(env, sealedPayload);
    } catch (e) {
      console.error("convert link decode failed", id, row.payload_hash || "legacy", e && e.message);
      return fail2("\u94FE\u63A5\u5185\u5BB9\u65E0\u6CD5\u89E3\u6790", 500);
    }
    // One link for every client: an explicit ?t= still wins, otherwise the User-Agent picks the
    // format. This is what lets a single shared link serve Clash, Shadowrocket, sing-box, ...
    const explicitTarget = s(url.searchParams.get("t"), 20);
    const t = CONVERT_TARGETS.has(explicitTarget)
      ? explicitTarget
      : detectConvertTarget(req.headers.get("user-agent"), Object.keys(data.formats || {}));
    if (!CONVERT_TARGETS.has(t))
      return fail2("\u4E0D\u652F\u6301\u7684\u683C\u5F0F", 400);
    const text = data.formats?.[t];
    if (!text)
      return fail2("\u8BE5\u94FE\u63A5\u6CA1\u6709\u751F\u6210\u8FD9\u79CD\u683C\u5F0F", 404);
    await db.prepare(
      `UPDATE convert_links SET hits = hits + 1, last_used_at = CURRENT_TIMESTAMP,
              expires_at = datetime('now', ?) WHERE id = ?`
    ).bind(`+${CONVERT_TTL_DAYS} days`, id).run().catch(() => {
    });
    const ext = t === "clash" ? ".yaml" : t === "singbox" ? ".json" : t === "surge" || t === "surfboard" ? ".conf" : ".txt";
    const filename = `${data.meta?.filename || "starjump"}-${t}${ext}`;
    return new Response(text, {
      status: 200,
      headers: {
        "content-type": "text/plain; charset=utf-8",
        "content-disposition": `inline; filename="${filename}"`,
        "cache-control": "no-store",
        "profile-update-interval": "24",
        "subscription-userinfo": data.meta?.userinfo || ""
      }
    });
  }
  if (url.pathname === "/api/convert/groups" && req.method === "GET") {
    let ownerId = null;
    try {
      const maybe = await resolveSession(req, env);
      if (maybe && !maybe.legacy)
        ownerId = maybe.effectiveId;
    } catch {
    }
    const guestKey = s(url.searchParams.get("guest_key"), 64);
    const ownerKey = await resolveOwnerKey(env, ownerId, guestKey);
    const rows3 = await db.prepare(
      `SELECT group_name, COUNT(*) AS links, SUM(hits) AS hits, MAX(COALESCE(last_used_at, created_at)) AS last_at
         FROM convert_links WHERE owner_key = ? GROUP BY group_name ORDER BY last_at DESC`
    ).bind(ownerKey).all();
    return json({ ok: true, data: rows3.results || [], owner: ownerKey.split(":")[0] });
  }
  if (url.pathname === "/api/convert/links" && req.method === "GET") {
    let ownerId = null;
    try {
      const m = await resolveSession(req, env);
      if (m && !m.legacy)
        ownerId = m.effectiveId;
    } catch {
    }
    const ownerKey = await resolveOwnerKey(env, ownerId, s(url.searchParams.get("guest_key"), 64));
    const trashOnly = url.searchParams.get("trash") === "1";
    const rows3 = await db.prepare(
      `SELECT id, group_name, targets, hits, created_at, last_used_at, expires_at, revoked_at,
              deleted_at, size_bytes
         FROM convert_links WHERE owner_key = ? AND ` +
        (trashOnly ? "deleted_at IS NOT NULL" : "deleted_at IS NULL") +
        ` ORDER BY created_at DESC LIMIT 200`
    ).bind(ownerKey).all();
    const domains = await convertDomains(db);
    const fallbackOrigin = new URL(req.url).origin;
    const data = (rows3.results || []).map((r) => {
      const base = convertDomainFor(r.id, domains, fallbackOrigin);
      const links = {};
      for (const t of String(r.targets || "").split(",").filter(Boolean))
        links[t] = `${base}/c/${r.id}?t=${t}`;
      return { ...r, links };
    });
    return json({ ok: true, data });
  }
  if (url.pathname.startsWith("/api/convert/links/") && url.pathname.endsWith("/revoke") && req.method === "POST") {
    const body = await readJson(req, { allowEmpty: true });
    let ownerId = null;
    try {
      const m = await resolveSession(req, env);
      if (m && !m.legacy)
        ownerId = m.effectiveId;
    } catch {
    }
    const ownerKey = await resolveOwnerKey(env, ownerId, s(req.headers.get("x-guest-key") || body.guest_key, 64));
    const id = s(url.pathname.split("/")[4], 40);
    if (!/^[A-Za-z0-9]{6,40}$/.test(id))
      return fail2("\u94FE\u63A5 ID \u65E0\u6548", 400);
    const row = await db.prepare("SELECT id, owner_key, revoked_at FROM convert_links WHERE id = ?").bind(id).first();
    if (!row || row.owner_key !== ownerKey)
      return fail2("\u94FE\u63A5\u4E0D\u5B58\u5728", 404);
    if (row.revoked_at)
      return json({ ok: true, data: { id, already: true } });
    await db.prepare("UPDATE convert_links SET revoked_at = CURRENT_TIMESTAMP WHERE id = ?").bind(id).run();
    return json({ ok: true, data: { id, revoked: true } });
  }
  if ((url.pathname.startsWith("/api/convert/links/") && url.pathname.endsWith("/delete")) || (url.pathname.startsWith("/api/convert/links/") && url.pathname.endsWith("/restore"))) {
    const body = await readJson(req, { allowEmpty: true });
    let ownerId = null;
    try {
      const m = await resolveSession(req, env);
      if (m && !m.legacy)
        ownerId = m.effectiveId;
    } catch {
    }
    const ownerKey = await resolveOwnerKey(env, ownerId, s(req.headers.get("x-guest-key") || body.guest_key, 64));
    const parts = url.pathname.split("/").filter(Boolean);
    const id = s(parts[3], 40);
    const action = s(parts[4], 10);
    if (!/^[A-Za-z0-9]{6,40}$/.test(id))
      return fail2("\u94FE\u63A5 ID \u65E0\u6548", 400);
    const row = await db.prepare("SELECT id, owner_key FROM convert_links WHERE id = ?").bind(id).first();
    if (!row || row.owner_key !== ownerKey)
      return fail2("\u94FE\u63A5\u4E0D\u5B58\u5728", 404);
    if (action === "delete") {
      await db.prepare("UPDATE convert_links SET deleted_at = CURRENT_TIMESTAMP WHERE id = ?").bind(id).run();
      await refreshAdminStorage(db, ownerId);
      return json({ ok: true, data: { id, deleted: true, restore_days: 7 } });
    }
    await db.prepare("UPDATE convert_links SET deleted_at = NULL WHERE id = ?").bind(id).run();
    await refreshAdminStorage(db, ownerId);
    return json({ ok: true, data: { id, restored: true } });
  }
  if (url.pathname === "/api/convert/groups/rename" && req.method === "POST") {
    const body = await readJson(req);
    let ownerId = null;
    try {
      const m = await resolveSession(req, env);
      if (m && !m.legacy)
        ownerId = m.effectiveId;
    } catch {
    }
    const ownerKey = await resolveOwnerKey(env, ownerId, s(req.headers.get("x-guest-key") || body.guest_key, 64));
    const from = s(body.from, 30), to = s(body.to, 30);
    if (!from || !to)
      return fail2("\u539F\u5206\u7EC4\u540D\u548C\u65B0\u5206\u7EC4\u540D\u90FD\u8981\u586B", 400);
    if (!/^[\u4e00-\u9fa5A-Za-z0-9 _-]{1,30}$/.test(to))
      return fail2("\u5206\u7EC4\u540D\u4E0D\u5408\u6CD5", 400);
    const res = await db.prepare(
      "UPDATE convert_links SET group_name = ? WHERE owner_key = ? AND group_name = ?"
    ).bind(to, ownerKey, from).run();
    return json({ ok: true, data: { from, to, links: Number(res.meta?.changes || 0) } });
  }
  if (url.pathname === "/api/convert" && req.method === "POST") {
    const body = await readJson(req);
    let ownerId = null;
    try {
      const maybe = await resolveSession(req, env);
      if (maybe && !maybe.legacy)
        ownerId = maybe.effectiveId;
    } catch {
    }
    const guestKey = s(req.headers.get("x-guest-key") || body.guest_key, 64);
    const ownerKey = await resolveOwnerKey(env, ownerId, guestKey);
    const sources = Array.isArray(body.sources) ? body.sources.filter((x) => typeof x === "string").slice(0, CONVERT_MAX_SOURCES) : [];
    const sourceIds = Array.isArray(body.source_ids) ? body.source_ids.filter((x) => typeof x === "string" && validId(x)).slice(0, 20) : [];
    if (sourceIds.length) {
      if (!ownerId)
        return fail2("使用已保存的订阅源需要登录", 401, { code: "LOGIN_REQUIRED" });
      const ph = sourceIds.map(() => "?").join(",");
      try {
        const ownRows = await db.prepare(
          `SELECT s.url FROM subscription_sources s
             JOIN source_ownership so ON so.source_id = s.id AND so.user_id = ?
            WHERE s.id IN (${ph}) AND s.enabled = 1
              AND NOT EXISTS (SELECT 1 FROM source_approvals ap
                               WHERE ap.source_id = s.id AND (ap.status IS NULL OR ap.status <> 'approved'))`
        ).bind(ownerId, ...sourceIds).all();
        for (const r of ownRows.results || []) {
          if (typeof r.url === "string" && r.url && sources.length < CONVERT_MAX_SOURCES)
            sources.push(r.url);
        }
      } catch {
      }
    }
    const manual = String(body.nodes || "").slice(0, CONVERT_MAX_TEXT);
    const requestedTargets = (Array.isArray(body.targets) ? body.targets : []).map((x) => s(x, 20)).filter((x) => CONVERT_TARGETS.has(x));
    // Owner rule (2026-12-05): only a VIP administrator may generate several formats at once.
    // Everyone else is limited to one target, the same rule the page enforces in its checkboxes.
    let targets = requestedTargets;
    if (requestedTargets.length > 1) {
      let vipOk = false;
      if (ownerId) {
        const vs = await vipStatus(db, ownerId);
        vipOk = !!vs.active;
      }
      if (!vipOk) targets = requestedTargets.slice(0, 1);
    }
    if (!sources.length && !manual.trim())
      return fail2("\u8BF7\u63D0\u4F9B\u8BA2\u9605\u94FE\u63A5\u6216\u8282\u70B9", 400);
    if (!targets.length)
      return fail2("\u8BF7\u81F3\u5C11\u9009\u62E9\u4E00\u79CD\u8F93\u51FA\u683C\u5F0F", 400);
    const ipHash = await sha256Hex3(`${clientIp(req)}|${env.SESSION_PEPPER || ""}`);
    const recent = await db.prepare(
      "SELECT COUNT(*) AS n FROM convert_links WHERE ip_hash = ? AND created_at > datetime('now','-1 hour')"
    ).bind(ipHash).first();
    if (Number(recent?.n || 0) >= CONVERT_RATE_LIMIT) {
      return fail2(`\u8F6C\u6362\u592A\u9891\u7E41\uFF0C\u8BF7\u7A0D\u540E\u518D\u8BD5\uFF08\u6BCF\u5C0F\u65F6\u6700\u591A ${CONVERT_RATE_LIMIT} \u6B21\uFF09`, 429);
    }
    const globalCheck = await checkGlobalLimit(db, env);
    if (!globalCheck.ok) {
      return fail2("\u670D\u52A1\u5F53\u524D\u8BF7\u6C42\u8F83\u591A\uFF0C\u8BF7\u7A0D\u540E\u518D\u8BD5", 429, { code: "GLOBAL_RATE_LIMITED", scope: globalCheck.scope });
    }
    const uris = [];
    const sourceInfo = [];
    let userinfo = "";
    for (const rawUrl of sources) {
      try {
        const parsedUrl = validateSubscriptionUrl(rawUrl);
        const hostRule = String(env.CONVERT_HOST_ALLOWLIST || "").trim();
        if (hostRule) {
          const allowed = hostRule.split(",").map((x) => x.trim().toLowerCase()).filter(Boolean).some((suffix) => parsedUrl.hostname.toLowerCase().endsWith(suffix.replace(/^\*/, "")));
          if (!allowed)
            throw new Error("\u8BE5\u8BA2\u9605\u57DF\u540D\u4E0D\u5728\u5141\u8BB8\u5217\u8868\u5185");
        }
        // Owner rule (2026-12-07): a link generated here can be converted again. Resolve it from
        // our own storage instead of an HTTP round-trip, which also keeps the first pass names.
        const ownText = await resolveOwnConvertLink(db, env, rawUrl).catch(() => null);
        // Owner fix (2026-12-07): upstream subscriptions often rotate nodes per request, which made
        // two links converted minutes apart behave differently. Cache the fetch for 5 minutes so a
        // repeated conversion sees the same node set.
        const fetched = ownText ? { text: ownText, quota: null } : await fetchSubscriptionCached(rawUrl, body.force_refresh === true);
        const parsed = await parseSubscription(fetched.text, { id: "convert", name: "convert", tier: "free" });
        uris.push(...parsed.nodes.map((n) => n.uri));
        sourceInfo.push({ url: rawUrl, nodes: parsed.nodes.length });
        if (!userinfo && fetched.quota && Number.isFinite(fetched.quota.total)) {
          const parts = [];
          if (Number.isFinite(fetched.quota.upload))
            parts.push(`upload=${fetched.quota.upload}`);
          if (Number.isFinite(fetched.quota.download))
            parts.push(`download=${fetched.quota.download}`);
          parts.push(`total=${fetched.quota.total}`);
          if (Number.isFinite(fetched.quota.expire))
            parts.push(`expire=${fetched.quota.expire}`);
          userinfo = parts.join("; ");
        }
      } catch (e) {
        sourceInfo.push({ url: rawUrl, error: s(e?.message || "\u6293\u53D6\u5931\u8D25", 120) });
      }
    }
    for (const line of manual.split(/\r?\n/)) {
      const t = line.trim();
      if (/^(vless|vmess|trojan|ss|hysteria2|hy2|tuic|anytls):\/\//i.test(t))
        uris.push(t);
    }
    if (!uris.length) {
      return fail2("\u6CA1\u6709\u53D6\u5230\u4EFB\u4F55\u8282\u70B9\uFF1B\u8BF7\u68C0\u67E5\u8BA2\u9605\u94FE\u63A5\u662F\u5426\u53EF\u8BBF\u95EE\uFF08\u6765\u6E90\u9519\u8BEF\u89C1 sources\uFF09", 400, { sources: sourceInfo });
    }
    const seen = /* @__PURE__ */ new Set();
    const nodes = [];
    for (const uri of uris) {
      const key = uri.trim();
      if (seen.has(key))
        continue;
      seen.add(key);
      try {
        const parsedNode = parseNodeFull(key);
        parsedNode.uri = key;
        nodes.push(parsedNode);
      } catch {
      }
      if (nodes.length >= CONVERT_MAX_NODES)
        break;
    }
    if (!nodes.length)
      return fail2("\u8282\u70B9\u89E3\u6790\u5931\u8D25\uFF0C\u8BF7\u786E\u8BA4\u5185\u5BB9\u683C\u5F0F", 400);
    const filtered = applyNodeFilters(nodes, body.filters);
    if (!filtered.length)
      return fail2("\u8FC7\u6EE4\u540E\u6CA1\u6709\u5269\u4F59\u8282\u70B9\uFF0C\u8BF7\u653E\u5BBD\u6761\u4EF6", 400);
    let finalNodes = filtered;
    // Owner request (2026-12-05): VIP-only global name regex removal. Non-VIP callers are
    // ignored instead of failing, so the page keeps working for them.
    const rawRegex = s(body.exclude_regex, 500).trim();
    let regexRemoved = 0;
    if (rawRegex && ownerId) {
      const vip = await vipStatus(db, ownerId);
      if (vip.active) {
        const patterns = rawRegex.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
        let regex = null;
        try {
          regex = new RegExp(patterns.join("|"), "i");
        } catch {
          return fail2("\u6B63\u5219\u8868\u8FBE\u5F0F\u65E0\u6548", 400, { code: "INVALID_REGEX" });
        }
        const before = finalNodes.length;
        finalNodes = finalNodes.filter((n) => !regex.test(String(n.name)));
        regexRemoved = before - finalNodes.length;
        if (!finalNodes.length)
          return fail2("\u6B63\u5219\u8FC7\u6EE4\u540E\u6CA1\u6709\u5269\u4F59\u8282\u70B9", 400, { code: "REGEX_EMPTY_RESULT" });
      }
    }
    // Owner rule (2026-12-07): optional rename keeps a stable "region + 星跃NN" label so a link
    // can be converted again (adding nodes) without losing the first pass's naming.
    if (body.rename_nodes) {
      const vip = ownerId ? await vipStatus(db, ownerId).catch(() => null) : null;
      if (!ownerId || !vip || !vip.active)
        return fail2("\u8282\u70B9\u91CD\u547D\u540D\u662F VIP \u529F\u80FD", 403, { code: "VIP_REQUIRED" });
      finalNodes = renameNodesByRegion(finalNodes, body.rename_template);
    }
    const formats = {};
    if (targets.includes("clash"))
      formats.clash = buildClash(finalNodes);
    if (targets.includes("v2ray"))
      formats.v2ray = buildV2rayBase64(finalNodes);
    if (targets.includes("singbox"))
      formats.singbox = buildSingbox(finalNodes);
    if (targets.includes("list"))
      formats.list = buildNodeList(finalNodes);
    if (targets.includes("surge"))
      formats.surge = buildSurgeLike(finalNodes, "surge");
    if (targets.includes("surfboard"))
      formats.surfboard = buildSurgeLike(finalNodes, "surfboard");
    if (targets.includes("loon"))
      formats.loon = buildLoon(finalNodes);
    if (targets.includes("qx"))
      formats.qx = buildQuantumultX(finalNodes);
    if (body.parse_only === true) {
      return json({
        ok: true,
        data: {
          parse_only: true,
          stats: {
            sources: sources.length,
            nodes: finalNodes.length,
            skipped: uris.length - finalNodes.length,
            regex_removed: regexRemoved
          },
          nodes: finalNodes.slice(0, 500).map((n) => ({ name: n.name, uri: n.uri || "" })),
          sources: sourceInfo.map((x) => ({ ...x, url: maskSubscriptionUrl(x.url) }))
        }
      });
    }
    const rawGroup = s(body.group, 30);
    const groupName = rawGroup || "\u6211\u7684\u9ED8\u8BA4\u5206\u7EC4";
    if (!/^[\u4e00-\u9fa5A-Za-z0-9 _-]{1,30}$/.test(groupName)) {
      return fail2("\u5206\u7EC4\u540D\u53EA\u80FD\u662F 1-30 \u4F4D\u4E2D\u82F1\u6587/\u6570\u5B57/\u7A7A\u683C/\u4E0B\u5212\u7EBF", 400);
    }
    const meta = { filename: s(body.filename, 60) || "starjump", userinfo, owner: ownerId };
    const payloadObj = { formats, meta, sources: sourceInfo };
    // Content-addressed: identical formats/filename/userinfo reuse one stored payload.
    const contentKey = await sha256Hex3(JSON.stringify({
      t: [...targets].sort(),
      f: meta.filename,
      u: userinfo || "",
      fm: formats
    }));
    // Same administrator + same content: reuse the existing link unless a new one is forced.
    if (ownerId && body.force_new !== true) {
      const existing = await db.prepare(
        `SELECT id FROM convert_links
          WHERE owner_user_id = ? AND payload_hash = ? AND deleted_at IS NULL
            AND revoked_at IS NULL AND datetime(expires_at) > datetime('now')
          ORDER BY created_at DESC LIMIT 1`
      ).bind(ownerId, contentKey).first();
      if (existing) {
        await db.prepare(
          "UPDATE convert_links SET expires_at = datetime('now', ?), last_used_at = CURRENT_TIMESTAMP WHERE id = ?"
        ).bind(`+${CONVERT_TTL_DAYS} days`, existing.id).run().catch(() => {
        });
        const domains0 = await convertDomains(db);
        const origin0 = convertDomainFor(existing.id, domains0, new URL(req.url).origin);
        const links0 = { auto: `${origin0}/c/${existing.id}` };
        for (const t of targets) links0[t] = `${origin0}/c/${existing.id}?t=${t}`;
        const used0 = ownerId ? await refreshAdminStorage(db, ownerId) : 0;
        return json({
          ok: true,
          data: {
            id: existing.id,
            links: links0,
            reused: true,
            expires_in_days: CONVERT_TTL_DAYS,
            group: groupName,
            stats: { sources: sources.length, nodes: finalNodes.length, skipped: uris.length - finalNodes.length, regex_removed: regexRemoved },
            nodes: finalNodes.slice(0, 500).map((n) => ({ name: n.name, uri: n.uri || "" })),
            storage: { used_bytes: used0, warn: used0 >= STORAGE_WARN_BYTES, limit_bytes: STORAGE_CLEAN_BYTES },
            sources: sourceInfo.map((x) => ({ ...x, url: maskSubscriptionUrl(x.url) }))
          }
        }, 200);
      }
    }
    let cleanedBytes = 0;
    let storageLimit = GUEST_QUOTA_BYTES;
    let storageTier = "guest";
    if (ownerId) {
      const enforced = await enforceAdminQuota(db, ownerId);
      cleanedBytes = enforced.freed_bytes;
      storageTier = enforced.tier || "registered";
      storageLimit = (await adminQuotaTier(db, ownerId)).clean;
    } else {
      // Guests are tracked per client IP, not just per browser key: clearing cookies or
      // switching browsers must not hand out a fresh 500 KB allowance.
      const guestBytes = await guestStorageBytesByIp(db, ipHash);
      if (guestBytes >= GUEST_QUOTA_BYTES) {
        await pruneGuestStorageByIp(db, ipHash, 20);
        cleanedBytes = Math.max(guestBytes - await guestStorageBytesByIp(db, ipHash), 0);
      }
      storageLimit = GUEST_QUOTA_BYTES;
    }
    const sealed = await sealJson(env, payloadObj);
    const sizeBytes = new TextEncoder().encode(sealed).length;
    await db.prepare(
      "INSERT OR IGNORE INTO convert_payloads(hash, payload, size_bytes) VALUES(?,?,?)"
    ).bind(contentKey, sealed, sizeBytes).run();
    const id = newId2().slice(0, 12);
    await db.prepare(
      `INSERT INTO convert_links(id, payload, payload_hash, size_bytes, targets, group_name, owner_user_id, owner_key, ip_hash, expires_at)
       VALUES(?,?,?,?,?,?,?,?,?,datetime('now', ?))`
    ).bind(
      id,
      "",
      contentKey,
      sizeBytes,
      targets.join(","),
      groupName,
      ownerId,
      ownerKey,
      ipHash,
      `+${CONVERT_TTL_DAYS} days`
    ).run();
    let batchId = "";
    let targetGroupId = "";
    if (ownerId) {
      await saveConversionSources(db, ownerId, sources).catch(() => 0);
      batchId = newId2().slice(0, 12);
      await archiveConvertedToDefault(db, ownerId, finalNodes, batchId).catch(() => 0);
      const requestedGroupIds = Array.isArray(body.group_ids) && body.group_ids.length
        ? [...new Set(body.group_ids.filter((x) => typeof x === "string"))].slice(0, 20)
        : [s(body.group_id, 40)].filter(Boolean);
      const chosenGroups = [];
      for (const gid of requestedGroupIds) {
        const cg = await convGroupOwned(db, ownerId, s(gid, 40));
        if (cg && Number(cg.is_default) !== 1) chosenGroups.push(cg);
      }
      targetGroupId = chosenGroups.length ? chosenGroups[0].id : await ensureDefaultConvGroup(db, ownerId);
      const defaultBatchName = s(body.batch_name, 60) ||
        `${s(meta.filename, 40) || "\u6279\u6B21"} \u00B7 ${new Date().toISOString().slice(5, 16).replace("T", " ")}`;
      await db.prepare(
        "INSERT INTO conversion_batches(id, admin_user_id, group_id, name, note, tags, node_count, link_id, sources, source_ids) VALUES(?,?,?,?,?,?,?,?,?,?)"
      ).bind(batchId, ownerId, targetGroupId, defaultBatchName, s(body.note, 120), s(body.tags, 120), finalNodes.length, id, JSON.stringify((sources || []).slice(0, 50)), JSON.stringify((body.source_ids || []).filter((x) => typeof x === "string").slice(0, 50))).run().catch(() => {
      });
      for (const cg of chosenGroups) {
        for (const n of finalNodes.slice(0, 500)) {
          const uri = n.uri || "";
          if (!uri) continue;
          const key = (await sha256Hex3(uri)).slice(0, 16);
          await db.prepare(
            "INSERT OR IGNORE INTO admin_node_group_items(group_id, node_id, uri, name, batch_id) VALUES(?,?,?,?,?)"
          ).bind(cg.id, key, uri, s(n.name, 120), batchId).run().catch(() => {
          });
        }
      }
      await db.prepare("UPDATE convert_links SET group_id = ?, note = ? WHERE id = ?")
        .bind(targetGroupId, s(body.note, 120), id).run().catch(() => {
        });
    }
    const storageUsed = ownerId ? await refreshAdminStorage(db, ownerId) : 0;
    const domains = await convertDomains(db);
    const origin = convertDomainFor(id, domains, new URL(req.url).origin);
    const links = {};
    for (const t of targets)
      links[t] = `${origin}/c/${id}?t=${t}`;
    // One address for every client: no ?t=, the server sniffs the User-Agent.
    links.auto = `${origin}/c/${id}`;
    return json({
      ok: true,
      data: {
        id,
        links,
        reused: false,
        batch_id: batchId,
        conv_group_id: targetGroupId,
        expires_in_days: CONVERT_TTL_DAYS,
        group: groupName,
        storage: { used_bytes: storageUsed, warn: storageUsed >= storageLimit * 0.8, cleaned_bytes: cleanedBytes, limit_bytes: storageLimit, tier: storageTier },
        stats: { sources: sources.length, nodes: finalNodes.length, skipped: uris.length - finalNodes.length, regex_removed: regexRemoved },
        nodes: finalNodes.slice(0, 500).map((n) => ({ name: n.name, uri: n.uri || "" })),
        sources: sourceInfo.map((x) => ({ ...x, url: maskSubscriptionUrl(x.url) }))
      }
    }, 201);
  }
  return fail2("\u63A5\u53E3\u4E0D\u5B58\u5728", 404);
}
__name(convertRoute, "convertRoute");
var VIP_TRIAL_DAYS = 7;
var VIP_MAX_DAYS = 3650;
var VIP_CARD_CODE_LEN = 16;
function randomCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(VIP_CARD_CODE_LEN));
  return [...bytes].map((b) => chars[b % chars.length]).join("");
}
__name(randomCode, "randomCode");
async function vipStatus(db, userId) {
  try {
    const row = await db.prepare(
      `SELECT
         MAX(CASE WHEN datetime(starts_at) <= datetime('now') AND datetime(ends_at) > datetime('now') THEN ends_at END) AS until,
         MAX(CASE WHEN kind='formal' AND datetime(starts_at) <= datetime('now') AND datetime(ends_at) > datetime('now') THEN 1 ELSE 0 END) AS active_formal,
         SUM(CASE WHEN kind='formal' THEN 1 ELSE 0 END) AS formal_count,
         SUM(CASE WHEN kind='trial' THEN 1 ELSE 0 END) AS trial_count
       FROM admin_vip_activations WHERE user_id = ?`
    ).bind(userId).first();
    const until = row?.until || null;
    return {
      until,
      active: !!until,
      is_formal: Number(row?.formal_count || 0) > 0,
      active_formal: Number(row?.active_formal || 0) > 0,
      has_trial: Number(row?.trial_count || 0) > 0
    };
  } catch {
    return { until: null, active: false, is_formal: false, active_formal: false, has_trial: false, unavailable: true };
  }
}
__name(vipStatus, "vipStatus");
async function grantTrial(db, userId) {
  const existing = await db.prepare("SELECT 1 AS x FROM admin_vip_activations WHERE user_id = ? LIMIT 1").bind(userId).first();
  if (existing)
    return false;
  await db.prepare(
    `INSERT INTO admin_vip_activations(id, user_id, card_id, days, kind, starts_at, ends_at)
     VALUES(?,?,NULL,?, 'trial', CURRENT_TIMESTAMP, datetime('now', ?))`
  ).bind(newId2(), userId, VIP_TRIAL_DAYS, `+${VIP_TRIAL_DAYS} days`).run();
  return true;
}
__name(grantTrial, "grantTrial");
async function userVipRoute(req, env, url, ctx) {
  const db = env.DB;
  if (url.pathname === "/api/user/vip" && req.method === "GET") {
    return json({ ok: true, data: await vipStatus(db, ctx.effectiveId) });
  }
  if (url.pathname === "/api/user/vip/activate" && req.method === "POST") {
    const body = await readJson(req);
    const code = s(body.code, 40).toUpperCase();
    if (!/^[A-Z0-9]{8,24}$/.test(code))
      return fail2("\u5361\u5BC6\u683C\u5F0F\u4E0D\u6B63\u786E", 400);
    const card = await db.prepare("SELECT id, days, status FROM admin_vip_cards WHERE code = ?").bind(code).first();
    if (!card)
      return fail2("\u5361\u5BC6\u4E0D\u5B58\u5728", 404);
    if (card.status !== "unused")
      return fail2("\u5361\u5BC6\u5DF2\u88AB\u4F7F\u7528", 409);
    const days = Number(card.days);
    if (!Number.isInteger(days) || days < 1 || days > VIP_MAX_DAYS)
      return fail2("\u5361\u5BC6\u5929\u6570\u5F02\u5E38", 400);
    const cur = await vipStatus(db, ctx.effectiveId);
    const sql = cur.active ? `INSERT INTO admin_vip_activations(id, user_id, card_id, days, kind, starts_at, ends_at)
         VALUES(?,?,?,?, 'formal', CURRENT_TIMESTAMP, datetime(?, ?))` : `INSERT INTO admin_vip_activations(id, user_id, card_id, days, kind, starts_at, ends_at)
         VALUES(?,?,?,?, 'formal', CURRENT_TIMESTAMP, datetime('now', ?))`;
    const id = newId2();
    const binds = cur.active ? [id, ctx.effectiveId, card.id, days, cur.until, `+${days} days`] : [id, ctx.effectiveId, card.id, days, `+${days} days`];
    await userBatch(db, ctx, [
      assertStmt(db, "EXISTS (SELECT 1 FROM admin_vip_cards WHERE id = ? AND status = 'unused')", [card.id]),
      db.prepare(
        "UPDATE admin_vip_cards SET status='used', used_by=?, used_at=CURRENT_TIMESTAMP WHERE id=? AND status='unused'"
      ).bind(ctx.effectiveId, card.id),
      db.prepare(sql).bind(...binds),
      auditStmt(db, ctx, {
        action: "vip.activate",
        targetType: "user",
        targetId: ctx.effectiveId,
        before: { until: cur.until, active: cur.active },
        after: { days, card_id: card.id },
        detail: cur.active ? "\u672A\u5230\u671F\u7EED\u8D39\uFF1A\u53E0\u52A0" : "\u5DF2\u5230\u671F/\u672A\u6FC0\u6D3B\uFF1A\u4ECE\u5F53\u524D\u8D77\u7B97"
      })
    ]);
    // 1.4.72：续费后立即恢复此前因 VIP 到期而失活的未激活卡密，邮件通知随后发出。
    let restoredCards = 0;
    try {
      restoredCards = await restoreCardsForAdmin(db, ctx.effectiveId);
    } catch {
      restoredCards = 0;
    }
    const fresh = await vipStatus(db, ctx.effectiveId);
    if (restoredCards > 0) {
      const untilMs = vipMs(fresh.until);
      await sendVipNotice(db, env, ctx.effectiveId, "restored", {
        count: restoredCards,
        untilMs,
        graceMs: untilMs + VIP_GRACE_DAYS * 864e5
      }).catch(() => {
      });
      await auditStmt(db, ctx, {
        action: "app_cards.restored_on_renew",
        targetType: "user",
        targetId: ctx.effectiveId,
        after: { restored: restoredCards },
        detail: "\u7EED\u8D39\u540E\u7ACB\u5373\u6062\u590D\u672A\u6FC0\u6D3B\u5361\u5BC6"
      }).run().catch(() => {
      });
    }
    return json({ ok: true, data: { ...fresh, days, restored_cards: restoredCards } });
  }
  return fail2("\u63A5\u53E3\u4E0D\u5B58\u5728", 404);
}
__name(userVipRoute, "userVipRoute");

async function userVipImpactRoute(req, env, url, ctx) {
  if (req.method !== "GET")
    return fail2("\u63A5\u53E3\u4E0D\u5B58\u5728", 404);
  const db = env.DB;
  const userId = ctx.effectiveId;
  let row;
  try {
    row = await db.prepare(
      `SELECT
         (SELECT MAX(ends_at) FROM admin_vip_activations WHERE user_id = ?) AS until,
         (SELECT COUNT(*) FROM app_cards
           WHERE admin_user_id = ? AND status = 'normal' AND COALESCE(manual_disabled, 0) = 0
             AND activated_at IS NULL AND used_at IS NULL) AS pending_deactivate,
         (SELECT COUNT(*) FROM app_cards
           WHERE admin_user_id = ? AND status = 'inactive' AND inactive_reason = 'admin_vip_expired') AS inactive_cards,
         (SELECT COUNT(*) FROM app_cards
           WHERE admin_user_id = ? AND status = 'used') AS activated_cards,
         (SELECT COUNT(DISTINCT device_id) FROM app_entitlements
           WHERE admin_user_id = ? AND status = 'active' AND datetime(expires_at) > datetime('now')) AS active_devices,
         (SELECT COUNT(*) FROM app_entitlements
           WHERE admin_user_id = ? AND status = 'active' AND datetime(expires_at) > datetime('now')) AS active_entitlements`
    ).bind(userId, userId, userId, userId, userId, userId).first();
  } catch {
    return fail2("\u4F1A\u5458\u5F71\u54CD\u9762\u6682\u4E0D\u53EF\u7528\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5", 503, { code: "VIP_IMPACT_UNAVAILABLE" });
  }
  const entry = await db.prepare(
    "SELECT url, enabled FROM app_purchase_entries WHERE admin_user_id = ?"
  ).bind(userId).first().catch(() => null);
  const untilMs = vipMs(row?.until);
  const now = Date.now();
  const hasVip = Number.isFinite(untilMs);
  const active = hasVip && untilMs > now;
  const graceMs = hasVip ? untilMs + VIP_GRACE_DAYS * 864e5 : null;
  const gracePassed = hasVip && now >= graceMs;
  const daysLeft = active ? Math.ceil((untilMs - now) / 864e5) : 0;
  const configured = !!(entry && Number(entry.enabled) === 1);
  const fallback = gracePassed || !configured || !entry?.url;
  return json({
    ok: true,
    data: {
      vip: {
        active,
        has_vip: hasVip,
        until: row?.until || null,
        grace_days: VIP_GRACE_DAYS,
        grace_ends_at: hasVip ? new Date(graceMs).toISOString() : null,
        days_left: daysLeft,
        grace_passed: gracePassed
      },
      cards: {
        pending_deactivate: Number(row?.pending_deactivate || 0),
        inactive: Number(row?.inactive_cards || 0),
        activated: Number(row?.activated_cards || 0)
      },
      users: {
        active_devices: Number(row?.active_devices || 0),
        active_entitlements: Number(row?.active_entitlements || 0)
      },
      purchase: {
        configured,
        enabled: !!(entry && Number(entry.enabled) === 1),
        fallback_public: fallback,
        public_url: fallback ? await purchasePublicUrl(db) : null
      },
      rules: {
        grace_days: VIP_GRACE_DAYS,
        read_only_after_expiry: true,
        keep_activated_users: true
      }
    }
  });
}
__name(userVipImpactRoute, "userVipImpactRoute");

async function superMaintenanceRunRoute(req, env, ctx) {
  const db = env.DB;
  if (req.method !== "POST")
    return fail2("接口不存在", 404);
  const result = await runVipCardMaintenance(db, ctx, env);
  const reminders = await runVipExpiryReminders(db, env);
  const lifecycle = await runAccountLifecycle(db, env);
  await auditStmt(db, ctx, {
    action: "super.maintenance.run",
    targetType: "maintenance",
    targetId: "vip_cards",
    after: { deactivated: result.deactivated, restored: result.restored, reminders_sent: reminders.sent },
    detail: "超管手动运行到期维护与邮件提醒"
  }).run().catch(() => {
  });
  return json({ ok: true, data: { deactivated: result.deactivated, restored: result.restored, reminders_sent: reminders.sent, archived_sources: lifecycle.archived_sources, disabled_admins: lifecycle.disabled_admins } });
}
__name(superMaintenanceRunRoute, "superMaintenanceRunRoute");
async function superVipRoute(req, env, url, ctx) {
  const db = env.DB;
  const seg = url.pathname.split("/").filter(Boolean);
  if (seg[2] !== "vip-cards")
    return fail2("\u63A5\u53E3\u4E0D\u5B58\u5728", 404);
  if (seg.length === 3 && req.method === "GET") {
    const paging = parsePaging(url.searchParams);
    if (paging.error)
      return fail2(paging.error, 400);
    const status = s(url.searchParams.get("status"), 20);
    const where = status ? " WHERE status = ?" : "";
    const binds = status ? [status] : [];
    const total = await db.prepare(`SELECT COUNT(*) AS total FROM admin_vip_cards${where}`).bind(...binds).first();
    const rows3 = await db.prepare(
      `SELECT id, code, days, status, note, created_at, used_by, used_at FROM admin_vip_cards${where}
        ORDER BY created_at DESC LIMIT ? OFFSET ?`
    ).bind(...binds, paging.limit, paging.offset).all();
    return json({ ok: true, data: rows3.results || [], total: Number(total?.total || 0), limit: paging.limit, offset: paging.offset });
  }
  if (seg.length === 4 && seg[3] === "meta" && req.method === "GET") {
    const rows = await db.prepare(
      "SELECT id, code, pinned, label, label_color FROM app_cards WHERE admin_user_id = ? AND deleted_at IS NULL"
    ).bind(ctx.effectiveId).all().catch(() => ({ results: [] }));
    return json({ ok: true, data: rows.results || [] });
  }
  if (seg.length === 3 && req.method === "POST") {
    const body = await readJson(req);
    const count = num(body.count, 1);
    const days = num(body.days, 30);
    if (!Number.isInteger(count) || count < 1 || count > 100)
      return fail2("\u5355\u6B21\u6700\u591A\u751F\u6210 100 \u5F20", 400);
    // 2026-12-09：支持分钟卡（days 允许小数，最小 1 分钟）。
    if (!Number.isFinite(days) || days < 1 / 1440 || days > VIP_MAX_DAYS)
      return fail2("\u65F6\u957F\u5FC5\u987B\u5728 1 \u5206\u949F\u5230 3650 \u5929\u4E4B\u95F4", 400);
    const codes = [];
    const stmts = [];
    for (let i = 0; i < count; i++) {
      const code = randomCode();
      codes.push(code);
      stmts.push(
        db.prepare("INSERT INTO admin_vip_cards(id, code, days, status, note, created_by) VALUES(?,?,?,'unused',?,?)").bind(newId2(), code, days, s(body.note, 100), ctx.actorId)
      );
    }
    stmts.push(auditStmt(db, ctx, {
      action: "vip.card.create",
      targetType: "vip_card",
      targetId: "-",
      after: { count, days },
      detail: `\u751F\u6210 ${count} \u5F20 ${days} \u5929\u5361\u5BC6`
    }));
    await userBatch(db, ctx, stmts);
    return json({ ok: true, data: { count, days, codes, batch_id: batchId, groups: groupNames } }, 201);
  }
  if (seg.length === 5 && seg[4] === "disable" && req.method === "POST") {
    const cardId = seg[3];
    if (!validId(cardId))
      return fail2("卡密 ID 无效", 400);
    const row = await db.prepare("SELECT id, code, status FROM admin_vip_cards WHERE id = ?").bind(cardId).first();
    if (!row)
      return fail2("卡密不存在", 404);
    if (row.status !== "unused")
      return fail2("只有未使用的卡密可以停用", 409, { code: "VIP_CARD_NOT_UNUSED" });
    await userBatch(db, ctx, [
      assertStmt(db, "EXISTS (SELECT 1 FROM admin_vip_cards WHERE id = ? AND status = 'unused')", [cardId]),
      db.prepare("UPDATE admin_vip_cards SET status = 'disabled' WHERE id = ? AND status = 'unused'").bind(cardId),
      auditStmt(db, ctx, { action: "vip.card.disable", targetType: "vip_card", targetId: cardId, before: { status: "unused" }, after: { status: "disabled" } })
    ]);
    return json({ ok: true, data: { id: cardId, status: "disabled" } });
  }
  return fail2("\u63A5\u53E3\u4E0D\u5B58\u5728", 404);
}
__name(superVipRoute, "superVipRoute");
var APP_CARD_BATCH_MAX = 300;
var APP_CARD_STOCK_MAX = 5e3;
var APP_CARD_TOTAL_MAX = 2e4;
// 1.4.72：VIP 到期后统一宽限 7 天（未激活卡密失活、购卡入口转公共地址都以这个天数为准）。
var VIP_GRACE_DAYS = 7;
function appCardCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const b = crypto.getRandomValues(new Uint8Array(16));
  return [...b].map((x) => chars[x % chars.length]).join("");
}
__name(appCardCode, "appCardCode");
async function vipExpiredOverGrace(db, userId) {
  const row = await db.prepare(
    "SELECT MAX(ends_at) AS until FROM admin_vip_activations WHERE user_id = ?"
  ).bind(userId).first();
  const until = row?.until;
  if (!until)
    return false;
  const gracePassed = await db.prepare(
    "SELECT 1 AS ok WHERE datetime(?) <= datetime('now', ?)"
  ).bind(until, `-${VIP_GRACE_DAYS} days`).first();
  return !!gracePassed;
}
__name(vipExpiredOverGrace, "vipExpiredOverGrace");
async function vipActiveNow(db, userId) {
  const row = await db.prepare(
    "SELECT 1 AS ok FROM admin_vip_activations WHERE user_id = ? AND datetime(ends_at) > datetime('now') LIMIT 1"
  ).bind(userId).first();
  return !!row;
}
__name(vipActiveNow, "vipActiveNow");
async function deactivateCardsForAdmin(db, userId) {
  const res = await db.prepare(
    `UPDATE app_cards SET status = 'inactive', inactive_reason = 'admin_vip_expired', inactive_at = CURRENT_TIMESTAMP
      WHERE admin_user_id = ? AND status = 'normal' AND manual_disabled = 0
        AND activated_at IS NULL AND used_at IS NULL
        AND (expires_at IS NULL OR datetime(expires_at) > datetime('now'))`
  ).bind(userId).run();
  return Number(res.meta?.changes || 0);
}
__name(deactivateCardsForAdmin, "deactivateCardsForAdmin");
async function restoreCardsForAdmin(db, userId) {
  const res = await db.prepare(
    `UPDATE app_cards SET status = 'normal', inactive_reason = '', restored_at = CURRENT_TIMESTAMP
      WHERE admin_user_id = ? AND status = 'inactive' AND inactive_reason = 'admin_vip_expired'
        AND manual_disabled = 0
        AND activated_at IS NULL AND used_at IS NULL
        AND (expires_at IS NULL OR datetime(expires_at) > datetime('now'))`
  ).bind(userId).run();
  return Number(res.meta?.changes || 0);
}
__name(restoreCardsForAdmin, "restoreCardsForAdmin");
function vipMs(value) {
  if (!value)
    return NaN;
  return Date.parse(sqliteTimeToIso(String(value)));
}
__name(vipMs, "vipMs");
function vipBeijingText(ms) {
  if (!Number.isFinite(ms))
    return "-";
  const d = new Date(ms + 8 * 3600 * 1e3);
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}
__name(vipBeijingText, "vipBeijingText");
async function vipNoticeEmail(db, userId) {
  try {
    const row = await db.prepare(
      "SELECT email FROM app_user_emails WHERE user_id = ? AND verified = 1 LIMIT 1"
    ).bind(userId).first();
    return row && row.email ? String(row.email) : null;
  } catch {
    return null;
  }
}
__name(vipNoticeEmail, "vipNoticeEmail");
async function claimVipMailSlot(db, kind, userId, bucket) {
  const key = `vip_mail:${kind}:${userId}:${bucket}`.slice(0, 180);
  try {
    const res = await db.prepare(
      "INSERT INTO app_settings(key,value,updated_at) VALUES(?,?,CURRENT_TIMESTAMP) ON CONFLICT(key) DO NOTHING"
    ).bind(key, new Date().toISOString()).run();
    return Number(res.meta?.changes || 0) > 0;
  } catch {
    return false;
  }
}
__name(claimVipMailSlot, "claimVipMailSlot");
function vipNoticeContent(kind, info) {
  const untilText = vipBeijingText(info.untilMs);
  const graceText = vipBeijingText(info.graceMs);
  const link = "https://admin.xingchi.work/#/vip";
  const wrap = (title, lines) => {
    const text = `您好，${info.name ? " " + info.name : ""}\n\n${lines.join("\n")}\n\n后台入口：${link}\n\n—— 星跃`;
    const html = `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;font-size:15px;line-height:1.7;color:#1f2937;padding:8px 4px">
  <p>您好${info.name ? "，" + info.name : ""}：</p>
  <p><b>${title}</b></p>
  ${lines.map((l) => `<p>${l}</p>`).join("")}
  <p style="margin-top:18px"><a href="${link}" style="color:#2563eb">${link}</a></p>
  <p style="color:#6b7280;font-size:13px">如已续费或不是本人操作，请忽略本邮件。此邮件由系统自动发送。</p>
</div>`;
    return { text, html };
  };
  if (kind === "expiring") {
    const subject = `星跃后台 VIP 将在 ${info.daysLeft} 天后到期`;
    const c = wrap(subject, [
      `到期时间：${untilText}（北京时间）`,
      "到期后：仍可登录和查看已有数据，但不能新建分组、不能新建 APP 卡密；已激活卡密的用户不受影响。",
      `到期后有 ${VIP_GRACE_DAYS} 天宽限期，宽限期到 ${graceText}；宽限期结束后，未激活卡密将失活，APP 上的购卡入口会转为公共地址。`,
      "续费后相关限制立即解除，未激活卡密恢复可用。"
    ]);
    return { subject, ...c };
  }
  if (kind === "expired") {
    const subject = "星跃后台 VIP 已到期（7 天宽限期内）";
    const c = wrap(subject, [
      `VIP 已于 ${untilText} 到期。`,
      `现在仍可登录和查看历史记录，但已不能新建分组或卡密；宽限期到 ${graceText}。`,
      "宽限期结束前续费，未激活卡密不会失活，购卡入口也不会转公共地址。"
    ]);
    return { subject, ...c };
  }
  if (kind === "deactivated") {
    const subject = `星跃后台 VIP 宽限期已过：${info.count} 张未激活卡密已失活`;
    const c = wrap(subject, [
      `宽限期已于 ${graceText} 结束。`,
      `本次有 ${info.count} 张未激活卡密失活，新用户暂时无法用这些卡密激活；已激活的用户不受影响。`,
      "续费后台 VIP 后，这些卡密会立即自动恢复。"
    ]);
    return { subject, ...c };
  }
  const subject = `星跃后台 VIP 已恢复：${info.count} 张卡密恢复可用`;
  const c = wrap(subject, [
    "后台 VIP 已重新有效，相关限制已解除。",
    info.count > 0 ? `${info.count} 张此前失活的未激活卡密已恢复，可继续发放和激活。` : "未激活卡密状态已检查。",
    "APP 上的购卡入口会恢复为你自己配置的地址。"
  ]);
  return { subject, ...c };
}
__name(vipNoticeContent, "vipNoticeContent");
async function sendVipNotice(db, env, userId, kind, info) {
  if (!env || !env.RESEND_API_KEY)
    return false;
  const email = await vipNoticeEmail(db, userId);
  if (!email)
    return false;
  const slot = kind === "deactivated" || kind === "restored" ? Math.floor(Date.now() / 864e5) : Math.floor((info.untilMs || Date.now()) / 864e5);
  if (!await claimVipMailSlot(db, kind, userId, slot))
    return false;
  const content = vipNoticeContent(kind, info);
  try {
    await sendAuthEmail(env, { to: email, subject: content.subject, html: content.html, text: content.text });
    return true;
  } catch {
    try {
      await db.prepare("DELETE FROM app_settings WHERE key = ?").bind(`vip_mail:${kind}:${userId}:${slot}`.slice(0, 180)).run();
    } catch {
    }
    return false;
  }
}
__name(sendVipNotice, "sendVipNotice");
async function runVipCardMaintenance(db, ctx, env) {
  const users = await db.prepare(
    `SELECT DISTINCT admin_user_id AS id FROM app_cards`
  ).all();
  let deactivated = 0, restored = 0;
  for (const u of users.results || []) {
    if (await vipActiveNow(db, u.id)) {
      const n = await restoreCardsForAdmin(db, u.id);
      restored += n;
      if (n > 0) {
        const until = (await vipStatus(db, u.id)).until;
        await sendVipNotice(db, env, u.id, "restored", { count: n, untilMs: vipMs(until), graceMs: vipMs(until) + VIP_GRACE_DAYS * 864e5 }).catch(() => {
        });
      }
    } else if (await vipExpiredOverGrace(db, u.id)) {
      const n = await deactivateCardsForAdmin(db, u.id);
      deactivated += n;
      if (n > 0) {
        const row = await db.prepare(
          "SELECT MAX(ends_at) AS until FROM admin_vip_activations WHERE user_id = ?"
        ).bind(u.id).first();
        const untilMs = vipMs(row?.until);
        await sendVipNotice(db, env, u.id, "deactivated", { count: n, untilMs, graceMs: untilMs + VIP_GRACE_DAYS * 864e5 }).catch(() => {
        });
      }
    }
  }
  if (deactivated || restored) {
    await db.prepare(
      "INSERT INTO admin_audit(action, detail) VALUES('app_cards.maintenance', ?)"
    ).bind(JSON.stringify({ deactivated, restored })).run().catch(() => {
    });
    await auditStmt(db, ctx || { actorId: "cron", effectiveId: null, requestId: "" }, {
      action: "app_cards.maintenance",
      targetType: "app_card",
      targetId: "-",
      after: { deactivated, restored },
      detail: "Cron\uFF1AVIP \u5230\u671F\u5931\u6D3B / \u7EED\u8D39\u6062\u590D"
    }).run().catch(() => {
    });
  }
  return { deactivated, restored };
}
__name(runVipCardMaintenance, "runVipCardMaintenance");
async function runVipExpiryReminders(db, env) {
  if (!env || !db)
    return { sent: 0 };
  let rows;
  try {
    rows = await db.prepare(
      `SELECT a.user_id AS id, MAX(a.ends_at) AS until, MIN(a.starts_at) AS started, u.username, u.display_name
         FROM admin_vip_activations a
         JOIN app_users u ON u.id = a.user_id
        GROUP BY a.user_id`
    ).all();
  } catch {
    return { sent: 0 };
  }
  const now = Date.now();
  let sent = 0;
  for (const u of rows.results || []) {
    const untilMs = vipMs(u.until);
    if (!Number.isFinite(untilMs))
      continue;
    const graceMs = untilMs + VIP_GRACE_DAYS * 864e5;
    const name = u.display_name || u.username || "";
    if (untilMs > now) {
      const daysLeft = Math.ceil((untilMs - now) / 864e5);
      const startedMs = vipMs(u.started);
      const freshGrant = Number.isFinite(startedMs) && now - startedMs < 864e5;
      if (!freshGrant && daysLeft <= VIP_GRACE_DAYS && await sendVipNotice(db, env, u.id, "expiring", { daysLeft, untilMs, graceMs, name }))
        sent += 1;
    } else if (now < graceMs) {
      if (await sendVipNotice(db, env, u.id, "expired", { untilMs, graceMs, name }))
        sent += 1;
    }
  }
  return { sent };
}
__name(runVipExpiryReminders, "runVipExpiryReminders");
async function userAppCardGroupsRoute(req, env, url, ctx) {
  const requiredTables = ["app_card_group_mappings", "app_card_group_admin_requests", "app_card_group_mapping_history"];
  let present;
  try {
    const result = await env.DB.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name IN (?, ?, ?)"
    ).bind(...requiredTables).all();
    present = new Set((result?.results || []).map((row) => row.name));
  } catch {
    return fail2("\u5361\u5BC6\u5206\u7EC4\u914D\u7F6E\u6682\u4E0D\u53EF\u7528\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5", 503, { code: "CARD_GROUP_SCHEMA_CHECK_UNAVAILABLE" });
  }
  if (requiredTables.some((name) => !present.has(name))) {
    return fail2("\u5361\u5BC6\u5206\u7EC4\u529F\u80FD\u5C1A\u672A\u542F\u7528\uFF0C\u73B0\u6709\u5361\u5BC6\u548C\u5206\u7EC4\u4E0D\u53D7\u5F71\u54CD", 503, {
      code: "CARD_GROUP_SCHEMA_NOT_READY",
      missing: requiredTables.filter((name) => !present.has(name))
    });
  }
  const storage = createCardGroupD1Adapter({
    db: env.DB,
    resolveAccess: async (adminId) => ({
      canRead: adminId === ctx.effectiveId,
      // The outer Worker authorization adapter has already checked the live
      // VIP/trial state and delegated scope. The D1 batch repeats the final
      // activation/scope guard atomically before any mapping write.
      canWrite: adminId === ctx.effectiveId && ctx.appAuthorization?.allowed === true
    })
  });
  const service = createCardGroupAdminService({ storage });
  const handler = createCardGroupAdminHandler({
    service,
    resolveSession: async () => ({
      ...ctx,
      isSuperAdmin: ctx.isSuper === true && ctx.actorId === ctx.effectiveId
    })
  });
  try {
    return await handler(req);
  } catch {
    return fail2("\u5361\u5BC6\u5206\u7EC4\u914D\u7F6E\u6682\u65F6\u4E0D\u53EF\u7528\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5", 503, { code: "CARD_GROUP_SERVICE_UNAVAILABLE" });
  }
}
__name(userAppCardGroupsRoute, "userAppCardGroupsRoute");
async function superAppCardOwnerTransferRoute(req, env, url, ctx) {
  const match = url.pathname.match(/^\/api\/super\/app-cards\/([A-Za-z0-9_-]{1,80})\/transfer-owner$/);
  if (!match || req.method !== "POST")
    return fail2("\u63A5\u53E3\u4E0D\u5B58\u5728", 404);
  if (!ctx || ctx.isSuper !== true || ctx.legacy === true || ctx.actorId !== ctx.effectiveId || !validId(ctx.actorId) || !validId(ctx.effectiveId) || !validId(ctx.requestId) || !validId(ctx.session?.id)) {
    return fail2("\u9700\u8981\u672C\u4EBA\u767B\u5F55\u7684\u8D85\u7EA7\u7BA1\u7406\u5458\u4F1A\u8BDD", 403);
  }
  let body;
  try {
    const raw = await req.text();
    if (new TextEncoder().encode(raw).byteLength > 8192) {
      return fail2("\u8BF7\u6C42\u5185\u5BB9\u8FC7\u5927", 413, { code: "REQUEST_TOO_LARGE" });
    }
    body = JSON.parse(raw);
  } catch {
    return fail2("\u8BF7\u6C42\u683C\u5F0F\u65E0\u6548", 400, { code: "INVALID_JSON" });
  }
  const targetAdminId = s(body?.target_admin_id, 128);
  const idempotencyKey = req.headers.get("idempotency-key")?.trim() || "";
  if (!validId(targetAdminId))
    return fail2("\u76EE\u6807\u7BA1\u7406\u5458\u65E0\u6548", 400, { code: "INVALID_TARGET_ADMIN" });
  if (!/^[A-Za-z0-9._:-]{8,128}$/.test(idempotencyKey)) {
    return fail2("\u7F3A\u5C11\u6709\u6548\u5E42\u7B49\u952E", 400, { code: "IDEMPOTENCY_KEY_REQUIRED" });
  }
  try {
    const adapter = createCardOwnerTransferAdapter({ db: env.DB });
    const result = await adapter.transfer({
      actorId: ctx.actorId,
      sessionId: ctx.session.id,
      requestId: ctx.requestId,
      idempotencyKey,
      cardId: match[1],
      targetAdminId
    });
    if (!result?.ok) {
      const status = result?.status || 503;
      return fail2("\u5361\u5BC6\u5F52\u5C5E\u8F6C\u79FB\u672A\u5B8C\u6210", status, { code: result?.code || "OWNER_TRANSFER_FAILED", ...result?.missing ? { missing: result.missing } : {} });
    }
    return json({ ok: true, data: result });
  } catch {
    return fail2("\u5361\u5BC6\u5F52\u5C5E\u8F6C\u79FB\u670D\u52A1\u6682\u4E0D\u53EF\u7528", 503, { code: "OWNER_TRANSFER_SERVICE_UNAVAILABLE" });
  }
}
__name(superAppCardOwnerTransferRoute, "superAppCardOwnerTransferRoute");
async function superAppCardGroupHistoryRoute(req, env, url, ctx) {
  const db = env.DB;
  const seg = url.pathname.split("/").filter(Boolean);
  const cardId = s(seg[3], 128);
  const adminId = s(url.searchParams.get("admin_id"), 128);
  const limit = url.searchParams.has("limit") ? Number(url.searchParams.get("limit")) : 50;
  const cursorValues = url.searchParams.getAll("cursor");
  const cursor = cursorValues.length === 1 ? cursorValues[0] : null;
  if (seg.length !== 6 || seg[2] !== "app-cards" || seg[4] !== "groups" || seg[5] !== "history" || !validId(cardId) || !validId(adminId) || !Number.isInteger(limit) || limit < 1 || limit > 100 || cursorValues.length > 1 || cursor !== null && (!cursor || cursor.length > 512)) {
    return fail2("\u5361\u5BC6\u6216\u7BA1\u7406\u5458\u67E5\u8BE2\u8303\u56F4\u65E0\u6548", 400, { code: "INVALID_CARD_GROUP_HISTORY_SCOPE" });
  }
  if (!ctx || ctx.isSuper !== true || ctx.legacy || ctx.actorId !== ctx.effectiveId) {
    return fail2("\u9700\u8981\u672C\u4EBA\u767B\u5F55\u7684\u8D85\u7EA7\u7BA1\u7406\u5458\u4F1A\u8BDD", 403);
  }
  const requiredTables = ["app_card_group_mappings", "app_card_group_admin_requests", "app_card_group_mapping_history"];
  try {
    const present = await db.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name IN (?, ?, ?)"
    ).bind(...requiredTables).all();
    const names = new Set((present?.results || []).map((row) => row.name));
    if (requiredTables.some((name) => !names.has(name))) {
      return fail2("\u5361\u5BC6\u5206\u7EC4\u5386\u53F2\u529F\u80FD\u5C1A\u672A\u542F\u7528", 503, {
        code: "CARD_GROUP_SCHEMA_NOT_READY",
        missing: requiredTables.filter((name) => !names.has(name))
      });
    }
  } catch {
    return fail2("\u5361\u5BC6\u5206\u7EC4\u5386\u53F2\u6682\u4E0D\u53EF\u7528", 503, { code: "CARD_GROUP_SCHEMA_CHECK_UNAVAILABLE" });
  }
  try {
    await db.batch([auditStmt(db, ctx, {
      action: "app_card_groups.history.super_read",
      targetType: "app_card",
      targetId: cardId,
      after: { admin_user_id: adminId, limit, cursor_present: cursor !== null },
      detail: "\u8D85\u7EA7\u7BA1\u7406\u5458\u8DE8\u7BA1\u7406\u5458\u8BFB\u53D6\u5361\u5BC6\u5206\u7EC4\u5173\u8054\u5386\u53F2"
    })]);
  } catch {
    return fail2("\u5386\u53F2\u67E5\u8BE2\u5BA1\u8BA1\u6682\u4E0D\u53EF\u7528", 503, { code: "CARD_GROUP_HISTORY_AUDIT_UNAVAILABLE" });
  }
  const storage = createCardGroupD1Adapter({
    db,
    resolveAccess: async () => ({ canRead: true, canWrite: false, isSuperAdmin: true })
  });
  const service = createCardGroupAdminService({ storage });
  const result = await service.getHistory({ adminId, cardId, limit, cursor });
  if (!result.ok)
    return fail2("\u5361\u5BC6\u5206\u7EC4\u5386\u53F2\u8BFB\u53D6\u5931\u8D25", result.status || 503, { code: result.code || "CARD_GROUP_HISTORY_UNAVAILABLE" });
  return json({ ok: true, data: {
    admin_user_id: adminId,
    card_id: cardId,
    events: result.events,
    next_cursor: result.nextCursor
  } });
}
__name(superAppCardGroupHistoryRoute, "superAppCardGroupHistoryRoute");
async function ensureAppGroupForConvGroup(db, adminId, convGroup) {
  const name = s(convGroup.name, 40);
  let row = await db.prepare(
    "SELECT id FROM app_groups WHERE admin_user_id = ? AND name = ? LIMIT 1"
  ).bind(adminId, name).first();
  if (!row) {
    const id = "ag-" + newId2().slice(0, 10);
    await db.prepare(
      "INSERT INTO app_groups(id, admin_user_id, name, mode, sort, enabled, conv_group_id) VALUES(?,?,?,?,50,1,?)"
    ).bind(id, adminId, name, "card", convGroup.id).run();
    row = { id };
  } else {
    await db.prepare(
      "UPDATE app_groups SET conv_group_id = COALESCE(conv_group_id, ?) WHERE id = ?"
    ).bind(convGroup.id, row.id).run().catch(() => {});
  }
  const items = await db.prepare(
    "SELECT uri, name FROM admin_node_group_items WHERE group_id = ? LIMIT 500"
  ).bind(convGroup.id).all().catch(() => ({ results: [] }));
  for (const it of items.results || []) {
    if (!it.uri) continue;
    await db.prepare(
      "INSERT OR IGNORE INTO app_group_node_items(group_id, uri, name) VALUES(?,?,?)"
    ).bind(row.id, it.uri, s(it.name, 120)).run().catch(() => {});
  }
  return row.id;
}
async function userAppCardsRoute(req, env, url, ctx) {
  const db = env.DB;
  const seg = url.pathname.split("/").filter(Boolean);
  if (url.pathname === "/api/user/app-cards/lookup" && req.method === "POST") {
    const body = await readJson(req);
    const code = s(body.code, 40).toUpperCase();
    if (!/^[A-Z0-9]{8,24}$/.test(code))
      return fail2("卡密格式不正确", 400);
    const card = await db.prepare(
      `SELECT id, code, days, status, manual_disabled, activated_at, used_at, expires_at, inactive_reason, created_at
         FROM app_cards WHERE code = ? AND admin_user_id = ?`
    ).bind(code, ctx.effectiveId).first();
    if (!card)
      return fail2("卡密不存在或不属于当前管理员", 404);
    const ent = await db.prepare(
      `SELECT COUNT(*) AS total,
              SUM(CASE WHEN status = 'active' AND datetime(expires_at) > datetime('now') THEN 1 ELSE 0 END) AS active_devices
         FROM app_entitlements WHERE card_id = ? AND admin_user_id = ?`
    ).bind(card.id, ctx.effectiveId).first();
    const mappings = await db.prepare(
      `SELECT g.id, g.name, g.mode, g.enabled
         FROM app_card_group_mappings m
         JOIN app_groups g ON g.id = m.group_id AND g.admin_user_id = m.admin_user_id
        WHERE m.card_id = ? AND m.admin_user_id = ? AND m.status = 'active'
        ORDER BY g.sort ASC, g.created_at ASC`
    ).bind(card.id, ctx.effectiveId).all();
    const groups = [];
    for (const g of mappings.results || []) {
      const nodes = await db.prepare(
        `SELECT n.id, n.name, n.protocol, n.enabled,
                COALESCE(l.state, 'ok') AS lifecycle_state,
                COALESCE(ova.override_value, '1') AS app_visible,
                s.name AS source_name, s.enabled AS source_enabled
           FROM app_group_sources gs
           JOIN subscription_sources s ON s.id = gs.source_id
           JOIN node_records n ON n.source_id = s.id
           LEFT JOIN node_lifecycle l ON l.node_id = n.id
           LEFT JOIN node_overrides ova ON ova.user_id = ? AND ova.node_id = n.id AND ova.field_name = 'app_visible'
          WHERE gs.group_id = ?
          ORDER BY n.name ASC LIMIT 200`
      ).bind(ctx.effectiveId, g.id).all();
      const list = (nodes.results || []).map((n) => ({
        name: n.name,
        protocol: n.protocol,
        enabled: Number(n.enabled) === 1,
        lifecycle_state: n.lifecycle_state,
        app_visible: String(n.app_visible) !== "0",
        source_name: n.source_name,
        source_enabled: Number(n.source_enabled) === 1
      }));
      groups.push({
        id: g.id,
        name: g.name,
        mode: g.mode,
        enabled: Number(g.enabled) === 1,
        node_count: list.length,
        stale_count: list.filter((n) => n.lifecycle_state === "stale" || n.lifecycle_state === "disabled").length,
        hidden_count: list.filter((n) => !n.app_visible).length,
        nodes: list
      });
    }
    await auditStmt(db, ctx, {
      action: "app_card.lookup",
      targetType: "app_card",
      targetId: card.id,
      after: { groups: groups.length },
      detail: `按卡密查询分组（${String(code).slice(0, 4)}****）`
    }).run().catch(() => {
    });
    return json({
      ok: true,
      data: {
        card: {
          id: card.id, code: card.code, days: Number(card.days) || 0, status: card.status,
          manual_disabled: Number(card.manual_disabled) === 1,
          activated_at: card.activated_at, used_at: card.used_at, expires_at: card.expires_at,
          inactive_reason: card.inactive_reason, created_at: card.created_at
        },
        devices: { total: Number(ent?.total || 0), active: Number(ent?.active_devices || 0) },
        groups,
        batch_id: card.batch_id || null,
        star_groups: ((await db.prepare(
          `SELECT g.name FROM app_card_group_mappings m
             JOIN app_groups g ON g.id = m.group_id AND g.admin_user_id = m.admin_user_id
            WHERE m.card_id = ? AND m.status = 'active'`
        ).bind(card.id).all().catch(() => ({ results: [] }))).results || []).map((g) => g.name)
      }
    });
  }
  if (seg.length === 3 && req.method === "GET") {
    const st = s(url.searchParams.get("status"), 20);
    const from = s(url.searchParams.get("from"), 20);
    const to = s(url.searchParams.get("to"), 20);
    const trashOnly = url.searchParams.get("trash") === "1";
    let sql = `SELECT id, code, days, status, inactive_reason, inactive_at, restored_at, manual_disabled,
                      activated_at, used_at, created_at, batch_id, deleted_at, max_devices, note, pinned, label, label_color,
                      (SELECT COUNT(*) FROM app_entitlements e WHERE e.card_id = app_cards.id AND e.status = 'active'
                         AND datetime(e.expires_at) > datetime('now')) AS bound_count
                 FROM app_cards WHERE admin_user_id = ? AND ` + (trashOnly ? "deleted_at IS NOT NULL" : "deleted_at IS NULL");
    const binds = [ctx.effectiveId];
    if (["normal", "inactive", "used"].includes(st)) {
      sql += " AND status = ?";
      binds.push(st);
    }
    if (st === "unactivated")
      sql += " AND activated_at IS NULL AND used_at IS NULL";
    if (from) {
      sql += " AND datetime(created_at) >= datetime(?)";
      binds.push(from);
    }
    if (to) {
      sql += " AND datetime(created_at) <= datetime(?)";
      binds.push(to);
    }
    sql += " ORDER BY pinned DESC, created_at DESC LIMIT 500";
    const rows3 = await db.prepare(sql).bind(...binds).all();
    const stats = (() => {
      const map = new Map();
      for (const row of rows3.results || []) {
        const key = String(row.status || "normal");
        map.set(key, (map.get(key) || 0) + 1);
      }
      return { results: [...map.entries()].map(([status, n]) => ({ status, n })) };
    })();
    const mapRows = await db.prepare(
      `SELECT m.card_id, g.name FROM app_card_group_mappings m
         JOIN app_groups g ON g.id = m.group_id AND g.admin_user_id = m.admin_user_id
        WHERE m.admin_user_id = ? AND m.status = 'active'`
    ).bind(ctx.effectiveId).all().catch(() => ({ results: [] }));
    const groupMap = /* @__PURE__ */ new Map();
    for (const m of mapRows.results || []) {
      if (!groupMap.has(m.card_id)) groupMap.set(m.card_id, []);
      groupMap.get(m.card_id).push(m.name);
    }
    const withGroups = (rows3.results || []).map((r) => ({ ...r, groups: groupMap.get(r.id) || [] }));
    return json({ ok: true, data: withGroups, stats: stats.results || [] });
  }
  if (seg.length === 3 && req.method === "POST") {
    const body = await readJson(req);
    const count = num(body.count, 1);
    const days = num(body.days, 30);
    if (!Number.isInteger(count) || count < 1 || count > APP_CARD_BATCH_MAX)
      return fail2(`\u5355\u6B21\u6700\u591A ${APP_CARD_BATCH_MAX} \u5F20`, 400);
    if (!Number.isInteger(days) || days < 1 || days > VIP_MAX_DAYS)
      return fail2("\u5929\u6570\u5FC5\u987B\u662F 1-3650 \u7684\u6574\u6570", 400);
    const total = await db.prepare("SELECT COUNT(*) AS n FROM app_cards WHERE admin_user_id = ?").bind(ctx.effectiveId).first();
    if (Number(total?.n || 0) + count > APP_CARD_TOTAL_MAX)
      return fail2(`\u603B\u8BB0\u5F55\u4E0A\u9650 ${APP_CARD_TOTAL_MAX} \u5F20`, 409);
    const stock = await db.prepare(
      "SELECT COUNT(*) AS n FROM app_cards WHERE admin_user_id = ? AND status='normal' AND activated_at IS NULL AND used_at IS NULL"
    ).bind(ctx.effectiveId).first();
    if (Number(stock?.n || 0) + count > APP_CARD_STOCK_MAX)
      return fail2(`\u672A\u6FC0\u6D3B\u5E93\u5B58\u4E0A\u9650 ${APP_CARD_STOCK_MAX} \u5F20`, 409);
    const codes = [];
    const stmts = [
      // Re-check both capacity limits inside the same D1 batch as the inserts.
      // The earlier SELECTs provide friendly messages; these assertions close
      // the concurrent-request window so two batches cannot both overfill stock.
      assertStmt(
        db,
        "(SELECT COUNT(*) FROM app_cards WHERE admin_user_id = ?) + ? <= ?",
        [ctx.effectiveId, count, APP_CARD_TOTAL_MAX]
      ),
      assertStmt(
        db,
        "(SELECT COUNT(*) FROM app_cards WHERE admin_user_id = ? AND status='normal' AND activated_at IS NULL AND used_at IS NULL) + ? <= ?",
        [ctx.effectiveId, count, APP_CARD_STOCK_MAX]
      )
    ];
    const batchId = newId2().slice(0, 12);
    const requestedGroups = Array.isArray(body.group_ids) ? body.group_ids.slice(0, 20) : [];
    const appGroupIds = [];
    const groupNames = [];
    for (const rawId of requestedGroups) {
      const cg = await convGroupOwned(db, ctx.effectiveId, s(rawId, 40));
      if (!cg || Number(cg.is_default) === 1) continue;
      appGroupIds.push(await ensureAppGroupForConvGroup(db, ctx.effectiveId, cg));
      groupNames.push(cg.name);
    }
    const maxDevices = Math.max(1, Math.min(3, Number(body.max_devices) || 1));
    for (let i = 0; i < count; i++) {
      const code = appCardCode();
      codes.push(code);
      const cardId = newId2();
      stmts.push(
        db.prepare("INSERT INTO app_cards(id, code, admin_user_id, days, expires_at, batch_id, max_devices) VALUES(?,?,?,?,datetime('now', ?),?,?)").bind(cardId, code, ctx.effectiveId, days, `+${Math.max(days * 2, 365)} days`, batchId, maxDevices)
      );
      for (const agid of appGroupIds) {
        stmts.push(
          db.prepare("INSERT INTO app_card_group_mappings(id, card_id, admin_user_id, group_id, status, removed_at) VALUES(?,?,?,?,'active',NULL) ON CONFLICT(admin_user_id, card_id, group_id) DO UPDATE SET status='active', removed_at=NULL, updated_at=CURRENT_TIMESTAMP").bind(newId2(), cardId, ctx.effectiveId, agid)
        );
      }
    }
    stmts.push(auditStmt(db, ctx, {
      action: "app_card.create",
      targetType: "app_card",
      targetId: "-",
      after: { count, days },
      detail: `\u751F\u6210 ${count} \u5F20 APP \u5361\u5BC6`
    }));
    try {
      await userBatch(db, ctx, stmts);
    } catch (e) {
      if (/assert-failed|malformed JSON/i.test(String(e?.message || ""))) {
        return fail2("\u5361\u5BC6\u5E93\u5B58\u6216\u603B\u8BB0\u5F55\u5BB9\u91CF\u521A\u521A\u53D1\u751F\u53D8\u5316\uFF0C\u8BF7\u5237\u65B0\u540E\u91CD\u8BD5", 409, { code: "APP_CARD_CAPACITY_CHANGED" });
      }
      throw e;
    }
    return json({ ok: true, data: { count, days, codes } }, 201);
  }
  if (seg.length === 4 && req.method === "DELETE") {
    const id = s(seg[3], 80);
    const card = await db.prepare("SELECT id, status, activated_at, used_at, deleted_at FROM app_cards WHERE id = ? AND admin_user_id = ?").bind(id, ctx.effectiveId).first();
    if (!card)
      return fail2("\u5361\u5BC6\u4E0D\u5B58\u5728", 404);
    if (card.deleted_at)
      return json({ ok: true, data: { id, already: true } });
    await userBatch(db, ctx, [
      db.prepare("UPDATE app_cards SET deleted_at = CURRENT_TIMESTAMP WHERE id = ? AND admin_user_id = ?").bind(id, ctx.effectiveId),
      db.prepare("UPDATE app_card_group_mappings SET status = 'removed', removed_at = CURRENT_TIMESTAMP WHERE card_id = ? AND admin_user_id = ?").bind(id, ctx.effectiveId),
      db.prepare("UPDATE app_entitlements SET status = 'revoked', purge_at = datetime('now', '+1 hour') WHERE card_id = ? AND admin_user_id = ? AND status = 'active'").bind(id, ctx.effectiveId),
      auditStmt(db, ctx, {
        action: "app_card.delete",
        targetType: "app_card",
        targetId: id,
        before: { status: card.status },
        after: { deleted: true }
      })
    ]);
    return json({ ok: true, data: { id, deleted: true, restore_days: 15 } });
  }
  if (seg.length === 5 && seg[4] === "restore" && req.method === "POST") {
    const id = s(seg[3], 80);
    const card = await db.prepare("SELECT id, deleted_at FROM app_cards WHERE id = ? AND admin_user_id = ?").bind(id, ctx.effectiveId).first();
    if (!card) return fail2("\u5361\u5BC6\u4E0D\u5B58\u5728", 404);
    await db.prepare("UPDATE app_cards SET deleted_at = NULL WHERE id = ?").bind(id).run();
    return json({ ok: true, data: { id, restored: true } });
  }
  if (seg.length === 5 && seg[4] === "purge" && req.method === "DELETE") {
    const id = s(seg[3], 80);
    const card = await db.prepare("SELECT id, deleted_at FROM app_cards WHERE id = ? AND admin_user_id = ?").bind(id, ctx.effectiveId).first();
    if (!card) return fail2("\u5361\u5BC6\u4E0D\u5B58\u5728", 404);
    if (!card.deleted_at) return fail2("\u8BF7\u5148\u5220\u9664\u5230\u56DE\u6536\u7AD9\u518D\u5F7B\u5E95\u5220\u9664", 409);
    await userBatch(db, ctx, [
      db.prepare("DELETE FROM app_card_group_mappings WHERE card_id = ? AND admin_user_id = ?").bind(id, ctx.effectiveId),
      db.prepare("DELETE FROM app_cards WHERE id = ? AND admin_user_id = ?").bind(id, ctx.effectiveId),
      auditStmt(db, ctx, { action: "app_card.purge", targetType: "app_card", targetId: id, after: { purged: true } })
    ]);
    return json({ ok: true, data: { id, purged: true } });
  }
  if (seg.length === 4 && seg[3] === "groups" && req.method === "POST") {
    const body = await readJson(req);
    const cardIds = Array.isArray(body.card_ids) ? [...new Set(body.card_ids.filter((x) => typeof x === "string"))].slice(0, 500) : [];
    const groupIds = Array.isArray(body.group_ids) ? [...new Set(body.group_ids.filter((x) => typeof x === "string"))].slice(0, 20) : [];
    if (!cardIds.length) return fail2("\u8BF7\u5148\u9009\u62E9\u5361\u5BC6", 400);
    const owned = await db.prepare(
      "SELECT id FROM app_cards WHERE admin_user_id = ? AND id IN (" + cardIds.map(() => "?").join(",") + ")"
    ).bind(ctx.effectiveId, ...cardIds).all();
    const ownedIds = new Set((owned.results || []).map((r) => r.id));
    if (!ownedIds.size) return fail2("\u5361\u5BC6\u4E0D\u5B58\u5728", 404);
    const appGroupIds = [];
    for (const gid of groupIds) {
      const cg = await convGroupOwned(db, ctx.effectiveId, gid);
      if (!cg || Number(cg.is_default) === 1) continue;
      appGroupIds.push(await ensureAppGroupForConvGroup(db, ctx.effectiveId, cg));
    }
    let changed = 0;
    for (const cid of ownedIds) {
      await db.prepare("UPDATE app_card_group_mappings SET status = 'removed', removed_at = CURRENT_TIMESTAMP WHERE card_id = ? AND admin_user_id = ? AND status = 'active'").bind(cid, ctx.effectiveId).run().catch(() => {
      });
      for (const agid of appGroupIds) {
        await db.prepare(
          "INSERT INTO app_card_group_mappings(id, card_id, admin_user_id, group_id, status, removed_at) VALUES(?,?,?,?,'active',NULL) " +
          "ON CONFLICT(admin_user_id, card_id, group_id) DO UPDATE SET status='active', removed_at=NULL, updated_at=CURRENT_TIMESTAMP"
        ).bind(newId2(), cid, ctx.effectiveId, agid).run().catch(() => {
        });
      }
      changed++;
    }
    await bumpAppCatalogForAdmin(db, ctx.effectiveId, { card_groups_changed: true });
    return json({ ok: true, data: { cards: changed, groups: appGroupIds.length } });
  }
  if (seg.length === 5 && seg[4] === "disable" && req.method === "POST") {
    const id = s(seg[3], 80);
    const body = await readJson(req, { allowEmpty: true });
    const card = await db.prepare("SELECT id, status, activated_at, used_at FROM app_cards WHERE id = ? AND admin_user_id = ?").bind(id, ctx.effectiveId).first();
    if (!card)
      return fail2("\u5361\u5BC6\u4E0D\u5B58\u5728", 404);
    const catalogPlan = card.activated_at || card.used_at || card.status === "used" ? await appCatalogAdminGroupsEventPlan(db, ctx.effectiveId, { card_disabled: true, card_id: id }) : null;
    await userBatch(db, ctx, [
      ...catalogPlan ? [catalogPlan.guard] : [],
      db.prepare("UPDATE app_cards SET manual_disabled = 1, status = CASE WHEN status='normal' THEN 'inactive' ELSE status END, inactive_reason = CASE WHEN status='normal' THEN 'manual' ELSE inactive_reason END WHERE id = ? AND admin_user_id = ?").bind(id, ctx.effectiveId),
      ...catalogPlan?.statements || [],
      auditStmt(db, ctx, {
        action: "app_card.disable",
        targetType: "app_card",
        targetId: id,
        before: { status: card.status },
        after: { manual_disabled: 1 },
        reason: s(body.reason, 200)
      })
    ]);
    return json({ ok: true, data: { id, disabled: true } });
  }
  if (seg.length === 5 && seg[4] === "note" && ["PUT", "POST"].includes(req.method)) {
    const id = s(seg[3], 80);
    const body = await readJson(req);
    const owner = await db.prepare("SELECT id FROM app_cards WHERE id = ? AND admin_user_id = ?").bind(id, ctx.effectiveId).first();
    if (!owner) return fail2("\u5361\u5BC6\u4E0D\u5B58\u5728", 404);
    const note = s(body.note, 60);
    await db.prepare("UPDATE app_cards SET note = ? WHERE id = ? AND admin_user_id = ?").bind(note, id, ctx.effectiveId).run();
    return json({ ok: true, data: { id, note } });
  }
  if (seg.length === 5 && seg[4] === "groups" && req.method === "GET") {
    const id = s(seg[3], 80);
    const owner = await db.prepare("SELECT id FROM app_cards WHERE id = ? AND admin_user_id = ?").bind(id, ctx.effectiveId).first();
    if (!owner) return fail2("\u5361\u5BC6\u4E0D\u5B58\u5728", 404);
    const rows = await db.prepare(
      "SELECT g.id, g.name, g.conv_group_id FROM app_card_group_mappings m " +
      "JOIN app_groups g ON g.id = m.group_id AND g.admin_user_id = m.admin_user_id " +
      "WHERE m.card_id = ? AND m.admin_user_id = ? AND m.status = 'active' ORDER BY g.name"
    ).bind(id, ctx.effectiveId).all().catch(() => ({ results: [] }));
    const groups = [];
    for (const g of rows.results || []) {
      let nodes = [];
      if (g.conv_group_id) {
        const nr = await db.prepare(
          "SELECT uri, name FROM admin_node_group_items WHERE group_id = ? ORDER BY added_at DESC LIMIT 100"
        ).bind(g.conv_group_id).all().catch(() => ({ results: [] }));
        nodes = (nr.results || []).map((n) => ({ name: n.name || "", uri: n.uri || "" }));
      }
      groups.push({ id: g.id, name: g.name, node_count: nodes.length, nodes: nodes.slice(0, 30) });
    }
    return json({ ok: true, data: groups });
  }
  if (seg.length === 5 && seg[4] === "devices" && req.method === "GET") {
    const id = s(seg[3], 80);
    const owner = await db.prepare("SELECT id FROM app_cards WHERE id = ? AND admin_user_id = ?").bind(id, ctx.effectiveId).first();
    if (!owner) return fail2("\u5361\u5BC6\u4E0D\u5B58\u5728", 404);
    const rows = await db.prepare(
      "SELECT id, device_id, status, starts_at, expires_at FROM app_entitlements WHERE card_id = ? AND admin_user_id = ? ORDER BY created_at DESC LIMIT 50"
    ).bind(id, ctx.effectiveId).all().catch(() => ({ results: [] }));
    return json({ ok: true, data: rows.results || [] });
  }
  if (seg.length === 5 && seg[4] === "unbind" && req.method === "POST") {
    const id = s(seg[3], 80);
    const body = await readJson(req);
    const deviceId = s(body.device_id, 80);
    const all = body.all === true;
    const owner = await db.prepare("SELECT id FROM app_cards WHERE id = ? AND admin_user_id = ?").bind(id, ctx.effectiveId).first();
    if (!owner) return fail2("\u5361\u5BC6\u4E0D\u5B58\u5728", 404);
    if (all) {
      await userBatch(db, ctx, [
        db.prepare("UPDATE app_entitlements SET status = 'revoked', purge_at = datetime('now', '+10 minutes') WHERE card_id = ? AND admin_user_id = ? AND status = 'active'").bind(id, ctx.effectiveId),
        auditStmt(db, ctx, { action: "app_card.unbind_all", targetType: "app_card", targetId: id })
      ]);
      return json({ ok: true, data: { id, unbound_all: true } });
    }
    await userBatch(db, ctx, [
      db.prepare("UPDATE app_entitlements SET status = 'revoked', purge_at = datetime('now', '+10 minutes') WHERE card_id = ? AND admin_user_id = ? AND device_id = ? AND status = 'active'").bind(id, ctx.effectiveId, deviceId),
      auditStmt(db, ctx, { action: "app_card.unbind", targetType: "app_card", targetId: id, after: { device_id: deviceId } })
    ]);
    return json({ ok: true, data: { id, device_id: deviceId, unbound: true } });
  }
  if (seg.length === 5 && seg[4] === "meta" && req.method === "POST") {
    const id = s(seg[3], 80);
    const body = await readJson(req);
    const owner = await db.prepare("SELECT id FROM app_cards WHERE id = ? AND admin_user_id = ?").bind(id, ctx.effectiveId).first();
    if (!owner) return fail2("\u5361\u5BC6\u4E0D\u5B58\u5728", 404);
    const pinned = body.pinned === true ? 1 : 0;
    const label = s(body.label, 20);
    const color = ["red", "orange", "blue", "green", "purple", "gray"].includes(s(body.label_color, 12)) ? s(body.label_color, 12) : "blue";
    await db.prepare("UPDATE app_cards SET pinned = ?, label = ?, label_color = ? WHERE id = ? AND admin_user_id = ?")
      .bind(pinned, label, color, id, ctx.effectiveId).run();
    return json({ ok: true, data: { id, pinned, label, label_color: color } });
  }
  if (seg.length === 5 && seg[4] === "enable" && req.method === "POST") {
    const id = s(seg[3], 80);
    const card = await db.prepare("SELECT id, status, manual_disabled, inactive_reason FROM app_cards WHERE id = ? AND admin_user_id = ?").bind(id, ctx.effectiveId).first();
    if (!card) return fail2("\u5361\u5BC6\u4E0D\u5B58\u5728", 404);
    await userBatch(db, ctx, [
      db.prepare(
        "UPDATE app_cards SET manual_disabled = 0, " +
        "status = CASE WHEN status = 'inactive' AND inactive_reason = 'manual' THEN 'normal' ELSE status END, " +
        "inactive_reason = CASE WHEN inactive_reason = 'manual' THEN NULL ELSE inactive_reason END " +
        "WHERE id = ? AND admin_user_id = ?"
      ).bind(id, ctx.effectiveId),
      auditStmt(db, ctx, { action: "app_card.enable", targetType: "app_card", targetId: id, before: { manual_disabled: Number(card.manual_disabled) }, after: { manual_disabled: 0 } })
    ]);
    return json({ ok: true, data: { id, enabled: true } });
  }
  if (seg.length === 4 && seg[3] === "events" && req.method === "GET") {
    const rows3 = await db.prepare(
      `SELECT e.action, e.detail, e.device_id, e.created_at, c.code
         FROM app_card_events e JOIN app_cards c ON c.id = e.card_id
        WHERE e.admin_user_id = ? ORDER BY e.created_at DESC LIMIT 300`
    ).bind(ctx.effectiveId).all();
    return json({ ok: true, data: rows3.results || [] });
  }
  return fail2("\u63A5\u53E3\u4E0D\u5B58\u5728", 404);
}
__name(userAppCardsRoute, "userAppCardsRoute");
var LIFECYCLE_FIRST_DAYS = 30;
var LIFECYCLE_INTERVAL_DAYS = 15;
var LIFECYCLE_FAIL_STREAK = 3;
var LIFECYCLE_OBSERVE_DAYS = 7;
async function sendStaleNodesNotice(db, env, adminId, items) {
  if (!env || !env.RESEND_API_KEY || !items || !items.length)
    return false;
  const email = await vipNoticeEmail(db, adminId);
  if (!email)
    return false;
  const bucket = Math.floor(Date.now() / 864e5);
  if (!await claimVipMailSlot(db, "node_stale", adminId, bucket))
    return false;
  const delText = vipBeijingText(Date.now() + 30 * 864e5);
  const list = items.slice(0, 20).map((x) => `- ${x.name || "未命名节点"}`).join("\n");
  const subject = `星跃后台：${items.length} 个节点已停止下发，30 天后自动清理`;
  const text = `您好，\n\n以下节点连续多次检查均不在订阅中，已被标记失效并停止下发到 APP：\n${list}${items.length > 20 ? `\n…等共 ${items.length} 个` : ""}\n\n如果 ${delText} 前仍未恢复，这些节点记录会被自动删除（订阅源会保留）。\n\n处理建议：检查订阅源是否正常，在后台重新同步；确认已失效可以忽略本邮件。\n\n—— 星跃`;
  const html = `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;font-size:15px;line-height:1.7;color:#1f2937;padding:8px 4px">
  <p>您好，</p><p>以下节点连续多次检查均不在订阅中，已被标记失效并停止下发到 APP：</p>
  <pre style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:10px;white-space:pre-wrap;font-size:13px">${list}${items.length > 20 ? `\n…等共 ${items.length} 个` : ""}</pre>
  <p>如果 <b>${delText}</b> 前仍未恢复，这些节点记录会被自动删除（订阅源会保留）。</p>
  <p>处理建议：检查订阅源是否正常，在后台重新同步；确认已失效可以忽略本邮件。</p>
  <p style="color:#6b7280;font-size:13px">—— 星跃</p></div>`;
  try {
    await sendAuthEmail(env, { to: email, subject, html, text });
    return true;
  } catch {
    try { await db.prepare("DELETE FROM app_settings WHERE key = ?").bind(`vip_mail:node_stale:${adminId}:${bucket}`).run(); } catch {}
    return false;
  }
}
__name(sendStaleNodesNotice, "sendStaleNodesNotice");
async function runNodeLifecycle(db, ctx, env) {
  const nodes = await db.prepare(
    `SELECT n.id, n.source_id, n.name, n.created_at, n.last_seen,
            l.state, l.fail_streak, l.observation_started_at, l.last_check_at
       FROM node_records n
       LEFT JOIN node_lifecycle l ON l.node_id = n.id
      WHERE n.enabled = 1`
  ).all();
  let ownerBySource = /* @__PURE__ */ new Map();
  try {
    const owners = await db.prepare("SELECT source_id, user_id FROM source_ownership").all();
    for (const o of owners.results || [])
      ownerBySource.set(o.source_id, o.user_id);
  } catch {
  }
  let checked = 0, failed = 0, observing = 0, stale = 0;
  const staleByAdmin = /* @__PURE__ */ new Map();
  for (const n of nodes.results || []) {
    const due = await db.prepare(
      `SELECT 1 AS ok WHERE
         (datetime(?) <= datetime('now', ?))
         OR (datetime(?) <= datetime('now', ?) AND ? IS NOT NULL)`
    ).bind(
      n.created_at,
      `-${LIFECYCLE_FIRST_DAYS} days`,
      n.created_at,
      `-${LIFECYCLE_FIRST_DAYS} days`,
      n.last_check_at
    ).first();
    if (!due)
      continue;
    if (n.last_check_at) {
      const recent = await db.prepare("SELECT 1 AS ok WHERE datetime(?) > datetime('now', ?)").bind(n.last_check_at, `-${LIFECYCLE_INTERVAL_DAYS} days`).first();
      if (recent)
        continue;
    }
    checked++;
    const threshold = await db.prepare(
      `SELECT created_at FROM sync_tasks WHERE source_id = ? AND status = 'committed'
        ORDER BY committed_at DESC, created_at DESC LIMIT 1 OFFSET 2`
    ).bind(n.source_id).first();
    let present = true;
    if (threshold) {
      const seen = await db.prepare("SELECT 1 AS ok WHERE datetime(?) >= datetime(?)").bind(n.last_seen, threshold.created_at).first();
      present = !!seen;
    }
    if (present) {
      if ((n.state || "ok") !== "ok" || Number(n.fail_streak || 0) > 0) {
        await db.prepare(
          `INSERT INTO node_lifecycle(node_id, source_id, fail_streak, first_check_at, last_check_at, state, updated_at)
           VALUES(?,?,0,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,'ok',CURRENT_TIMESTAMP)
           ON CONFLICT(node_id) DO UPDATE SET fail_streak=0, observation_started_at=NULL, state='ok',
             last_check_at=CURRENT_TIMESTAMP, updated_at=CURRENT_TIMESTAMP`
        ).bind(n.id, n.source_id).run();
        observing++;
      } else {
        await db.prepare(
          `INSERT INTO node_lifecycle(node_id, source_id, fail_streak, first_check_at, last_check_at, state)
           VALUES(?,?,0,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,'ok')
           ON CONFLICT(node_id) DO UPDATE SET last_check_at=CURRENT_TIMESTAMP, updated_at=CURRENT_TIMESTAMP`
        ).bind(n.id, n.source_id).run();
      }
      continue;
    }
    failed++;
    const streak = Number(n.fail_streak || 0) + 1;
    if (streak < LIFECYCLE_FAIL_STREAK) {
      await db.prepare(
        `INSERT INTO node_lifecycle(node_id, source_id, fail_streak, first_check_at, last_check_at, state, updated_at)
         VALUES(?,?,?,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,'ok',CURRENT_TIMESTAMP)
         ON CONFLICT(node_id) DO UPDATE SET fail_streak=?, last_check_at=CURRENT_TIMESTAMP, updated_at=CURRENT_TIMESTAMP`
      ).bind(n.id, n.source_id, streak, streak).run();
    } else if (!n.observation_started_at) {
      await db.prepare(
        `INSERT INTO node_lifecycle(node_id, source_id, fail_streak, first_check_at, last_check_at, observation_started_at, state, updated_at)
         VALUES(?,?,?,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,'observation',CURRENT_TIMESTAMP)
         ON CONFLICT(node_id) DO UPDATE SET fail_streak=?, observation_started_at=CURRENT_TIMESTAMP,
           last_check_at=CURRENT_TIMESTAMP, state='observation', updated_at=CURRENT_TIMESTAMP`
      ).bind(n.id, n.source_id, streak, streak).run();
    } else {
      const expired = await db.prepare("SELECT 1 AS ok WHERE datetime(?) <= datetime('now', ?)").bind(n.observation_started_at, `-${LIFECYCLE_OBSERVE_DAYS} days`).first();
      if (expired) {
        await db.prepare(
          `UPDATE node_lifecycle SET state='stale', stale_at=COALESCE(stale_at, CURRENT_TIMESTAMP),
                  fail_streak=?, last_check_at=CURRENT_TIMESTAMP, updated_at=CURRENT_TIMESTAMP
            WHERE node_id = ?`
        ).bind(streak, n.id).run();
        stale++;
        const ownerId = ownerBySource.get(n.source_id);
        if (ownerId) {
          if (!staleByAdmin.has(ownerId))
            staleByAdmin.set(ownerId, []);
          staleByAdmin.get(ownerId).push({ name: n.name, source_id: n.source_id });
        }
        await auditStmt(db, ctx || { actorId: "cron", effectiveId: null, requestId: "" }, {
          action: "node.lifecycle.stale",
          targetType: "node",
          targetId: n.id,
          after: { state: "stale", fail_streak: streak },
          detail: "\u89C2\u5BDF\u671F\u7ED3\u675F\u4ECD\u4E0D\u5728\u8BA2\u9605\u4E2D\uFF0C\u4EC5\u6807\u8BB0\u4E0D\u5220\u9664"
        }).run().catch(() => {
        });
      } else {
        await db.prepare(
          "UPDATE node_lifecycle SET fail_streak=?, last_check_at=CURRENT_TIMESTAMP, updated_at=CURRENT_TIMESTAMP WHERE node_id=?"
        ).bind(streak, n.id).run();
      }
    }
  }
  for (const [adminId, items] of staleByAdmin) {
    await sendStaleNodesNotice(db, env, adminId, items).catch(() => {
    });
  }
  let purged = 0;
  try {
    const rows3 = await db.prepare(
      `SELECT node_id, source_id FROM node_lifecycle
        WHERE state='stale' AND stale_at IS NOT NULL AND datetime(stale_at) <= datetime('now','-30 days') LIMIT 200`
    ).all();
    for (const r of rows3.results || []) {
      const catalogPlan = await appCatalogNodeEventPlan(db, r.source_id, r.node_id, {
        node_lifecycle_purge: true,
        reason: "stale_over_30_days"
      }, "tombstone");
      await db.batch([
        catalogPlan.guard,
        ...catalogPlan.statements,
        db.prepare("DELETE FROM node_records WHERE id = ? AND source_id = ?").bind(r.node_id, r.source_id),
        db.prepare("DELETE FROM node_lifecycle WHERE node_id = ?").bind(r.node_id)
      ]);
      purged++;
    }
    if (purged) {
      await auditStmt(db, ctx || { actorId: "cron", effectiveId: null, requestId: "" }, {
        action: "node.lifecycle.purge",
        targetType: "node",
        targetId: "-",
        after: { purged },
        detail: "\u5931\u6548\u6EE1 30 \u5929\uFF0C\u81EA\u52A8\u6E05\u7406"
      }).run().catch(() => {
      });
    }
  } catch {
  }
  return { checked, failed, observing, stale, purged };
}
__name(runNodeLifecycle, "runNodeLifecycle");
async function superNodeLifecycleRoute(req, env, url, ctx) {
  const db = env.DB;
  const seg = url.pathname.split("/").filter(Boolean);
  if (seg.length === 5 && seg[4] === "restore" && req.method === "POST") {
    const nodeId = s(seg[3], 80);
    if (!validId(nodeId))
      return fail2("\u8282\u70B9 ID \u65E0\u6548", 400);
    const row = await db.prepare("SELECT node_id, state FROM node_lifecycle WHERE node_id = ?").bind(nodeId).first();
    if (!row)
      return fail2("\u6CA1\u6709\u8BE5\u8282\u70B9\u7684\u751F\u547D\u5468\u671F\u8BB0\u5F55", 404);
    await userBatch(db, ctx, [
      db.prepare(
        `UPDATE node_lifecycle SET state='ok', fail_streak=0, observation_started_at=NULL,
                stale_at=NULL, updated_at=CURRENT_TIMESTAMP WHERE node_id = ?`
      ).bind(nodeId),
      auditStmt(db, ctx, {
        action: "node.lifecycle.restore",
        targetType: "node",
        targetId: nodeId,
        before: { state: row.state },
        after: { state: "ok" },
        detail: "\u7BA1\u7406\u5458\u624B\u52A8\u6062\u590D"
      })
    ]);
    return json({ ok: true, data: { node_id: nodeId, state: "ok" } });
  }
  if (req.method !== "GET")
    return fail2("\u63A5\u53E3\u4E0D\u5B58\u5728", 404);
  const state = s(url.searchParams.get("state"), 20);
  const where = state ? " WHERE state = ?" : "";
  const binds = state ? [state] : [];
  const counts = await db.prepare(
    "SELECT state, COUNT(*) AS n FROM node_lifecycle GROUP BY state"
  ).all();
  const rows3 = await db.prepare(
    `SELECT l.node_id, l.source_id, l.state, l.fail_streak, l.first_check_at, l.last_check_at,
            l.observation_started_at, l.stale_at, n.name
       FROM node_lifecycle l LEFT JOIN node_records n ON n.id = l.node_id
       ${where.replace("state", "l.state")} ORDER BY l.updated_at DESC LIMIT 100`
  ).bind(...binds).all();
  return json({ ok: true, data: rows3.results || [], counts: counts.results || [] });
}
__name(superNodeLifecycleRoute, "superNodeLifecycleRoute");
var ENT_LOCAL_RETENTION_HOURS = 24;
function b64url(bytes) {
  return b64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
__name(b64url, "b64url");
async function entToken(env, entitlementId, deviceId) {
  const secret = String(env.APP_HMAC_SECRET || env.SESSION_PEPPER || "");
  if (secret.length < 32) {
    throw sessionError("SECRET_NOT_CONFIGURED", "APP_HMAC_SECRET/SESSION_PEPPER \u672A\u914D\u7F6E\u6216\u957F\u5EA6\u4E0D\u8DB3");
  }
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${entitlementId}|${deviceId}`));
  return b64url(new Uint8Array(sig));
}
__name(entToken, "entToken");
async function verifyEntToken(env, entitlementId, deviceId, token) {
  if (!token)
    return false;
  const expect = await entToken(env, entitlementId, deviceId);
  return timingSafeEqual(String(token), expect);
}
__name(verifyEntToken, "verifyEntToken");
async function appRedeemRateLimitBuckets(req, deviceId, env) {
  const ip = s(req.headers.get("CF-Connecting-IP") || "unknown", 60);
  const pepper = requiredSecret(env, "SESSION_PEPPER", 32);
  const ipHash = await sha256Hex3(`app-redeem-ip|failed-v2|${ip}|${pepper}`);
  const deviceHash = await sha256Hex3(`app-redeem-device|failed-v2|${deviceId}|${pepper}`);
  return [
    [`app:redeem:failed:v2:ip:${ipHash}`, 10],
    [`app:redeem:failed:v2:device:${deviceHash}`, 5]
  ];
}
__name(appRedeemRateLimitBuckets, "appRedeemRateLimitBuckets");
async function checkAppRedeemRateLimit(db, req, deviceId, env) {
  try {
    const limits = await appRedeemRateLimitBuckets(req, deviceId, env);
    for (const [bucket, limit] of limits) {
      const row = await db.prepare(
        `SELECT CASE WHEN datetime(updated_at) <= datetime('now', '-15 minutes')
                     THEN 0 ELSE count END AS count
           FROM rate_limits WHERE bucket = ?`
      ).bind(bucket).first();
      if (row && Number(row.count) > limit) {
        return { ok: false, scope: bucket.includes(":device:") ? "device" : "ip" };
      }
    }
    return { ok: true };
  } catch {
    return { ok: false, unavailable: true };
  }
}
__name(checkAppRedeemRateLimit, "checkAppRedeemRateLimit");
async function recordAppRedeemFailure(db, req, deviceId, env) {
  try {
    const limits = await appRedeemRateLimitBuckets(req, deviceId, env);
    for (const [bucket, limit] of limits) {
      await db.prepare(
        `INSERT INTO rate_limits(bucket, count, updated_at) VALUES(?, 1, CURRENT_TIMESTAMP)
         ON CONFLICT(bucket) DO UPDATE SET
           count = CASE WHEN datetime(rate_limits.updated_at) <= datetime('now', '-15 minutes')
                        THEN 1 ELSE rate_limits.count + 1 END,
           updated_at = CASE
             WHEN datetime(rate_limits.updated_at) <= datetime('now', '-15 minutes')
             THEN CURRENT_TIMESTAMP ELSE rate_limits.updated_at END`
      ).bind(bucket).run();
      const row = await db.prepare("SELECT count FROM rate_limits WHERE bucket = ?").bind(bucket).first();
      if (!row)
        return { ok: false, unavailable: true };
      if (Number(row.count) > limit) {
        return { ok: false, scope: bucket.includes(":device:") ? "device" : "ip" };
      }
    }
    return { ok: true };
  } catch {
    return { ok: false, unavailable: true };
  }
}
__name(recordAppRedeemFailure, "recordAppRedeemFailure");
function appRedeemRateLimited() {
  return new Response(JSON.stringify({ ok: false, message: "\u5931\u8D25\u5C1D\u8BD5\u6B21\u6570\u8FC7\u591A\uFF0C\u8BF7 15 \u5206\u949F\u540E\u91CD\u8BD5", code: "REDEEM_RATE_LIMITED" }), {
    status: 429,
    headers: { "content-type": "application/json; charset=utf-8", "retry-after": "900", "cache-control": "no-store" }
  });
}
__name(appRedeemRateLimited, "appRedeemRateLimited");
async function redeemDebug(db, data) {
  try {
    const entry = { at: new Date().toISOString(), ...data };
    await db.prepare(
      "INSERT INTO app_settings(key,value,updated_at) VALUES('last_redeem',?,CURRENT_TIMESTAMP) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=CURRENT_TIMESTAMP"
    ).bind(JSON.stringify(entry)).run();
    const hist = await db.prepare("SELECT value FROM app_settings WHERE key='redeem_attempts'").first().catch(() => null);
    let list = [];
    try { list = hist ? JSON.parse(hist.value) : []; } catch { list = []; }
    if (!Array.isArray(list)) list = [];
    list.push(entry);
    while (list.length > 12) list.shift();
    await db.prepare(
      "INSERT INTO app_settings(key,value,updated_at) VALUES('redeem_attempts',?,CURRENT_TIMESTAMP) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=CURRENT_TIMESTAMP"
    ).bind(JSON.stringify(list)).run();
  } catch {
  }
}
async function appRedeemFailedAttempt(db, req, deviceId, env, response) {
  const result = await recordAppRedeemFailure(db, req, deviceId, env);
  if (result.unavailable)
    return fail2("\u6FC0\u6D3B\u670D\u52A1\u6682\u4E0D\u53EF\u7528\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5", 503, { code: "REDEEM_THROTTLE_UNAVAILABLE" });
  if (!result.ok)
    return appRedeemRateLimited();
  return response;
}
__name(appRedeemFailedAttempt, "appRedeemFailedAttempt");
async function appRedeemSuccess(db, env, entitlement, deviceId, adminUserId, days) {
  await redeemDebug(db, { stage: "success", device: deviceId.slice(0, 8), ent: entitlement.id, expires: entitlement.expires_at });
  const token = await entToken(env, entitlement.id, deviceId);
  return json({
    ok: true,
    data: {
      entitlement: {
        id: entitlement.id,
        expires_at: entitlement.expires_at,
        purge_at: entitlement.purge_at,
        status: entitlement.status
      },
      admin_user_id: adminUserId,
      token,
      days,
      local_retention_hours: ENT_LOCAL_RETENTION_HOURS,
      note: "\u5230\u671F\u540E\u505C\u6B62\u66F4\u65B0\uFF0C\u672C\u5730\u8282\u70B9\u4FDD\u7559 24 \u5C0F\u65F6\uFF1B\u65B0\u5361\u5BC6\u5C5E\u4E8E\u65B0\u6388\u6743"
    }
  }, 201);
}
__name(appRedeemSuccess, "appRedeemSuccess");
async function appRedeemRoute(req, env, url, ctx) {
  const db = env.DB;
  if (url.pathname === "/api/app/redeem" && req.method === "POST") {
    const incomingVersion = Number(req.headers.get("x-app-version") || 0);
    await redeemDebug(db, { stage: "start", ver: incomingVersion, ua: String(req.headers.get("user-agent") || "").slice(0, 60) });
    if (appUpdateRequired(req, env)) {
      await redeemDebug(db, { stage: "update_required", ver: incomingVersion });
      return fail2("\u8BF7\u66F4\u65B0\u5230\u6700\u65B0\u7248\u672C\u540E\u4F7F\u7528", 426, { code: "APP_UPDATE_REQUIRED" });
    }
    const body = await readJson(req);
    const code = s(body.code, 40).toUpperCase();
    const deviceId = s(body.device_id, 80);
    if (!/^[A-Z0-9]{8,24}$/.test(code))
      return fail2("\u5361\u5BC6\u683C\u5F0F\u4E0D\u6B63\u786E", 400);
    if (!/^[A-Za-z0-9_-]{8,80}$/.test(deviceId))
      return fail2("\u8BBE\u5907\u6807\u8BC6\u65E0\u6548", 400);
    const throttle = await checkAppRedeemRateLimit(db, req, deviceId, env);
    if (throttle.unavailable)
      return fail2("\u6FC0\u6D3B\u670D\u52A1\u6682\u4E0D\u53EF\u7528\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5", 503, { code: "REDEEM_THROTTLE_UNAVAILABLE" });
    if (!throttle.ok)
      return appRedeemRateLimited();
    const card = await db.prepare(
      "SELECT id, admin_user_id, days, status, manual_disabled, activated_at, used_at, expires_at, max_devices FROM app_cards WHERE code = ?"
    ).bind(code).first();
    // 私版锁定管理员：请求带 admin_code 时，卡密必须属于该管理员。
    if (card && s(body.admin_code, 40)) {
      const brandAdmin = await db.prepare(
        "SELECT admin_user_id FROM admin_share_codes WHERE code = ?"
      ).bind(s(body.admin_code, 40).toUpperCase()).first().catch(() => null);
      if (!brandAdmin || brandAdmin.admin_user_id !== card.admin_user_id) {
        await redeemDebug(db, { stage: "brand_mismatch", card: card.id.slice(0, 8) });
        return appRedeemFailedAttempt(db, req, deviceId, env, fail2("\u8BE5\u5361\u5BC6\u4E0D\u9002\u7528\u4E8E\u672C\u5E94\u7528", 403, { code: "CARD_ADMIN_MISMATCH" }));
      }
    }
    if (!card)
      return appRedeemFailedAttempt(db, req, deviceId, env, fail2("\u5361\u5BC6\u4E0D\u5B58\u5728", 404));
    if (card.activated_at || card.used_at || card.status === "used") {
      const existing = await db.prepare(
        `SELECT id, expires_at, purge_at, status FROM app_entitlements
          WHERE card_id = ? AND device_id = ? AND status = 'active'
            AND datetime(expires_at) > datetime('now')
          ORDER BY created_at DESC LIMIT 1`
      ).bind(card.id, deviceId).first();
      if (existing)
        return appRedeemSuccess(db, env, existing, deviceId, card.admin_user_id, Number(card.days));
      // Owner rule (2026-12-07): the same device may activate the same card again after clearing
      // app data or reinstalling. Keep the original start date, so expiry is not extended.
      const prior = await db.prepare(
        "SELECT id, starts_at, expires_at, purge_at, status FROM app_entitlements " +
        "WHERE card_id = ? AND device_id = ? ORDER BY created_at DESC LIMIT 1"
      ).bind(card.id, deviceId).first().catch(() => null);
      if (prior) {
        const priorExpired = await db.prepare(
          "SELECT 1 AS ok FROM app_entitlements WHERE id = ? AND datetime(expires_at) <= datetime('now')"
        ).bind(prior.id).first().catch(() => null);
        if (priorExpired)
          return appRedeemFailedAttempt(db, req, deviceId, env, fail2("\u5361\u5BC6\u5DF2\u8FC7\u671F", 410, { code: "CARD_EXPIRED" }));
        await userBatch(db, ctx, [
          db.prepare("UPDATE app_entitlements SET status = 'active', purge_at = datetime(expires_at, '+1 hour') WHERE id = ?").bind(prior.id),
          db.prepare("INSERT INTO app_card_events(card_id, admin_user_id, action, detail, device_id) VALUES(?,?,?,?,?)").bind(card.id, card.admin_user_id, "reactivate", "\u540C\u8BBE\u5907\u91CD\u65B0\u6FC0\u6D3B", deviceId)
        ]);
        const ent3 = await db.prepare(
          "SELECT id, expires_at, purge_at, status FROM app_entitlements WHERE id = ?"
        ).bind(prior.id).first();
        if (ent3) return appRedeemSuccess(db, env, ent3, deviceId, card.admin_user_id, Number(card.days));
      }
      // 一卡多设备：未达到上限时允许新设备再激活一次（卡密状态仍为 used）。
      const activeCount = await db.prepare(
        "SELECT COUNT(*) AS n FROM app_entitlements WHERE card_id = ? AND status = 'active' AND datetime(expires_at) > datetime('now')"
      ).bind(card.id).first().catch(() => ({ n: 0 }));
      const maxDevices = Math.max(1, Math.min(3, Number(card.max_devices) || 1));
      if (Number(activeCount?.n || 0) >= maxDevices) {
        // Owner rule (2026-12-07): a reinstall/cleared cache gets a new device id, so the same
        // card must still be usable. Transfer the oldest binding to this device and keep the
        // original start/expiry (no extension).
        const oldest = await db.prepare(
          "SELECT id, starts_at, expires_at FROM app_entitlements WHERE card_id = ? AND status = 'active' " +
          "AND datetime(expires_at) > datetime('now') ORDER BY created_at ASC LIMIT 1"
        ).bind(card.id).first().catch(() => null);
        if (oldest) {
          const moved = await db.prepare(
            "SELECT 1 AS ok FROM app_entitlements WHERE id = ? AND datetime(expires_at) <= datetime('now')"
          ).bind(oldest.id).first().catch(() => null);
          if (!moved) {
            await userBatch(db, ctx, [
              db.prepare("UPDATE app_entitlements SET status = 'revoked', purge_at = datetime('now', '+1 hour') WHERE id = ?").bind(oldest.id),
              db.prepare(
                "INSERT INTO app_entitlements(id, admin_user_id, device_id, card_id, starts_at, expires_at, purge_at, status) " +
                "VALUES(?,?,?,?,?,?, datetime(?, '+1 hour'), 'active')"
              ).bind(newId2(), card.admin_user_id, deviceId, card.id, oldest.starts_at, oldest.expires_at, oldest.expires_at),
              db.prepare(
                "INSERT INTO app_card_events(card_id, admin_user_id, action, detail, device_id) VALUES(?,?,?,?,?)"
              ).bind(card.id, card.admin_user_id, "activate_transfer", "\u8BBE\u5907\u66F4\u6362\uFF0C\u4FDD\u7559\u539F\u6709\u6709\u6548\u671F", deviceId)
            ]);
            const ent4 = await db.prepare(
              "SELECT id, expires_at, purge_at, status FROM app_entitlements WHERE device_id = ? AND card_id = ? AND status = 'active' ORDER BY created_at DESC LIMIT 1"
            ).bind(deviceId, card.id).first();
            if (ent4) return appRedeemSuccess(db, env, ent4, deviceId, card.admin_user_id, Number(card.days));
          }
        }
      }
      if (Number(activeCount?.n || 0) < maxDevices) {
        const newId3 = newId2();
        const days2 = Number(card.days);
        await userBatch(db, ctx, [
          db.prepare(
            `INSERT INTO app_entitlements(id, admin_user_id, device_id, card_id, starts_at, expires_at, purge_at, status)
             VALUES(?,?,?,?, COALESCE(?, CURRENT_TIMESTAMP), datetime(COALESCE(?, CURRENT_TIMESTAMP), ?),
                    datetime(datetime(COALESCE(?, CURRENT_TIMESTAMP), ?), '+1 hour'), 'active')`
          ).bind(newId3, card.admin_user_id, deviceId, card.id, card.activated_at || null, card.activated_at || null, `+${Math.round(days2 * 86400)} seconds`, card.activated_at || null, `+${Math.round(days2 * 86400)} seconds`),
          db.prepare(
            "INSERT INTO app_card_events(card_id, admin_user_id, action, detail, device_id) VALUES(?,?,?,?,?)"
          ).bind(card.id, card.admin_user_id, "activate_multi", `\u7B2C ${Number(activeCount?.n || 0) + 1} \u4E2A\u8BBE\u5907\uFF0C${days2} \u5929`, deviceId)
        ]);
        const ent2 = await db.prepare(
          "SELECT id, expires_at, purge_at, status FROM app_entitlements WHERE id = ?"
        ).bind(newId3).first();
        if (ent2) return appRedeemSuccess(db, env, ent2, deviceId, card.admin_user_id, days2);
      }
      await redeemDebug(db, { stage: "used_rejected", ver: incomingVersion, device: deviceId.slice(0, 8), card: card.id.slice(0, 8), active: Number(activeCount?.n || 0), max: maxDevices });
      return appRedeemFailedAttempt(db, req, deviceId, env, fail2("\u5361\u5BC6\u5DF2\u88AB\u4F7F\u7528", 409, { code: "CARD_USED" }));
    }
    if (card.manual_disabled)
      return appRedeemFailedAttempt(db, req, deviceId, env, fail2("\u5361\u5BC6\u5DF2\u505C\u7528", 409, { code: "CARD_DISABLED" }));
    if (card.status !== "normal")
      return appRedeemFailedAttempt(db, req, deviceId, env, fail2("\u5361\u5BC6\u5F53\u524D\u4E0D\u53EF\u7528", 409, { code: "CARD_INACTIVE" }));
    const notExpired = await db.prepare("SELECT 1 AS ok WHERE datetime(?) > datetime('now')").bind(card.expires_at).first();
    if (!notExpired)
      return appRedeemFailedAttempt(db, req, deviceId, env, fail2("\u5361\u5BC6\u5DF2\u8FC7\u671F", 410, { code: "CARD_EXPIRED" }));
    const days = Number(card.days);
    const id = newId2();
    const token = await entToken(env, id, deviceId);
    const catalogPlan = await appCatalogAdminGroupsEventPlan(db, card.admin_user_id, {
      entitlement_created: true,
      card_id: card.id
    });
    await userBatch(db, ctx, [
      catalogPlan.guard,
      assertStmt(
        db,
        "EXISTS (SELECT 1 FROM app_cards WHERE id = ? AND admin_user_id = ? AND days = ? AND status='normal' AND manual_disabled=0 AND activated_at IS NULL AND used_at IS NULL AND datetime(expires_at) > datetime('now'))",
        [card.id, card.admin_user_id, days]
      ),
      db.prepare(
        `UPDATE app_cards SET status='used', activated_at=CURRENT_TIMESTAMP, used_at=CURRENT_TIMESTAMP
          WHERE id = ? AND admin_user_id = ? AND days = ? AND status='normal' AND manual_disabled=0
            AND activated_at IS NULL AND used_at IS NULL AND datetime(expires_at) > datetime('now')`
      ).bind(card.id, card.admin_user_id, days),
      db.prepare(
        `INSERT INTO app_entitlements(id, admin_user_id, device_id, card_id, starts_at, expires_at, purge_at, status)
         VALUES(?,?,?,?, COALESCE(?, CURRENT_TIMESTAMP), datetime(COALESCE(?, CURRENT_TIMESTAMP), ?),
                datetime(datetime(COALESCE(?, CURRENT_TIMESTAMP), ?), '+1 hour'), 'active')`
      ).bind(id, card.admin_user_id, deviceId, card.id, card.activated_at || null, card.activated_at || null, `+${Math.round(days * 86400)} seconds`, card.activated_at || null, `+${Math.round(days * 86400)} seconds`),
      // 激活过一次 → 永久保留该管理员的免费分组资格（卡密过期也不收回）
      db.prepare(`INSERT INTO app_free_grants(device_id, admin_user_id)
        SELECT ?, ? WHERE NOT EXISTS (
          SELECT 1 FROM app_free_grants WHERE device_id = ? AND admin_user_id = ?
        )`).bind(deviceId, card.admin_user_id, deviceId, card.admin_user_id),
      db.prepare(
        "INSERT INTO app_card_events(card_id, admin_user_id, action, detail, device_id) VALUES(?,?,?,?,?)"
      ).bind(card.id, card.admin_user_id, "activate", `${days} \u5929`, deviceId),
      ...catalogPlan.statements
    ]);
    const ent = await db.prepare(
      "SELECT id, expires_at, purge_at, status FROM app_entitlements WHERE id = ?"
    ).bind(id).first();
    if (!ent)
      return fail2("\u6FC0\u6D3B\u7ED3\u679C\u6682\u672A\u786E\u8BA4\uFF0C\u8BF7\u5237\u65B0\u6388\u6743\u72B6\u6001\u540E\u518D\u8BD5", 503, { code: "REDEEM_RESULT_UNCONFIRMED" });
    return appRedeemSuccess(db, env, ent, deviceId, card.admin_user_id, days);
  }
  if (url.pathname === "/api/app/status" && req.method === "GET") {
    const deviceId = s(url.searchParams.get("device_id"), 80);
    if (!/^[A-Za-z0-9_-]{8,80}$/.test(deviceId))
      return fail2("\u8BBE\u5907\u6807\u8BC6\u65E0\u6548", 400);
    const row = await db.prepare(
      `SELECT id, expires_at, purge_at, status,
              (SELECT 1 FROM app_entitlements e2 WHERE e2.device_id = e1.device_id AND e2.status='active' AND datetime(e2.expires_at) > datetime('now') LIMIT 1) AS active
         FROM app_entitlements e1 WHERE device_id = ? ORDER BY created_at DESC LIMIT 1`
    ).bind(deviceId).first();
    if (!row)
      return fail2("\u8BE5\u8BBE\u5907\u6CA1\u6709\u6388\u6743", 404);
    return json({ ok: true, data: { ...row, active: row.active === 1 || row.active === true } });
  }
  return fail2("\u63A5\u53E3\u4E0D\u5B58\u5728", 404);
}
__name(appRedeemRoute, "appRedeemRoute");
async function sendLifecycleNotice(db, env, userId, kind, payload) {
  if (!env || !env.RESEND_API_KEY)
    return false;
  const email = await vipNoticeEmail(db, userId);
  if (!email)
    return false;
  const bucket = Math.floor(Date.now() / 864e5);
  if (!await claimVipMailSlot(db, kind, userId, bucket))
    return false;
  const subject = kind === "source_archived"
    ? "星跃后台：一个订阅源已停用超过 2 年并归档"
    : "星跃后台：账号因长期未登录被停用";
  const text = kind === "source_archived"
    ? `您好，\n\n订阅源「${payload.name}」已停用超过 2 年，系统已把它从你的账号中归档，不再出现在订阅源列表。\n\n订阅源与节点数据仍保留在平台侧。如果还需要使用，请联系超级管理员恢复或重新添加。\n\n—— 星跃`
    : `您好，\n\n账号「${payload.username}」已超过 1 年未登录且当前不是有效 VIP，系统已停用该账号。\n\n如需继续使用，请联系超级管理员重新启用，或续费为 VIP 后再登录。\n\n—— 星跃`;
  const html = `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;font-size:15px;line-height:1.7;color:#1f2937;padding:8px 4px">${text.split("\n").filter(Boolean).map((l) => `<p>${l}</p>`).join("")}</div>`;
  try {
    await sendAuthEmail(env, { to: email, subject, html, text });
    return true;
  } catch {
    try { await db.prepare("DELETE FROM app_settings WHERE key = ?").bind(`vip_mail:${kind}:${userId}:${bucket}`).run(); } catch {}
    return false;
  }
}
__name(sendLifecycleNotice, "sendLifecycleNotice");
async function runAccountLifecycle(db, env) {
  let archivedSources = 0, disabledAdmins = 0;
  try {
    const srcRows = await db.prepare(
      `SELECT s.id, s.name, so.user_id
         FROM subscription_sources s
         JOIN source_ownership so ON so.source_id = s.id
        WHERE s.enabled = 0 AND datetime(s.updated_at) <= datetime('now', '-730 days')`
    ).all();
    for (const row of srcRows.results || []) {
      await db.batch([
        db.prepare("DELETE FROM source_ownership WHERE source_id = ? AND user_id = ?").bind(row.id, row.user_id),
        db.prepare("DELETE FROM app_group_sources WHERE source_id = ?").bind(row.id),
        auditStmt(db, { actorId: "cron", effectiveId: null, requestId: "" }, {
          action: "source.lifecycle.archive",
          targetType: "source",
          targetId: row.id,
          after: { archived: true, owner: row.user_id },
          detail: "停用超过 2 年，自动归档（数据保留）"
        })
      ]);
      archivedSources++;
      await sendLifecycleNotice(db, env, row.user_id, "source_archived", { name: row.name }).catch(() => {
      });
    }
  } catch {
  }
  try {
    const userRows = await db.prepare(
      `SELECT u.id, u.username
         FROM app_users u
        WHERE u.role = 'user' AND u.status = 'active'
          AND datetime(COALESCE(u.last_login_at, u.created_at)) <= datetime('now', '-365 days')
          AND NOT EXISTS (SELECT 1 FROM admin_vip_activations a WHERE a.user_id = u.id AND datetime(a.ends_at) > datetime('now'))`
    ).all();
    for (const u of userRows.results || []) {
      await db.batch([
        db.prepare("UPDATE app_users SET status = 'disabled', updated_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'active'").bind(u.id),
        db.prepare("UPDATE user_sessions SET revoked_at = CURRENT_TIMESTAMP WHERE user_id = ? AND revoked_at IS NULL").bind(u.id),
        auditStmt(db, { actorId: "cron", effectiveId: null, requestId: "" }, {
          action: "user.lifecycle.disable",
          targetType: "user",
          targetId: u.id,
          after: { status: "disabled" },
          detail: "超过 1 年未登录且非 VIP，自动停用"
        })
      ]);
      disabledAdmins++;
      await sendLifecycleNotice(db, env, u.id, "account_disabled", { username: u.username }).catch(() => {
      });
    }
  } catch {
  }
  return { archived_sources: archivedSources, disabled_admins: disabledAdmins };
}
__name(runAccountLifecycle, "runAccountLifecycle");
async function runEntitlementMaintenance(db) {
  const expiryPredicate = `e.status='active' AND (
    datetime(e.expires_at) <= datetime('now')
    OR NOT EXISTS (
      SELECT 1 FROM app_cards c
       WHERE c.id = e.card_id AND c.admin_user_id = e.admin_user_id
    )
    OR EXISTS (
      SELECT 1 FROM app_cards c
       WHERE c.id = e.card_id AND c.admin_user_id = e.admin_user_id
         AND (c.status <> 'used' OR COALESCE(c.manual_disabled, 0) <> 0
              OR (c.expires_at IS NOT NULL AND datetime(c.expires_at) <= datetime('now')))
    )
  )`;
  const candidates = await db.prepare(
    `SELECT e.id, e.admin_user_id FROM app_entitlements e
      WHERE ${expiryPredicate}
      ORDER BY e.admin_user_id, e.id`
  ).bind().all();
  const expiredRows = candidates.results || [];
  const statements = [];
  let expiredIndex = -1;
  if (expiredRows.length) {
    const snapshot = JSON.stringify(expiredRows.map((row) => ({
      id: row.id,
      admin_user_id: row.admin_user_id
    })));
    statements.push(assertStmt(
      db,
      `(SELECT COUNT(*) FROM app_entitlements e WHERE ${expiryPredicate}) = ?
       AND NOT EXISTS (
         SELECT 1 FROM app_entitlements e
          WHERE ${expiryPredicate}
            AND NOT EXISTS (
              SELECT 1 FROM json_each(?) j
               WHERE json_extract(j.value, '$.id') = e.id
                 AND json_extract(j.value, '$.admin_user_id') = e.admin_user_id
            )
       )`,
      [expiredRows.length, snapshot]
    ));
    expiredIndex = statements.length;
    statements.push(db.prepare(
      `UPDATE app_entitlements AS e
          SET status='expired',
              purge_at = CASE
                WHEN datetime(e.expires_at) <= datetime('now')
                  AND NOT EXISTS (
                    SELECT 1 FROM app_cards c
                     WHERE c.id = e.card_id AND c.admin_user_id = e.admin_user_id
                       AND c.expires_at IS NOT NULL
                       AND datetime(c.expires_at) < datetime(e.expires_at)
                  )
                  THEN COALESCE(e.purge_at, datetime(e.expires_at, '+24 hours'))
                WHEN EXISTS (
                  SELECT 1 FROM app_cards c
                   WHERE c.id = e.card_id AND c.admin_user_id = e.admin_user_id
                     AND c.expires_at IS NOT NULL
                     AND datetime(c.expires_at) <= datetime('now')
                     AND datetime(c.expires_at) < datetime(e.expires_at)
                )
                  THEN datetime((
                    SELECT c.expires_at FROM app_cards c
                     WHERE c.id = e.card_id AND c.admin_user_id = e.admin_user_id
                     LIMIT 1
                  ), '+24 hours')
                ELSE datetime('now', '+24 hours')
              END
        WHERE ${expiryPredicate}`
    ).bind());
    const adminIds = [...new Set(expiredRows.map((row) => row.admin_user_id).filter(validId))].sort();
    for (const adminId of adminIds) {
      const plan = await appCatalogAdminGroupsEventPlan(db, adminId, {
        entitlement_expired: true
      });
      statements.push(plan.guard, ...plan.statements);
    }
  }
  const purgeIndex = statements.length;
  statements.push(db.prepare(
    `UPDATE app_entitlements SET status='purged'
      WHERE status='expired' AND purge_at IS NOT NULL AND datetime(purge_at) <= datetime('now')`
  ));
  const results = await db.batch(statements);
  const expired = expiredIndex >= 0 ? Number(results[expiredIndex]?.meta?.changes || 0) : 0;
  const purged = Number(results[purgeIndex]?.meta?.changes || 0);
  return { expired, purged };
}
__name(runEntitlementMaintenance, "runEntitlementMaintenance");
var REQUIRED_TABLES = [
  "download_links",
  "convert_links",
  "admin_vip_cards",
  "admin_vip_activations",
  "app_cards",
  "node_lifecycle",
  "app_entitlements",
  "rate_limits",
  "app_links",
  "admin_app_perms",
  "app_groups",
  "app_group_sources",
  "app_group_members",
  "app_free_grants",
  "admin_share_codes",
  "releases",
  "announcements",
  "app_card_events"
];
var WORKER_REFERENCED_TABLES = [
  "app_users",
  "user_sessions",
  "admin_user_scopes",
  "subscription_sources",
  "source_ownership",
  "source_approvals",
  "subscription_sync_state",
  "sync_tasks",
  "sync_task_stage",
  "sync_task_manifests",
  "node_records",
  "node_groups",
  "node_group_members",
  "node_overrides",
  "node_user_metadata",
  "node_identity_aliases",
  "user_manual_nodes",
  "source_quota",
  "app_settings",
  "admin_audit",
  "admin_audit_events",
  "node_sync_logs"
];
var APP_SCHEMA_DIAGNOSTIC_TABLES = Object.freeze([
  "app_cards",
  "app_entitlements",
  "app_groups",
  "app_group_sources",
  "app_group_members",
  "app_free_grants",
  "app_card_events",
  // Protocol66 candidate-only tables: observe if present; never create them here.
  "app_card_group_mappings",
  "app_card_group_admin_requests",
  "app_card_group_mapping_history"
]);
function quoteSchemaIdentifier(value) {
  return '"' + String(value).replace(/"/g, '""') + '"';
}
__name(quoteSchemaIdentifier, "quoteSchemaIdentifier");
async function schemaAll(db, sql, args = []) {
  const statement = db.prepare(sql);
  const result = await statement.bind(...args).all();
  return Array.isArray(result?.results) ? result.results : [];
}
__name(schemaAll, "schemaAll");
async function inspectAppSchema(db, existingTableNames) {
  const tables = await Promise.all(APP_SCHEMA_DIAGNOSTIC_TABLES.map(async (table) => {
    if (!existingTableNames.has(table)) {
      return { name: table, present: false, verification: "MISSING" };
    }
    const quoted = quoteSchemaIdentifier(table);
    const [columnsResult, indexesResult, foreignKeysResult] = await Promise.allSettled([
      schemaAll(db, `PRAGMA table_info(${quoted})`),
      schemaAll(db, `PRAGMA index_list(${quoted})`),
      schemaAll(db, `PRAGMA foreign_key_list(${quoted})`)
    ]);
    const columnsOk = columnsResult.status === "fulfilled";
    const indexesOk = indexesResult.status === "fulfilled";
    const foreignKeysOk = foreignKeysResult.status === "fulfilled";
    const indexRows = indexesOk ? indexesResult.value : [];
    const indexDetails = await Promise.all(indexRows.map(async (index) => {
      try {
        const indexColumns = await schemaAll(db, `PRAGMA index_info(${quoteSchemaIdentifier(index.name)})`);
        return {
          name: String(index.name || ""),
          unique: Number(index.unique) === 1,
          origin: String(index.origin || ""),
          partial: Number(index.partial) === 1,
          columns: indexColumns.map((column) => ({
            sequence: Number(column.seqno),
            name: column.name == null ? null : String(column.name)
          })),
          verification: "OBSERVED"
        };
      } catch {
        return {
          name: String(index.name || ""),
          unique: Number(index.unique) === 1,
          origin: String(index.origin || ""),
          partial: Number(index.partial) === 1,
          columns: null,
          verification: "NOT_VERIFIED"
        };
      }
    }));
    const complete2 = columnsOk && indexesOk && foreignKeysOk && indexDetails.every((index) => index.verification === "OBSERVED");
    return {
      name: table,
      present: true,
      verification: complete2 ? "OBSERVED_SCHEMA_ONLY" : "PARTIAL_NOT_VERIFIED",
      // Schema defaults can contain literal values. Expose presence + a digest,
      // never the raw default expression/value in the diagnostic response.
      columns: columnsOk ? await Promise.all(columnsResult.value.map(async (column) => ({
        name: String(column.name),
        type: String(column.type || ""),
        not_null: Number(column.notnull) === 1,
        default_present: column.dflt_value != null,
        default_sha256: column.dflt_value == null ? null : await sha256Hex3(String(column.dflt_value)),
        primary_key_order: Number(column.pk || 0)
      }))) : null,
      indexes: indexesOk ? indexDetails : null,
      foreign_keys: foreignKeysOk ? foreignKeysResult.value.map((fk) => ({
        id: Number(fk.id),
        sequence: Number(fk.seq),
        table: String(fk.table || ""),
        from: String(fk.from || ""),
        to: String(fk.to || ""),
        on_update: String(fk.on_update || ""),
        on_delete: String(fk.on_delete || ""),
        match: String(fk.match || "")
      })) : null
    };
  }));
  let objects = [];
  let objectsVerification = "OBSERVED";
  try {
    objects = await schemaAll(
      db,
      `SELECT type, name, tbl_name FROM sqlite_master
       WHERE type IN ('trigger','view') AND tbl_name IN (${APP_SCHEMA_DIAGNOSTIC_TABLES.map(() => "?").join(",")})
       ORDER BY tbl_name, type, name`,
      APP_SCHEMA_DIAGNOSTIC_TABLES
    );
    objects = objects.map((row) => ({
      type: String(row.type || ""),
      name: String(row.name || ""),
      table: String(row.tbl_name || "")
    }));
  } catch {
    objectsVerification = "NOT_VERIFIED";
  }
  const complete = tables.every((table) => table.verification === "OBSERVED_SCHEMA_ONLY" || table.verification === "MISSING") && objectsVerification === "OBSERVED";
  return {
    scope: "APP_SCHEMA_DIAGNOSTIC_TABLES_ONLY",
    verification: complete ? "OBSERVED_SCHEMA_ONLY" : "PARTIAL_NOT_VERIFIED",
    baseline_comparison: "NOT_CONFIGURED",
    compatibility_verdict: "NOT_EVALUATED",
    table_count: tables.length,
    tables,
    objects,
    objects_verification: objectsVerification
  };
}
__name(inspectAppSchema, "inspectAppSchema");
async function migrateRoute(req, env, url, ctx) {
  const db = env.DB;
  if (url.pathname === "/api/super/schema-status" && req.method === "GET") {
    const allTables = [.../* @__PURE__ */ new Set([...REQUIRED_TABLES, ...WORKER_REFERENCED_TABLES, ...APP_SCHEMA_DIAGNOSTIC_TABLES])];
    const rows3 = await db.prepare(
      `SELECT name FROM sqlite_master WHERE type='table' AND name IN (${allTables.map(() => "?").join(",")})`
    ).bind(...allTables).all();
    const have = (rows3.results || []).map((r) => r.name);
    const appStructure = await inspectAppSchema(db, new Set(have));
    const coreHave = REQUIRED_TABLES.filter((t) => have.includes(t));
    const workerHave = WORKER_REFERENCED_TABLES.filter((t) => have.includes(t));
    const missingCore = REQUIRED_TABLES.filter((t) => !have.includes(t));
    const missingWorker = WORKER_REFERENCED_TABLES.filter((t) => !have.includes(t));
    return json({
      ok: true,
      data: {
        required_tables_present: missingCore.length === 0,
        have: coreHave,
        missing: missingCore,
        core_table_count: REQUIRED_TABLES.length,
        worker_referenced_tables_present: missingWorker.length === 0,
        worker_referenced_have: workerHave,
        worker_referenced_missing: missingWorker,
        worker_referenced_table_count: WORKER_REFERENCED_TABLES.length,
        all_worker_tables_present: missingCore.length === 0 && missingWorker.length === 0,
        total_checked_table_count: allTables.length,
        verification: "TABLE_NAMES_ONLY",
        app_structure: appStructure,
        migration_enabled: false
      }
    });
  }
  if (url.pathname === "/api/super/migrate" && req.method === "POST") {
    return fail2(
      "\u6570\u636E\u5E93\u81EA\u52A8\u8FC1\u79FB\u5DF2\u5B89\u5168\u6682\u505C\uFF1A\u5F53\u524D\u7248\u672C\u53EA\u652F\u6301\u53EA\u8BFB\u68C0\u67E5\uFF0C\u9700\u5148\u5B8C\u6210\u76EE\u6807\u6570\u636E\u5E93\u7ED3\u6784\u6838\u5BF9\u548C\u8FC1\u79FB\u8BA1\u5212\u9A8C\u6536\u3002",
      503,
      { code: "MIGRATION_REVIEW_REQUIRED" }
    );
  }
  return fail2("\u63A5\u53E3\u4E0D\u5B58\u5728", 404);
}
__name(migrateRoute, "migrateRoute");
async function superAlertsRoute(req, env, url, ctx) {
  const db = env.DB;
  if (req.method !== "GET")
    return fail2("\u63A5\u53E3\u4E0D\u5B58\u5728", 404);
  const alerts = [];
  try {
    const rows3 = await db.prepare(
      `SELECT q.source_id, s.name, q.total_bytes, q.remaining_bytes,
              CAST(q.remaining_bytes AS REAL) / NULLIF(q.total_bytes, 0) AS ratio
         FROM source_quota q LEFT JOIN subscription_sources s ON s.id = q.source_id
        WHERE q.total_bytes > 0 AND q.remaining_bytes IS NOT NULL
          AND CAST(q.remaining_bytes AS REAL) / q.total_bytes < 0.1
        LIMIT 50`
    ).all();
    const list = rows3.results || [];
    if (list.length) {
      alerts.push({
        level: list.some((r) => r.remaining_bytes <= 0) ? "bad" : "warn",
        type: "quota",
        count: list.length,
        title: `${list.length} \u4E2A\u6765\u6E90\u6D41\u91CF\u5C06\u5C3D`,
        items: list.map((r) => `${r.name || r.source_id}\uFF1A\u5269\u4F59 ${Math.round((r.ratio || 0) * 100)}%`)
      });
    }
  } catch {
  }
  try {
    const row = await db.prepare("SELECT COUNT(*) AS n FROM node_lifecycle WHERE state = 'stale'").first();
    if (Number(row?.n || 0) > 0) {
      alerts.push({ level: "warn", type: "node", count: Number(row.n), title: `${row.n} \u4E2A\u8282\u70B9\u88AB\u6807\u8BB0\u5931\u6548`, items: [] });
    }
  } catch {
  }
  try {
    const row = await db.prepare(
      "SELECT COUNT(*) AS n FROM app_cards WHERE status='inactive' AND inactive_reason='admin_vip_expired'"
    ).first();
    if (Number(row?.n || 0) > 0) {
      alerts.push({ level: "warn", type: "app_card", count: Number(row.n), title: `${row.n} \u5F20 APP \u5361\u5BC6\u56E0 VIP \u5230\u671F\u5931\u6D3B`, items: [] });
    }
  } catch {
  }
  try {
    const rows3 = await db.prepare(
      `SELECT device_id, expires_at FROM app_entitlements
        WHERE status='active' AND datetime(expires_at) <= datetime('now','+7 days') LIMIT 50`
    ).all();
    const list = rows3.results || [];
    if (list.length) {
      alerts.push({
        level: "info",
        type: "entitlement",
        count: list.length,
        title: `${list.length} \u4E2A APP \u6388\u6743 7 \u5929\u5185\u5230\u671F`,
        items: list.slice(0, 10).map((r) => `${r.device_id}\uFF1A${String(r.expires_at).slice(0, 10)}`)
      });
    }
  } catch {
  }
  const total = alerts.reduce((n, a) => n + a.count, 0);
  return json({ ok: true, data: { total, alerts, checked_at: (/* @__PURE__ */ new Date()).toISOString() } });
}
__name(superAlertsRoute, "superAlertsRoute");
var APP_LINK_TITLE_MAX = 30;
var APP_LINK_SORT_DEFAULT = 100;
function validHttpUrl(raw) {
  try {
    const u = new URL(String(raw));
    if (u.protocol !== "https:" && u.protocol !== "http:")
      return null;
    if (!u.hostname || u.hostname.includes(" "))
      return null;
    return u.toString();
  } catch {
    return null;
  }
}
__name(validHttpUrl, "validHttpUrl");
async function adminPerms(db, adminId) {
  const row = await db.prepare("SELECT links_enabled, max_links, free_group_enabled FROM admin_app_perms WHERE admin_user_id = ?").bind(adminId).first();
  return {
    links_enabled: row ? Number(row.links_enabled) === 1 : true,
    max_links: Number(row?.max_links ?? 1),
    free_group_enabled: row ? Number(row.free_group_enabled) === 1 : false
  };
}
__name(adminPerms, "adminPerms");
async function listAppLinks(db, adminId) {
  const rows3 = await db.prepare(
    "SELECT id, title, url, sort, enabled, created_at FROM app_links WHERE admin_user_id = ? ORDER BY sort ASC, created_at ASC"
  ).bind(adminId).all();
  return rows3.results || [];
}
__name(listAppLinks, "listAppLinks");
async function addAppLink(db, ctx, adminId, body) {
  const perms = await adminPerms(db, adminId);
  if (!perms.links_enabled)
    return fail2("\u8BE5\u7BA1\u7406\u5458\u672A\u542F\u7528 APP \u5165\u53E3\u94FE\u63A5", 403, { code: "LINKS_DISABLED" });
  const title = s(body.title, APP_LINK_TITLE_MAX);
  const url = validHttpUrl(body.url);
  if (!title)
    return fail2("\u6807\u9898\u4E0D\u80FD\u4E3A\u7A7A", 400);
  if (!url)
    return fail2("\u94FE\u63A5\u5FC5\u987B\u662F http(s) \u5730\u5740", 400);
  const count = await db.prepare("SELECT COUNT(*) AS n FROM app_links WHERE admin_user_id = ?").bind(adminId).first();
  if (Number(count?.n || 0) >= perms.max_links)
    return fail2(`\u6700\u591A ${perms.max_links} \u4E2A\u5165\u53E3`, 409, { code: "LINKS_LIMIT" });
  const id = newId2();
  try {
    await userBatch(db, ctx, [
      assertStmt(
        db,
        "EXISTS (SELECT 1 FROM app_users WHERE id = ?) AND COALESCE((SELECT links_enabled FROM admin_app_perms WHERE admin_user_id = ?),1) = 1 AND (SELECT COUNT(*) FROM app_links WHERE admin_user_id = ?) < COALESCE((SELECT max_links FROM admin_app_perms WHERE admin_user_id = ?),1)",
        [adminId, adminId, adminId, adminId]
      ),
      db.prepare(
        "INSERT INTO app_links(id, admin_user_id, title, url, sort) VALUES(?,?,?,?,?)"
      ).bind(id, adminId, title, url, Number(body.sort) || APP_LINK_SORT_DEFAULT),
      auditStmt(db, ctx, {
        action: "app_link.create",
        targetType: "app_link",
        targetId: id,
        after: { title, url, admin: adminId },
        detail: "APP \u5165\u53E3\u94FE\u63A5"
      })
    ]);
  } catch (e) {
    if (/assert-failed|malformed JSON/i.test(String(e?.message || ""))) {
      return fail2("APP \u5165\u53E3\u6743\u9650\u6216\u6570\u91CF\u4E0A\u9650\u521A\u521A\u53D1\u751F\u53D8\u5316\uFF0C\u8BF7\u5237\u65B0\u540E\u91CD\u8BD5", 409, { code: "LINKS_LIMIT_CHANGED" });
    }
    throw e;
  }
  return json({ ok: true, data: { id, title, url } }, 201);
}
__name(addAppLink, "addAppLink");
async function userAppLinksRoute(req, env, url, ctx) {
  const db = env.DB;
  const seg = url.pathname.split("/").filter(Boolean);
  if (seg.length === 3 && req.method === "GET") {
    return json({ ok: true, data: await listAppLinks(db, ctx.effectiveId), perms: await adminPerms(db, ctx.effectiveId) });
  }
  if (seg.length === 3 && req.method === "POST") {
    return addAppLink(db, ctx, ctx.effectiveId, await readJson(req));
  }
  if (seg.length === 4 && req.method === "DELETE") {
    const id = s(seg[3], 80);
    const row = await db.prepare("SELECT id FROM app_links WHERE id = ? AND admin_user_id = ?").bind(id, ctx.effectiveId).first();
    if (!row)
      return fail2("\u5165\u53E3\u4E0D\u5B58\u5728", 404);
    const cutoff = ctx.appAuthorization?.formalCutoff || null;
    const deleted = await userBatch(db, ctx, [
      cutoff ? db.prepare("DELETE FROM app_links WHERE id = ? AND admin_user_id = ? AND datetime(created_at) <= datetime(?)").bind(id, ctx.effectiveId, cutoff) : db.prepare("DELETE FROM app_links WHERE id = ? AND admin_user_id = ?").bind(id, ctx.effectiveId)
    ]);
    if (!deleted[0]?.meta?.changes)
      return fail2("\u5165\u53E3\u5DF2\u53D8\u5316\u6216\u4E0D\u7B26\u5408\u5386\u53F2\u5220\u9664\u8303\u56F4", 409);
    return json({ ok: true, data: { id, deleted: true } });
  }
  return fail2("\u63A5\u53E3\u4E0D\u5B58\u5728", 404);
}
__name(userAppLinksRoute, "userAppLinksRoute");
async function superAppLinksRoute(req, env, url, ctx) {
  const db = env.DB;
  const seg = url.pathname.split("/").filter(Boolean);
  if (seg[2] === "app-links" && seg.length === 3 && req.method === "GET") {
    const adminId = s(url.searchParams.get("admin"), 80);
    const rows3 = adminId ? await listAppLinks(db, adminId) : (await db.prepare(
      `SELECT l.*, u.username FROM app_links l LEFT JOIN app_users u ON u.id = l.admin_user_id
          ORDER BY l.admin_user_id, l.sort LIMIT 500`
    ).all()).results || [];
    return json({ ok: true, data: rows3 });
  }
  if (seg[2] === "app-links" && seg.length === 3 && req.method === "POST") {
    const body = await readJson(req);
    const adminId = s(body.admin_user_id, 80);
    if (!validId(adminId))
      return fail2("\u7BA1\u7406\u5458 ID \u65E0\u6548", 400);
    if (!await db.prepare("SELECT 1 AS ok FROM app_users WHERE id = ?").bind(adminId).first())
      return fail2("\u7BA1\u7406\u5458\u4E0D\u5B58\u5728", 404);
    return addAppLink(db, ctx, adminId, body);
  }
  if (seg[2] === "app-links" && seg.length === 4 && req.method === "DELETE") {
    const id = s(seg[3], 80);
    const row = await db.prepare("SELECT * FROM app_links WHERE id = ?").bind(id).first();
    if (!row)
      return fail2("\u5165\u53E3\u4E0D\u5B58\u5728", 404);
    const deleted = await db.batch([
      assertStmt(db, "EXISTS (SELECT 1 FROM app_links WHERE id = ?)", [id]),
      db.prepare("DELETE FROM app_links WHERE id = ?").bind(id),
      auditStmt(db, ctx, { action: "app_link.super_delete", targetType: "app_link", targetId: id, before: { admin_user_id: row.admin_user_id, title: row.title, url: row.url } })
    ]);
    if (!deleted[1]?.meta?.changes)
      return fail2("\u5165\u53E3\u5DF2\u53D8\u5316", 409);
    return json({ ok: true, data: { id, deleted: true } });
  }
  if (seg[2] === "app-perms" && seg.length === 4 && req.method === "PUT") {
    const adminId = s(seg[3], 80);
    if (!validId(adminId))
      return fail2("\u7BA1\u7406\u5458 ID \u65E0\u6548", 400);
    const body = await readJson(req);
    const enabled = body.links_enabled === void 0 ? 1 : body.links_enabled ? 1 : 0;
    const maxLinks = num(body.max_links, 1);
    if (!Number.isInteger(maxLinks) || maxLinks < 0 || maxLinks > 10)
      return fail2("max_links \u9700\u4E3A 0-10", 400);
    const hasFreeGroup = body.free_group_enabled === void 0 ? 0 : 1;
    const cur = await db.prepare("SELECT free_group_enabled FROM admin_app_perms WHERE admin_user_id = ?").bind(adminId).first();
    const previousFreeGroup = Number(cur?.free_group_enabled || 0);
    const freeGroup = body.free_group_enabled === void 0 ? previousFreeGroup : body.free_group_enabled ? 1 : 0;
    const freeGroupChanged = hasFreeGroup === 1 && previousFreeGroup !== freeGroup;
    const catalogPlan = freeGroupChanged ? await appCatalogAdminGroupsEventPlan(db, adminId, { free_group_enabled: freeGroup }) : null;
    const statements = [
      assertStmt(db, "EXISTS (SELECT 1 FROM app_users WHERE id = ?)", [adminId]),
      ...freeGroupChanged ? [
        // Prevent a stale pre-read from publishing duplicate/stale generations.
        assertStmt(
          db,
          "COALESCE((SELECT free_group_enabled FROM admin_app_perms WHERE admin_user_id = ?), 0) = ?",
          [adminId, previousFreeGroup]
        ),
        catalogPlan.guard
      ] : [],
      db.prepare(
        `INSERT INTO admin_app_perms(admin_user_id, links_enabled, max_links, free_group_enabled) VALUES(?,?,?,?)
         ON CONFLICT(admin_user_id) DO UPDATE SET links_enabled=excluded.links_enabled, max_links=excluded.max_links,
           free_group_enabled=CASE WHEN ? = 1 THEN excluded.free_group_enabled ELSE admin_app_perms.free_group_enabled END,
           updated_at=CURRENT_TIMESTAMP`
      ).bind(adminId, enabled, maxLinks, freeGroup, hasFreeGroup),
      ...catalogPlan?.statements || [],
      auditStmt(db, ctx, {
        action: "app_perm.update",
        targetType: "user",
        targetId: adminId,
        before: cur ? { free_group_enabled: cur.free_group_enabled } : null,
        after: { links_enabled: enabled, max_links: maxLinks, free_group_enabled: freeGroup }
      })
    ];
    try {
      await db.batch(statements);
    } catch (error) {
      if (/assert-failed/i.test(String(error?.message || ""))) {
        return fail2("\u7BA1\u7406\u5458\u514D\u8D39\u5206\u7EC4\u914D\u7F6E\u5DF2\u53D8\u5316\uFF0C\u8BF7\u5237\u65B0\u540E\u91CD\u8BD5", 409, { code: "APP_FREE_GROUP_STATE_CHANGED" });
      }
      throw error;
    }
    return json({ ok: true, data: { admin_user_id: adminId, links_enabled: enabled, max_links: maxLinks, free_group_enabled: freeGroup } });
  }
  if (seg[2] === "app-entitlements" && seg.length === 5 && seg[4] === "rebind" && req.method === "POST") {
    const id = s(seg[3], 80);
    const body = await readJson(req);
    const deviceId = s(body.device_id, 80);
    if (!/^[A-Za-z0-9_-]{8,80}$/.test(deviceId))
      return fail2("\u8BBE\u5907\u6807\u8BC6\u65E0\u6548", 400);
    const row = await db.prepare("SELECT id, admin_user_id, device_id FROM app_entitlements WHERE id = ?").bind(id).first();
    if (!row)
      return fail2("\u6388\u6743\u4E0D\u5B58\u5728", 404);
    const token = await entToken(env, id, deviceId);
    const catalogPlan = await appCatalogAdminGroupsEventPlan(db, row.admin_user_id, {
      entitlement_rebound: true,
      entitlement_id: id,
      previous_device_id: row.device_id,
      device_id: deviceId
    });
    const updated = await db.batch([
      catalogPlan.guard,
      assertStmt(db, "EXISTS (SELECT 1 FROM app_entitlements WHERE id = ? AND device_id = ?)", [id, row.device_id]),
      db.prepare("UPDATE app_entitlements SET device_id = ? WHERE id = ? AND device_id = ?").bind(deviceId, id, row.device_id),
      ...catalogPlan.statements,
      auditStmt(db, ctx, {
        action: "app_entitlement.rebind",
        targetType: "app_entitlement",
        targetId: id,
        before: { admin_user_id: row.admin_user_id, device_id: row.device_id },
        after: { admin_user_id: row.admin_user_id, device_id: deviceId },
        detail: "\u6362\u7ED1\u8BBE\u5907"
      })
    ]);
    if (!updated[1]?.meta?.changes)
      return fail2("\u6388\u6743\u5DF2\u88AB\u5176\u4ED6\u64CD\u4F5C\u66F4\u65B0\uFF0C\u8BF7\u5237\u65B0\u540E\u91CD\u8BD5", 409);
    return json({ ok: true, data: { id, device_id: deviceId, token } });
  }
  return fail2("\u63A5\u53E3\u4E0D\u5B58\u5728", 404);
}
__name(superAppLinksRoute, "superAppLinksRoute");
async function catalogDebug(db, data) {
  try {
    const entry = { at: new Date().toISOString(), ...data };
    await db.prepare(
      "INSERT INTO app_settings(key,value,updated_at) VALUES('last_catalog',?,CURRENT_TIMESTAMP) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=CURRENT_TIMESTAMP"
    ).bind(JSON.stringify(entry)).run();
    const hist = await db.prepare("SELECT value FROM app_settings WHERE key='catalog_attempts'").first().catch(() => null);
    let list = [];
    try { list = hist ? JSON.parse(hist.value) : []; } catch { list = []; }
    if (!Array.isArray(list)) list = [];
    list.push(entry);
    while (list.length > 12) list.shift();
    await db.prepare(
      "INSERT INTO app_settings(key,value,updated_at) VALUES('catalog_attempts',?,CURRENT_TIMESTAMP) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=CURRENT_TIMESTAMP"
    ).bind(JSON.stringify(list)).run();
  } catch {
  }
}
async function publicApkProxy(env, url) {
  if (url.pathname !== "/api/app/public-apk") return null;
  const token = String(env.GH_BUILD_TOKEN || "");
  if (!token) return fail2("\u4E0B\u8F7D\u672A\u914D\u7F6E", 503);
  const api = "https://api.github.com/repos/sxna-web/xingyue/contents/xingyue-latest.apk?ref=artifacts/public";
  const upstream = await fetch(api, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github.raw", "User-Agent": "starjump-worker" }
  });
  if (!upstream.ok || !upstream.body) return fail2("\u516C\u7248\u5305\u4E0B\u8F7D\u5931\u8D25", 502);
  const headers = new Headers();
  headers.set("content-type", "application/vnd.android.package-archive");
  headers.set("content-disposition", 'attachment; filename="xingyue-latest.apk"');
  headers.set("cache-control", "public, max-age=120");
  return new Response(upstream.body, { status: 200, headers });
}
async function privateApkProxy(env, url) {
  if (url.pathname !== "/api/app/private-apk") return null;
  const code = s(url.searchParams.get("code"), 40).toUpperCase();
  const token = String(env.GH_BUILD_TOKEN || "");
  if (!code) return fail2("\u7F3A\u5C11\u7F16\u53F7", 400);
  if (!token) return fail2("\u79C1\u7248\u4E0B\u8F7D\u672A\u914D\u7F6E", 503);
  const api = `https://api.github.com/repos/sxna-web/xingyue/contents/${code}/latest.apk?ref=private-apks`;
  const upstream = await fetch(api, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github.raw", "User-Agent": "starjump-worker" }
  });
  if (!upstream.ok || !upstream.body)
    return fail2("\u79C1\u7248\u5305\u8FD8\u672A\u751F\u6210", 404);
  const headers = new Headers();
  headers.set("content-type", "application/vnd.android.package-archive");
  headers.set("content-disposition", `attachment; filename="xingyue-private-${code}.apk"`);
  headers.set("cache-control", "public, max-age=120");
  return new Response(upstream.body, { status: 200, headers });
}
async function appPrivateForMe(env, url) {
  if (url.pathname !== "/api/app/private-for-me") return null;
  const db = env.DB;
  if (!db) return fail2("D1 binding DB \u672A\u914D\u7F6E", 500);
  const deviceId = s(url.searchParams.get("device_id"), 80);
  const tokens = [...new Set(url.searchParams.getAll("token").map((v) => s(v, 200)).filter(Boolean))];
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(deviceId)) return fail2("\u8BBE\u5907\u6807\u8BC6\u65E0\u6548", 400);
  if (!tokens.length) return json({ ok: true, data: null });
  const ents = await db.prepare(
    "SELECT id, admin_user_id FROM app_entitlements WHERE device_id = ? AND status = 'active' AND datetime(expires_at) > datetime('now')"
  ).bind(deviceId).all().catch(() => ({ results: [] }));
  const adminIds = new Set();
  for (const ent of ents.results || []) {
    for (const t of tokens) {
      if (await verifyEntToken(env, ent.id, deviceId, t)) { adminIds.add(ent.admin_user_id); break; }
    }
  }
  for (const adminId of adminIds) {
    const perm = await db.prepare("SELECT value FROM app_settings WHERE key = ?").bind("private_enabled:" + adminId).first().catch(() => null);
    if (!perm || String(perm.value) !== "1") continue;
    const codeRow = await db.prepare("SELECT code FROM admin_share_codes WHERE admin_user_id = ?").bind(adminId).first().catch(() => null);
    if (!codeRow) continue;
    const rel = await db.prepare("SELECT version_code, version_name FROM releases WHERE active = 1 ORDER BY version_code DESC LIMIT 1").first().catch(() => null);
    return json({ ok: true, data: {
      admin_code: codeRow.code,
      url: "https://admin.xingchi.work/api/app/private-apk?code=" + codeRow.code,
      version_code: Number(rel?.version_code || 0) + 1000,
      version_name: String(rel?.version_name || "") + ".01"
    } });
  }
  return json({ ok: true, data: null });
}
async function appBrandRoute(env, url) {
  if (url.pathname !== "/api/app/brand" || !env.DB) return null;
  const code = s(url.searchParams.get("admin_code"), 40).toUpperCase();
  if (!code) return fail2("\u7F3A\u5C11\u7BA1\u7406\u5458\u7F16\u53F7", 400);
  const row = await env.DB.prepare(
    "SELECT admin_user_id FROM admin_share_codes WHERE code = ?"
  ).bind(code).first().catch(() => null);
  if (!row) return fail2("\u7BA1\u7406\u5458\u7F16\u53F7\u65E0\u6548", 404);
  const entry = await env.DB.prepare(
    "SELECT url, enabled FROM app_purchase_entries WHERE admin_user_id = ?"
  ).bind(row.admin_user_id).first().catch(() => null);
  let brand = null;
  let privateEnabled = false;
  try {
    const cfgRow = await env.DB.prepare(
      "SELECT value FROM app_settings WHERE key = ?"
    ).bind("brand_config:" + row.admin_user_id).first();
    brand = cfgRow ? JSON.parse(cfgRow.value) : null;
    const perm = await env.DB.prepare(
      "SELECT value FROM app_settings WHERE key = ?"
    ).bind("private_enabled:" + row.admin_user_id).first().catch(() => null);
    privateEnabled = perm ? String(perm.value) === "1" : false;
  } catch {
    brand = null;
  }
  return json({
    ok: true,
    data: {
      admin_user_id: row.admin_user_id,
      url: entry && Number(entry.enabled) === 1 ? String(entry.url || "") : "",
      private: privateEnabled
        ? {
            download_url: "https://admin.xingchi.work/api/app/private-apk?code=" + code,
            backup_url: brand ? String(brand.backup_url || "") : ""
          }
        : null,
      brand: brand && brand.enabled
        ? {
            version_code: Number(brand.version_code || 0),
            version_name: String(brand.version_name || ""),
            download_url: String(brand.download_url || ""),
            backup_url: String(brand.backup_url || "")
          }
        : null
    }
  });
}
async function appUnbindRoute(req, env, url) {
  if (url.pathname !== "/api/app/unbind" || req.method !== "POST") return null;
  if (appUpdateRequired(req, env))
    return fail2("\u8BF7\u66F4\u65B0\u5230\u6700\u65B0\u7248\u672C\u540E\u4F7F\u7528", 426, { code: "APP_UPDATE_REQUIRED" });
  const body = await readJson(req);
  const deviceId = s(body.device_id, 80);
  const token = s(body.token, 200);
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(deviceId)) return fail2("\u8BBE\u5907\u6807\u8BC6\u65E0\u6548", 400);
  const ents = await env.DB.prepare(
    "SELECT id, card_id, admin_user_id FROM app_entitlements WHERE device_id = ? AND status = 'active'"
  ).bind(deviceId).all();
  let unbound = 0;
  for (const ent of ents.results || []) {
    if (!(await verifyEntToken(env, ent.id, deviceId, token))) continue;
    await env.DB.prepare(
      "UPDATE app_entitlements SET status = 'revoked', purge_at = datetime('now', '+10 minutes') WHERE id = ?"
    ).bind(ent.id).run().catch(() => {});
    await env.DB.prepare(
      "INSERT INTO app_card_events(card_id, admin_user_id, action, detail, device_id) VALUES(?,?,?,?,?)"
    ).bind(ent.card_id, ent.admin_user_id, "unbind", "\u5728 APP \u89E3\u7ED1\u8BBE\u5907", deviceId).run().catch(() => {});
    unbound++;
  }
  if (!unbound) return fail2("\u6388\u6743\u4EE4\u724C\u65E0\u6548\u6216\u5DF2\u89E3\u7ED1", 403, { code: "BAD_TOKEN" });
  return json({ ok: true, data: { unbound, purge_minutes: 10 } });
}
async function appLinksForDevice(req, env, url, credentials = null) {
  const db = env.DB;
  const deviceId = credentials ? credentials.deviceId : s(url.searchParams.get("device_id"), 80);
  const tokens = credentials ? credentials.tokens : [...new Set(url.searchParams.getAll("token").map((value) => s(value, 200)).filter(Boolean))];
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(deviceId))
    return fail2("\u8BBE\u5907\u6807\u8BC6\u65E0\u6548", 400);
  if (tokens.length > 100)
    return fail2("\u6388\u6743\u4EE4\u724C\u6570\u91CF\u8FC7\u591A", 400, { code: "TOO_MANY_ENTITLEMENT_TOKENS" });
  if (!tokens.length)
    return fail2("\u6388\u6743\u4EE4\u724C\u65E0\u6548", 403, { code: "BAD_TOKEN" });
  const ents = await db.prepare(
    `SELECT e.id, e.admin_user_id FROM app_entitlements e
      JOIN app_cards c ON c.id = e.card_id AND c.admin_user_id = e.admin_user_id
      WHERE e.device_id = ? AND e.status = 'active'
        AND datetime(e.expires_at) > datetime('now')
        AND c.id IS NOT NULL AND c.status = 'used' AND COALESCE(c.manual_disabled, 0) = 0
        AND (c.expires_at IS NULL OR datetime(c.expires_at) > datetime('now'))
      ORDER BY e.created_at DESC`
  ).bind(deviceId).all();
  const authorized = [];
  for (const ent of ents.results || []) {
    for (const candidate of tokens) {
      if (await verifyEntToken(env, ent.id, deviceId, candidate)) {
        authorized.push(ent);
        break;
      }
    }
  }
  if (!authorized.length)
    return fail2("\u6388\u6743\u4EE4\u724C\u65E0\u6548", 403, { code: "BAD_TOKEN" });
  const adminIds = [...new Set(authorized.map((x) => x.admin_user_id).filter(Boolean))];
  const out = [];
  for (const adminId of adminIds) {
    const perms = await adminPerms(db, adminId);
    if (!perms.links_enabled)
      continue;
    const rows3 = await db.prepare(
      "SELECT id, title, url FROM app_links WHERE admin_user_id = ? AND enabled = 1 ORDER BY sort ASC, created_at ASC"
    ).bind(adminId).all();
    const list = rows3.results || [];
    if (!list.length)
      out.push({ id: "default", admin_user_id: adminId, title: "\u8D2D\u4E70\u5361\u5BC6", url: "", default: true });
    else
      for (const item of list)
        out.push({ ...item, admin_user_id: adminId });
  }
  return json({ ok: true, data: out });
}
__name(appLinksForDevice, "appLinksForDevice");
var PURCHASE_PUBLIC_URL_KEY = "public_purchase_url";
var PURCHASE_PUBLIC_URL_DEFAULT = "https://www.baidu.com/";
var PURCHASE_URL_MAX = 500;
function purchaseUrlValid(raw) {
  if (typeof raw !== "string")
    return null;
  const value = raw.trim();
  if (!value || value.length > PURCHASE_URL_MAX)
    return null;
  if (!/^https?:\/\//i.test(value))
    return null;
  return validHttpUrl(value);
}
__name(purchaseUrlValid, "purchaseUrlValid");
async function purchasePublicUrl(db) {
  try {
    const row = await db.prepare(
      "SELECT value FROM app_settings WHERE key = ?"
    ).bind(PURCHASE_PUBLIC_URL_KEY).first();
    return purchaseUrlValid(row?.value) || PURCHASE_PUBLIC_URL_DEFAULT;
  } catch {
    return PURCHASE_PUBLIC_URL_DEFAULT;
  }
}
__name(purchasePublicUrl, "purchasePublicUrl");
async function resolvePurchaseEntryUrl(db, adminIds) {
  for (const adminId of adminIds) {
    if (!validId(adminId))
      continue;
    let row;
    try {
      row = await db.prepare(
        "SELECT admin_user_id, url, enabled FROM app_purchase_entries WHERE admin_user_id = ?"
      ).bind(adminId).first();
    } catch {
      return null;
    }
    if (!row || Number(row.enabled) !== 1)
      continue;
    const url = purchaseUrlValid(row.url);
    if (!url)
      continue;
    if (await vipExpiredOverGrace(db, adminId))
      continue;
    return url;
  }
  return null;
}
__name(resolvePurchaseEntryUrl, "resolvePurchaseEntryUrl");
async function appPurchaseBodyRoute(req, env) {
  const db = env.DB;
  const publicUrl = await purchasePublicUrl(db);
  function publicReply() {
    return json({ ok: true, data: { url: publicUrl, source: "public" } });
  }
  __name(publicReply, "publicReply");
  let body;
  try {
    body = await readJson(req, { requireContentType: true });
  } catch {
    return publicReply();
  }
  if (!body || typeof body !== "object" || Array.isArray(body) || body.transport_version !== 1)
    return publicReply();
  const deviceId = typeof body.device_id === "string" ? body.device_id : "";
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(deviceId))
    return publicReply();
  const rawTokens = Array.isArray(body.tokens) ? body.tokens : [];
  if (!rawTokens.length || rawTokens.length > 100)
    return publicReply();
  if (rawTokens.some((value) => typeof value !== "string" || !value || value.length > 200 || value !== value.trim()))
    return publicReply();
  const tokens = [...new Set(rawTokens)];
  const ents = await db.prepare(
    `SELECT e.id, e.admin_user_id FROM app_entitlements e
      JOIN app_cards c ON c.id = e.card_id AND c.admin_user_id = e.admin_user_id
      WHERE e.device_id = ? AND e.status = 'active'
        AND datetime(e.expires_at) > datetime('now')
        AND c.id IS NOT NULL AND c.status = 'used' AND COALESCE(c.manual_disabled, 0) = 0
        AND (c.expires_at IS NULL OR datetime(c.expires_at) > datetime('now'))
      ORDER BY e.created_at DESC`
  ).bind(deviceId).all();
  const adminIds = [];
  for (const ent of ents.results || []) {
    for (const token of tokens) {
      if (await verifyEntToken(env, ent.id, deviceId, token)) {
        if (ent.admin_user_id && !adminIds.includes(ent.admin_user_id))
          adminIds.push(ent.admin_user_id);
        break;
      }
    }
  }
  if (!adminIds.length)
    return publicReply();
  let adminUrl = null;
  try {
    adminUrl = await resolvePurchaseEntryUrl(db, adminIds);
  } catch {
    adminUrl = null;
  }
  if (!adminUrl)
    return publicReply();
  return json({ ok: true, data: { url: adminUrl, source: "admin" } });
}
__name(appPurchaseBodyRoute, "appPurchaseBodyRoute");
async function userPurchaseEntryRoute(req, env, url, ctx) {
  const db = env.DB;
  const adminId = ctx.effectiveId;
  if (req.method === "GET") {
    const row = await db.prepare(
      "SELECT url, enabled FROM app_purchase_entries WHERE admin_user_id = ?"
    ).bind(adminId).first();
    if (!row) return json({ ok: true, data: { url: null, enabled: false, configured: false } });
    return json({ ok: true, data: { url: row.url, enabled: Number(row.enabled) === 1, configured: true } });
  }
  if (req.method !== "PUT")
    return fail2("接口不存在", 404);
  const vipRow = await db.prepare(
    "SELECT 1 AS ok FROM admin_vip_activations WHERE user_id = ? AND datetime(ends_at) > datetime('now') LIMIT 1"
  ).bind(adminId).first();
  if (!vipRow)
    return fail2("需要有效的 VIP 会员才能配置购卡入口", 403, { code: "VIP_REQUIRED" });
  const body = await readJson(req);
  const claimed = s(body.admin_user_id, 80);
  if (claimed && claimed !== adminId)
    return fail2("只能修改本人的购卡入口", 403, { code: "ADMIN_SCOPE_FORBIDDEN" });
  const nextUrl = purchaseUrlValid(body.url);
  if (!nextUrl)
    return fail2("链接必须是 http(s) 地址且不超过 500 字符", 400, { code: "INVALID_PURCHASE_URL" });
  const parsedEnabled = parseBool01(body.enabled);
  const nextEnabled = parsedEnabled === null ? 1 : parsedEnabled;
  const before = await db.prepare(
    "SELECT url, enabled FROM app_purchase_entries WHERE admin_user_id = ?"
  ).bind(adminId).first();
  try {
    await userBatch(db, ctx, [
      assertStmt(db, "EXISTS (SELECT 1 FROM app_users WHERE id = ?)", [adminId]),
      db.prepare(
        `INSERT INTO app_purchase_entries(admin_user_id, url, enabled, updated_at, updated_by)
         VALUES(?,?,?,CURRENT_TIMESTAMP,?)
         ON CONFLICT(admin_user_id) DO UPDATE SET url=excluded.url, enabled=excluded.enabled,
           updated_at=CURRENT_TIMESTAMP, updated_by=excluded.updated_by`
      ).bind(adminId, nextUrl, nextEnabled, ctx.actorId || adminId),
      auditStmt(db, ctx, {
        action: "app_purchase.entry.update",
        targetType: "app_purchase_entry",
        targetId: adminId,
        before: before ? { url: before.url, enabled: Number(before.enabled) === 1 } : null,
        after: { url: nextUrl, enabled: nextEnabled === 1 },
        detail: "管理员自助配置购卡入口"
      })
    ]);
  } catch (e) {
    if (/assert-failed|malformed JSON/i.test(String(e?.message || ""))) {
      return fail2("账号状态刚刚发生变化，请刷新后重试", 409, { code: "PURCHASE_STATE_CHANGED" });
    }
    throw e;
  }
  return json({ ok: true, data: { url: nextUrl, enabled: nextEnabled === 1 } });
}
__name(userPurchaseEntryRoute, "userPurchaseEntryRoute");
const PURCHASE_LINKS_KEY = "purchase_links";
async function purchaseLinkList(db) {
  const row = await db.prepare("SELECT value FROM app_settings WHERE key = ?").bind(PURCHASE_LINKS_KEY).first().catch(() => null);
  try {
    const arr = JSON.parse(row?.value || "[]");
    return Array.isArray(arr) ? arr.filter((x) => x && typeof x.url === "string" && x.url) : [];
  } catch {
    return [];
  }
}
async function superPurchaseRoute(req, env, url, ctx) {
  const db = env.DB;
  const seg = url.pathname.split("/").filter(Boolean);
  if (seg[2] === "purchase-entries" && seg.length === 3 && req.method === "GET") {
    const paging = parsePaging(url.searchParams);
    if (paging.error)
      return fail2(paging.error, 400);
    const total = await db.prepare("SELECT COUNT(*) AS total FROM app_users WHERE role = 'user'").first();
    const rows3 = await db.prepare(
      `SELECT u.id, u.username, u.status, e.url, e.enabled, e.updated_at, e.updated_by
         FROM app_users u
         LEFT JOIN app_purchase_entries e ON e.admin_user_id = u.id
        WHERE u.role = 'user'
        ORDER BY u.created_at ASC, u.id ASC LIMIT ? OFFSET ?`
    ).bind(paging.limit, paging.offset).all();
    const data = (rows3.results || []).map((row) => ({
      admin_user_id: row.id,
      username: row.username,
      status: row.status,
      configured: !!row.url,
      url: row.url || "",
      enabled: row.url ? Number(row.enabled) === 1 : false,
      updated_at: row.updated_at || null,
      updated_by: row.updated_by || null
    }));
    return json({
      ok: true,
      data,
      total: Number(total?.total || 0),
      limit: paging.limit,
      offset: paging.offset,
      public_purchase_url: await purchasePublicUrl(db)
    });
  }
  if (seg[2] === "purchase-entries" && seg.length === 4 && req.method === "PUT") {
    const adminId = s(seg[3], 80);
    if (!validId(adminId))
      return fail2("管理员 ID 无效", 400);
    const target = await db.prepare("SELECT id, username FROM app_users WHERE id = ?").bind(adminId).first();
    if (!target)
      return fail2("管理员不存在", 404);
    const body = await readJson(req);
    const nextUrl = purchaseUrlValid(body.url);
    if (!nextUrl)
      return fail2("链接必须是 http(s) 地址且不超过 500 字符", 400, { code: "INVALID_PURCHASE_URL" });
    const before = await db.prepare(
      "SELECT url, enabled FROM app_purchase_entries WHERE admin_user_id = ?"
    ).bind(adminId).first();
    const parsedEnabled = parseBool01(body.enabled);
    const nextEnabled = parsedEnabled === null ? (before ? Number(before.enabled) : 1) : parsedEnabled;
    await db.batch([
      assertStmt(db, "EXISTS (SELECT 1 FROM app_users WHERE id = ?)", [adminId]),
      db.prepare(
        `INSERT INTO app_purchase_entries(admin_user_id, url, enabled, updated_at, updated_by)
         VALUES(?,?,?,CURRENT_TIMESTAMP,?)
         ON CONFLICT(admin_user_id) DO UPDATE SET url=excluded.url, enabled=excluded.enabled,
           updated_at=CURRENT_TIMESTAMP, updated_by=excluded.updated_by`
      ).bind(adminId, nextUrl, nextEnabled, ctx.actorId),
      auditStmt(db, ctx, {
        action: "super.purchase.entry.update",
        targetType: "app_purchase_entry",
        targetId: adminId,
        before: before ? { url: before.url, enabled: Number(before.enabled) === 1 } : null,
        after: { url: nextUrl, enabled: nextEnabled === 1 },
        detail: "超管修改管理员购卡入口"
      })
    ]);
    return json({ ok: true, data: { admin_user_id: adminId, url: nextUrl, enabled: nextEnabled === 1 } });
  }
  if (seg[2] === "purchase-links" && seg.length === 3 && req.method === "GET") {
    return json({ ok: true, data: await purchaseLinkList(db) });
  }
  if (seg[2] === "purchase-links" && seg.length === 3 && req.method === "PUT") {
    const body = await readJson(req);
    const list = Array.isArray(body.links) ? body.links.slice(0, 10) : [];
    const clean = [];
    for (const item of list) {
      const linkUrl = purchaseUrlValid(item && item.url);
      if (!linkUrl) return fail2("\u6BCF\u6761\u8D2D\u4E70\u94FE\u63A5\u5FC5\u987B\u662F http(s) \u5730\u5740", 400, { code: "INVALID_PURCHASE_URL" });
      clean.push({ name: s(item.name, 40) || "\u8D2D\u4E70\u5165\u53E3", url: linkUrl, enabled: item.enabled !== false });
    }
    const before = await purchaseLinkList(db);
    await db.batch([
      db.prepare("INSERT INTO app_settings(key,value,updated_at) VALUES(?,?,CURRENT_TIMESTAMP) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=CURRENT_TIMESTAMP").bind(PURCHASE_LINKS_KEY, JSON.stringify(clean)),
      auditStmt(db, ctx, {
        action: "super.purchase.links.update",
        targetType: "settings",
        targetId: PURCHASE_LINKS_KEY,
        before: { count: before.length },
        after: { count: clean.length },
        detail: "\u7B2C\u4E09\u65B9\u53D1\u5361\u5E73\u53F0\u94FE\u63A5"
      })
    ]);
    return json({ ok: true, data: clean });
  }
  if (seg[2] === "purchase-settings" && seg.length === 3 && req.method === "PUT") {
    const body = await readJson(req);
    const nextUrl = purchaseUrlValid(body.public_purchase_url);
    if (!nextUrl)
      return fail2("公共购卡链接必须是 http(s) 地址且不超过 500 字符", 400, { code: "INVALID_PURCHASE_URL" });
    const current = await db.prepare(
      "SELECT value FROM app_settings WHERE key = ?"
    ).bind(PURCHASE_PUBLIC_URL_KEY).first();
    await db.batch([
      db.prepare(
        "INSERT INTO app_settings(key,value,updated_at) VALUES(?,?,CURRENT_TIMESTAMP) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=CURRENT_TIMESTAMP"
      ).bind(PURCHASE_PUBLIC_URL_KEY, nextUrl),
      db.prepare("INSERT INTO admin_audit(action, detail) VALUES('setting.update', ?)").bind(JSON.stringify({ key: PURCHASE_PUBLIC_URL_KEY })),
      auditStmt(db, ctx, {
        action: "super.purchase.settings.update",
        targetType: "settings",
        targetId: PURCHASE_PUBLIC_URL_KEY,
        before: { public_purchase_url: current?.value || null },
        after: { public_purchase_url: nextUrl },
        detail: "公共购卡入口链接"
      })
    ]);
    return json({ ok: true, data: { public_purchase_url: nextUrl } });
  }
  return fail2("接口不存在", 404);
}
__name(superPurchaseRoute, "superPurchaseRoute");
var APP_GROUP_MODES = /* @__PURE__ */ new Set(["public", "assigned", "free", "card"]);
async function groupNodeList(db, groupId) {
  const rows3 = await db.prepare(
    `SELECT s.name AS source_name, n.id, n.name, n.protocol, n.server, n.port, n.uri, n.tier
       FROM app_group_sources gs
       JOIN app_groups g ON g.id = gs.group_id
       JOIN subscription_sources s ON s.id = gs.source_id
       JOIN node_records n ON n.source_id = s.id
       LEFT JOIN node_overrides ove ON ove.user_id = g.admin_user_id AND ove.node_id = n.id AND ove.field_name = 'enabled'
       LEFT JOIN node_overrides ova ON ova.user_id = g.admin_user_id AND ova.node_id = n.id AND ova.field_name = 'app_visible'
       LEFT JOIN node_lifecycle nl ON nl.node_id = n.id
      WHERE gs.group_id = ? AND s.enabled = 1
        AND COALESCE(ove.override_value, n.enabled) = 1
        AND COALESCE(ova.override_value, '1') <> '0'
        AND COALESCE(nl.state, 'ok') NOT IN ('stale', 'disabled')
        AND NOT EXISTS (SELECT 1 FROM source_approvals a WHERE a.source_id = s.id AND a.status <> 'approved')
      ORDER BY n.name ASC, n.id ASC LIMIT 2001`
  ).bind(groupId).all();
  const results = rows3.results || [];
  // Owner rule (2026-12-06): node-level groups created from the admin's Star groups also feed
  // the APP catalog. They live as raw URIs, so parse them here and keep the same node shape.
  // Star groups are node pools: read the group's current items live so later edits
  // (adding/removing nodes) apply to every card already bound to the group.
  const meta = await db.prepare(
    "SELECT conv_group_id FROM app_groups WHERE id = ?"
  ).bind(groupId).first().catch(() => null);
  const convGroupId = meta && meta.conv_group_id ? String(meta.conv_group_id) : "";
  let extra = { results: [] };
  if (convGroupId) {
    extra = await db.prepare(
      "SELECT uri, name FROM admin_node_group_items WHERE group_id = ? LIMIT 1000"
    ).bind(convGroupId).all().catch(() => ({ results: [] }));
  } else {
    extra = await db.prepare(
      "SELECT uri, name FROM app_group_node_items WHERE group_id = ? LIMIT 1000"
    ).bind(groupId).all().catch(() => ({ results: [] }));
  }
  const seen = new Set(results.map((n) => n.uri));
  const merged = results.slice();
  for (const item of extra.results || []) {
    if (!item.uri || seen.has(item.uri)) continue;
    let parsed = null;
    try {
      parsed = parseNodeFull(item.uri);
    } catch {
      continue;
    }
    merged.push({
      id: "gi-" + (await sha256Hex3(item.uri)).slice(0, 16),
      name: s(item.name, 120) || parsed.name || "",
      protocol: parsed.protocol || "",
      server: parsed.server || "",
      port: Number(parsed.port) || 0,
      uri: item.uri,
      tier: "free",
      source_name: "\u661F\u8DC3\u5206\u7EC4"
    });
    seen.add(item.uri);
  }
  return { nodes: merged.slice(0, 2e3), complete: merged.length <= 2e3 };
}
__name(groupNodeList, "groupNodeList");
async function superAppGroupsRoute(req, env, url, ctx) {
  const db = env.DB;
  const seg = url.pathname.split("/").filter(Boolean);
  const id = s(seg[3], 80);
  if (seg.length === 3 && req.method === "GET") {
    const adminId = s(url.searchParams.get("admin"), 80);
    const rows3 = adminId ? await db.prepare("SELECT * FROM app_groups WHERE admin_user_id = ? ORDER BY sort ASC, created_at ASC, id ASC").bind(adminId).all() : await db.prepare("SELECT * FROM app_groups ORDER BY admin_user_id, sort ASC, id ASC LIMIT 500").all();
    return json({ ok: true, data: rows3.results || [] });
  }
  if (seg.length === 3 && req.method === "POST") {
    const body = await readJson(req);
    const adminId = s(body.admin_user_id, 80);
    const name = s(body.name, 40);
    const mode = s(body.mode, 20) || "assigned";
    if (!validId(adminId))
      return fail2("\u7BA1\u7406\u5458 ID \u65E0\u6548", 400);
    if (!name)
      return fail2("\u5206\u7EC4\u540D\u4E0D\u80FD\u4E3A\u7A7A", 400);
    if (!APP_GROUP_MODES.has(mode))
      return fail2("mode \u53EA\u80FD\u662F public/assigned/free/card", 400);
    if (mode === "free" && await appFreeGroupAlreadyExists(db, adminId)) {
      return fail2("\u6BCF\u4F4D VIP \u7BA1\u7406\u5458\u53EA\u80FD\u8BBE\u7F6E\u4E00\u4E2A\u514D\u8D39\u5206\u7EC4", 409, { code: "FREE_GROUP_ALREADY_EXISTS" });
    }
    const gid = newId2();
    await db.batch([
      assertStmt(db, "EXISTS (SELECT 1 FROM app_users WHERE id = ?)", [adminId]),
      ...mode === "free" ? [appFreeGroupUniquenessGuard(db, adminId)] : [],
      db.prepare("INSERT INTO app_groups(id, admin_user_id, name, mode, sort) VALUES(?,?,?,?,?)").bind(gid, adminId, name, mode, num(body.sort, 100)),
      ...appCatalogEventStatements(db, adminId, [{ kind: "upsert", groupId: gid, payload: { name, mode, enabled: 1, sort: num(body.sort, 100) } }]),
      auditStmt(db, ctx, { action: "app_group.super_create", targetType: "app_group", targetId: gid, after: { admin_user_id: adminId, name, mode } })
    ]);
    return json({ ok: true, data: { id: gid, name, mode } }, 201);
  }
  if (seg.length === 4 && req.method === "PUT") {
    const body = await readJson(req);
    const row = await db.prepare("SELECT * FROM app_groups WHERE id = ?").bind(id).first();
    if (!row)
      return fail2("\u5206\u7EC4\u4E0D\u5B58\u5728", 404);
    const name = body.name === void 0 ? row.name : s(body.name, 40);
    const mode = body.mode === void 0 ? row.mode : s(body.mode, 20);
    const enabled = body.enabled === void 0 ? row.enabled : body.enabled ? 1 : 0;
    const sort = body.sort === void 0 ? row.sort : num(body.sort, row.sort);
    if (!name)
      return fail2("\u5206\u7EC4\u540D\u4E0D\u80FD\u4E3A\u7A7A", 400);
    if (!APP_GROUP_MODES.has(mode))
      return fail2("mode \u4E0D\u5408\u6CD5", 400);
    if (mode === "free" && row.mode !== "free" && await appFreeGroupAlreadyExists(db, row.admin_user_id, id)) {
      return fail2("\u6BCF\u4F4D VIP \u7BA1\u7406\u5458\u53EA\u80FD\u8BBE\u7F6E\u4E00\u4E2A\u514D\u8D39\u5206\u7EC4", 409, { code: "FREE_GROUP_ALREADY_EXISTS" });
    }
    await db.batch([
      assertStmt(db, "EXISTS (SELECT 1 FROM app_groups WHERE id = ?)", [id]),
      ...mode === "free" && row.mode !== "free" ? [appFreeGroupUniquenessGuard(db, row.admin_user_id, id)] : [],
      db.prepare("UPDATE app_groups SET name=?, mode=?, enabled=?, sort=? WHERE id=?").bind(name, mode, enabled, sort, id),
      ...appCatalogEventStatements(db, row.admin_user_id, [{ kind: "upsert", groupId: id, payload: { name, mode, enabled, sort } }]),
      auditStmt(db, ctx, { action: "app_group.super_update", targetType: "app_group", targetId: id, before: { admin_user_id: row.admin_user_id, name: row.name, mode: row.mode, enabled: row.enabled, sort: row.sort }, after: { admin_user_id: row.admin_user_id, name, mode, enabled, sort } })
    ]);
    return json({ ok: true, data: { id, name, mode, enabled, sort } });
  }
  if (seg.length === 4 && req.method === "DELETE") {
    const row = await db.prepare("SELECT * FROM app_groups WHERE id = ?").bind(id).first();
    if (!row)
      return fail2("\u5206\u7EC4\u4E0D\u5B58\u5728", 404);
    const mappings = await cardGroupMappingHistory(db, row.admin_user_id, id);
    if (mappings.unavailable)
      return fail2("\u65E0\u6CD5\u786E\u8BA4\u5361\u5BC6\u5206\u7EC4\u5173\u8054\u72B6\u6001\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5", 503, { code: "APP_GROUP_MAPPING_CHECK_UNAVAILABLE" });
    if (mappings.hasHistory)
      return fail2("\u8BE5\u5206\u7EC4\u66FE\u5173\u8054\u5361\u5BC6\uFF0C\u5F53\u524D\u7248\u672C\u6682\u4E0D\u5141\u8BB8\u7269\u7406\u5220\u9664\uFF1B\u5F85 APP \u589E\u91CF\u540C\u6B65\u4E0E\u6E05\u7406\u786E\u8BA4\u673A\u5236\u5B8C\u6210\u540E\u518D\u5F00\u653E\u5220\u9664", 409, { code: "APP_GROUP_HAS_CARD_MAPPING_HISTORY" });
    await db.batch([
      assertStmt(db, "EXISTS (SELECT 1 FROM app_groups WHERE id = ?)", [id]),
      db.prepare("DELETE FROM app_group_sources WHERE group_id = ? AND EXISTS (SELECT 1 FROM app_groups WHERE id = ?)").bind(id, id),
      db.prepare("DELETE FROM app_group_members WHERE group_id = ? AND EXISTS (SELECT 1 FROM app_groups WHERE id = ?)").bind(id, id),
      db.prepare("DELETE FROM app_groups WHERE id = ?").bind(id),
      ...appCatalogEventStatements(db, row.admin_user_id, [{ kind: "tombstone", groupId: id, payload: { deleted: true, name: row.name, mode: row.mode } }]),
      auditStmt(db, ctx, { action: "app_group.super_delete", targetType: "app_group", targetId: id, before: { admin_user_id: row.admin_user_id, name: row.name, mode: row.mode } })
    ]);
    return json({ ok: true, data: { id, deleted: true } });
  }
  if (seg.length === 5 && seg[4] === "sources" && req.method === "POST") {
    const body = await readJson(req);
    const sourceId = s(body.source_id, 80);
    if (!sourceId)
      return fail2("\u6765\u6E90 ID \u65E0\u6548", 400);
    const groupRow = await db.prepare("SELECT admin_user_id FROM app_groups WHERE id = ?").bind(id).first();
    if (!groupRow)
      return fail2("\u5206\u7EC4\u4E0D\u5B58\u5728", 404);
    const exists = await db.prepare("SELECT 1 AS ok FROM subscription_sources WHERE id = ?").bind(sourceId).first();
    if (!exists)
      return fail2("\u6765\u6E90\u4E0D\u5B58\u5728", 404);
    const catalogPlan = await appCatalogGroupSourceEventPlan(db, groupRow.admin_user_id, id, sourceId, true);
    await db.batch([
      catalogPlan.guard,
      assertStmt(db, "EXISTS (SELECT 1 FROM app_groups WHERE id = ?) AND EXISTS (SELECT 1 FROM subscription_sources WHERE id = ?)", [id, sourceId]),
      db.prepare("INSERT OR IGNORE INTO app_group_sources(group_id, source_id) SELECT ?, ? WHERE EXISTS (SELECT 1 FROM app_groups WHERE id = ?) AND EXISTS (SELECT 1 FROM subscription_sources WHERE id = ?)").bind(id, sourceId, id, sourceId),
      ...catalogPlan.statements,
      auditStmt(db, ctx, { action: "app_group.super_source_add", targetType: "app_group", targetId: id, after: { source_id: sourceId } })
    ]);
    return json({ ok: true, data: { group_id: id, source_id: sourceId } }, 201);
  }
  if (seg.length === 6 && seg[4] === "sources" && req.method === "DELETE") {
    const sourceId = s(seg[5], 80);
    const groupRow = await db.prepare("SELECT admin_user_id FROM app_groups WHERE id = ?").bind(id).first();
    if (!groupRow)
      return fail2("\u5206\u7EC4\u4E0D\u5B58\u5728", 404);
    const catalogPlan = await appCatalogGroupSourceEventPlan(db, groupRow.admin_user_id, id, sourceId, false);
    const deleted = await db.batch([
      catalogPlan.guard,
      assertStmt(db, "EXISTS (SELECT 1 FROM app_groups WHERE id = ?)", [id]),
      db.prepare("DELETE FROM app_group_sources WHERE group_id = ? AND source_id = ? AND EXISTS (SELECT 1 FROM app_groups WHERE id = ?)").bind(id, sourceId, id),
      ...catalogPlan.statements,
      auditStmt(db, ctx, { action: "app_group.super_source_remove", targetType: "app_group", targetId: id, before: { source_id: sourceId } })
    ]);
    return json({ ok: true, data: { removed: !!deleted[1]?.meta?.changes } });
  }
  if (seg.length === 5 && seg[4] === "members" && req.method === "POST") {
    const body = await readJson(req);
    const deviceId = s(body.device_id, 80);
    if (!/^[A-Za-z0-9_-]{8,80}$/.test(deviceId))
      return fail2("\u8BBE\u5907\u6807\u8BC6\u65E0\u6548", 400);
    const groupRow = await db.prepare("SELECT admin_user_id FROM app_groups WHERE id = ?").bind(id).first();
    if (!groupRow)
      return fail2("\u5206\u7EC4\u4E0D\u5B58\u5728", 404);
    await db.batch([
      assertStmt(db, "EXISTS (SELECT 1 FROM app_groups WHERE id = ?)", [id]),
      db.prepare("INSERT OR IGNORE INTO app_group_members(group_id, device_id) SELECT ?, ? WHERE EXISTS (SELECT 1 FROM app_groups WHERE id = ?)").bind(id, deviceId, id),
      ...appCatalogEventStatements(db, groupRow.admin_user_id, [{ kind: "upsert", groupId: id, payload: { member_changed: true, device_id: deviceId, member: true } }]),
      auditStmt(db, ctx, { action: "app_group.super_member_add", targetType: "app_group", targetId: id, after: { device_id: deviceId } })
    ]);
    return json({ ok: true, data: { group_id: id, device_id: deviceId } }, 201);
  }
  if (seg.length === 6 && seg[4] === "members" && req.method === "DELETE") {
    const deviceId = s(seg[5], 80);
    const groupRow = await db.prepare("SELECT admin_user_id FROM app_groups WHERE id = ?").bind(id).first();
    if (!groupRow)
      return fail2("\u5206\u7EC4\u4E0D\u5B58\u5728", 404);
    const deleted = await db.batch([
      assertStmt(db, "EXISTS (SELECT 1 FROM app_groups WHERE id = ?)", [id]),
      db.prepare("DELETE FROM app_group_members WHERE group_id = ? AND device_id = ? AND EXISTS (SELECT 1 FROM app_groups WHERE id = ?)").bind(id, deviceId, id),
      ...appCatalogEventStatements(db, groupRow.admin_user_id, [{ kind: "upsert", groupId: id, payload: { member_changed: true, device_id: deviceId, member: false } }]),
      auditStmt(db, ctx, { action: "app_group.super_member_remove", targetType: "app_group", targetId: id, before: { device_id: deviceId } })
    ]);
    return json({ ok: true, data: { removed: !!deleted[1]?.meta?.changes } });
  }
  return fail2("\u63A5\u53E3\u4E0D\u5B58\u5728", 404);
}
__name(superAppGroupsRoute, "superAppGroupsRoute");
async function cardGroupMappingHistory(db, adminId, groupId) {
  try {
    const table = await db.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?"
    ).bind("app_card_group_mappings").first();
    if (!table)
      return { ready: false, hasHistory: false, hasActive: false };
    const result = await db.prepare(
      "SELECT status FROM app_card_group_mappings WHERE admin_user_id = ? AND group_id = ?"
    ).bind(adminId, groupId).all();
    const rows3 = result?.results || [];
    return {
      ready: true,
      hasHistory: rows3.length > 0,
      hasActive: rows3.some((row) => row.status === "active")
    };
  } catch {
    return { unavailable: true };
  }
}
__name(cardGroupMappingHistory, "cardGroupMappingHistory");
async function userAppGroupsRoute(req, env, url, ctx) {
  const db = env.DB;
  const seg = url.pathname.split("/").filter(Boolean);
  const id = seg[3];
  const own = /* @__PURE__ */ __name(async (gid) => {
    const row = await db.prepare("SELECT * FROM app_groups WHERE id = ? AND admin_user_id = ?").bind(gid, ctx.effectiveId).first();
    return row;
  }, "own");
  if (seg.length === 3 && req.method === "GET") {
    const rows3 = await db.prepare("SELECT * FROM app_groups WHERE admin_user_id = ? ORDER BY sort, created_at, id").bind(ctx.effectiveId).all();
    return json({ ok: true, data: rows3.results || [] });
  }
  if (seg.length === 3 && req.method === "POST") {
    const body = await readJson(req);
    const name = s(body.name, 40);
    const mode = s(body.mode, 20) || "assigned";
    if (!name)
      return fail2("\u5206\u7EC4\u540D\u4E0D\u80FD\u4E3A\u7A7A", 400);
    if (!APP_GROUP_MODES.has(mode))
      return fail2("mode \u4E0D\u5408\u6CD5", 400);
    if (mode === "free" && await appFreeGroupAlreadyExists(db, ctx.effectiveId)) {
      return fail2("\u6BCF\u4F4D VIP \u7BA1\u7406\u5458\u53EA\u80FD\u8BBE\u7F6E\u4E00\u4E2A\u514D\u8D39\u5206\u7EC4", 409, { code: "FREE_GROUP_ALREADY_EXISTS" });
    }
    const gid = newId2();
    await userBatch(db, ctx, [
      ...mode === "free" ? [appFreeGroupUniquenessGuard(db, ctx.effectiveId)] : [],
      db.prepare("INSERT INTO app_groups(id, admin_user_id, name, mode, sort) VALUES(?,?,?,?,?)").bind(gid, ctx.effectiveId, name, mode, num(body.sort, 100)),
      ...appCatalogEventStatements(db, ctx.effectiveId, [{ kind: "upsert", groupId: gid, payload: { name, mode, enabled: 1, sort: num(body.sort, 100) } }]),
      auditStmt(db, ctx, { action: "app_group.create", targetType: "app_group", targetId: gid, after: { name, mode } })
    ]);
    return json({ ok: true, data: { id: gid, name, mode } }, 201);
  }
  if (seg.length === 4 && req.method === "PUT") {
    const row = await own(id);
    if (!row)
      return fail2("\u5206\u7EC4\u4E0D\u5B58\u5728", 404);
    const body = await readJson(req);
    const name = body.name === void 0 ? row.name : s(body.name, 40);
    const mode = body.mode === void 0 ? row.mode : s(body.mode, 20);
    if (!APP_GROUP_MODES.has(mode))
      return fail2("mode \u4E0D\u5408\u6CD5", 400);
    if (mode === "free" && row.mode !== "free" && await appFreeGroupAlreadyExists(db, ctx.effectiveId, id)) {
      return fail2("\u6BCF\u4F4D VIP \u7BA1\u7406\u5458\u53EA\u80FD\u8BBE\u7F6E\u4E00\u4E2A\u514D\u8D39\u5206\u7EC4", 409, { code: "FREE_GROUP_ALREADY_EXISTS" });
    }
    if (row.mode === "card" && mode !== "card") {
      const mappings = await cardGroupMappingHistory(db, ctx.effectiveId, id);
      if (mappings.unavailable)
        return fail2("\u65E0\u6CD5\u786E\u8BA4\u5361\u5BC6\u5206\u7EC4\u5173\u8054\u72B6\u6001\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5", 503, { code: "APP_GROUP_MAPPING_CHECK_UNAVAILABLE" });
      if (mappings.hasActive)
        return fail2("\u8BE5\u5206\u7EC4\u4ECD\u5206\u914D\u7ED9\u6709\u6548\u5361\u5BC6\uFF0C\u8BF7\u5148\u8C03\u6574\u5361\u5BC6\u5206\u7EC4\u914D\u7F6E\u540E\u518D\u4FEE\u6539\u7C7B\u578B", 409, { code: "APP_GROUP_HAS_ACTIVE_CARD_MAPPINGS" });
    }
    const updated = await userBatch(db, ctx, [
      ...mode === "free" && row.mode !== "free" ? [appFreeGroupUniquenessGuard(db, ctx.effectiveId, id)] : [],
      db.prepare("UPDATE app_groups SET name=?, mode=? WHERE id=? AND admin_user_id=?").bind(name, mode, id, ctx.effectiveId),
      ...appCatalogEventStatements(db, ctx.effectiveId, [{ kind: "upsert", groupId: id, payload: { name, mode, enabled: row.enabled, sort: row.sort } }]),
      auditStmt(db, ctx, { action: "app_group.update", targetType: "app_group", targetId: id, before: { name: row.name, mode: row.mode }, after: { name, mode } })
    ]);
    if (!updated[0]?.meta?.changes)
      return fail2("\u5206\u7EC4\u5DF2\u53D8\u5316\u6216\u4E0D\u5C5E\u4E8E\u4F60", 409);
    return json({ ok: true, data: { id, name, mode } });
  }
  if (seg.length === 4 && req.method === "DELETE") {
    const row = await own(id);
    if (!row)
      return fail2("\u5206\u7EC4\u4E0D\u5B58\u5728", 404);
    const mappings = await cardGroupMappingHistory(db, ctx.effectiveId, id);
    if (mappings.unavailable)
      return fail2("\u65E0\u6CD5\u786E\u8BA4\u5361\u5BC6\u5206\u7EC4\u5173\u8054\u72B6\u6001\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5", 503, { code: "APP_GROUP_MAPPING_CHECK_UNAVAILABLE" });
    if (mappings.hasHistory)
      return fail2("\u8BE5\u5206\u7EC4\u66FE\u5173\u8054\u5361\u5BC6\uFF0C\u5F53\u524D\u7248\u672C\u6682\u4E0D\u5141\u8BB8\u7269\u7406\u5220\u9664\uFF1B\u5F85 APP \u589E\u91CF\u540C\u6B65\u4E0E\u6E05\u7406\u786E\u8BA4\u673A\u5236\u5B8C\u6210\u540E\u518D\u5F00\u653E\u5220\u9664", 409, { code: "APP_GROUP_HAS_CARD_MAPPING_HISTORY" });
    const cutoff = ctx.appAuthorization?.formalCutoff || null;
    const ownershipGuard = cutoff ? assertStmt(db, "EXISTS (SELECT 1 FROM app_groups WHERE id = ? AND admin_user_id = ? AND datetime(created_at) <= datetime(?))", [id, ctx.effectiveId, cutoff]) : assertStmt(db, "EXISTS (SELECT 1 FROM app_groups WHERE id = ? AND admin_user_id = ?)", [id, ctx.effectiveId]);
    const deleted = await userBatch(db, ctx, [
      ownershipGuard,
      db.prepare("DELETE FROM app_group_sources WHERE group_id = ? AND EXISTS (SELECT 1 FROM app_groups WHERE id = ? AND admin_user_id = ?)").bind(id, id, ctx.effectiveId),
      db.prepare("DELETE FROM app_group_members WHERE group_id = ? AND EXISTS (SELECT 1 FROM app_groups WHERE id = ? AND admin_user_id = ?)").bind(id, id, ctx.effectiveId),
      cutoff ? db.prepare("DELETE FROM app_groups WHERE id = ? AND admin_user_id = ? AND datetime(created_at) <= datetime(?)").bind(id, ctx.effectiveId, cutoff) : db.prepare("DELETE FROM app_groups WHERE id = ? AND admin_user_id = ?").bind(id, ctx.effectiveId),
      ...appCatalogEventStatements(db, ctx.effectiveId, [{ kind: "tombstone", groupId: id, payload: { deleted: true, name: row.name, mode: row.mode } }]),
      auditStmt(db, ctx, { action: "app_group.delete", targetType: "app_group", targetId: id, before: { name: row.name, mode: row.mode } })
    ]);
    if (!deleted[3]?.meta?.changes)
      return fail2("\u5206\u7EC4\u5DF2\u53D8\u5316\u6216\u4E0D\u7B26\u5408\u5386\u53F2\u5220\u9664\u8303\u56F4", 409);
    return json({ ok: true, data: { deleted: true } });
  }
  if (seg.length === 5 && seg[4] === "sources" && req.method === "POST") {
    const groupRow = await own(id);
    if (!groupRow)
      return fail2("\u5206\u7EC4\u4E0D\u5B58\u5728", 404);
    const body = await readJson(req);
    const sourceId = s(body.source_id, 80);
    const src = await db.prepare(
      "SELECT s.id FROM subscription_sources s JOIN source_ownership so ON so.source_id = s.id WHERE s.id = ? AND so.user_id = ?"
    ).bind(sourceId, ctx.effectiveId).first();
    if (!src)
      return fail2("\u6765\u6E90\u4E0D\u5B58\u5728\u6216\u4E0D\u5C5E\u4E8E\u4F60", 404);
    const catalogPlan = await appCatalogGroupSourceEventPlan(db, groupRow.admin_user_id, id, sourceId, true);
    await userBatch(db, ctx, [
      catalogPlan.guard,
      db.prepare(
        `INSERT OR IGNORE INTO app_group_sources(group_id, source_id)
         SELECT ?, ? WHERE EXISTS (
           SELECT 1 FROM app_groups WHERE id = ? AND admin_user_id = ?
         ) AND EXISTS (
           SELECT 1 FROM source_ownership WHERE source_id = ? AND user_id = ?
         )`
      ).bind(id, sourceId, id, ctx.effectiveId, sourceId, ctx.effectiveId),
      ...catalogPlan.statements,
      auditStmt(db, ctx, { action: "app_group.source.add", targetType: "app_group", targetId: id, after: { source_id: sourceId } })
    ]);
    return json({ ok: true, data: { group_id: id, source_id: sourceId } }, 201);
  }
  if (seg.length === 6 && seg[4] === "sources" && req.method === "DELETE") {
    const groupRow = await own(id);
    if (!groupRow)
      return fail2("\u5206\u7EC4\u4E0D\u5B58\u5728", 404);
    const sourceId = s(seg[5], 80);
    const catalogPlan = await appCatalogGroupSourceEventPlan(db, groupRow.admin_user_id, id, sourceId, false);
    const deleted = await userBatch(db, ctx, [
      catalogPlan.guard,
      db.prepare(
        `DELETE FROM app_group_sources WHERE group_id = ? AND source_id = ?
          AND EXISTS (SELECT 1 FROM app_groups WHERE id = ? AND admin_user_id = ?)`
      ).bind(id, sourceId, id, ctx.effectiveId),
      ...catalogPlan.statements,
      auditStmt(db, ctx, { action: "app_group.source.remove", targetType: "app_group", targetId: id, before: { source_id: sourceId } })
    ]);
    return json({ ok: true, data: { removed: !!deleted[0]?.meta?.changes } });
  }
  if (seg.length === 5 && seg[4] === "members" && req.method === "POST") {
    const groupRow = await own(id);
    if (!groupRow)
      return fail2("\u5206\u7EC4\u4E0D\u5B58\u5728", 404);
    const body = await readJson(req);
    const deviceId = s(body.device_id, 80);
    if (!/^[A-Za-z0-9_-]{8,80}$/.test(deviceId))
      return fail2("\u8BBE\u5907\u6807\u8BC6\u65E0\u6548", 400);
    await userBatch(db, ctx, [
      db.prepare(
        `INSERT OR IGNORE INTO app_group_members(group_id, device_id)
         SELECT ?, ? WHERE EXISTS (
           SELECT 1 FROM app_groups WHERE id = ? AND admin_user_id = ?
         )`
      ).bind(id, deviceId, id, ctx.effectiveId),
      ...appCatalogEventStatements(db, ctx.effectiveId, [{ kind: "upsert", groupId: id, payload: { member_changed: true, device_id: deviceId, member: true } }]),
      auditStmt(db, ctx, { action: "app_group.member.add", targetType: "app_group", targetId: id, after: { device_id: deviceId } })
    ]);
    return json({ ok: true, data: { group_id: id, device_id: deviceId } }, 201);
  }
  return fail2("\u63A5\u53E3\u4E0D\u5B58\u5728", 404);
}
__name(userAppGroupsRoute, "userAppGroupsRoute");
async function readAppCatalogGenerations(db, adminIds) {
  const ids = [...new Set((adminIds || []).filter(validId))].sort();
  if (!ids.length)
    return /* @__PURE__ */ new Map();
  await db.batch(ids.map((adminId) => db.prepare(`INSERT INTO app_admin_catalog_state
    (admin_user_id, current_generation, updated_at)
    VALUES (?, 0, unixepoch())
    ON CONFLICT(admin_user_id) DO NOTHING`).bind(adminId)));
  const rows3 = await db.prepare(
    `SELECT admin_user_id, current_generation
       FROM app_admin_catalog_state
      WHERE admin_user_id IN (${ids.map(() => "?").join(",")})
      ORDER BY admin_user_id`
  ).bind(...ids).all();
  const generations = /* @__PURE__ */ new Map();
  for (const row of rows3.results || []) {
    const generation = row.current_generation;
    if (!validId(row.admin_user_id) || !Number.isSafeInteger(generation) || generation < 0) {
      const error = new RangeError("APP_CATALOG_GENERATION_UNSAFE");
      error.code = "APP_CATALOG_GENERATION_UNSAFE";
      throw error;
    }
    if (generations.has(row.admin_user_id)) {
      throw new Error("APP_CATALOG_GENERATION_DUPLICATE");
    }
    generations.set(row.admin_user_id, generation);
  }
  if (generations.size !== ids.length || ids.some((adminId) => !generations.has(adminId))) {
    throw new Error("APP_CATALOG_GENERATION_MISSING");
  }
  return generations;
}
__name(readAppCatalogGenerations, "readAppCatalogGenerations");
async function appCatalogV2Response(db, deviceId, adminIds, groups, beforeGenerations, metadata, attempt, retry) {
  const ids = [...new Set((adminIds || []).filter(validId))].sort();
  const afterGenerations = await readAppCatalogGenerations(db, ids);
  const stable = ids.every((id) => beforeGenerations.get(id) === afterGenerations.get(id));
  if (!stable) {
    if (attempt < 2)
      return retry(attempt + 1);
    return fail2("\u76EE\u5F55\u6B63\u5728\u66F4\u65B0\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5", 503, { code: "APP_CATALOG_SNAPSHOT_UNSTABLE" });
  }
  let tombstones = [];
  if (ids.length) {
    const rows3 = await db.prepare(
      `SELECT e.event_id, e.admin_user_id, e.generation, e.resource_type,
              e.group_id, e.node_id, e.created_at, e.delete_after
         FROM app_admin_catalog_events e
         JOIN app_device_admin_sync_state s
           ON s.device_id = ? AND s.admin_user_id = e.admin_user_id
         LEFT JOIN app_device_catalog_event_acks a
           ON a.device_id = s.device_id AND a.event_id = e.event_id
        WHERE e.admin_user_id IN (${ids.map(() => "?").join(",")})
          AND e.event_kind = 'tombstone' AND a.event_id IS NULL
          AND NOT EXISTS (
            SELECT 1 FROM app_admin_catalog_events newer
             WHERE newer.admin_user_id = e.admin_user_id
               AND newer.resource_type = e.resource_type
               AND newer.group_id = e.group_id
               AND (e.resource_type = 'group' OR newer.node_id = e.node_id)
               AND newer.generation > e.generation
          )
        ORDER BY e.admin_user_id, e.generation`
    ).bind(deviceId, ...ids).all();
    tombstones = (rows3.results || []).map((row) => {
      if (!Number.isSafeInteger(row.generation) || row.generation < 1) {
        const error = new RangeError("APP_CATALOG_GENERATION_UNSAFE");
        error.code = "APP_CATALOG_GENERATION_UNSAFE";
        throw error;
      }
      return row;
    });
  }
  const finalGenerations = await readAppCatalogGenerations(db, ids);
  if (!ids.every((id) => afterGenerations.get(id) === finalGenerations.get(id))) {
    if (attempt < 2)
      return retry(attempt + 1);
    return fail2("\u76EE\u5F55\u6B63\u5728\u66F4\u65B0\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5", 503, { code: "APP_CATALOG_SNAPSHOT_UNSTABLE" });
  }
  const clock = await db.prepare("SELECT unixepoch() AS server_time").bind().first();
  const catalogs = ids.map((adminId) => ({
    admin_user_id: adminId,
    generation: finalGenerations.get(adminId) || 0,
    groups: groups.filter((group) => group.admin_user_id === adminId)
  }));
  return json({ ok: true, data: {
    schema_version: 2,
    snapshot_complete: metadata?.card_groups_error !== true && (groups || []).every((group) => group.nodes_complete === true),
    server_time: Number(clock?.server_time || 0),
    catalogs,
    tombstones,
    ...metadata
  } });
}
__name(appCatalogV2Response, "appCatalogV2Response");
function parseAppBodyCredentials(body, url, { requireTokens = false } = {}) {
  if (!body || typeof body !== "object" || Array.isArray(body) || body.transport_version !== 1) {
    return { response: fail2("\u8BF7\u6C42\u51ED\u8BC1\u4F20\u8F93\u7248\u672C\u65E0\u6548", 400, { code: "INVALID_CREDENTIAL_TRANSPORT" }) };
  }
  if (url.searchParams.has("device_id") || url.searchParams.has("token")) {
    return { response: fail2("\u8BF7\u6C42\u4E0D\u80FD\u6DF7\u7528 URL \u4E0E JSON body \u51ED\u8BC1", 400, { code: "CREDENTIAL_TRANSPORT_CONFLICT" }) };
  }
  if (typeof body.device_id !== "string" || !/^[A-Za-z0-9_-]{8,80}$/.test(body.device_id)) {
    return { response: fail2("\u8BBE\u5907\u6807\u8BC6\u65E0\u6548", 400, { code: "INVALID_DEVICE_ID" }) };
  }
  if (!Array.isArray(body.tokens) || requireTokens && body.tokens.length < 1 || body.tokens.length > 100 || body.tokens.some((value) => typeof value !== "string" || !value || value.length > 200 || value !== value.trim())) {
    return { response: fail2("\u6388\u6743\u4EE4\u724C\u96C6\u5408\u65E0\u6548", 400, { code: "INVALID_ENTITLEMENT_TOKENS" }) };
  }
  const tokens = [...new Set(body.tokens)];
  return { deviceId: body.device_id, tokens };
}
__name(parseAppBodyCredentials, "parseAppBodyCredentials");
async function appGroupsSnapshotBodyRoute(req, env, url) {
  const body = await readJson(req, { requireContentType: true });
  await catalogDebug(env.DB, { stage: "snapshot_request", ver: Number(req.headers.get("x-app-version") || 0), device: s(body.device_id, 80).slice(0, 10) || "body", tokens: Array.isArray(body.tokens) ? body.tokens.length : 0 });
  if (body.schema_version !== 2) {
    return fail2("\u76EE\u5F55\u5FEB\u7167 schema_version \u5FC5\u987B\u4E3A 2", 400, { code: "INVALID_GROUP_SCHEMA" });
  }
  const credentials = parseAppBodyCredentials(body, url);
  if (credentials.response)
    return credentials.response;
  return appGroupsForDeviceV2(req, env, url, 0, credentials);
}
__name(appGroupsSnapshotBodyRoute, "appGroupsSnapshotBodyRoute");
async function appLinksBodyRoute(req, env, url) {
  const body = await readJson(req, { requireContentType: true });
  const credentials = parseAppBodyCredentials(body, url, { requireTokens: true });
  if (credentials.response)
    return credentials.response;
  return appLinksForDevice(req, env, url, credentials);
}
__name(appLinksBodyRoute, "appLinksBodyRoute");
async function appGroupsForDeviceV2(req, env, url, attempt = 0, credentials = null) {
  const db = env.DB;
  const deviceId = credentials ? credentials.deviceId : s(url.searchParams.get("device_id"), 80);
  const tokens = credentials ? credentials.tokens : [...new Set(url.searchParams.getAll("token").map((value) => s(value, 200)).filter(Boolean))];
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(deviceId))
    return fail2("\u8BBE\u5907\u6807\u8BC6\u65E0\u6548", 400);
  if (tokens.length > 100)
    return fail2("\u6388\u6743\u4EE4\u724C\u6570\u91CF\u8FC7\u591A", 400, { code: "TOO_MANY_ENTITLEMENT_TOKENS" });
  const entitlementResult = await db.prepare(
    `SELECT e.id, e.admin_user_id, e.card_id, e.expires_at, e.purge_at, e.status,
            c.status AS card_status, COALESCE(c.manual_disabled, 0) AS card_manual_disabled,
            c.expires_at AS card_expires_at,
            CASE WHEN e.status = 'active'
                   AND datetime(e.expires_at) > datetime('now')
                   AND c.id IS NOT NULL AND c.status = 'used' AND COALESCE(c.manual_disabled, 0) = 0
                   AND (c.expires_at IS NULL OR datetime(c.expires_at) > datetime('now'))
                 THEN 1 ELSE 0 END AS entitlement_current,
            CASE WHEN e.status = 'active'
                   AND (datetime(e.expires_at) <= datetime('now')
                     OR c.id IS NULL OR c.status <> 'used' OR COALESCE(c.manual_disabled, 0) <> 0
                     OR (c.expires_at IS NOT NULL AND datetime(c.expires_at) <= datetime('now')))
                 THEN 1 ELSE 0 END AS expiry_pending,
            unixepoch(e.expires_at) AS expires_at_epoch,
            unixepoch(e.purge_at) AS purge_at_epoch
       FROM app_entitlements e
       LEFT JOIN app_cards c ON c.id = e.card_id AND c.admin_user_id = e.admin_user_id
      WHERE e.device_id = ?
      ORDER BY e.created_at DESC`
  ).bind(deviceId).all();
  const entitlementRows = entitlementResult?.results || [];
  if (entitlementRows.some((row) => Number(row.expiry_pending) === 1)) {
    return fail2("\u6388\u6743\u5230\u671F\u6E05\u7406\u6B63\u5728\u5904\u7406\u4E2D\uFF0C\u8BF7\u7A0D\u540E\u540C\u6B65", 503, { code: "ENTITLEMENT_EXPIRY_PENDING" });
  }
  const verifiedEntitlements = [];
  for (const entitlement of entitlementRows) {
    for (const token of tokens) {
      if (await verifyEntToken(env, entitlement.id, deviceId, token)) {
        verifiedEntitlements.push(entitlement);
        break;
      }
    }
  }
  if (verifiedEntitlements.length !== entitlementRows.length) {
    return fail2("\u90E8\u5206\u8BBE\u5907\u6388\u6743\u4EE4\u724C\u7F3A\u5931\u6216\u65E0\u6548\uFF0C\u4E0D\u80FD\u751F\u6210\u5B8C\u6574\u5206\u7EC4\u5FEB\u7167", 403, {
      code: "INCOMPLETE_ENTITLEMENT_SET"
    });
  }
  const activeEntitlements = verifiedEntitlements.filter((row) => Number(row.entitlement_current) === 1);
  const expiredEntitlements = verifiedEntitlements.filter((row) => Number(row.entitlement_current) !== 1);
  const revokedEntitlementsResult = await db.prepare(
    "SELECT id, admin_user_id, card_id, status, " +
    "CAST(strftime('%s', COALESCE(purge_at, datetime('now', '+1 hour'))) AS INTEGER) AS purge_at_epoch " +
    "FROM app_entitlements WHERE device_id = ? AND status = 'revoked' " +
    "AND datetime(created_at) > datetime('now', '-30 days') LIMIT 20"
  ).bind(deviceId).all().catch(() => ({ results: [] }));
  const revokedEntitlements = revokedEntitlementsResult.results || [];
  const activeAdminIds = [...new Set(activeEntitlements.map((x) => x.admin_user_id).filter(Boolean))].sort();
  const expiredAdminIds = [...new Set(expiredEntitlements.map((x) => x.admin_user_id).filter(Boolean))].sort();
  const freeGrants = await db.prepare(
    "SELECT admin_user_id FROM app_free_grants WHERE device_id = ? ORDER BY admin_user_id"
  ).bind(deviceId).all();
  const freeAdminIds = [...new Set((freeGrants.results || []).map((x) => x.admin_user_id).filter(Boolean))].sort();
  const catalogAdminIds = [.../* @__PURE__ */ new Set([...activeAdminIds, ...expiredAdminIds, ...freeAdminIds])].sort();
  if (!catalogAdminIds.length)
    return fail2("\u6388\u6743\u5DF2\u8FC7\u671F\u6216\u4E0D\u5B58\u5728", 403, { code: "ENTITLEMENT_EXPIRED" });
  const beforeGenerations = await readAppCatalogGenerations(db, catalogAdminIds);
  const groupMap = /* @__PURE__ */ new Map();
  const addGroup = /* @__PURE__ */ __name(async (group, cardId = null, entitlementId = null) => {
    const key = String(group.admin_user_id) + ":" + String(group.id);
    let item = groupMap.get(key);
    if (!item) {
      const nodeList = await groupNodeList(db, group.id);
      item = {
        id: group.id,
        admin_user_id: group.admin_user_id,
        name: group.name,
        mode: group.mode,
        locked: true,
        free: group.mode === "free",
        card_ids: [],
        entitlement_ids: [],
        nodes: nodeList.nodes,
        nodes_complete: nodeList.complete
      };
      groupMap.set(key, item);
    }
    if (cardId && !item.card_ids.includes(cardId))
      item.card_ids.push(cardId);
    if (entitlementId && !item.entitlement_ids.includes(entitlementId))
      item.entitlement_ids.push(entitlementId);
  }, "addGroup");
  if (activeAdminIds.length) {
    const placeholders = activeAdminIds.map(() => "?").join(",");
    const publicAssigned = await db.prepare(
      `SELECT g.* FROM app_groups g
        WHERE g.admin_user_id IN (${placeholders}) AND g.enabled = 1 AND (
          g.mode = 'public'
          OR (g.mode = 'assigned' AND EXISTS (
            SELECT 1 FROM app_group_members m
             WHERE m.group_id = g.id AND m.device_id = ?
          ))
        )
        ORDER BY g.admin_user_id,
          CASE g.mode WHEN 'public' THEN 0 WHEN 'assigned' THEN 1 ELSE 2 END,
          g.sort ASC, g.created_at ASC, g.id ASC`
    ).bind(...activeAdminIds, deviceId).all();
    for (const group of publicAssigned.results || [])
      await addGroup(group);
    let cardGroupsReady = false;
    let cardGroupsError = false;
    try {
      const table = await db.prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?"
      ).bind("app_card_group_mappings").first();
      if (table) {
        const authorizedIds = new Set(activeEntitlements.map((x) => x.id));
        const mapped = await db.prepare(
          `SELECT g.*, m.card_id, e.id AS entitlement_id
             FROM app_card_group_mappings m
             JOIN app_entitlements e
               ON e.card_id = m.card_id
              AND e.admin_user_id = m.admin_user_id
              AND e.device_id = ?
              AND e.status = 'active'
              AND datetime(e.expires_at) > datetime('now')
             JOIN app_cards c
               ON c.id = m.card_id
              AND c.admin_user_id = m.admin_user_id
              AND c.status = 'used'
              AND COALESCE(c.manual_disabled, 0) = 0
              AND (c.expires_at IS NULL OR datetime(c.expires_at) > datetime('now'))
             JOIN app_groups g
               ON g.id = m.group_id
              AND g.admin_user_id = m.admin_user_id
              AND g.mode = 'card'
              AND g.enabled = 1
            WHERE m.status = 'active'
            ORDER BY g.admin_user_id, g.sort ASC, g.created_at ASC, m.card_id ASC, g.id ASC, e.id ASC`
        ).bind(deviceId).all();
        for (const group of mapped.results || []) {
          if (authorizedIds.has(group.entitlement_id))
            await addGroup(group, group.card_id, group.entitlement_id);
        }
        cardGroupsReady = true;
      } else {
        cardGroupsError = true;
      }
    } catch {
      cardGroupsError = true;
    }
    for (const adminId of freeAdminIds) {
      const freeGroups = await db.prepare(
        `SELECT * FROM app_groups
          WHERE admin_user_id = ? AND mode = 'free' AND enabled = 1
            AND EXISTS (SELECT 1 FROM admin_app_perms p WHERE p.admin_user_id = app_groups.admin_user_id AND p.free_group_enabled = 1)
          ORDER BY sort, created_at, id`
      ).bind(adminId).all();
      for (const group of freeGroups.results || [])
        await addGroup(group);
    }
    const groups2 = [...groupMap.values()];
    for (const group of groups2) {
      group.card_ids.sort();
      group.entitlement_ids.sort();
    }
    const metadata2 = {
      entitled: true,
      admin_user_id: activeEntitlements[0]?.admin_user_id || null,
      admin_user_ids: activeAdminIds,
      active_admin_user_ids: activeAdminIds,
      expired_admin_user_ids: expiredAdminIds,
      free_admin_user_ids: freeAdminIds,
      entitlements: activeEntitlements.map((x) => ({
        id: x.id,
        admin_user_id: x.admin_user_id,
        card_id: x.card_id,
        expires_at: x.expires_at,
        purge_at: x.purge_at,
        status: x.status
      })),
      expired_entitlements: expiredEntitlements.map((x) => ({
        id: x.id,
        admin_user_id: x.admin_user_id,
        card_id: x.card_id,
        expires_at_epoch: Number(x.expires_at_epoch || 0),
        purge_at_epoch: Number(x.purge_at_epoch || Number(x.expires_at_epoch || 0) + 86400),
        status: x.status
      })),
      revoked_entitlements: revokedEntitlements.map((x) => ({
        id: x.id,
        admin_user_id: x.admin_user_id,
        card_id: x.card_id,
        purge_at_epoch: Number(x.purge_at_epoch || 0),
        status: x.status
      })),
      card_groups_ready: cardGroupsReady,
      ...cardGroupsError ? { card_groups_error: true } : {}
    };
    return appCatalogV2Response(
      db,
      deviceId,
      catalogAdminIds,
      groups2,
      beforeGenerations,
      metadata2,
      attempt,
      (next) => appGroupsForDeviceV2(req, env, url, next, credentials)
    );
  }
  for (const adminId of freeAdminIds) {
    const rows3 = await db.prepare(
      `SELECT * FROM app_groups
        WHERE admin_user_id = ? AND mode = 'free' AND enabled = 1
          AND EXISTS (SELECT 1 FROM admin_app_perms p WHERE p.admin_user_id = app_groups.admin_user_id AND p.free_group_enabled = 1)
        ORDER BY sort, created_at, id`
    ).bind(adminId).all();
    for (const group of rows3.results || [])
      await addGroup(group);
  }
  const groups = [...groupMap.values()];
  for (const group of groups) {
    group.card_ids.sort();
    group.entitlement_ids.sort();
  }
  const metadata = {
    entitled: false,
    admin_user_ids: [],
    active_admin_user_ids: [],
    expired_admin_user_ids: expiredAdminIds,
    free_admin_user_ids: freeAdminIds,
    entitlements: [],
    expired_entitlements: expiredEntitlements.map((x) => ({
      id: x.id,
      admin_user_id: x.admin_user_id,
      card_id: x.card_id,
      expires_at_epoch: Number(x.expires_at_epoch || 0),
      purge_at_epoch: Number(x.purge_at_epoch || Number(x.expires_at_epoch || 0) + 86400),
      status: x.status
    })),
    revoked_entitlements: revokedEntitlements.map((x) => ({
      id: x.id,
      admin_user_id: x.admin_user_id,
      card_id: x.card_id,
      purge_at_epoch: Number(x.purge_at_epoch || 0),
      status: x.status
    })),
    card_groups_ready: false
  };
  return appCatalogV2Response(
    db,
    deviceId,
    catalogAdminIds,
    groups,
    beforeGenerations,
    metadata,
    attempt,
    (next) => appGroupsForDeviceV2(req, env, url, next, credentials)
  );
}
__name(appGroupsForDeviceV2, "appGroupsForDeviceV2");
function appBuildVersion(req) {
  const header = req.headers.get("x-app-version");
  const query = new URL(req.url).searchParams.get("ver");
  return Number(header || query || 0) || 0;
}
function appUpdateRequired(req, env) {
  const min = num(env.APP_MIN_BUILD, 127);
  return appBuildVersion(req) < min;
}
async function appGroupsForDevice(req, env, url, attempt = 0) {
  const db = env.DB;
  await catalogDebug(db, { stage: "request", ver: Number(req.headers.get("x-app-version") || 0), device: s(url.searchParams.get("device_id"), 80).slice(0, 10), schema: url.searchParams.get("schema_version") || "1" });
  if (appUpdateRequired(req, env)) {
    await catalogDebug(db, { stage: "update_required", ver: Number(req.headers.get("x-app-version") || 0) });
    return fail2("\u8BF7\u66F4\u65B0\u5230\u6700\u65B0\u7248\u672C\u540E\u4F7F\u7528", 426, { code: "APP_UPDATE_REQUIRED" });
  }
    return fail2("\u8BF7\u66F4\u65B0\u5230\u6700\u65B0\u7248\u672C\u540E\u4F7F\u7528", 426, { code: "APP_UPDATE_REQUIRED" });
  const wantsV2 = url.searchParams.get("schema_version") === "2";
  if (url.searchParams.has("schema_version") && !wantsV2) {
    return fail2("\u4E0D\u652F\u6301\u7684\u5206\u7EC4\u76EE\u5F55\u7248\u672C", 400, { code: "UNSUPPORTED_GROUP_SCHEMA" });
  }
  if (wantsV2)
    return appGroupsForDeviceV2(req, env, url, attempt);
  const deviceId = s(url.searchParams.get("device_id"), 80);
  const tokens = [...new Set(url.searchParams.getAll("token").map((value) => s(value, 200)).filter(Boolean))];
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(deviceId))
    return fail2("\u8BBE\u5907\u6807\u8BC6\u65E0\u6548", 400);
  if (tokens.length > 100)
    return fail2("\u6388\u6743\u4EE4\u724C\u6570\u91CF\u8FC7\u591A", 400, { code: "TOO_MANY_ENTITLEMENT_TOKENS" });
  const entitlementResult = await db.prepare(
    `SELECT e.id, e.admin_user_id, e.card_id, e.expires_at, e.purge_at, e.status
       FROM app_entitlements e
       JOIN app_cards c ON c.id = e.card_id AND c.admin_user_id = e.admin_user_id
      WHERE e.device_id = ? AND e.status = 'active'
        AND datetime(e.expires_at) > datetime('now')
        AND c.status = 'used' AND COALESCE(c.manual_disabled, 0) = 0
        AND (c.expires_at IS NULL OR datetime(c.expires_at) > datetime('now'))
      ORDER BY e.created_at DESC`
  ).bind(deviceId).all();
  const entitlements = entitlementResult?.results || [];
  if (!entitlements.length) {
    const grants = await db.prepare("SELECT admin_user_id FROM app_free_grants WHERE device_id = ? ORDER BY admin_user_id").bind(deviceId).all();
    if (!(grants.results || []).length)
      return fail2("\u6388\u6743\u5DF2\u8FC7\u671F\u6216\u4E0D\u5B58\u5728", 403, { code: "ENTITLEMENT_EXPIRED" });
    const adminIds2 = [...new Set((grants.results || []).map((x) => x.admin_user_id).filter(Boolean))];
    const beforeGenerations2 = wantsV2 ? await readAppCatalogGenerations(db, adminIds2) : null;
    const out = [];
    const seen = /* @__PURE__ */ new Set();
    for (const grant of grants.results || []) {
      const rows3 = await db.prepare(
        `SELECT * FROM app_groups WHERE admin_user_id = ? AND mode = 'free' AND enabled = 1
          AND EXISTS (SELECT 1 FROM admin_app_perms p WHERE p.admin_user_id = app_groups.admin_user_id AND p.free_group_enabled = 1)
          ORDER BY sort, created_at, id`
      ).bind(grant.admin_user_id).all();
      for (const group of rows3.results || []) {
        const key = String(group.admin_user_id) + ":" + String(group.id);
        if (seen.has(key))
          continue;
        seen.add(key);
        const nodeList = await groupNodeList(db, group.id);
        out.push({
          id: group.id,
          admin_user_id: group.admin_user_id,
          name: group.name,
          mode: group.mode,
          locked: true,
          free: true,
          card_ids: [],
          entitlement_ids: [],
          nodes: nodeList.nodes,
          nodes_complete: nodeList.complete
        });
      }
    }
    const metadata2 = { entitled: false, admin_user_ids: adminIds2, free_admin_user_ids: adminIds2, card_groups_ready: false };
    return wantsV2 ? appCatalogV2Response(
      db,
      deviceId,
      adminIds2,
      out,
      beforeGenerations2,
      metadata2,
      attempt,
      (next) => appGroupsForDevice(req, env, url, next)
    ) : json({ ok: true, data: { ...metadata2, groups: out } });
  }
  const authorizedEntitlements = [];
  for (const entitlement of entitlements) {
    for (const token of tokens) {
      if (await verifyEntToken(env, entitlement.id, deviceId, token)) {
        authorizedEntitlements.push(entitlement);
        break;
      }
    }
  }
  if (!authorizedEntitlements.length)
    return fail2("\u6388\u6743\u4EE4\u724C\u65E0\u6548", 403, { code: "BAD_TOKEN" });
  if (wantsV2 && authorizedEntitlements.length !== entitlements.length) {
    return fail2("\u90E8\u5206\u6709\u6548\u5361\u5BC6\u6388\u6743\u4EE4\u724C\u7F3A\u5931\u6216\u65E0\u6548\uFF0C\u4E0D\u80FD\u751F\u6210\u5B8C\u6574\u5206\u7EC4\u5FEB\u7167", 403, {
      code: "INCOMPLETE_ENTITLEMENT_SET"
    });
  }
  const adminIds = [...new Set(authorizedEntitlements.map((x) => x.admin_user_id).filter(Boolean))];
  if (!adminIds.length)
    return fail2("\u6388\u6743\u6570\u636E\u65E0\u6548", 403, { code: "ENTITLEMENT_INVALID" });
  const freeGrants = await db.prepare(
    "SELECT admin_user_id FROM app_free_grants WHERE device_id = ? ORDER BY admin_user_id"
  ).bind(deviceId).all();
  const freeAdminIds = [...new Set((freeGrants.results || []).map((x) => x.admin_user_id).filter(Boolean))];
  const catalogAdminIds = [.../* @__PURE__ */ new Set([...adminIds, ...freeAdminIds])];
  const beforeGenerations = wantsV2 ? await readAppCatalogGenerations(db, catalogAdminIds) : null;
  const adminPlaceholders = adminIds.map(() => "?").join(",");
  const legacyGroups = await db.prepare(
    `SELECT g.* FROM app_groups g
      WHERE g.admin_user_id IN (${adminPlaceholders}) AND g.enabled = 1 AND (
        g.mode = 'public'
        OR (g.mode = 'assigned' AND EXISTS (
          SELECT 1 FROM app_group_members m
           WHERE m.group_id = g.id AND m.device_id = ?
        ))
      )
      ORDER BY g.admin_user_id,
        CASE g.mode WHEN 'public' THEN 0 WHEN 'assigned' THEN 1 WHEN 'free' THEN 2 ELSE 3 END,
        g.sort ASC, g.created_at ASC, g.id ASC`
  ).bind(...adminIds, deviceId).all();
  const groupMap = /* @__PURE__ */ new Map();
  const addGroup = /* @__PURE__ */ __name(async (group, cardId = null, entitlementId = null) => {
    const key = String(group.admin_user_id) + ":" + String(group.id);
    let item = groupMap.get(key);
    if (!item) {
      const nodeList = await groupNodeList(db, group.id);
      item = {
        id: group.id,
        admin_user_id: group.admin_user_id,
        name: group.name,
        mode: group.mode,
        locked: true,
        free: group.mode === "free",
        card_ids: [],
        entitlement_ids: [],
        nodes: nodeList.nodes,
        nodes_complete: nodeList.complete
      };
      groupMap.set(key, item);
    }
    if (cardId && !item.card_ids.includes(cardId))
      item.card_ids.push(cardId);
    if (entitlementId && !item.entitlement_ids.includes(entitlementId))
      item.entitlement_ids.push(entitlementId);
  }, "addGroup");
  for (const group of legacyGroups.results || [])
    await addGroup(group);
  if (freeAdminIds.length) {
    const freePlaceholders = freeAdminIds.map(() => "?").join(",");
    const freeGroups = await db.prepare(
      `SELECT * FROM app_groups
        WHERE admin_user_id IN (${freePlaceholders}) AND mode = 'free' AND enabled = 1
          AND EXISTS (SELECT 1 FROM admin_app_perms p WHERE p.admin_user_id = app_groups.admin_user_id AND p.free_group_enabled = 1)
        ORDER BY admin_user_id, sort ASC, created_at ASC, id ASC`
    ).bind(...freeAdminIds).all();
    for (const group of freeGroups.results || [])
      await addGroup(group);
  }
  let cardGroupsReady = false;
  let cardGroupsError = false;
  try {
    const table = await db.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?"
    ).bind("app_card_group_mappings").first();
    if (table) {
      const authorizedIds = new Set(authorizedEntitlements.map((x) => x.id));
      const mapped = await db.prepare(
        `SELECT g.*, m.card_id, e.id AS entitlement_id
           FROM app_card_group_mappings m
           JOIN app_entitlements e
             ON e.card_id = m.card_id
            AND e.admin_user_id = m.admin_user_id
            AND e.device_id = ?
            AND e.status = 'active'
            AND datetime(e.expires_at) > datetime('now')
           JOIN app_cards c
             ON c.id = m.card_id
            AND c.admin_user_id = m.admin_user_id
            AND c.status = 'used'
            AND COALESCE(c.manual_disabled, 0) = 0
            AND (c.expires_at IS NULL OR datetime(c.expires_at) > datetime('now'))
           JOIN app_groups g
             ON g.id = m.group_id
            AND g.admin_user_id = m.admin_user_id
            AND g.mode = 'card'
            AND g.enabled = 1
          WHERE m.status = 'active'
          ORDER BY g.admin_user_id, g.sort ASC, g.created_at ASC, m.card_id ASC, g.id ASC, e.id ASC`
      ).bind(deviceId).all();
      for (const group of mapped.results || []) {
        if (authorizedIds.has(group.entitlement_id))
          await addGroup(group, group.card_id, group.entitlement_id);
      }
      cardGroupsReady = true;
    } else if (wantsV2) {
      cardGroupsError = true;
    }
  } catch {
    cardGroupsError = true;
  }
  const groups = [...groupMap.values()];
  for (const group of groups) {
    group.card_ids.sort();
    group.entitlement_ids.sort();
  }
  const metadata = {
    entitled: true,
    admin_user_id: entitlements[0].admin_user_id,
    admin_user_ids: adminIds,
    free_admin_user_ids: freeAdminIds,
    entitlements: authorizedEntitlements.map((x) => ({
      id: x.id,
      admin_user_id: x.admin_user_id,
      card_id: x.card_id,
      expires_at: x.expires_at,
      purge_at: x.purge_at,
      status: x.status
    })),
    card_groups_ready: cardGroupsReady,
    ...cardGroupsError ? { card_groups_error: true } : {}
  };
  return wantsV2 ? appCatalogV2Response(
    db,
    deviceId,
    catalogAdminIds,
    groups,
    beforeGenerations,
    metadata,
    attempt,
    (next) => appGroupsForDevice(req, env, url, next)
  ) : json({ ok: true, data: { ...metadata, groups } });
}
__name(appGroupsForDevice, "appGroupsForDevice");
async function appGroupsAckForDevice(req, env, url) {
  const db = env.DB;
  const body = await readJson(req, { maxBytes: 64 * 1024, requireContentType: true });
  let deviceId;
  let tokens;
  if (body.transport_version !== void 0) {
    const credentials = parseAppBodyCredentials(body, url);
    if (credentials.response)
      return credentials.response;
    deviceId = credentials.deviceId;
    tokens = credentials.tokens;
  } else {
    if (Object.prototype.hasOwnProperty.call(body, "device_id") || Object.prototype.hasOwnProperty.call(body, "tokens")) {
      return fail2("JSON body \u51ED\u8BC1\u5FC5\u987B\u58F0\u660E transport_version=1", 400, { code: "INVALID_CREDENTIAL_TRANSPORT" });
    }
    deviceId = s(url.searchParams.get("device_id"), 80);
    tokens = [...new Set(url.searchParams.getAll("token").map((value) => s(value, 200)).filter(Boolean))];
  }
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(deviceId))
    return fail2("\u8BBE\u5907\u6807\u8BC6\u65E0\u6548", 400);
  if (tokens.length > 100)
    return fail2("\u6388\u6743\u4EE4\u724C\u6570\u91CF\u8FC7\u591A", 400, { code: "TOO_MANY_ENTITLEMENT_TOKENS" });
  if (Number(body.schema_version) !== 2)
    return fail2("ACK schema_version \u5FC5\u987B\u4E3A 2", 400, { code: "INVALID_ACK_SCHEMA" });
  const applied = Array.isArray(body.applied_generations) ? body.applied_generations : [];
  const acks = Array.isArray(body.acks) ? body.acks : [];
  if (!applied.length && !acks.length)
    return fail2("\u6CA1\u6709\u53EF\u63D0\u4EA4\u7684\u540C\u6B65\u8FDB\u5EA6\u6216 ACK", 400, { code: "EMPTY_ACK_REQUEST" });
  if (applied.length > 100 || acks.length > 100)
    return fail2("\u5355\u6B21 ACK \u6570\u91CF\u8FC7\u591A", 400, { code: "ACK_BATCH_TOO_LARGE" });
  const entResult = await db.prepare(
    `SELECT e.id, e.admin_user_id
       FROM app_entitlements e
      WHERE e.device_id = ?
      ORDER BY e.created_at DESC`
  ).bind(deviceId).all();
  const authorizedAdminIds = /* @__PURE__ */ new Set();
  for (const entitlement of entResult.results || []) {
    for (const token of tokens) {
      if (await verifyEntToken(env, entitlement.id, deviceId, token)) {
        authorizedAdminIds.add(entitlement.admin_user_id);
        break;
      }
    }
  }
  const grants = await db.prepare(
    "SELECT admin_user_id FROM app_free_grants WHERE device_id = ? ORDER BY admin_user_id"
  ).bind(deviceId).all();
  for (const grant of grants.results || [])
    authorizedAdminIds.add(grant.admin_user_id);
  const scopes = [...authorizedAdminIds].filter(validId).sort();
  if (!scopes.length)
    return fail2("\u8BBE\u5907\u6CA1\u6709\u53EF\u786E\u8BA4\u7684\u7BA1\u7406\u5458\u6388\u6743\u8303\u56F4", 403, { code: "ACK_SCOPE_DENIED" });
  const generations = await readAppCatalogGenerations(db, scopes);
  const scopeSet = new Set(scopes);
  const statements = [];
  const seenAdmins = /* @__PURE__ */ new Set();
  for (const item of applied) {
    const adminId = s(item?.admin_user_id, 80);
    const generation = Number(item?.generation);
    const snapshotHash = s(item?.snapshot_hash, 64).toLowerCase();
    if (!validId(adminId) || !scopeSet.has(adminId))
      return fail2("\u540C\u6B65\u8FDB\u5EA6\u8D85\u51FA\u8BBE\u5907\u6388\u6743\u8303\u56F4", 403, { code: "ACK_SCOPE_DENIED" });
    if (seenAdmins.has(adminId))
      return fail2("\u540C\u4E00\u7BA1\u7406\u5458\u540C\u6B65\u8FDB\u5EA6\u4E0D\u80FD\u91CD\u590D", 400, { code: "DUPLICATE_ADMIN_PROGRESS" });
    seenAdmins.add(adminId);
    if (!Number.isSafeInteger(generation) || generation < 0 || generation > (generations.get(adminId) || 0)) {
      return fail2("applied_generation \u65E0\u6548\u6216\u8D85\u51FA\u670D\u52A1\u7AEF\u76EE\u5F55\u7248\u672C", 409, { code: "INVALID_APPLIED_GENERATION" });
    }
    if (!/^[a-f0-9]{64}$/.test(snapshotHash))
      return fail2("snapshot_hash \u5FC5\u987B\u662F SHA-256", 400, { code: "INVALID_SNAPSHOT_HASH" });
    statements.push(assertStmt(
      db,
      `EXISTS (SELECT 1 FROM app_admin_catalog_state WHERE admin_user_id = ? AND current_generation >= ?)
       AND NOT EXISTS (
         SELECT 1 FROM app_device_admin_sync_state
          WHERE device_id = ? AND admin_user_id = ? AND applied_generation > ?
       )`,
      [adminId, generation, deviceId, adminId, generation]
    ));
    statements.push(db.prepare(
      `INSERT INTO app_device_admin_sync_state
        (device_id, admin_user_id, applied_generation, snapshot_hash, last_applied_at, last_seen_at)
       VALUES(?,?,?,?,unixepoch(),unixepoch())
       ON CONFLICT(device_id, admin_user_id) DO UPDATE SET
         applied_generation=excluded.applied_generation,
         snapshot_hash=excluded.snapshot_hash,
         last_applied_at=unixepoch(), last_seen_at=unixepoch()
       WHERE excluded.applied_generation >= app_device_admin_sync_state.applied_generation`
    ).bind(deviceId, adminId, generation, snapshotHash));
  }
  const seenEvents = /* @__PURE__ */ new Set();
  const serverClock = await db.prepare("SELECT unixepoch() AS server_time").bind().first();
  const serverTime = Number(serverClock?.server_time || 0);
  for (const item of acks) {
    const eventId = s(item?.event_id, 80);
    const generation = Number(item?.generation);
    const resultHash = s(item?.result_hash, 64).toLowerCase();
    if (!validId(eventId))
      return fail2("event_id \u65E0\u6548", 400, { code: "INVALID_ACK_EVENT" });
    if (seenEvents.has(eventId))
      return fail2("\u540C\u4E00\u8BF7\u6C42\u4E0D\u80FD\u91CD\u590D\u63D0\u4EA4 event_id", 400, { code: "DUPLICATE_ACK_EVENT" });
    seenEvents.add(eventId);
    if (!Number.isSafeInteger(generation) || generation < 1 || !/^[a-f0-9]{64}$/.test(resultHash)) {
      return fail2("ACK generation \u6216 result_hash \u65E0\u6548", 400, { code: "INVALID_ACK_EVENT" });
    }
    const event = await db.prepare(
      `SELECT event_id, admin_user_id, generation, event_kind, delete_after
         FROM app_admin_catalog_events WHERE event_id = ?`
    ).bind(eventId).first();
    if (!event)
      return fail2("\u76EE\u5F55\u4E8B\u4EF6\u4E0D\u5B58\u5728", 404, { code: "ACK_EVENT_NOT_FOUND" });
    if (!scopeSet.has(event.admin_user_id))
      return fail2("\u76EE\u5F55\u4E8B\u4EF6\u8D85\u51FA\u8BBE\u5907\u6388\u6743\u8303\u56F4", 403, { code: "ACK_SCOPE_DENIED" });
    if (event.event_kind !== "tombstone" || Number(event.generation) !== generation) {
      return fail2("ACK \u5FC5\u987B\u7CBE\u786E\u5BF9\u5E94 tombstone event \u4E0E generation", 409, { code: "ACK_EVENT_MISMATCH" });
    }
    if (serverTime < Number(event.delete_after || 0)) {
      return fail2("\u8282\u70B9\u6E05\u7406\u671F\u9650\u5C1A\u672A\u5230\u8FBE\uFF0C\u4E0D\u80FD ACK", 409, { code: "ACK_BEFORE_DELETE_DEADLINE", delete_after: event.delete_after });
    }
    statements.push(assertStmt(
      db,
      `EXISTS (
         SELECT 1 FROM app_admin_catalog_events e
          WHERE e.event_id = ? AND e.admin_user_id = ? AND e.generation = ?
            AND e.event_kind = 'tombstone' AND unixepoch() >= e.delete_after
       )`,
      [eventId, event.admin_user_id, generation]
    ));
    statements.push(assertStmt(
      db,
      `EXISTS (
         SELECT 1 FROM app_device_admin_sync_state
          WHERE device_id = ? AND admin_user_id = ? AND applied_generation >= ?
       )`,
      [deviceId, event.admin_user_id, generation]
    ));
    statements.push(db.prepare(
      `INSERT OR IGNORE INTO app_device_catalog_event_acks
        (device_id, event_id, admin_user_id, generation, acked_at, result_hash)
       SELECT ?, ?, ?, ?, unixepoch(), ?
        WHERE EXISTS (
          SELECT 1 FROM app_device_admin_sync_state
           WHERE device_id = ? AND admin_user_id = ? AND applied_generation >= ?
        )`
    ).bind(
      deviceId,
      eventId,
      event.admin_user_id,
      generation,
      resultHash,
      deviceId,
      event.admin_user_id,
      generation
    ));
  }
  try {
    if (statements.length)
      await db.batch(statements);
  } catch (error) {
    if (/H2_RECEIPT_HASH_CONFLICT/i.test(String(error?.message || ""))) {
      return fail2("\u540C\u4E00\u8BBE\u5907\u4E0E\u7BA1\u7406\u5458\u7684\u540C\u4E00\u4EE3\u6B21\u5DF2\u5B58\u5728\u4E0D\u540C\u76EE\u5F55\u6458\u8981\uFF0C\u62D2\u7EDD\u8986\u76D6\u56DE\u6267", 409, { code: "H2_RECEIPT_HASH_CONFLICT" });
    }
    if (/H3_ACK_RESULT_HASH_CONFLICT/i.test(String(error?.message || ""))) {
      return fail2("\u540C\u4E00\u5893\u7891\u4E8B\u4EF6\u5DF2\u5B58\u5728\u4E0D\u540C\u6E05\u7406\u7ED3\u679C\u6458\u8981\uFF0C\u62D2\u7EDD\u8986\u76D6 ACK", 409, { code: "H3_ACK_RESULT_HASH_CONFLICT" });
    }
    if (/assert-failed|ACK requires applied tombstone|catalog generation/i.test(String(error?.message || ""))) {
      return fail2("\u76EE\u5F55\u72B6\u6001\u5DF2\u53D8\u5316\u6216\u672C\u5730\u540C\u6B65\u8FDB\u5EA6\u4E0D\u8DB3\uFF0C\u672A\u786E\u8BA4\u4EFB\u4F55 ACK", 409, { code: "ACK_STATE_CHANGED" });
    }
    throw error;
  }
  return json({ ok: true, data: {
    device_id: deviceId,
    applied_admin_count: applied.length,
    ack_count: acks.length
  } });
}
__name(appGroupsAckForDevice, "appGroupsAckForDevice");
var SHARE_CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
function makeShareCode() {
  const b = crypto.getRandomValues(new Uint8Array(6));
  return [...b].map((x) => SHARE_CODE_CHARS[x % SHARE_CODE_CHARS.length]).join("");
}
__name(makeShareCode, "makeShareCode");
async function ensureShareCode(db, adminId) {
  const row = await db.prepare("SELECT code FROM admin_share_codes WHERE admin_user_id = ?").bind(adminId).first();
  if (row)
    return row.code;
  for (let i = 0; i < 5; i++) {
    const code = makeShareCode();
    try {
      await db.prepare("INSERT INTO admin_share_codes(admin_user_id, code) VALUES(?,?)").bind(adminId, code).run();
      return code;
    } catch {
    }
  }
  throw new Error("\u65E0\u6CD5\u751F\u6210\u7F16\u53F7");
}
__name(ensureShareCode, "ensureShareCode");
async function superShareCodeRoute(req, env, url, ctx) {
  const db = env.DB;
  const seg = url.pathname.split("/").filter(Boolean);
  if (seg[2] === "admins" && seg.length === 5 && seg[4] === "share-code" && req.method === "GET") {
    const adminId = s(seg[3], 80);
    if (!validId(adminId))
      return fail2("\u7BA1\u7406\u5458 ID \u65E0\u6548", 400);
    const user = await db.prepare("SELECT username FROM app_users WHERE id = ?").bind(adminId).first();
    if (!user)
      return fail2("\u7BA1\u7406\u5458\u4E0D\u5B58\u5728", 404);
    const code = await ensureShareCode(db, adminId);
    return json({ ok: true, data: { code, username: user.username, bind_url: `xingyue://bind?code=${code}` } });
  }
  return fail2("\u63A5\u53E3\u4E0D\u5B58\u5728", 404);
}
__name(superShareCodeRoute, "superShareCodeRoute");
async function userShareCodeRoute(req, env, url, ctx) {
  const db = env.DB;
  if (req.method !== "GET")
    return fail2("\u63A5\u53E3\u4E0D\u5B58\u5728", 404);
  const code = await ensureShareCode(db, ctx.effectiveId);
  const user = await db.prepare("SELECT username FROM app_users WHERE id = ?").bind(ctx.effectiveId).first();
  return json({ ok: true, data: { code, username: user?.username || "", bind_url: `xingyue://bind?code=${code}` } });
}
__name(userShareCodeRoute, "userShareCodeRoute");
async function appFreeGrantRateLimitBuckets(req, deviceId, env) {
  const ip = s(req.headers.get("CF-Connecting-IP") || "unknown", 60);
  const pepper = requiredSecret(env, "SESSION_PEPPER", 32);
  const ipHash = await sha256Hex3(`app-free-grant-ip|failed-v1|${ip}|${pepper}`);
  const deviceHash = await sha256Hex3(`app-free-grant-device|failed-v1|${deviceId}|${pepper}`);
  return [
    [`app:free-grant:failed:v1:ip:${ipHash}`, 10],
    [`app:free-grant:failed:v1:device:${deviceHash}`, 5]
  ];
}
__name(appFreeGrantRateLimitBuckets, "appFreeGrantRateLimitBuckets");
async function checkAppFreeGrantRateLimit(db, req, deviceId, env) {
  try {
    const limits = await appFreeGrantRateLimitBuckets(req, deviceId, env);
    for (const [bucket, limit] of limits) {
      const row = await db.prepare(
        `SELECT CASE WHEN datetime(updated_at) <= datetime('now', '-15 minutes')
                     THEN 0 ELSE count END AS count
           FROM rate_limits WHERE bucket = ?`
      ).bind(bucket).first();
      if (row && Number(row.count) > limit)
        return { ok: false };
    }
    return { ok: true };
  } catch {
    return { ok: false, unavailable: true };
  }
}
__name(checkAppFreeGrantRateLimit, "checkAppFreeGrantRateLimit");
async function recordAppFreeGrantFailure(db, req, deviceId, env) {
  try {
    const limits = await appFreeGrantRateLimitBuckets(req, deviceId, env);
    for (const [bucket, limit] of limits) {
      await db.prepare(
        `INSERT INTO rate_limits(bucket, count, updated_at) VALUES(?, 1, CURRENT_TIMESTAMP)
         ON CONFLICT(bucket) DO UPDATE SET
           count = CASE WHEN datetime(rate_limits.updated_at) <= datetime('now', '-15 minutes')
                        THEN 1 ELSE rate_limits.count + 1 END,
           updated_at = CASE
             WHEN datetime(rate_limits.updated_at) <= datetime('now', '-15 minutes')
             THEN CURRENT_TIMESTAMP ELSE rate_limits.updated_at END`
      ).bind(bucket).run();
      const row = await db.prepare("SELECT count FROM rate_limits WHERE bucket = ?").bind(bucket).first();
      if (!row)
        return { ok: false, unavailable: true };
      if (Number(row.count) > limit)
        return { ok: false };
    }
    return { ok: true };
  } catch {
    return { ok: false, unavailable: true };
  }
}
__name(recordAppFreeGrantFailure, "recordAppFreeGrantFailure");
function appFreeGrantRateLimited() {
  return new Response(JSON.stringify({ ok: false, message: "\u7BA1\u7406\u5458\u7F16\u53F7\u5C1D\u8BD5\u6B21\u6570\u8FC7\u591A\uFF0C\u8BF7 15 \u5206\u949F\u540E\u91CD\u8BD5", code: "FREE_GRANT_RATE_LIMITED" }), {
    status: 429,
    headers: { "content-type": "application/json; charset=utf-8", "retry-after": "900", "cache-control": "no-store" }
  });
}
__name(appFreeGrantRateLimited, "appFreeGrantRateLimited");
async function appFreeGrantFailedAttempt(db, req, deviceId, env, response) {
  const result = await recordAppFreeGrantFailure(db, req, deviceId, env);
  if (result.unavailable)
    return fail2("\u514D\u8D39\u5206\u7EC4\u6388\u6743\u670D\u52A1\u6682\u4E0D\u53EF\u7528\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5", 503, { code: "FREE_GRANT_THROTTLE_UNAVAILABLE" });
  if (!result.ok)
    return appFreeGrantRateLimited();
  return response;
}
__name(appFreeGrantFailedAttempt, "appFreeGrantFailedAttempt");
async function appFreeGrantRoute(req, env) {
  const db = env.DB;
  const body = await readJson(req);
  const code = s(body.code, 12).toUpperCase();
  const deviceId = s(body.device_id, 80);
  if (!/^[A-Z0-9]{4,12}$/.test(code))
    return fail2("\u7BA1\u7406\u5458\u7F16\u53F7\u683C\u5F0F\u4E0D\u6B63\u786E", 400);
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(deviceId))
    return fail2("\u8BBE\u5907\u6807\u8BC6\u65E0\u6548", 400);
  const throttle = await checkAppFreeGrantRateLimit(db, req, deviceId, env);
  if (throttle.unavailable)
    return fail2("\u514D\u8D39\u5206\u7EC4\u6388\u6743\u670D\u52A1\u6682\u4E0D\u53EF\u7528\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5", 503, { code: "FREE_GRANT_THROTTLE_UNAVAILABLE" });
  if (!throttle.ok)
    return appFreeGrantRateLimited();
  const share = await db.prepare(
    "SELECT c.admin_user_id, u.username FROM admin_share_codes c LEFT JOIN app_users u ON u.id = c.admin_user_id WHERE c.code = ?"
  ).bind(code).first();
  if (!share || !validId(share.admin_user_id)) {
    return appFreeGrantFailedAttempt(db, req, deviceId, env, fail2("\u7BA1\u7406\u5458\u7F16\u53F7\u4E0D\u5B58\u5728", 404, { code: "ADMIN_SHARE_CODE_NOT_FOUND" }));
  }
  const adminId = s(share.admin_user_id, 80);
  const perms = await db.prepare(
    "SELECT free_group_enabled FROM admin_app_perms WHERE admin_user_id = ?"
  ).bind(adminId).first();
  if (!perms || Number(perms.free_group_enabled) !== 1) {
    return fail2("\u8BE5\u7BA1\u7406\u5458\u5C1A\u672A\u5F00\u653E\u514D\u8D39\u5206\u7EC4", 403, { code: "FREE_GROUP_DISABLED" });
  }
  const existing = await db.prepare(
    "SELECT device_id, admin_user_id, created_at FROM app_free_grants WHERE device_id = ? AND admin_user_id = ?"
  ).bind(deviceId, adminId).first();
  if (existing)
    return json({ ok: true, data: {
      device_id: deviceId,
      admin_user_id: adminId,
      admin_name: share.username || null,
      granted: true,
      already_granted: true,
      free_group_enabled: true
    } });
  const catalogPlan = await appCatalogAdminGroupsEventPlan(db, adminId, {
    free_grant_created: true
  });
  try {
    await db.batch([
      catalogPlan.guard,
      assertStmt(
        db,
        `NOT EXISTS (SELECT 1 FROM app_free_grants WHERE device_id = ? AND admin_user_id = ?)
         AND EXISTS (SELECT 1 FROM admin_share_codes WHERE code = ? AND admin_user_id = ?)
         AND EXISTS (SELECT 1 FROM admin_app_perms WHERE admin_user_id = ? AND free_group_enabled = 1)`,
        [deviceId, adminId, code, adminId, adminId]
      ),
      db.prepare(
        `INSERT OR IGNORE INTO app_free_grants(device_id, admin_user_id)
           SELECT ?, ?
            WHERE EXISTS (SELECT 1 FROM admin_share_codes WHERE code = ? AND admin_user_id = ?)
              AND EXISTS (SELECT 1 FROM admin_app_perms WHERE admin_user_id = ? AND free_group_enabled = 1)`
      ).bind(deviceId, adminId, code, adminId, adminId),
      ...catalogPlan.statements
    ]);
  } catch (error) {
    if (/assert-failed/i.test(String(error?.message || ""))) {
      const racedGrant = await db.prepare(
        "SELECT device_id, admin_user_id, created_at FROM app_free_grants WHERE device_id = ? AND admin_user_id = ?"
      ).bind(deviceId, adminId).first();
      if (racedGrant)
        return json({ ok: true, data: {
          device_id: deviceId,
          admin_user_id: adminId,
          admin_name: share.username || null,
          granted: true,
          already_granted: true,
          free_group_enabled: true
        } });
      const currentPerms = await db.prepare(
        "SELECT free_group_enabled FROM admin_app_perms WHERE admin_user_id = ?"
      ).bind(adminId).first();
      if (!currentPerms || Number(currentPerms.free_group_enabled) !== 1) {
        return fail2("\u8BE5\u7BA1\u7406\u5458\u5C1A\u672A\u5F00\u653E\u514D\u8D39\u5206\u7EC4", 403, { code: "FREE_GROUP_DISABLED" });
      }
      return fail2("\u514D\u8D39\u5206\u7EC4\u6388\u6743\u72B6\u6001\u5DF2\u53D8\u5316\uFF0C\u8BF7\u91CD\u65B0\u5C1D\u8BD5", 409, { code: "FREE_GRANT_STATE_CHANGED" });
    }
    throw error;
  }
  const grant = await db.prepare(
    "SELECT device_id, admin_user_id, created_at FROM app_free_grants WHERE device_id = ? AND admin_user_id = ?"
  ).bind(deviceId, adminId).first();
  if (!grant)
    return fail2("\u514D\u8D39\u5206\u7EC4\u6388\u6743\u672A\u786E\u8BA4\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5", 503, { code: "FREE_GRANT_UNCONFIRMED" });
  return json({ ok: true, data: {
    device_id: deviceId,
    admin_user_id: adminId,
    admin_name: share.username || null,
    granted: true,
    already_granted: false,
    free_group_enabled: true
  } });
}
__name(appFreeGrantRoute, "appFreeGrantRoute");
async function appResolveRoute(req, env, url) {
  const db = env.DB;
  const code = s(url.searchParams.get("code"), 12).toUpperCase();
  if (!/^[A-Z0-9]{4,12}$/.test(code))
    return fail2("\u7F16\u53F7\u683C\u5F0F\u4E0D\u6B63\u786E", 400);
  const row = await db.prepare(
    "SELECT c.admin_user_id, u.username FROM admin_share_codes c LEFT JOIN app_users u ON u.id = c.admin_user_id WHERE c.code = ?"
  ).bind(code).first();
  if (!row)
    return fail2("\u7F16\u53F7\u4E0D\u5B58\u5728", 404);
  const perms = await db.prepare("SELECT free_group_enabled FROM admin_app_perms WHERE admin_user_id = ?").bind(row.admin_user_id).first();
  return json({
    ok: true,
    data: {
      code,
      admin_user_id: row.admin_user_id,
      admin_name: row.username,
      free_group_enabled: perms ? Number(perms.free_group_enabled) === 1 : false
    }
  });
}
__name(appResolveRoute, "appResolveRoute");
async function pickLatestRelease(db, platform) {
  return db.prepare(
    "SELECT * FROM releases WHERE platform = ? AND active = 1 ORDER BY version_code DESC LIMIT 1"
  ).bind(platform).first();
}
__name(pickLatestRelease, "pickLatestRelease");
async function appVersionRoute(req, env, url) {
  const db = env.DB;
  const platform = s(url.searchParams.get("platform"), 20) || "android";
  const current = num(url.searchParams.get("current"), 0);
  const latest = await pickLatestRelease(db, platform);
  if (!latest)
    return json({ ok: true, data: { update: false } });
  const forced = Number(latest.force) === 1 || Number(latest.min_version_code) > 0 && current < Number(latest.min_version_code);
  const update = current < Number(latest.version_code);
  return json({
    ok: true,
    data: {
      update,
      force: update && forced,
      version_code: Number(latest.version_code),
      version_name: latest.version_name,
      url: latest.url,
      notes: latest.notes,
      min_version_code: Number(latest.min_version_code)
    }
  });
}
__name(appVersionRoute, "appVersionRoute");
async function announcementsRoute(req, env, url) {
  const db = env.DB;
  const scope = s(url.searchParams.get("scope"), 10) || "web";
  if (!["web", "app", "both"].includes(scope))
    return fail2("scope \u4E0D\u5408\u6CD5", 400);
  const rows3 = await db.prepare(
    `SELECT id, scope, title, body, level, created_at FROM announcements
      WHERE active = 1 AND (scope = ? OR scope = 'both')
        AND (starts_at IS NULL OR datetime(starts_at) <= datetime('now'))
        AND (ends_at IS NULL OR datetime(ends_at) > datetime('now'))
      ORDER BY created_at DESC LIMIT 20`
  ).bind(scope).all();
  return json({ ok: true, data: rows3.results || [] });
}
__name(announcementsRoute, "announcementsRoute");
async function superReleasesRoute(req, env, url, ctx) {
  const db = env.DB;
  const seg = url.pathname.split("/").filter(Boolean);
  if (seg[2] === "releases") {
    if (seg.length === 3 && req.method === "GET") {
      const rows3 = await db.prepare("SELECT * FROM releases ORDER BY version_code DESC LIMIT 100").all();
      return json({ ok: true, data: rows3.results || [] });
    }
    if (seg.length === 3 && req.method === "POST") {
      const body = await readJson(req);
      const versionCode = num(body.version_code, 0);
      const versionName = s(body.version_name, 40);
      const url0 = s(body.url, 500);
      if (!Number.isInteger(versionCode) || versionCode < 1)
        return fail2("version_code \u5FC5\u987B\u662F\u6B63\u6574\u6570", 400);
      if (!versionName)
        return fail2("\u7248\u672C\u540D\u4E0D\u80FD\u4E3A\u7A7A", 400);
      if (!/^https:\/\/.+/.test(url0))
        return fail2("\u4E0B\u8F7D\u5730\u5740\u5FC5\u987B\u662F https", 400);
      const id = newId2();
      const platform = s(body.platform, 20) || "android";
      await db.batch([
        db.prepare(
          `INSERT INTO releases(id, platform, version_code, version_name, min_version_code, url, notes, force)
           VALUES(?,?,?,?,?,?,?,?)`
        ).bind(
          id,
          platform,
          versionCode,
          versionName,
          num(body.min_version_code, 0),
          url0,
          s(body.notes, 2e3),
          body.force ? 1 : 0
        ),
        auditStmt(db, ctx, { action: "release.create", targetType: "release", targetId: id, after: { platform, version_code: versionCode, version_name: versionName, min_version_code: num(body.min_version_code, 0), force: body.force ? 1 : 0 } })
      ]);
      return json({ ok: true, data: { id, version_code: versionCode } }, 201);
    }
    if (seg.length === 4 && req.method === "DELETE") {
      const id = s(seg[3], 80);
      const row = await db.prepare("SELECT * FROM releases WHERE id = ?").bind(id).first();
      if (!row)
        return fail2("\u7248\u672C\u8BB0\u5F55\u4E0D\u5B58\u5728", 404);
      const deleted = await db.batch([
        assertStmt(db, "EXISTS (SELECT 1 FROM releases WHERE id = ?)", [id]),
        db.prepare("DELETE FROM releases WHERE id = ?").bind(id),
        auditStmt(db, ctx, { action: "release.delete", targetType: "release", targetId: id, before: { platform: row.platform, version_code: row.version_code, version_name: row.version_name } })
      ]);
      if (!deleted[1]?.meta?.changes)
        return fail2("\u7248\u672C\u8BB0\u5F55\u5DF2\u53D8\u5316", 409);
      return json({ ok: true, data: { deleted: true } });
    }
  }
  if (seg[2] === "announcements") {
    if (seg.length === 3 && req.method === "GET") {
      const rows3 = await db.prepare("SELECT * FROM announcements ORDER BY created_at DESC LIMIT 100").all();
      return json({ ok: true, data: rows3.results || [] });
    }
    if (seg.length === 3 && req.method === "POST") {
      const body = await readJson(req);
      const title = s(body.title, 80);
      const scope = s(body.scope, 10) || "web";
      if (!title)
        return fail2("\u6807\u9898\u4E0D\u80FD\u4E3A\u7A7A", 400);
      if (!["web", "app", "both"].includes(scope))
        return fail2("scope \u4E0D\u5408\u6CD5", 400);
      const id = newId2();
      const announcement = {
        scope,
        title,
        body: s(body.body, 4e3),
        level: s(body.level, 10) || "info",
        starts_at: s(body.starts_at, 30) || null,
        ends_at: s(body.ends_at, 30) || null
      };
      await db.batch([
        db.prepare(
          `INSERT INTO announcements(id, scope, title, body, level, starts_at, ends_at) VALUES(?,?,?,?,?,?,?)`
        ).bind(
          id,
          announcement.scope,
          announcement.title,
          announcement.body,
          announcement.level,
          announcement.starts_at,
          announcement.ends_at
        ),
        auditStmt(db, ctx, { action: "announcement.create", targetType: "announcement", targetId: id, after: announcement })
      ]);
      return json({ ok: true, data: { id } }, 201);
    }
    if (seg.length === 4 && req.method === "PUT") {
      const body = await readJson(req);
      const id = s(seg[3], 80);
      const row = await db.prepare("SELECT id, active, title, scope FROM announcements WHERE id = ?").bind(id).first();
      if (!row)
        return fail2("\u516C\u544A\u4E0D\u5B58\u5728", 404);
      const active = body.active ? 1 : 0;
      const updated = await db.batch([
        assertStmt(db, "EXISTS (SELECT 1 FROM announcements WHERE id = ?)", [id]),
        db.prepare("UPDATE announcements SET active = ? WHERE id = ?").bind(active, id),
        auditStmt(db, ctx, { action: "announcement.toggle", targetType: "announcement", targetId: id, before: { active: row.active, title: row.title, scope: row.scope }, after: { active } })
      ]);
      if (!updated[1]?.meta?.changes)
        return fail2("\u516C\u544A\u5DF2\u53D8\u5316", 409);
      return json({ ok: true, data: { id, active } });
    }
    if (seg.length === 4 && req.method === "DELETE") {
      const id = s(seg[3], 80);
      const row = await db.prepare("SELECT id, title, scope, active FROM announcements WHERE id = ?").bind(id).first();
      if (!row)
        return fail2("\u516C\u544A\u4E0D\u5B58\u5728", 404);
      const deleted = await db.batch([
        assertStmt(db, "EXISTS (SELECT 1 FROM announcements WHERE id = ?)", [id]),
        db.prepare("DELETE FROM announcements WHERE id = ?").bind(id),
        auditStmt(db, ctx, { action: "announcement.delete", targetType: "announcement", targetId: id, before: { title: row.title, scope: row.scope, active: row.active } })
      ]);
      if (!deleted[1]?.meta?.changes)
        return fail2("\u516C\u544A\u5DF2\u53D8\u5316", 409);
      return json({ ok: true, data: { deleted: true } });
    }
  }
  return fail2("\u63A5\u53E3\u4E0D\u5B58\u5728", 404);
}
__name(superReleasesRoute, "superReleasesRoute");
function validDownloadUrl(raw) {
  try {
    const u = new URL(String(raw));
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
  } catch {
    return null;
  }
}
__name(validDownloadUrl, "validDownloadUrl");
async function listDownloads(db, adminId) {
  const rows3 = await db.prepare(
    `SELECT id, scope, title, url, sort FROM download_links
      WHERE enabled = 1 AND (scope = 'global' OR (scope = 'admin' AND admin_user_id = ?))
      ORDER BY CASE scope WHEN 'admin' THEN 0 ELSE 1 END, sort ASC, created_at ASC`
  ).bind(adminId || "").all();
  return rows3.results || [];
}
__name(listDownloads, "listDownloads");
async function addDownload(db, ctx, scope, adminId, body) {
  const title = s(body.title, 40);
  const url = validDownloadUrl(body.url);
  if (!title)
    return fail2("\u6807\u9898\u4E0D\u80FD\u4E3A\u7A7A", 400);
  if (!url)
    return fail2("\u94FE\u63A5\u5FC5\u987B\u662F http(s) \u5730\u5740", 400);
  const count = await db.prepare(
    "SELECT COUNT(*) AS n FROM download_links WHERE scope = ? AND COALESCE(admin_user_id,'') = ?"
  ).bind(scope, adminId || "").first();
  if (Number(count?.n || 0) >= 20)
    return fail2("\u6700\u591A 20 \u6761\u4E0B\u8F7D\u94FE\u63A5", 409);
  const id = newId2();
  const quotaSql = scope === "admin" ? "EXISTS (SELECT 1 FROM app_users WHERE id = ?) AND (SELECT COUNT(*) FROM download_links WHERE scope = ? AND COALESCE(admin_user_id,'') = ?) < 20" : "(SELECT COUNT(*) FROM download_links WHERE scope = ? AND COALESCE(admin_user_id,'') = ?) < 20";
  const quotaBinds = scope === "admin" ? [adminId, scope, adminId || ""] : [scope, adminId || ""];
  try {
    await userBatch(db, ctx, [
      assertStmt(db, quotaSql, quotaBinds),
      db.prepare(
        "INSERT INTO download_links(id, scope, admin_user_id, title, url, sort) VALUES(?,?,?,?,?,?)"
      ).bind(id, scope, adminId, title, url, num(body.sort, 100)),
      auditStmt(db, ctx, {
        action: "download_link.create",
        targetType: "download_link",
        targetId: id,
        after: { scope, admin_user_id: adminId, title, url }
      })
    ]);
  } catch (e) {
    if (/assert-failed|malformed JSON/i.test(String(e?.message || ""))) {
      return fail2("\u4E0B\u8F7D\u94FE\u63A5\u6570\u91CF\u6216\u7BA1\u7406\u5458\u72B6\u6001\u521A\u521A\u53D1\u751F\u53D8\u5316\uFF0C\u8BF7\u5237\u65B0\u540E\u91CD\u8BD5", 409, { code: "DOWNLOAD_LIMIT_CHANGED" });
    }
    throw e;
  }
  return json({ ok: true, data: { id, title, url, scope } }, 201);
}
__name(addDownload, "addDownload");
async function downloadRoute(req, env, url) {
  const db = env.DB;
  const code = s(url.searchParams.get("code"), 12).toUpperCase();
  const adminId = s(url.searchParams.get("admin"), 80);
  let resolved = adminId;
  if (!resolved && code) {
    const row = await db.prepare("SELECT admin_user_id FROM admin_share_codes WHERE code = ?").bind(code).first();
    if (!row)
      return fail2("\u7F16\u53F7\u4E0D\u5B58\u5728", 404);
    resolved = row.admin_user_id;
  }
  const list = await listDownloads(db, resolved);
  return json({ ok: true, data: list });
}
__name(downloadRoute, "downloadRoute");
async function superDownloadsRoute(req, env, url, ctx) {
  const db = env.DB;
  const seg = url.pathname.split("/").filter(Boolean);
  if (seg.length === 3 && req.method === "GET") {
    const adminId = s(url.searchParams.get("admin"), 80);
    const rows3 = adminId ? await db.prepare("SELECT * FROM download_links WHERE admin_user_id = ? ORDER BY sort").bind(adminId).all() : await db.prepare("SELECT * FROM download_links WHERE scope='global' ORDER BY sort").all();
    return json({ ok: true, data: rows3.results || [] });
  }
  if (seg.length === 3 && req.method === "POST") {
    const body = await readJson(req);
    const adminId = s(body.admin_user_id, 80);
    return addDownload(db, ctx, adminId ? "admin" : "global", adminId || null, body);
  }
  if (seg.length === 4 && req.method === "DELETE") {
    const id = s(seg[3], 80);
    const row = await db.prepare("SELECT * FROM download_links WHERE id = ?").bind(id).first();
    if (!row)
      return fail2("\u94FE\u63A5\u4E0D\u5B58\u5728", 404);
    const deleted = await db.batch([
      assertStmt(db, "EXISTS (SELECT 1 FROM download_links WHERE id = ?)", [id]),
      db.prepare("DELETE FROM download_links WHERE id = ?").bind(id),
      auditStmt(db, ctx, { action: "download_link.super_delete", targetType: "download_link", targetId: id, before: { scope: row.scope, admin_user_id: row.admin_user_id, title: row.title } })
    ]);
    if (!deleted[1]?.meta?.changes)
      return fail2("\u94FE\u63A5\u5DF2\u53D8\u5316", 409);
    return json({ ok: true, data: { deleted: true } });
  }
  return fail2("\u63A5\u53E3\u4E0D\u5B58\u5728", 404);
}
__name(superDownloadsRoute, "superDownloadsRoute");
async function userDownloadsRoute(req, env, url, ctx) {
  const db = env.DB;
  const seg = url.pathname.split("/").filter(Boolean);
  if (seg.length === 3 && req.method === "GET") {
    const own = await db.prepare("SELECT * FROM download_links WHERE admin_user_id = ? ORDER BY sort").bind(ctx.effectiveId).all();
    return json({ ok: true, data: own.results || [], global: await listDownloads(db, ctx.effectiveId) });
  }
  if (seg.length === 3 && req.method === "POST") {
    return addDownload(db, ctx, "admin", ctx.effectiveId, await readJson(req));
  }
  if (seg.length === 4 && req.method === "DELETE") {
    const id = s(seg[3], 80);
    const row = await db.prepare("SELECT id, scope, title FROM download_links WHERE id = ? AND admin_user_id = ?").bind(id, ctx.effectiveId).first();
    if (!row)
      return fail2("\u94FE\u63A5\u4E0D\u5B58\u5728", 404);
    const deleted = await userBatch(db, ctx, [
      assertStmt(db, "EXISTS (SELECT 1 FROM download_links WHERE id = ? AND admin_user_id = ?)", [id, ctx.effectiveId]),
      db.prepare("DELETE FROM download_links WHERE id = ? AND admin_user_id = ?").bind(id, ctx.effectiveId),
      auditStmt(db, ctx, { action: "download_link.delete", targetType: "download_link", targetId: id, before: { scope: row.scope, title: row.title } })
    ]);
    if (!deleted[1]?.meta?.changes)
      return fail2("\u94FE\u63A5\u5DF2\u53D8\u5316", 409);
    return json({ ok: true, data: { deleted: true } });
  }
  return fail2("\u63A5\u53E3\u4E0D\u5B58\u5728", 404);
}
__name(userDownloadsRoute, "userDownloadsRoute");
async function userStats(db, userId) {
  const sources = await db.prepare(
    "SELECT COUNT(*) AS n FROM source_ownership WHERE user_id = ?"
  ).bind(userId).first();
  const nodes = await db.prepare(
    `SELECT COUNT(*) AS total,
            SUM(CASE WHEN n.enabled = 1 THEN 1 ELSE 0 END) AS enabled,
            SUM(CASE WHEN l.state = 'stale' THEN 1 ELSE 0 END) AS stale
       FROM source_ownership so
       JOIN node_records n ON n.source_id = so.source_id
       LEFT JOIN node_lifecycle l ON l.node_id = n.id
      WHERE so.user_id = ?`
  ).bind(userId).first();
  const groups = await db.prepare(
    `SELECT g.id, g.name, g.mode,
            (SELECT COUNT(*) FROM app_group_sources gs JOIN node_records n ON n.source_id = gs.source_id WHERE gs.group_id = g.id) AS nodes
       FROM app_groups g WHERE g.admin_user_id = ? ORDER BY g.sort`
  ).bind(userId).all();
  const cards = await db.prepare(
    `SELECT status, COUNT(*) AS n FROM app_cards WHERE admin_user_id = ? GROUP BY status`
  ).bind(userId).all();
  const devices = await db.prepare(
    `SELECT COUNT(DISTINCT device_id) AS total,
            COUNT(DISTINCT CASE WHEN status = 'active' AND datetime(expires_at) > datetime('now') THEN device_id END) AS active
       FROM app_entitlements WHERE admin_user_id = ?`
  ).bind(userId).first();
  return {
    sources: Number(sources?.n || 0),
    nodes: {
      total: Number(nodes?.total || 0),
      enabled: Number(nodes?.enabled || 0),
      stale: Number(nodes?.stale || 0)
    },
    groups: groups.results || [],
    cards: cards.results || [],
    app_users: {
      total: Number(devices?.total || 0),
      active: Number(devices?.active || 0)
    }
  };
}
__name(userStats, "userStats");
async function superStats(db) {
  const row = await db.prepare(
    `SELECT (SELECT COUNT(*) FROM app_users WHERE role='user') AS users,
            (SELECT COUNT(*) FROM subscription_sources) AS sources,
            (SELECT COUNT(*) FROM node_records) AS nodes,
            (SELECT COUNT(*) FROM node_lifecycle WHERE state='stale') AS stale,
            (SELECT COUNT(*) FROM app_cards) AS cards,
            (SELECT COUNT(*) FROM app_entitlements WHERE status='active') AS entitlements`
  ).first();
  return {
    users: Number(row?.users || 0),
    sources: Number(row?.sources || 0),
    nodes: Number(row?.nodes || 0),
    stale: Number(row?.stale || 0),
    cards: Number(row?.cards || 0),
    entitlements: Number(row?.entitlements || 0)
  };
}
__name(superStats, "superStats");
function csvCell(v) {
  const s0 = String(v ?? "");
  return /[",\n]/.test(s0) ? '"' + s0.replace(/"/g, '""') + '"' : s0;
}
__name(csvCell, "csvCell");
async function exportCardsCsv(db, adminId, status) {
  const rows3 = await db.prepare(
    `SELECT code, days, status, inactive_reason, activated_at, used_at, manual_disabled, created_at
       FROM app_cards WHERE admin_user_id = ? ${status ? "AND status = ?" : ""}
      ORDER BY created_at DESC LIMIT 20000`
  ).bind(...status ? [adminId, status] : [adminId]).all();
  const head = "\u5361\u5BC6,\u5929\u6570,\u72B6\u6001,\u5931\u6D3B\u539F\u56E0,\u6FC0\u6D3B\u65F6\u95F4,\u4F7F\u7528\u65F6\u95F4,\u624B\u52A8\u505C\u7528,\u521B\u5EFA\u65F6\u95F4";
  const body = (rows3.results || []).map((r) => [
    r.code,
    r.days,
    r.status,
    r.inactive_reason || "",
    r.activated_at || "",
    r.used_at || "",
    r.manual_disabled ? "\u662F" : "\u5426",
    r.created_at
  ].map(csvCell).join(","));
  return "\uFEFF" + head + "\n" + body.join("\n") + "\n";
}
__name(exportCardsCsv, "exportCardsCsv");
async function syncLogsRoute(req, env, url, ctx) {
  const db = env.DB;
  const rows3 = await db.prepare(
    `SELECT id, source_id, source_name, status, total_nodes, added_nodes, updated_nodes,
            trigger_kind, duration_ms, missing_nodes, error_message, created_at
       FROM node_sync_logs WHERE source_id IN (
         SELECT source_id FROM source_ownership WHERE user_id = ?
       ) ORDER BY created_at DESC LIMIT 100`
  ).bind(ctx.effectiveId).all();
  return json({ ok: true, data: rows3.results || [] });
}
__name(syncLogsRoute, "syncLogsRoute");
async function staleNodesRoute(req, env, url, ctx) {
  const db = env.DB;
  const rows3 = await db.prepare(
    `SELECT n.id, n.name, n.server, n.protocol, l.state, l.stale_at, s.name AS source_name
       FROM node_lifecycle l
       JOIN node_records n ON n.id = l.node_id
       JOIN source_ownership so ON so.source_id = n.source_id
       LEFT JOIN subscription_sources s ON s.id = n.source_id
      WHERE so.user_id = ? AND l.state = 'stale'
      ORDER BY l.stale_at DESC LIMIT 300`
  ).bind(ctx.effectiveId).all();
  return json({ ok: true, data: rows3.results || [] });
}
__name(staleNodesRoute, "staleNodesRoute");
async function userAppUsersRoute(req, env, url, ctx) {
  if (req.method !== "GET")
    return fail2("接口不存在", 404);
  const db = env.DB;
  const rows = await db.prepare(
    `SELECT e.device_id,
            MAX(CASE WHEN e.status = 'active' AND datetime(e.expires_at) > datetime('now') THEN 1 ELSE 0 END) AS active,
            MAX(e.expires_at) AS expires_at,
            MIN(e.starts_at) AS first_at,
            MAX(e.created_at) AS last_at,
            COUNT(DISTINCT e.card_id) AS card_count,
            (SELECT c.code FROM app_entitlements e2
               JOIN app_cards c ON c.id = e2.card_id
              WHERE e2.admin_user_id = e.admin_user_id AND e2.device_id = e.device_id
              ORDER BY e2.created_at DESC LIMIT 1) AS last_card
       FROM app_entitlements e
      WHERE e.admin_user_id = ?
      GROUP BY e.device_id
      ORDER BY last_at DESC
      LIMIT 500`
  ).bind(ctx.effectiveId).all();
  return json({ ok: true, data: rows.results || [] });
}
__name(userAppUsersRoute, "userAppUsersRoute");
/* ===== 转换分组 / 批次（owner rule 2026-12-05） ===== */
function convGroupNameValid(name) {
  return /^[\u4e00-\u9fa5A-Za-z0-9 _-]{1,30}$/.test(name);
}
async function ensureDefaultConvGroup(db, adminId) {
  const existing = await db.prepare(
    "SELECT id FROM admin_node_groups WHERE admin_user_id = ? AND is_default = 1 LIMIT 1"
  ).bind(adminId).first();
  if (existing) return existing.id;
  const id = newId2().slice(0, 12);
  await db.prepare(
    "INSERT INTO admin_node_groups(id, admin_user_id, name, is_default, shareable) VALUES(?,?,?,1,0)"
  ).bind(id, adminId, "\u6211\u7684\u8282\u70B9\u4ED3\u5E93").run();
  return id;
}
async function warehouseNodeStats(db, adminId) {
  const row = await db.prepare(
    "SELECT COUNT(DISTINCT uri) AS n FROM (" +
    "SELECT n.uri AS uri FROM node_records n JOIN source_ownership so ON so.source_id = n.source_id AND so.user_id = ? WHERE n.uri <> '' " +
    "UNION SELECT i.uri AS uri FROM admin_node_group_items i JOIN admin_node_groups g ON g.id = i.group_id AND g.admin_user_id = ? WHERE i.uri <> ''" +
    ")"
  ).bind(adminId, adminId).first().catch(() => ({ n: 0 }));
  return Number(row?.n || 0);
}
async function ownedNodeRows(db, adminId, q, limit) {
  const like = q ? "%" + q + "%" : null;
  const rows = await db.prepare(
    "SELECT n.id, n.name, n.uri, n.protocol, n.server, n.port " +
    "FROM node_records n JOIN source_ownership so ON so.source_id = n.source_id AND so.user_id = ? " +
    "WHERE n.enabled = 1 AND (? IS NULL OR n.name LIKE ?) ORDER BY n.updated_at DESC LIMIT ?"
  ).bind(adminId, like, like, Math.min(Number(limit) || 500, 1000)).all().catch(() => ({ results: [] }));
  return rows.results || [];
}
async function convGroupOwned(db, adminId, groupId) {
  return db.prepare(
    "SELECT * FROM admin_node_groups WHERE id = ? AND admin_user_id = ?"
  ).bind(groupId, adminId).first();
}
async function convGroupShareNodes(db, groupId) {
  const rows = await db.prepare(
    "SELECT uri, name FROM admin_node_group_items WHERE group_id = ? ORDER BY added_at DESC LIMIT 1000"
  ).bind(groupId).all().catch(() => ({ results: [] }));
  const nodes = [];
  for (const row of rows.results || []) {
    if (!row.uri) continue;
    try {
      const n = parseNodeFull(row.uri);
      n.uri = row.uri;
      if (row.name) n.name = s(row.name, 120);
      nodes.push(n);
    } catch {
    }
  }
  return nodes;
}
async function convShareRoute(req, env, url) {
  const db = env.DB;
  const token = s(url.pathname.slice(3), 40);
  if (!/^[A-Za-z0-9]{6,40}$/.test(token))
    return fail2("\u5206\u4EAB\u94FE\u63A5\u65E0\u6548", 404);
  const share = await db.prepare(
    "SELECT * FROM conv_group_shares WHERE token = ? AND enabled = 1"
  ).bind(token).first();
  if (!share)
    return fail2("\u5206\u4EAB\u94FE\u63A5\u5DF2\u5931\u6548", 410);
  const maxHits = Number(share.max_hits || 0);
  if (maxHits > 0 && Number(share.hits || 0) >= maxHits)
    return fail2("\u8BE5\u5206\u4EAB\u94FE\u63A5\u8BBF\u95EE\u6B21\u6570\u5DF2\u7528\u5B8C", 429, { code: "SHARE_HITS_EXCEEDED" });
  const shareExpired = share.expires_at
    ? await db.prepare("SELECT 1 AS ok FROM conv_group_shares WHERE id = ? AND datetime(expires_at) <= datetime('now')").bind(share.id).first().catch(() => null)
    : null;
  if (shareExpired)
    return fail2("\u8BE5\u5206\u4EAB\u94FE\u63A5\u5DF2\u8FC7\u671F", 410, { code: "SHARE_EXPIRED" });
  const maxIps = Number(share.max_ips || 0);
  if (maxIps > 0) {
    const ipHash = await sha256Hex3(`${clientIp(req)}|${env.SESSION_PEPPER || ""}`);
    const known = await db.prepare(
      "SELECT 1 AS ok FROM conv_group_share_ips WHERE share_id = ? AND ip_hash = ?"
    ).bind(share.id, ipHash).first().catch(() => null);
    if (!known) {
      const count = await db.prepare(
        "SELECT COUNT(*) AS n FROM conv_group_share_ips WHERE share_id = ?"
      ).bind(share.id).first().catch(() => ({ n: 0 }));
      if (Number(count?.n || 0) >= maxIps)
        return fail2("\u8BE5\u5206\u4EAB\u94FE\u63A5\u53EF\u7528 IP \u5DF2\u8FBE\u4E0A\u9650", 429, { code: "SHARE_IP_LIMIT" });
      await db.prepare(
        "INSERT OR IGNORE INTO conv_group_share_ips(share_id, ip_hash) VALUES(?,?)"
      ).bind(share.id, ipHash).run().catch(() => {
      });
    }
  }
  const group = await db.prepare(
    "SELECT id, name, shareable FROM admin_node_groups WHERE id = ?"
  ).bind(share.group_id).first();
  if (!group)
    return fail2("\u5206\u7EC4\u4E0D\u5B58\u5728", 404);
  if (Number(group.shareable) !== 1)
    return fail2("\u8BE5\u5206\u7EC4\u5DF2\u7981\u6B62\u5206\u4EAB", 403);
  const nodes = await convGroupShareNodes(db, share.group_id);
  if (!nodes.length)
    return fail2("\u5206\u7EC4\u5185\u6CA1\u6709\u53EF\u7528\u8282\u70B9", 404);
  const t = detectConvertTarget(req.headers.get("user-agent"), ["clash", "v2ray", "singbox", "list"]);
  let text;
  if (t === "clash") text = buildClash(nodes);
  else if (t === "singbox") text = buildSingbox(nodes);
  else if (t === "list") text = buildNodeList(nodes);
  else text = buildV2rayBase64(nodes);
  await db.prepare(
    "UPDATE conv_group_shares SET hits = hits + 1, last_used_at = CURRENT_TIMESTAMP WHERE id = ?"
  ).bind(share.id).run().catch(() => {
  });
  const ext = t === "clash" ? ".yaml" : t === "singbox" ? ".json" : ".txt";
  return new Response(text, {
    status: 200,
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "content-disposition": `inline; filename="${s(group.name, 40) || "starjump"}-${t}${ext}"`,
      "cache-control": "no-store",
      "profile-update-interval": "24"
    }
  });
}

async function convGroupsRoute(req, env, url, ctx) {
  const db = env.DB;
  const adminId = ctx.effectiveId;
  const parts = url.pathname.split("/").filter(Boolean);
  const groupId = parts[3] || "";
  const tail = parts[4] || "";
  const nodeKey = parts[5] || "";
  if (url.pathname === "/api/user/conv-groups" && req.method === "GET") {
    const defId = await ensureDefaultConvGroup(db, adminId);
    const rows = await db.prepare(
      "SELECT g.*, (SELECT COUNT(*) FROM admin_node_group_items i WHERE i.group_id = g.id) AS node_count " +
      "FROM admin_node_groups g WHERE g.admin_user_id = ? ORDER BY g.is_default DESC, g.created_at ASC"
    ).bind(adminId).all().catch(() => ({ results: [] }));
    const owned = { n: await warehouseNodeStats(db, adminId) };
    const data = (rows.results || []).map((g) => ({
      ...g,
      node_count: Number(g.is_default) === 1 ? Number(owned?.n || 0) : Number(g.node_count || 0)
    }));
    if (!data.some((g) => g.id === defId)) data.unshift({ id: defId, name: "\u6211\u7684\u9ED8\u8BA4\u5206\u7EC4", is_default: 1, node_count: Number(owned?.n || 0) });
    return json({ ok: true, data });
  }
  if (url.pathname === "/api/user/conv-groups" && req.method === "POST") {
    const body = await readJson(req);
    const name = s(body.name, 30);
    if (!convGroupNameValid(name)) return fail2("\\u5206\\u7EC4\\u540D\\u53EA\\u80FD\\u662F 1-30 \\u4F4D\\u4E2D\\u82F1\\u6587/\\u6570\\u5B57/\\u7A7A\\u683C/\\u4E0B\\u5212\\u7EBF", 400);
    const count = await db.prepare("SELECT COUNT(*) AS n FROM admin_node_groups WHERE admin_user_id = ? AND is_default = 0").bind(adminId).first();
    if (Number(count?.n || 0) >= 30) return fail2("\\u5206\\u7EC4\\u6570\\u5DF2\\u8FBE\\u4E0A\\u9650\\uFF0830 \\u4E2A\\uFF09", 400, { code: "GROUP_LIMIT" });
    const dup = await db.prepare("SELECT id FROM admin_node_groups WHERE admin_user_id = ? AND name = ?").bind(adminId, name).first();
    if (dup) return fail2("\\u540C\\u540D\\u5206\\u7EC4\\u5DF2\\u5B58\\u5728", 409, { code: "GROUP_NAME_EXISTS" });
    const id = newId2().slice(0, 12);
    await db.prepare(
      "INSERT INTO admin_node_groups(id, admin_user_id, name, note, tags, is_default, shareable) VALUES(?,?,?,?,?,0,1)"
    ).bind(id, adminId, name, s(body.note, 120), s(body.tags, 120)).run();
    return json({ ok: true, data: { id, name } }, 201);
  }
  if (groupId && url.pathname === "/api/user/conv-groups/" + groupId && ["PUT", "DELETE"].includes(req.method)) {
    const group = await convGroupOwned(db, adminId, groupId);
    if (!group) return fail2("\\u5206\\u7EC4\\u4E0D\\u5B58\\u5728", 404);
    if (req.method === "DELETE") {
      if (Number(group.is_default) === 1) return fail2("\\u9ED8\\u8BA4\\u5206\\u7EC4\\u4E0D\\u80FD\\u5220\\u9664", 400);
      await db.prepare("DELETE FROM admin_node_group_items WHERE group_id = ?").bind(groupId).run().catch(() => {});
      await db.prepare("DELETE FROM admin_node_groups WHERE id = ?").bind(groupId).run();
      return json({ ok: true, data: { id: groupId, deleted: true } });
    }
    const body = await readJson(req);
    const name = body.name === void 0 ? group.name : s(body.name, 30);
    if (!convGroupNameValid(name)) return fail2("\\u5206\\u7EC4\\u540D\\u4E0D\\u5408\\u6CD5", 400);
    await db.prepare(
      "UPDATE admin_node_groups SET name = ?, note = ?, tags = ?, shareable = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?"
    ).bind(
      name,
      body.note === void 0 ? group.note : s(body.note, 120),
      body.tags === void 0 ? group.tags : s(body.tags, 120),
      body.shareable === void 0 ? Number(group.shareable) : (body.shareable ? 1 : 0),
      groupId
    ).run();
    return json({ ok: true, data: { id: groupId, name } });
  }
  if (tail === "shares") {
    const group = await convGroupOwned(db, adminId, groupId);
    if (!group) return fail2("\u5206\u7EC4\u4E0D\u5B58\u5728", 404);
    if (Number(group.is_default) === 1) return fail2("\u9ED8\u8BA4\u5206\u7EC4\u4E0D\u80FD\u5206\u4EAB", 400);
    if (req.method === "GET") {
      const rows = await db.prepare(
        "SELECT id, token, note, enabled, hits, max_hits, max_ips, expires_at, created_at, last_used_at, " +
        "(SELECT COUNT(*) FROM conv_group_share_ips i WHERE i.share_id = conv_group_shares.id) AS ip_count " +
        "FROM conv_group_shares WHERE group_id = ? ORDER BY created_at DESC"
      ).bind(groupId).all().catch(() => ({ results: [] }));
      const origin = new URL(req.url).origin;
      return json({ ok: true, data: (rows.results || []).map((r) => ({ ...r, url: `${origin}/s/${r.token}` })) });
    }
    if (req.method === "POST") {
      if (Number(group.shareable) !== 1) return fail2("\u8BE5\u5206\u7EC4\u4E0D\u5141\u8BB8\u5206\u4EAB", 403);
      const body = await readJson(req, { allowEmpty: true }).catch(() => ({}));
      const id = newId2().slice(0, 12);
      const maxHits = Math.max(0, Math.min(1000000, Number(body && body.max_hits) || 0));
      const maxIps = Math.max(0, Math.min(10000, Number(body && body.max_ips) || 0));
      const days = Math.max(0, Math.min(3650, Number(body && body.days) || 0));
      const expiresAt = days > 0 ? new Date(Date.now() + days * 864e5).toISOString() : null;
      await db.prepare(
        "INSERT INTO conv_group_shares(id, group_id, admin_user_id, token, note, max_hits, max_ips, expires_at) VALUES(?,?,?,?,?,?,?,?)"
      ).bind(id, groupId, adminId, id, s(body && body.note, 60), maxHits, maxIps, expiresAt).run();
      const origin = new URL(req.url).origin;
      return json({ ok: true, data: { id, token: id, url: `${origin}/s/${id}` } }, 201);
    }
  }
  if (tail === "nodes" && req.method === "GET") {
    const group = await convGroupOwned(db, adminId, groupId);
    if (!group) return fail2("\\u5206\\u7EC4\\u4E0D\\u5B58\\u5728", 404);
    const q = s(url.searchParams.get("q"), 60);
    if (Number(group.is_default) === 1) {
      const nodes = await ownedNodeRows(db, adminId, q, url.searchParams.get("limit"));
      const seen = new Set(nodes.map((n) => n.uri).filter(Boolean));
      const extra = await db.prepare(
        "SELECT i.uri, i.name, i.node_id FROM admin_node_group_items i " +
        "JOIN admin_node_groups g ON g.id = i.group_id AND g.admin_user_id = ? " +
        "WHERE i.uri <> '' AND (? IS NULL OR i.name LIKE ?) LIMIT 1000"
      ).bind(adminId, q ? "%" + q + "%" : null, q ? "%" + q + "%" : null).all().catch(() => ({ results: [] }));
      for (const it of extra.results || []) {
        if (!it.uri || seen.has(it.uri)) continue;
        nodes.push({ id: it.node_id, name: it.name || "", uri: it.uri, protocol: "", server: "", port: 0 });
        seen.add(it.uri);
      }
      return json({ ok: true, data: { group, nodes, virtual_default: true } });
    }
    const like = q ? "%" + q + "%" : null;
    const nodes = await db.prepare(
      "SELECT node_id AS id, COALESCE(name, '') AS name, COALESCE(uri, '') AS uri, batch_id " +
      "FROM admin_node_group_items WHERE group_id = ? AND (? IS NULL OR name LIKE ?) ORDER BY added_at DESC LIMIT ?"
    ).bind(groupId, like, like, Math.min(Number(url.searchParams.get("limit")) || 500, 1000)).all().catch(() => ({ results: [] }));
    return json({ ok: true, data: { group, nodes: nodes.results || [] } });
  }
  if (tail === "nodes" && req.method === "POST") {
    const group = await convGroupOwned(db, adminId, groupId);
    if (!group) return fail2("\\u5206\\u7EC4\\u4E0D\\u5B58\\u5728", 404);
    if (Number(group.is_default) === 1) return fail2("\\u9ED8\\u8BA4\\u5206\\u7EC4\\u662F\\u5168\\u91CF\\u89C6\\u56FE\\uFF0C\\u4E0D\\u9700\\u8981\\u6DFB\\u52A0\\u8282\\u70B9", 400);
    const body = await readJson(req);
    const ids = Array.isArray(body.node_ids) ? body.node_ids.filter((x) => typeof x === "string").slice(0, 500) : [];
    const manual = Array.isArray(body.nodes) ? body.nodes.slice(0, 500) : [];
    let added = 0;
    if (ids.length) {
      const owned = await ownedNodeRows(db, adminId, null, 1000);
      const map = new Map(owned.map((n) => [n.id, n]));
      for (const nid of ids) {
        const n = map.get(nid);
        if (!n) continue;
        await db.prepare(
          "INSERT OR IGNORE INTO admin_node_group_items(group_id, node_id, uri, name, batch_id) VALUES(?,?,?,?,?)"
        ).bind(groupId, nid, n.uri || "", s(n.name, 120), s(body.batch_id, 40) || null).run().catch(() => {});
        added++;
      }
    }
    for (const n of manual) {
      const uri = s(n && n.uri, 800);
      if (!uri) continue;
      const key = (await sha256Hex3(uri)).slice(0, 16);
      await db.prepare(
        "INSERT OR IGNORE INTO admin_node_group_items(group_id, node_id, uri, name, batch_id) VALUES(?,?,?,?,?)"
      ).bind(groupId, key, uri, s(n && n.name, 120), s(body.batch_id, 40) || null).run().catch(() => {});
      added++;
    }
    await bumpAppCatalogForAdmin(db, adminId, { card_groups_changed: true });
    return json({ ok: true, data: { id: groupId, added } });
  }
  if (tail === "shares" && parts[5] && req.method === "DELETE") {
    const group = await convGroupOwned(db, adminId, groupId);
    if (!group) return fail2("\u5206\u7EC4\u4E0D\u5B58\u5728", 404);
    await db.prepare(
      "UPDATE conv_group_shares SET enabled = 0 WHERE id = ? AND group_id = ? AND admin_user_id = ?"
    ).bind(s(parts[5], 40), groupId, adminId).run();
    return json({ ok: true, data: { revoked: true } });
  }
  if (tail === "nodes" && nodeKey && req.method === "DELETE") {
    const group = await convGroupOwned(db, adminId, groupId);
    if (!group) return fail2("\\u5206\\u7EC4\\u4E0D\\u5B58\\u5728", 404);
    if (Number(group.is_default) === 1) return fail2("\\u9ED8\\u8BA4\\u5206\\u7EC4\\u4E0D\\u53EF\\u4FEE\\u6539", 400);
    await db.prepare("DELETE FROM admin_node_group_items WHERE group_id = ? AND node_id = ?").bind(groupId, nodeKey).run();
    await bumpAppCatalogForAdmin(db, adminId, { card_groups_changed: true });
    return json({ ok: true, data: { removed: true } });
  }
  return fail2("\\u63A5\\u53E3\\u4E0D\\u5B58\\u5728", 404);
}
async function convSharesRoute(req, env, url, ctx) {
  const db = env.DB;
  const adminId = ctx.effectiveId;
  const parts = url.pathname.split("/").filter(Boolean);
  const id = parts[3] ? s(parts[3], 40) : "";
  const action = parts[4] ? s(parts[4], 20) : "";
  if (!id && req.method === "GET") {
    const rows = await db.prepare(
      "SELECT s.id, s.token, s.group_id, g.name AS group_name, s.enabled, s.hits, s.max_hits, s.max_ips, s.expires_at, s.created_at, s.last_used_at, " +
      "(SELECT COUNT(*) FROM conv_group_share_ips i WHERE i.share_id = s.id) AS ip_count " +
      "FROM conv_group_shares s LEFT JOIN admin_node_groups g ON g.id = s.group_id " +
      "WHERE s.admin_user_id = ? ORDER BY s.created_at DESC LIMIT 300"
    ).bind(adminId).all().catch(() => ({ results: [] }));
    const origin = new URL(req.url).origin;
    return json({ ok: true, data: (rows.results || []).map((r) => ({ ...r, url: `${origin}/s/${r.token}` })) });
  }
  if (id && (action === "enable" || action === "disable") && req.method === "POST") {
    const enabled = action === "enable" ? 1 : 0;
    await db.prepare(
      "UPDATE conv_group_shares SET enabled = ? WHERE id = ? AND admin_user_id = ?"
    ).bind(enabled, id, adminId).run();
    return json({ ok: true, data: { id, enabled: enabled === 1 } });
  }
  if (id && !action && req.method === "DELETE") {
    await db.prepare("DELETE FROM conv_group_shares WHERE id = ? AND admin_user_id = ?").bind(id, adminId).run();
    return json({ ok: true, data: { id, deleted: true } });
  }
  return fail2("\u63A5\u53E3\u4E0D\u5B58\u5728", 404);
}
async function freeGroupRoute(req, env, url, ctx) {
  const db = env.DB;
  const adminId = ctx.effectiveId;
  if (req.method === "GET") {
    const group = await db.prepare(
      "SELECT id, name, conv_group_id, enabled FROM app_groups WHERE admin_user_id = ? AND mode = 'free' ORDER BY created_at LIMIT 1"
    ).bind(adminId).first().catch(() => null);
    const perm = await db.prepare(
      "SELECT free_group_enabled FROM admin_app_perms WHERE admin_user_id = ?"
    ).bind(adminId).first().catch(() => null);
    return json({ ok: true, data: {
      admin_id: adminId,
      free_group_enabled: perm ? Number(perm.free_group_enabled) === 1 : false,
      group: group ? { id: group.id, name: group.name, conv_group_id: group.conv_group_id, enabled: Number(group.enabled) === 1 } : null
    } });
  }
  if (req.method === "POST") {
    const body = await readJson(req);
    const cg = await convGroupOwned(db, adminId, s(body.group_id, 40));
    if (!cg || Number(cg.is_default) === 1) return fail2("\u5206\u7EC4\u4E0D\u5B58\u5728", 404);
    let row = await db.prepare(
      "SELECT id FROM app_groups WHERE admin_user_id = ? AND mode = 'free' LIMIT 1"
    ).bind(adminId).first();
    if (row) {
      await db.prepare(
        "UPDATE app_groups SET name = ?, conv_group_id = ?, enabled = 1 WHERE id = ?"
      ).bind(s(cg.name, 40), cg.id, row.id).run();
    } else {
      const id = "ag-" + newId2().slice(0, 10);
      await db.prepare(
        "INSERT INTO app_groups(id, admin_user_id, name, mode, sort, enabled, conv_group_id) VALUES(?,?,?,?,50,1,?)"
      ).bind(id, adminId, s(cg.name, 40), "free", cg.id).run();
      row = { id };
    }
    await db.prepare(
      "INSERT INTO admin_app_perms(admin_user_id, free_group_enabled) VALUES(?,1) " +
      "ON CONFLICT(admin_user_id) DO UPDATE SET free_group_enabled = 1"
    ).bind(adminId).run().catch(() => {});
    return json({ ok: true, data: { id: row.id, group_id: cg.id, name: cg.name } });
  }
  if (req.method === "DELETE") {
    await db.prepare("UPDATE app_groups SET enabled = 0 WHERE admin_user_id = ? AND mode = 'free'").bind(adminId).run();
    await db.prepare(
      "INSERT INTO admin_app_perms(admin_user_id, free_group_enabled) VALUES(?,0) " +
      "ON CONFLICT(admin_user_id) DO UPDATE SET free_group_enabled = 0"
    ).bind(adminId).run().catch(() => {});
    return json({ ok: true, data: { disabled: true } });
  }
  return fail2("\u63A5\u53E3\u4E0D\u5B58\u5728", 404);
}
async function convBatchesRoute(req, env, url, ctx) {
  const db = env.DB;
  const adminId = ctx.effectiveId;
  const parts = url.pathname.split("/").filter(Boolean);
  if (parts[3] && parts[4] === "nodes" && req.method === "GET") {
    const batchId = s(parts[3], 40);
    const owner = await db.prepare(
      "SELECT id FROM conversion_batches WHERE id = ? AND admin_user_id = ?"
    ).bind(batchId, adminId).first();
    if (!owner) return fail2("\u6279\u6B21\u4E0D\u5B58\u5728", 404);
    const rows = await db.prepare(
      "SELECT n.id, n.name, n.protocol, n.server, n.port, n.uri FROM conversion_batch_nodes b " +
      "JOIN node_records n ON n.id = b.node_id WHERE b.batch_id = ? LIMIT 1000"
    ).bind(batchId).all().catch(() => ({ results: [] }));
    return json({ ok: true, data: rows.results || [] });
  }
  if (url.pathname === "/api/user/conv-batches" && req.method === "GET") {
    const rows = await db.prepare(
      "SELECT b.*, l.targets, l.hits, l.expires_at, l.deleted_at FROM conversion_batches b " +
      "LEFT JOIN convert_links l ON l.id = b.link_id WHERE b.admin_user_id = ? ORDER BY b.created_at DESC LIMIT 200"
    ).bind(adminId).all().catch(() => ({ results: [] }));
    return json({ ok: true, data: rows.results || [] });
  }
  if (parts[3] && req.method === "PUT" && !parts[4]) {
    const id = s(parts[3], 40);
    const body = await readJson(req);
    const row = await db.prepare(
      "SELECT id FROM conversion_batches WHERE id = ? AND admin_user_id = ?"
    ).bind(id, adminId).first();
    if (!row) return fail2("\u6279\u6B21\u4E0D\u5B58\u5728", 404);
    const name = body.name === void 0 ? null : s(body.name, 60);
    const note = body.note === void 0 ? null : s(body.note, 120);
    if (name !== null && !name) return fail2("\u6279\u6B21\u540D\u4E0D\u80FD\u4E3A\u7A7A", 400);
    await db.prepare(
      "UPDATE conversion_batches SET name = COALESCE(?, name), note = COALESCE(?, note) WHERE id = ?"
    ).bind(name, note, id).run();
    return json({ ok: true, data: { id, name, note } });
  }
  if (parts[3] && req.method === "DELETE") {
    const id = s(parts[3], 40);
    await db.prepare("DELETE FROM conversion_batches WHERE id = ? AND admin_user_id = ?").bind(id, adminId).run();
    return json({ ok: true, data: { id, deleted: true } });
  }
  return fail2("\\u63A5\\u53E3\\u4E0D\\u5B58\\u5728", 404);
}

async function statsRoute(req, env, url, ctx) {
  const db = env.DB;
  if (url.pathname === "/api/user/stats" && req.method === "GET") {
    return json({ ok: true, data: await userStats(db, ctx.effectiveId) });
  }
  if (url.pathname === "/api/user/stats/series" && req.method === "GET") {
    return json({ ok: true, data: await userStatsSeries(db, ctx.effectiveId, url) });
  }
  if (url.pathname.startsWith("/api/convert/links/") && url.pathname.endsWith("/purge") && req.method === "DELETE") {
    let ownerId = null;
    try {
      const m = await resolveSession(req, env);
      if (m && !m.legacy) ownerId = m.effectiveId;
    } catch {
    }
    if (!ownerId) return fail2("\u9700\u8981\u767B\u5F55", 401);
    const id = s(url.pathname.split("/")[4], 40);
    const row = await db.prepare("SELECT id, owner_key, deleted_at FROM convert_links WHERE id = ?").bind(id).first();
    if (!row) return fail2("\u94FE\u63A5\u4E0D\u5B58\u5728", 404);
    const ownerKey = await resolveOwnerKey(env, ownerId, "");
    if (row.owner_key !== ownerKey) return fail2("\u94FE\u63A5\u4E0D\u5B58\u5728", 404);
    if (!row.deleted_at) return fail2("\u8BF7\u5148\u5220\u9664\u5230\u56DE\u6536\u7AD9\u518D\u5F7B\u5E95\u5220\u9664", 409);
    await db.prepare("DELETE FROM convert_links WHERE id = ?").bind(id).run();
    await db.prepare("DELETE FROM convert_payloads WHERE hash NOT IN (SELECT payload_hash FROM convert_links WHERE payload_hash IS NOT NULL)").run().catch(() => {});
    return json({ ok: true, data: { id, purged: true } });
  }
  if (url.pathname === "/api/user/storage" && req.method === "GET") {
    const used = await refreshAdminStorage(db, ctx.effectiveId);
    const tier = await adminQuotaTier(db, ctx.effectiveId);
    const nodeCount = await db.prepare(
      "SELECT COUNT(*) AS n FROM node_records n JOIN source_ownership so ON so.source_id = n.source_id AND so.user_id = ?"
    ).bind(ctx.effectiveId).first().catch(() => ({ n: 0 }));
    const row = await db.prepare("SELECT warned_at, cleaned_at FROM admin_storage_usage WHERE admin_id = ?").bind(ctx.effectiveId).first();
    return json({
      ok: true,
      data: {
        used_bytes: used,
        warn: used >= tier.warn,
        warn_bytes: tier.warn,
        limit_bytes: tier.clean,
        tier: tier.tier,
        max_nodes: tier.maxNodes,
        node_count: Number(nodeCount?.n || 0),
        warned_at: row?.warned_at || null,
        cleaned_at: row?.cleaned_at || null
      }
    });
  }
  if (url.pathname === "/api/super/private-permission") {
    if (!ctx.isSuper) return fail2("\u9700\u8981\u8D85\u7EA7\u7BA1\u7406\u5458\u4F1A\u8BDD", 403);
    const adminId = s(url.searchParams.get("admin_id"), 80);
    if (!adminId) return fail2("\u7F3A\u5C11 admin_id", 400);
    const key = "private_enabled:" + adminId;
    if (req.method === "GET") {
      const row = await db.prepare("SELECT value FROM app_settings WHERE key = ?").bind(key).first().catch(() => null);
      return json({ ok: true, data: { enabled: row ? String(row.value) === "1" : false } });
    }
    if (req.method === "POST") {
      const body = await readJson(req);
      const enabled = body.enabled === true;
      await db.prepare(
        "INSERT INTO app_settings(key,value,updated_at) VALUES(?,?,CURRENT_TIMESTAMP) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=CURRENT_TIMESTAMP"
      ).bind(key, enabled ? "1" : "0").run();
      return json({ ok: true, data: { enabled } });
    }
    return fail2("\u4E0D\u652F\u6301\u7684\u8BF7\u6C42", 405);
  }
  if (url.pathname === "/api/super/private-build") {
    if (!ctx.isSuper) return fail2("\u9700\u8981\u8D85\u7EA7\u7BA1\u7406\u5458\u4F1A\u8BDD", 403);
    const token = String(env.GH_BUILD_TOKEN || "");
    if (req.method === "GET") {
      const adminId = s(url.searchParams.get("admin_id"), 80);
      if (!adminId) return fail2("\u7F3A\u5C11 admin_id", 400);
      const row = await db.prepare("SELECT value FROM app_settings WHERE key = ?").bind("private_build:" + adminId).first().catch(() => null);
      let st = null;
      try { st = row ? JSON.parse(row.value) : null; } catch { st = null; }
      const codeRow = await db.prepare("SELECT code FROM admin_share_codes WHERE admin_user_id = ?").bind(adminId).first().catch(() => null);
      return json({ ok: true, data: { status: st, admin_code: codeRow ? codeRow.code : "" } });
    }
    if (req.method === "POST") {
      if (!token) return fail2("\u672A\u914D\u7F6E GitHub Token", 503);
      const body = await readJson(req);
      const adminId = s(body.admin_id, 80);
      if (!adminId) return fail2("\u7F3A\u5C11 admin_id", 400);
      const permRow = await db.prepare("SELECT value FROM app_settings WHERE key = ?").bind("private_enabled:" + adminId).first().catch(() => null);
      if (!permRow || String(permRow.value) !== "1")
        return fail2("\u8BE5\u7BA1\u7406\u5458\u672A\u5F00\u542F\u79C1\u7248\u6743\u9650", 403, { code: "PRIVATE_DISABLED" });
      const purchase = await db.prepare("SELECT url, enabled FROM app_purchase_entries WHERE admin_user_id = ?").bind(adminId).first().catch(() => null);
      const purchaseUrl = purchase && Number(purchase.enabled) === 1 ? String(purchase.url || "") : "";
      if (!purchaseUrl.startsWith("http"))
        return fail2("\u8BF7\u5148\u5728\u8D2D\u4E70\u5165\u53E3\u8BBE\u7F6E\u91CC\u586B\u5199\u8BE5\u7BA1\u7406\u5458\u7684\u94FE\u63A5", 400, { code: "NO_PURCHASE_URL" });
      let codeRow = await db.prepare("SELECT code FROM admin_share_codes WHERE admin_user_id = ?").bind(adminId).first().catch(() => null);
      if (!codeRow) {
        const gen = "SJ" + Math.random().toString(36).slice(2, 8).toUpperCase();
        await db.prepare("INSERT INTO admin_share_codes(admin_user_id, code) VALUES(?,?)").bind(adminId, gen).run().catch(() => {});
        codeRow = { code: gen };
      }
      const rel = await db.prepare("SELECT version_code, version_name FROM releases WHERE active = 1 ORDER BY version_code DESC LIMIT 1").first().catch(() => null);
      const pcode = Number(rel?.version_code || 0) + 1000;
      const pname = String(rel?.version_name || "1.0.0") + ".01";
      const dispatchUrl = "https://api.github.com/repos/sxna-web/xingyue/actions/workflows/private-on-demand.yml/dispatches";
      const res = await fetch(dispatchUrl, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "User-Agent": "starjump-worker", "Content-Type": "application/json" },
        body: JSON.stringify({ ref: "main", inputs: {
          admin_id: adminId,
          admin_code: codeRow.code,
          purchase_url: purchaseUrl,
          version_name: pname,
          version_code: String(pcode)
        } })
      });
      if (!res.ok) return fail2("\u89E6\u53D1\u6784\u5EFA\u5931\u8D25\uFF08" + res.status + "\uFF09", 502);
      const value = JSON.stringify({ status: "running", at: new Date().toISOString(), version_name: pname, version_code: pcode, admin_code: codeRow.code });
      await db.prepare(
        "INSERT INTO app_settings(key,value,updated_at) VALUES(?,?,CURRENT_TIMESTAMP) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=CURRENT_TIMESTAMP"
      ).bind("private_build:" + adminId, value).run();
      return json({ ok: true, data: JSON.parse(value) });
    }
    return fail2("\u4E0D\u652F\u6301\u7684\u8BF7\u6C42", 405);
  }
  if (url.pathname === "/api/super/storage" && req.method === "GET") {
    if (!ctx.isSuper) return fail2("\u9700\u8981\u8D85\u7EA7\u7BA1\u7406\u5458\u4F1A\u8BDD", 403);
    const users = await db.prepare("SELECT id, username, role FROM app_users ORDER BY created_at").all();
    const out = [];
    for (const u of users.results || []) {
      const nodes = await db.prepare(
        "SELECT COUNT(*) AS n FROM node_records n JOIN source_ownership so ON so.source_id = n.source_id AND so.user_id = ?"
      ).bind(u.id).first().catch(() => ({ n: 0 }));
      const bytes = await refreshAdminStorage(db, u.id).catch(() => 0);
      const links = await db.prepare(
        "SELECT COUNT(*) AS n FROM convert_links WHERE owner_user_id = ? AND deleted_at IS NULL"
      ).bind(u.id).first().catch(() => ({ n: 0 }));
      out.push({ id: u.id, username: u.username, role: u.role, nodes: Number(nodes?.n || 0), links: Number(links?.n || 0), bytes });
    }
    out.sort((a, b) => b.bytes - a.bytes);
    const purgeRow = await db.prepare("SELECT value FROM app_settings WHERE key = 'last_purge_result'").first().catch(() => null);
    let purge = null;
    try { purge = purgeRow ? JSON.parse(purgeRow.value) : null; } catch { purge = null; }
    return json({ ok: true, data: out, purge });
  }
  if (url.pathname === "/api/super/cleanup" && req.method === "POST") {
    if (!ctx.isSuper) return fail2("\u9700\u8981\u8D85\u7EA7\u7BA1\u7406\u5458\u4F1A\u8BDD", 403);
    const body = await readJson(req);
    const adminId = s(body.admin_id, 80);
    const scope = s(body.scope, 20) || "nodes";
    const target = await db.prepare("SELECT id, username FROM app_users WHERE id = ?").bind(adminId).first();
    if (!target) return fail2("\u7BA1\u7406\u5458\u4E0D\u5B58\u5728", 404);
    if (scope === "nodes" || scope === "all") {
      await db.prepare(
        "DELETE FROM node_records WHERE source_id IN (SELECT source_id FROM source_ownership WHERE user_id = ?)"
      ).bind(adminId).run().catch(() => {});
      await db.prepare(
        "DELETE FROM admin_node_group_items WHERE group_id IN (SELECT id FROM admin_node_groups WHERE admin_user_id = ?)"
      ).bind(adminId).run().catch(() => {});
      await db.prepare(
        "DELETE FROM app_group_node_items WHERE group_id IN (SELECT id FROM app_groups WHERE admin_user_id = ?)"
      ).bind(adminId).run().catch(() => {});
    }
    if (scope === "converts" || scope === "all") {
      await db.prepare("DELETE FROM conversion_batch_nodes WHERE batch_id IN (SELECT id FROM conversion_batches WHERE admin_user_id = ?)").bind(adminId).run().catch(() => {});
      await db.prepare("DELETE FROM conversion_batches WHERE admin_user_id = ?").bind(adminId).run().catch(() => {});
      await db.prepare("DELETE FROM convert_links WHERE owner_user_id = ?").bind(adminId).run().catch(() => {});
      await db.prepare("DELETE FROM convert_payloads WHERE hash NOT IN (SELECT payload_hash FROM convert_links WHERE payload_hash IS NOT NULL)").run().catch(() => {});
    }
    await db.prepare("INSERT INTO admin_audit(action, detail) VALUES('super.cleanup', ?)")
      .bind(JSON.stringify({ admin_id: adminId, username: target.username, scope })).run().catch(() => {});
    return json({ ok: true, data: { admin_id: adminId, scope, cleaned: true } });
  }
  if (url.pathname === "/api/super/stats" && req.method === "GET") {
    return json({ ok: true, data: await superStats(db) });
  }
  return fail2("\u63A5\u53E3\u4E0D\u5B58\u5728", 404);
}
__name(statsRoute, "statsRoute");
/**
 * Daily series for the dashboard charts (owner request 2026-12-05): the page used to draw local
 * demo numbers. Only this administrator's own conversion links are counted.
 */
async function userStatsSeries(db, userId, url) {
  const days = Math.max(7, Math.min(30, Number(url.searchParams.get("days")) || 14));
  const rows = await db.prepare(
    `SELECT date(created_at) AS d, COUNT(*) AS n
       FROM convert_links
      WHERE owner_user_id = ? AND created_at >= datetime('now', ?)
      GROUP BY d`
  ).bind(userId, `-${days} days`).all().catch(() => ({ results: [] }));
  const nodeRows = await db.prepare(
    "SELECT date(n.created_at) AS d, COUNT(*) AS n FROM node_records n " +
    "JOIN source_ownership so ON so.source_id = n.source_id AND so.user_id = ? " +
    "WHERE n.created_at >= datetime('now', ?) GROUP BY d"
  ).bind(userId, `-${days} days`).all().catch(() => ({ results: [] }));
  const cardRows = await db.prepare(
    "SELECT date(created_at) AS d, COUNT(*) AS n FROM app_cards " +
    "WHERE admin_user_id = ? AND created_at >= datetime('now', ?) GROUP BY d"
  ).bind(userId, `-${days} days`).all().catch(() => ({ results: [] }));
  const actRows = await db.prepare(
    "SELECT date(created_at) AS d, COUNT(*) AS n FROM app_entitlements " +
    "WHERE admin_user_id = ? AND created_at >= datetime('now', ?) GROUP BY d"
  ).bind(userId, `-${days} days`).all().catch(() => ({ results: [] }));
  const mapOf = (r) => {
    const m = new Map();
    for (const row of r.results || []) m.set(String(row.d), Number(row.n || 0));
    return m;
  };
  const byDay = mapOf(rows), byNode = mapOf(nodeRows), byCard = mapOf(cardRows), byAct = mapOf(actRows);
  const labels = [];
  const conversions = [], nodes = [], cards = [], activations = [];
  const now2 = /* @__PURE__ */ new Date();
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(now2.getTime() - i * 864e5);
    const key = d.toISOString().slice(0, 10);
    labels.push(key.slice(5));
    conversions.push(byDay.get(key) || 0);
    nodes.push(byNode.get(key) || 0);
    cards.push(byCard.get(key) || 0);
    activations.push(byAct.get(key) || 0);
  }
  return {
    days, labels, conversions, nodes, cards, activations,
    total: conversions.reduce((a, b) => a + b, 0),
    node_total: nodes.reduce((a, b) => a + b, 0),
    card_total: cards.reduce((a, b) => a + b, 0),
    activation_total: activations.reduce((a, b) => a + b, 0)
  };
}
__name(userStatsSeries, "userStatsSeries");
async function exportRoute(req, env, url, ctx) {
  const db = env.DB;
  if (url.pathname === "/api/user/app-cards/export" && req.method === "GET") {
    const status = s(url.searchParams.get("status"), 20);
    const csv = await exportCardsCsv(db, ctx.effectiveId, status || null);
    return new Response(csv, {
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": 'attachment; filename="app-cards.csv"'
      }
    });
  }
  return fail2("\u63A5\u53E3\u4E0D\u5B58\u5728", 404);
}
__name(exportRoute, "exportRoute");
async function legacyAdminRoute(req, env, url, ctx) {
  const db = env.DB;
  const method = req.method;
  const path = url.pathname;
  if (path === "/api/admin/sources") {
    if (method === "GET") {
      const rows3 = await db.prepare(
        `SELECT s.*, so.user_id AS owner_user_id FROM subscription_sources s
           LEFT JOIN source_ownership so ON so.source_id = s.id
          ORDER BY s.priority ASC, s.created_at ASC`
      ).all();
      return json({
        ok: true,
        data: (rows3.results || []).map((r) => ({ ...r, url: maskSubscriptionUrl(r.url) }))
      });
    }
    if (method === "POST") {
      const body = await readJson(req);
      const name = s(body.name, 120);
      const rawUrl = s(body.url, 2048);
      const tier = s(body.tier, 30) || "free";
      const priority = num(body.priority, 100);
      if (!name)
        return fail2("\u6765\u6E90\u540D\u79F0\u4E0D\u80FD\u4E3A\u7A7A", 400);
      if (!/^[A-Za-z0-9_-]{1,30}$/.test(tier))
        return fail2("tier \u683C\u5F0F\u4E0D\u6B63\u786E", 400);
      if (!Number.isInteger(priority) || priority < 0 || priority > 1e5)
        return fail2("priority \u5FC5\u987B\u4E3A 0-100000 \u7684\u6574\u6570", 400);
      try {
        validateSubscriptionUrl(rawUrl);
      } catch (e) {
        return fail2(e.message, 400);
      }
      const id = newId2();
      await db.batch([
        db.prepare("INSERT INTO subscription_sources(id, name, url, tier, enabled, priority, remark) VALUES(?,?,?,?,0,?,?)").bind(id, name, rawUrl, tier, priority, s(body.remark, 500)),
        db.prepare("INSERT INTO admin_audit(action, detail) VALUES('source.create', ?)").bind(JSON.stringify({ id, name, assigned: false, enabled: 0 })),
        auditStmt(db, ctx, {
          action: "source.create",
          targetType: "source",
          targetId: id,
          after: { name, tier, priority, assigned: false, enabled: 0 },
          detail: "\u65E7\u540E\u53F0\u521B\u5EFA\uFF1A\u672A\u5206\u914D\u5F52\u5C5E\u4E14\u4FDD\u6301\u505C\u7528"
        })
      ]);
      return json({ ok: true, data: { id } }, 201);
    }
  }
  const m = path.match(/^\/api\/admin\/sources\/([A-Za-z0-9_-]{1,80})(\/enabled)?$/);
  if (m) {
    const id = m[1];
    const source = await db.prepare("SELECT * FROM subscription_sources WHERE id = ?").bind(id).first();
    if (!source)
      return fail2("\u8BA2\u9605\u6E90\u4E0D\u5B58\u5728", 404);
    if (m[2] === "/enabled" && method === "PATCH") {
      const body = await readJson(req);
      const enabled = parseBool01(body.enabled);
      if (enabled === null)
        return fail2("enabled \u53EA\u80FD\u662F true/false/1/0", 400);
      if (enabled === 1) {
        const own = await db.prepare("SELECT user_id FROM source_ownership WHERE source_id = ?").bind(id).first();
        if (!own) {
          await auditDenied(db, ctx, "source.enabled", "\u672A\u5206\u914D\u6765\u6E90\u4E0D\u53EF\u542F\u7528", "source", id);
          return fail2("\u8BE5\u6765\u6E90\u5C1A\u672A\u5206\u914D\u5F52\u5C5E\uFF0C\u4E0D\u80FD\u542F\u7528\uFF1B\u8BF7\u5148\u5728\u8D85\u7BA1\u63A7\u5236\u53F0\u5206\u914D", 409, { code: "SOURCE_UNASSIGNED" });
        }
        const ap = await db.prepare("SELECT status FROM source_approvals WHERE source_id = ?").bind(id).first();
        if (ap && ap.status !== "approved") {
          await auditDenied(db, ctx, "source.enabled", "\u672A\u901A\u8FC7\u5BA1\u6838\u4E0D\u53EF\u542F\u7528", "source", id);
          return fail2("\u8BE5\u6765\u6E90\u5C1A\u672A\u901A\u8FC7\u5BA1\u6838\uFF0C\u4E0D\u80FD\u542F\u7528", 409, { code: "SOURCE_NOT_APPROVED", approval_status: ap.status });
        }
      }
      const catalogPlan = Number(source.enabled) !== enabled ? await appCatalogSourceEventPlan(db, id, { source_enabled: enabled }) : null;
      const stmts = [
        ...catalogPlan ? [catalogPlan.guard] : [],
        db.prepare("UPDATE subscription_sources SET enabled=?, updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(enabled, id),
        ...catalogPlan?.statements || [],
        db.prepare("INSERT INTO admin_audit(action, detail) VALUES('source.enabled', ?)").bind(JSON.stringify({ id, enabled })),
        auditStmt(db, ctx, { action: "source.enabled", targetType: "source", targetId: id, after: { enabled } })
      ];
      if (enabled === 1) {
        stmts.unshift(assertStmt(
          db,
          `EXISTS (SELECT 1 FROM source_ownership WHERE source_id = ?)
           AND NOT EXISTS (SELECT 1 FROM source_approvals WHERE source_id = ? AND status <> 'approved')`,
          [id, id]
        ));
      }
      try {
        await db.batch(stmts);
      } catch (e) {
        if (/malformed JSON|assert-failed/i.test(String(e?.message || ""))) {
          await auditDenied(db, ctx, "source.enabled", "\u5F52\u5C5E\u6216\u5BA1\u6279\u72B6\u6001\u5728\u64CD\u4F5C\u671F\u95F4\u53D8\u5316", "source", id);
          return fail2("\u6765\u6E90\u5F52\u5C5E\u6216\u5BA1\u6279\u72B6\u6001\u5DF2\u53D8\u5316\uFF0C\u8BF7\u5237\u65B0\u540E\u91CD\u8BD5", 409, { code: "SOURCE_STATE_CHANGED" });
        }
        throw e;
      }
      return json({ ok: true, data: { id, enabled } });
    }
    if (!m[2] && method === "PUT") {
      const body = await readJson(req);
      let rawUrl = s(body.url, 2048);
      if (isMaskedUrl(rawUrl))
        rawUrl = source.url;
      const urlChanged = rawUrl !== source.url;
      const name = s(body.name, 120);
      const tier = s(body.tier, 30) || "free";
      const priority = num(body.priority, 100);
      if (!name)
        return fail2("\u6765\u6E90\u540D\u79F0\u4E0D\u80FD\u4E3A\u7A7A", 400);
      if (!/^[A-Za-z0-9_-]{1,30}$/.test(tier))
        return fail2("tier \u683C\u5F0F\u4E0D\u6B63\u786E", 400);
      if (!Number.isInteger(priority) || priority < 0 || priority > 1e5)
        return fail2("priority \u5FC5\u987B\u4E3A 0-100000 \u7684\u6574\u6570", 400);
      try {
        validateSubscriptionUrl(rawUrl);
      } catch (e) {
        return fail2(e.message, 400);
      }
      const catalogPlan = source.name !== name || source.tier !== tier || Number(source.priority) !== priority || urlChanged || String(source.remark || "") !== s(body.remark, 500) ? await appCatalogSourceEventPlan(db, id, {
        source_updated: true,
        source_name: name,
        tier,
        enabled: urlChanged ? 0 : Number(source.enabled),
        approval_status: urlChanged ? "pending" : void 0
      }) : null;
      const stmts = [
        ...catalogPlan ? [catalogPlan.guard] : [],
        db.prepare(
          urlChanged ? "UPDATE subscription_sources SET name=?, url=?, tier=?, priority=?, remark=?, enabled=0, updated_at=CURRENT_TIMESTAMP WHERE id=?" : "UPDATE subscription_sources SET name=?, url=?, tier=?, priority=?, remark=?, updated_at=CURRENT_TIMESTAMP WHERE id=?"
        ).bind(name, rawUrl, tier, priority, s(body.remark, 500), id)
      ];
      if (urlChanged) {
        stmts.push(
          db.prepare(
            `INSERT INTO source_approvals(source_id, status, requested_by, reviewed_by, reviewed_at, reason)
             VALUES(?, 'pending', ?, NULL, NULL, '\u7BA1\u7406\u5458\u4FEE\u6539\u8BA2\u9605\u5730\u5740\uFF0C\u9700\u91CD\u65B0\u5BA1\u6838')
             ON CONFLICT(source_id) DO UPDATE SET
               status='pending', requested_by=excluded.requested_by, reviewed_by=NULL,
               reviewed_at=NULL, reason=excluded.reason, created_at=CURRENT_TIMESTAMP`
          ).bind(id, ctx.actorId)
        );
      }
      if (catalogPlan)
        stmts.push(...catalogPlan.statements);
      stmts.push(db.prepare("INSERT INTO admin_audit(action, detail) VALUES('source.update', ?)").bind(JSON.stringify({ id, name, url_changed: urlChanged })));
      stmts.push(auditStmt(db, ctx, {
        action: urlChanged ? "source.update.re_review" : "source.update",
        targetType: "source",
        targetId: id,
        before: { url: maskSubscriptionUrl(source.url), enabled: source.enabled },
        after: { name, tier, priority, url: maskSubscriptionUrl(rawUrl), enabled: urlChanged ? 0 : source.enabled },
        detail: urlChanged ? "\u65E7\u540E\u53F0\u4FEE\u6539\u5730\u5740\uFF1A\u5DF2\u505C\u7528\u5E76\u91CD\u65B0\u8FDB\u5165\u5F85\u5BA1\u6838" : "\u672A\u6539\u5730\u5740\uFF0C\u5BA1\u6279\u72B6\u6001\u4E0D\u53D8"
      }));
      await db.batch(stmts);
      return json({ ok: true, data: { id, url_changed: urlChanged, approval_status: urlChanged ? "pending" : void 0, enabled: urlChanged ? 0 : source.enabled } });
    }
    if (!m[2] && method === "DELETE") {
      const nodes = await db.prepare("SELECT COUNT(*) AS n FROM node_records WHERE source_id = ?").bind(id).first();
      const catalogPlan = await appCatalogSourceEventPlan(db, id, { source_archived: true, source_enabled: 0 });
      await db.batch([
        catalogPlan.guard,
        db.prepare("UPDATE subscription_sources SET enabled = 0, updated_at = CURRENT_TIMESTAMP WHERE id = ?").bind(id),
        ...catalogPlan.statements,
        db.prepare("INSERT INTO admin_audit(action, detail) VALUES('source.archive', ?)").bind(JSON.stringify({ id, reason: "history_preserved", nodes: Number(nodes?.n || 0) })),
        auditStmt(db, ctx, {
          action: "source.archive",
          targetType: "source",
          targetId: id,
          reason: "\u5386\u53F2\u4FDD\u7559\u7B56\u7565\uFF1A\u4EC5\u505C\u7528\u5F52\u6863\uFF0C\u6C38\u4E0D\u7269\u7406\u5220\u9664",
          detail: `history_nodes=${Number(nodes?.n || 0)}`
        })
      ]);
      return json({
        ok: true,
        data: { id, archived: true, node_count: Number(nodes?.n || 0) },
        message: "\u5DF2\u505C\u7528\u5F52\u6863\uFF08\u5386\u53F2\u8BB0\u5F55\u4E0E\u8282\u70B9\u4FDD\u7559\uFF09"
      });
    }
  }
  if (path === "/api/admin/settings" && method === "GET") {
    const rows3 = await db.prepare("SELECT key, value, updated_at FROM app_settings ORDER BY key").all();
    return json({ ok: true, data: rows3.results || [] });
  }
  if (path === "/api/admin/settings" && method === "PUT") {
    const body = await readJson(req);
    const entries = Object.entries(body).slice(0, 50);
    if (!entries.length)
      return fail2("\u8BBE\u7F6E\u5185\u5BB9\u65E0\u6548", 400);
    const stmts = entries.map(([k, v]) => db.prepare("INSERT INTO app_settings(key,value,updated_at) VALUES(?,?,CURRENT_TIMESTAMP) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=CURRENT_TIMESTAMP").bind(s(k, 100), typeof v === "string" ? v : JSON.stringify(v)));
    stmts.push(
      db.prepare("INSERT INTO admin_audit(action, detail) VALUES('settings.batch', ?)").bind(JSON.stringify({ keys: entries.map(([k]) => s(k, 100)).slice(0, 50) }))
    );
    stmts.push(auditStmt(db, ctx, {
      action: "settings.batch",
      targetType: "settings",
      targetId: "app_settings",
      after: { keys: entries.map(([k]) => s(k, 100)).slice(0, 50), count: entries.length },
      detail: `\u6279\u91CF\u4FEE\u6539 ${entries.length} \u9879\u8BBE\u7F6E`
    }));
    await db.batch(stmts);
    return json({ ok: true, data: { updated: entries.length } });
  }
  const settingMatch = path.match(/^\/api\/admin\/settings\/([A-Za-z0-9_.-]{1,100})$/);
  if (settingMatch && method === "PUT") {
    const body = await readJson(req);
    const value = typeof body.value === "string" ? body.value : JSON.stringify(body.value ?? "");
    await db.batch([
      db.prepare("INSERT INTO app_settings(key,value,updated_at) VALUES(?,?,CURRENT_TIMESTAMP) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=CURRENT_TIMESTAMP").bind(settingMatch[1], value),
      db.prepare("INSERT INTO admin_audit(action, detail) VALUES('setting.update', ?)").bind(JSON.stringify({ key: settingMatch[1] })),
      auditStmt(db, ctx, { action: "settings.update", targetType: "settings", targetId: settingMatch[1], detail: "\u5355\u952E\u8BBE\u7F6E\u4FEE\u6539" })
    ]);
    return json({ ok: true, data: { key: settingMatch[1] } });
  }
  if (path === "/api/admin/audit" && method === "GET") {
    const limitR = intParam(url.searchParams.get("limit"), { min: 1, max: 200, def: 50, name: "limit" });
    if (limitR.error)
      return fail2(limitR.error, 400);
    const limit = limitR.value;
    const rows3 = await db.prepare("SELECT id, action, detail, created_at FROM admin_audit ORDER BY id DESC LIMIT ?").bind(limit).all();
    return json({ ok: true, data: rows3.results || [] });
  }
  if (path === "/api/admin/nodes" && method === "GET") {
    const p = url.searchParams;
    const limitR = intParam(p.get("limit"), { min: 1, max: 500, def: 100, name: "limit" });
    if (limitR.error)
      return fail2(limitR.error, 400);
    const offsetR = intParam(p.get("offset"), { min: 0, max: 1e6, def: 0, name: "offset" });
    if (offsetR.error)
      return fail2(offsetR.error, 400);
    const limit = limitR.value, offset = offsetR.value;
    const where = [], binds = [];
    for (const key of ["source_id", "protocol", "tier"]) {
      const v = s(p.get(key), 100);
      if (v) {
        where.push(`${key} = ?`);
        binds.push(v);
      }
    }
    if (p.has("enabled")) {
      where.push("enabled = ?");
      binds.push(p.get("enabled") === "0" ? 0 : 1);
    }
    const q = s(p.get("q"), 100);
    if (q) {
      where.push("(name LIKE ? OR server LIKE ? OR source_name LIKE ?)");
      binds.push(`%${q}%`, `%${q}%`, `%${q}%`);
    }
    const whereSql = where.length ? " WHERE " + where.join(" AND ") : "";
    const total = await db.prepare("SELECT COUNT(*) AS total FROM node_records" + whereSql).bind(...binds).first();
    const rows3 = await db.prepare(
      `SELECT id, source_id, source_name, name, protocol, server, port, tier, enabled, last_seen, created_at, updated_at
         FROM node_records${whereSql} ORDER BY updated_at DESC LIMIT ? OFFSET ?`
    ).bind(...binds, limit, offset).all();
    return json({ ok: true, data: rows3.results || [], total: Number(total?.total || 0), limit, offset });
  }
  if (path === "/api/admin/sync-logs" && method === "GET") {
    const limitR = intParam(url.searchParams.get("limit"), { min: 1, max: 200, def: 50, name: "limit" });
    if (limitR.error)
      return fail2(limitR.error, 400);
    const limit = limitR.value;
    const sid = s(url.searchParams.get("source_id"), 80);
    const rows3 = sid ? await db.prepare(
      `SELECT id, source_id, source_name, status, total_nodes, added_nodes, updated_nodes,
                trigger_kind, duration_ms, missing_nodes, error_message, created_at
           FROM node_sync_logs WHERE source_id = ? ORDER BY id DESC LIMIT ?`
    ).bind(sid, limit).all() : await db.prepare(
      `SELECT id, source_id, source_name, status, total_nodes, added_nodes, updated_nodes,
                trigger_kind, duration_ms, missing_nodes, error_message, created_at
           FROM node_sync_logs ORDER BY id DESC LIMIT ?`
    ).bind(limit).all();
    return json({ ok: true, data: rows3.results || [] });
  }
  if (path === "/api/admin/sync-tasks" && method === "GET") {
    const limitR = intParam(url.searchParams.get("limit"), { min: 1, max: 100, def: 20, name: "limit" });
    if (limitR.error)
      return fail2(limitR.error, 400);
    const limit = limitR.value;
    const rows3 = await db.prepare(
      `SELECT id, source_id, generation, trigger_kind, status, node_count, staged_count, missing_count,
              manifest_hash, error_message, created_at, committed_at
         FROM sync_tasks ORDER BY created_at DESC LIMIT ?`
    ).bind(limit).all();
    return json({ ok: true, data: rows3.results || [] });
  }
  if (path === "/api/admin/sync" && method === "POST") {
    const body = await readJson(req, { allowEmpty: true });
    const only = s(body.source_id || body.sourceId, 80);
    const approvedOnly = `s.enabled = 1 AND (ap.status IS NULL OR ap.status = 'approved')`;
    const rows3 = only ? await db.prepare(
      `SELECT s.id, s.name, s.url, s.tier FROM subscription_sources s
           JOIN source_ownership so ON so.source_id = s.id
           LEFT JOIN source_approvals ap ON ap.source_id = s.id
          WHERE s.id = ? AND ${approvedOnly}`
    ).bind(only).all() : await db.prepare(
      `SELECT s.id, s.name, s.url, s.tier FROM subscription_sources s
           JOIN source_ownership so ON so.source_id = s.id
           LEFT JOIN source_approvals ap ON ap.source_id = s.id
          WHERE ${approvedOnly} ORDER BY s.priority ASC LIMIT ?`
    ).bind(MAX_SYNC_SOURCES).all();
    const sources = rows3.results || [];
    if (!sources.length)
      return json({ ok: true, data: { total_sources: 0, success: 0, failed: 0, results: [] } });
    const run = await runSync(db, sources, { actorUserId: ctx.actorId, triggerKind: "manual", ctx, env });
    let auditStatus = "ok";
    try {
      await db.prepare("INSERT INTO admin_audit(action, detail) VALUES('nodes.sync', ?)").bind(JSON.stringify({ total: run.total, success: run.success, failed: run.failed, busy: run.busy })).run();
    } catch (e) {
      auditStatus = "failed";
      try {
        console.error(`[audit] nodes.sync summary failed request=${ctx.requestId || "-"} msg=${s(e?.message, 120)}`);
      } catch {
      }
    }
    return json({
      ok: run.failed === 0 && auditStatus === "ok",
      data: {
        total_sources: run.total,
        success: run.success,
        failed: run.failed,
        busy: run.busy,
        results: run.results,
        audit_status: auditStatus,
        sync_status: run.failed === 0 ? "ok" : "partial_failure"
      },
      ...auditStatus === "failed" ? { warning: "\u540C\u6B65\u5DF2\u6267\u884C\uFF0C\u4F46\u6C47\u603B\u5BA1\u8BA1\u5199\u5165\u5931\u8D25\uFF1B\u9010\u6E90\u5BA1\u8BA1\u89C1 admin_audit_events" } : {}
    });
  }
  return fail2("\u63A5\u53E3\u4E0D\u5B58\u5728", 404);
}
__name(legacyAdminRoute, "legacyAdminRoute");
function isUserApi(path) {
  return path.startsWith("/api/user/");
}
__name(isUserApi, "isUserApi");
function isSuperApi(path) {
  return path.startsWith("/api/super/");
}
__name(isSuperApi, "isSuperApi");
function isLegacyApi(path) {
  return path.startsWith("/api/admin/");
}
__name(isLegacyApi, "isLegacyApi");
function isAuthApi(path) {
  return path === "/api/auth" || path.startsWith("/api/auth/");
}
__name(isAuthApi, "isAuthApi");
async function adminVipDaysLeft(db, adminId) {
  try {
    const row = await db.prepare("SELECT CAST((julianday(MAX(ends_at)) - julianday('now')) AS INTEGER) AS days FROM admin_vip_activations WHERE user_id = ?").bind(adminId).first();
    return row && row.days != null ? Number(row.days) : 0;
  } catch {
    return 0;
  }
}
async function dispatchPrivateBuildFor(db, env, adminId) {
  const token = String(env.GH_BUILD_TOKEN || "");
  if (!token) return { ok: false, error: "NO_TOKEN" };
  const purchase = await db.prepare("SELECT url, enabled FROM app_purchase_entries WHERE admin_user_id = ?").bind(adminId).first().catch(() => null);
  const purchaseUrl = purchase && Number(purchase.enabled) === 1 ? String(purchase.url || "") : "";
  if (!purchaseUrl.startsWith("http")) return { ok: false, error: "NO_PURCHASE_URL" };
  let codeRow = await db.prepare("SELECT code FROM admin_share_codes WHERE admin_user_id = ?").bind(adminId).first().catch(() => null);
  if (!codeRow) {
    const gen = "SJ" + Math.random().toString(36).slice(2, 8).toUpperCase();
    await db.prepare("INSERT INTO admin_share_codes(admin_user_id, code) VALUES(?,?)").bind(adminId, gen).run().catch(() => {});
    codeRow = { code: gen };
  }
  const rel = await db.prepare("SELECT version_code, version_name FROM releases WHERE active = 1 ORDER BY version_code DESC LIMIT 1").first().catch(() => null);
  const pcode = Number(rel?.version_code || 0) + 1000;
  const pname = String(rel?.version_name || "1.0.0") + ".01";
  const res = await fetch("https://api.github.com/repos/sxna-web/xingyue/actions/workflows/private-on-demand.yml/dispatches", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "User-Agent": "starjump-worker", "Content-Type": "application/json" },
    body: JSON.stringify({ ref: "main", inputs: { admin_id: adminId, admin_code: codeRow.code, purchase_url: purchaseUrl, version_name: pname, version_code: String(pcode) } })
  });
  if (!res.ok) return { ok: false, error: "DISPATCH_" + res.status };
  const value = JSON.stringify({ status: "running", at: new Date().toISOString(), version_name: pname, version_code: pcode, admin_code: codeRow.code });
  await db.prepare("INSERT INTO app_settings(key,value,updated_at) VALUES(?,?,CURRENT_TIMESTAMP) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=CURRENT_TIMESTAMP").bind("private_build:" + adminId, value).run();
  return { ok: true, data: JSON.parse(value) };
}
async function sendPrivateNoticeEmail(db, env, adminId, text, days) {
  try {
    const key = "private_mail_at:" + adminId;
    const last = await db.prepare("SELECT value FROM app_settings WHERE key = ?").bind(key).first().catch(() => null);
    const today = new Date().toISOString().slice(0, 10);
    if (last && String(last.value) === today) return;
    const mail = await db.prepare("SELECT email FROM app_user_emails WHERE user_id = ? AND verified = 1 LIMIT 1").bind(adminId).first().catch(() => null);
    if (!mail || !mail.email) return;
    await sendAuthEmail(env, {
      to: String(mail.email),
      subject: "星跃私版 VIP 临期提醒（剩余 " + days + " 天）",
      text: "您好，\n\n" + text + "\n\n续费后台 VIP 可避免私版自动转回公版。\n\n星跃",
      html: `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;font-size:15px;line-height:1.7;color:#1f2937"><p>您好，</p><p>${text}</p><p>续费后台 VIP 可避免私版自动转回公版。</p><p style="color:#6b7280">星跃</p></div>`
    });
    await db.prepare("INSERT INTO app_settings(key,value,updated_at) VALUES(?,?,CURRENT_TIMESTAMP) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=CURRENT_TIMESTAMP").bind(key, today).run().catch(() => {});
  } catch {
  }
}
async function purgeExpiredEntitlements(db) {
  const dueSql = "purge_at IS NOT NULL AND datetime(purge_at) <= datetime('now') " +
    "AND (status = 'revoked' OR datetime(expires_at) <= datetime('now'))";
  let deleted = 0;
  let remaining = -1;
  try {
    await db.prepare(
      "INSERT INTO app_card_events(card_id, admin_user_id, action, detail, device_id) " +
      "SELECT card_id, admin_user_id, 'purged', '\u672C\u5730\u6E05\u7406\u65F6\u95F4\u5DF2\u5230', device_id FROM app_entitlements WHERE " + dueSql
    ).run();
    const del = await db.prepare("DELETE FROM app_entitlements WHERE " + dueSql).run();
    deleted = Number(del?.meta?.changes || 0);
    // Owner rule (2026-12-07): verify the cleanup really happened; retry once, then report.
    for (let attempt = 0; attempt < 2; attempt++) {
      const left = await db.prepare("SELECT COUNT(*) AS n FROM app_entitlements WHERE " + dueSql).first().catch(() => ({ n: 0 }));
      remaining = Number(left?.n || 0);
      if (remaining === 0) break;
      await db.prepare("DELETE FROM app_entitlements WHERE " + dueSql).run().catch(() => {
      });
    }
  } catch (e) {
    remaining = -1;
  }
  try {
    await db.prepare(
      "INSERT INTO app_settings(key,value,updated_at) VALUES('last_purge_result',?,CURRENT_TIMESTAMP) " +
      "ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=CURRENT_TIMESTAMP"
    ).bind(JSON.stringify({ at: new Date().toISOString(), deleted, remaining })).run();
  } catch {
  }
  return { deleted, remaining };
}

var Worker_default = {
  async fetch(req, env) {
    const url = new URL(req.url);
    const cors = corsHeaders(req, env);
    if (req.method === "OPTIONS") {
      if (!originAllowed(req, env))
        return fail2("Origin \u4E0D\u5141\u8BB8", 403, {}, cors);
      return new Response(null, { status: 204, headers: cors });
    }
    const withCors = /* @__PURE__ */ __name((res) => {
      const h = new Headers(res.headers);
      for (const [k, v] of Object.entries(cors))
        h.set(k, v);
      return new Response(res.body, { status: res.status, headers: h });
    }, "withCors");
    if (url.pathname === "/health" && req.method === "GET") {
      return withCors(json({
        ok: true,
        service: "starjump-api",
        version: VERSION,
        build: "2026-11-28-v2.5.0-rc1",
        auth_mode: "multi_user_session",
        legacy_admin_token: "restricted",
        features: ["multi_user", "overrides", "groups", "audit_events", "sync_staging", "password_change"]
      }));
    }
    if (url.pathname.startsWith("/s/") && req.method === "GET") {
      if (!env.DB)
        return withCors(fail2("D1 binding DB \u672A\u914D\u7F6E", 500));
      try {
        return withCors(await convShareRoute(req, env, url));
      } catch {
        return withCors(fail2("\u5206\u4EAB\u94FE\u63A5\u5904\u7406\u5931\u8D25", 500));
      }
    }
    if (url.pathname.startsWith("/c/") && req.method === "GET") {
      if (!env.DB)
        return withCors(fail2("D1 binding DB \u672A\u914D\u7F6E", 500));
      try {
        return withCors(await convertRoute(req, env, url, null));
      } catch {
        return withCors(fail2("\u8BA2\u9605\u670D\u52A1\u5904\u7406\u5931\u8D25\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5", 500, { code: "INTERNAL_ERROR" }));
      }
    }
    if (!url.pathname.startsWith("/api/"))
      return withCors(fail2("\u63A5\u53E3\u4E0D\u5B58\u5728", 404));
    if (!originAllowed(req, env))
      return withCors(fail2("Origin \u4E0D\u5141\u8BB8", 403));
    if (!env.DB)
      return withCors(fail2("D1 binding DB \u672A\u914D\u7F6E", 500));
    let ctx = null;
    try {
      ctx = await resolveSession(req, env);
    } catch (e) {
      if (e?.code === "INVALID_SESSION")
        return withCors(fail2("\u672A\u767B\u5F55\u6216\u4F1A\u8BDD\u5DF2\u5931\u6548", 401, { code: "INVALID_SESSION" }));
      if (e?.code === "SECRET_NOT_CONFIGURED")
        return withCors(fail2("\u8BA4\u8BC1\u5BC6\u94A5\u672A\u914D\u7F6E\u6216\u957F\u5EA6\u4E0D\u8DB3", 503, { code: "SECRET_NOT_CONFIGURED" }));
      return withCors(fail2("\u4F1A\u8BDD\u89E3\u6790\u5931\u8D25", 500));
    }
    const ctxWithReq = { ...ctx || { actorId: null, effectiveId: null, isSuper: false, legacy: false }, requestId: requestId(req) };
    try {
      if (url.pathname === "/api/app/free-time") {
        if (!env.DB)
          return withCors(fail2("D1 binding DB \u672A\u914D\u7F6E", 500));
        return withCors(await freeTimeRoute(req, env, url));
      }
      if (url.pathname === "/api/app/ads" && req.method === "GET") {
        if (!env.DB)
          return withCors(fail2("D1 binding DB \u672A\u914D\u7F6E", 500));
        return withCors(await appAdsRoute(req, env, url));
      }
      if (url.pathname === "/api/app/nodes" || url.pathname === "/api/app/free") {
        return withCors(fail2("\u65E7\u7248\u8282\u70B9\u8BA2\u9605\u63A5\u53E3\u5DF2\u505C\u7528", 410, { code: "LEGACY_SUBSCRIPTION_DISABLED" }));
      }
      if (url.pathname === "/api/purchase-links" && req.method === "GET") {
        if (!env.DB) return withCors(fail2("D1 binding DB \u672A\u914D\u7F6E", 500));
        const links = (await purchaseLinkList(env.DB)).filter((x) => x.enabled !== false);
        return withCors(json({ ok: true, data: links }));
      }
      if (url.pathname === "/api/app/version" || url.pathname === "/api/announcements") {
        if (!env.DB)
          return withCors(fail2("D1 binding DB \u672A\u914D\u7F6E", 500));
        return withCors(url.pathname === "/api/app/version" ? await appVersionRoute(req, env, url) : await announcementsRoute(req, env, url));
      }
      if (url.pathname === "/api/app/download" && req.method === "GET") {
        if (!env.DB)
          return withCors(fail2("D1 binding DB \u672A\u914D\u7F6E", 500));
        return withCors(await downloadRoute(req, env, url));
      }
      if (url.pathname === "/api/app/free-grant" && req.method === "POST") {
        if (!env.DB)
          return withCors(fail2("D1 binding DB \u672A\u914D\u7F6E", 500));
        return withCors(await appFreeGrantRoute(req, env));
      }
      if (url.pathname === "/api/app/resolve" && req.method === "GET") {
        if (!env.DB)
          return withCors(fail2("D1 binding DB \u672A\u914D\u7F6E", 500));
        return withCors(await appResolveRoute(req, env, url));
      }
      if (url.pathname === "/api/app/groups/snapshot" && req.method === "POST") {
        if (!env.DB)
          return withCors(fail2("D1 binding DB \u672A\u914D\u7F6E", 500));
        return withCors(await appGroupsSnapshotBodyRoute(req, env, url));
      }
      if (url.pathname === "/api/app/groups" && req.method === "GET") {
        if (!env.DB)
          return withCors(fail2("D1 binding DB \u672A\u914D\u7F6E", 500));
        return withCors(await appGroupsForDevice(req, env, url));
      }
      if (url.pathname === "/api/app/groups/ack" && req.method === "POST") {
        if (!env.DB)
          return withCors(fail2("D1 binding DB \u672A\u914D\u7F6E", 500));
        return withCors(await appGroupsAckForDevice(req, env, url));
      }
      if (url.pathname === "/api/app/links" && req.method === "POST") {
        if (!env.DB)
          return withCors(fail2("D1 binding DB \u672A\u914D\u7F6E", 500));
        return withCors(await appLinksBodyRoute(req, env, url));
      }
      if (url.pathname === "/api/app/links" && req.method === "GET") {
        if (!env.DB)
          return withCors(fail2("D1 binding DB \u672A\u914D\u7F6E", 500));
        return withCors(await appLinksForDevice(req, env, url));
      }
      if (url.pathname === "/api/app/purchase" && req.method === "POST") {
        if (!env.DB)
          return withCors(fail2("D1 binding DB 未配置", 500));
        return withCors(await appPurchaseBodyRoute(req, env));
      }
      if (url.pathname === "/api/app/private-for-me" && req.method === "GET") {
        return withCors(await appPrivateForMe(env, url));
      }
      if (url.pathname === "/api/app/public-apk" && req.method === "GET") {
        return withCors(await publicApkProxy(env, url) || fail2("\u672A\u627E\u5230", 404));
      }
      if (url.pathname === "/api/app/private-apk" && req.method === "GET") {
        return withCors(await privateApkProxy(env, url) || fail2("\u672A\u627E\u5230", 404));
      }
      if (url.pathname === "/api/app/brand" && req.method === "GET") {
        if (!env.DB) return withCors(fail2("D1 binding DB \u672A\u914D\u7F6E", 500));
        return withCors(await appBrandRoute(env, url));
      }
      if (url.pathname === "/api/app/unbind" && req.method === "POST") {
        if (!env.DB) return withCors(fail2("D1 binding DB \u672A\u914D\u7F6E", 500));
        return withCors(await appUnbindRoute(req, env, url));
      }
      if (url.pathname === "/api/app/redeem" || url.pathname === "/api/app/status") {
        if (!env.DB)
          return withCors(fail2("D1 binding DB \u672A\u914D\u7F6E", 500));
        return withCors(await appRedeemRoute(req, env, url, null));
      }
      if (url.pathname === "/api/convert/ads" && req.method === "GET") {
        return withCors(await convertAdsRoute(req, env));
      }
      if (url.pathname === "/api/convert" && req.method === "POST" || url.pathname === "/api/convert/groups" || url.pathname.startsWith("/api/convert/links") || url.pathname === "/api/convert/groups/rename") {
        return withCors(await convertRoute(req, env, url, null));
      }
      if (isAuthApi(url.pathname)) {
        if (url.pathname === "/api/auth/bootstrap") {
          if (!ctx || !ctx.isSuper || !ctx.legacy)
            return withCors(fail2("\u9700\u8981 ADMIN_TOKEN", 401));
        } else if (url.pathname !== "/api/auth/login" && url.pathname !== "/api/auth/register" && url.pathname !== "/api/auth/password/forgot" && url.pathname !== "/api/auth/password/reset") {
          if (!ctx)
            return withCors(fail2("\u672A\u767B\u5F55\u6216\u4F1A\u8BDD\u5DF2\u5931\u6548", 401));
        }
        return withCors(await routeAuth(req, env, url, ctx ? ctxWithReq : { ...ctxWithReq, requestId: requestId(req) }));
      }
      if (isUserApi(url.pathname)) {
        if (!ctx)
          return withCors(fail2("\u672A\u767B\u5F55\u6216\u4F1A\u8BDD\u5DF2\u5931\u6548", 401));
        if (ctx.legacy)
          return withCors(fail2("\u8BE5\u63A5\u53E3\u9700\u8981\u7528\u6237\u4F1A\u8BDD\uFF0C\u4E0D\u63A5\u53D7 ADMIN_TOKEN", 403));
        const needScope = req.method === "GET" ? "read" : req.method === "DELETE" ? "manage" : "operate";
        const scopeDenied = requireScope(ctxWithReq, needScope);
        if (scopeDenied) {
          await auditDenied(env.DB, ctxWithReq, "scope.denied", `\u9700\u8981 ${needScope}`, "path", url.pathname);
          return withCors(scopeDenied);
        }
        const appAuthorization = await authorizeAppManagementRequest({
          db: env.DB,
          path: url.pathname,
          method: req.method,
          ctx: ctxWithReq
        });
        if (appAuthorization && !appAuthorization.allowed) {
          return withCors(fail2("\u5F53\u524D\u8EAB\u4EFD\u6216\u4F1A\u5458\u72B6\u6001\u65E0\u6743\u6267\u884C\u6B64\u64CD\u4F5C", 403, {
            code: appAuthorization.code || "APP_AUTH_DENIED",
            vip_state: appAuthorization.vipState || null
          }));
        }
        if (appAuthorization)
          ctxWithReq.appAuthorization = appAuthorization;
        if (url.pathname.startsWith("/api/user/sources"))
          return withCors(await userSourcesRoute(req, env, url, ctxWithReq));
        if (url.pathname.startsWith("/api/user/nodes")) {
          if (/^\/api\/user\/nodes\/[^/]+\/overrides/.test(url.pathname)) {
            return withCors(await userOverridesRoute(req, env, url, ctxWithReq));
          }
          if (/^\/api\/user\/nodes\/[^/]+\/metadata$/.test(url.pathname)) {
            return withCors(await userMetadataRoute(req, env, url, ctxWithReq));
          }
          return withCors(await userNodesRoute(req, env, url, ctxWithReq));
        }
        if (url.pathname.startsWith("/api/user/node-groups"))
          return withCors(await userGroupsRoute(req, env, url, ctxWithReq));
        if (url.pathname === "/api/user/vip/impact") {
          return withCors(await userVipImpactRoute(req, env, url, ctxWithReq));
        }
        if (url.pathname === "/api/user/vip" || url.pathname === "/api/user/vip/activate") {
          return withCors(await userVipRoute(req, env, url, ctxWithReq));
        }
        if (url.pathname === "/api/user/convert-groups") {
          return withCors(await userConvertGroupsRoute(req, env, url, ctxWithReq));
        }
        if (url.pathname === "/api/user/sync-logs") {
          return withCors(await syncLogsRoute(req, env, url, ctxWithReq));
        }
        if (url.pathname === "/api/user/stale-nodes") {
          return withCors(await staleNodesRoute(req, env, url, ctxWithReq));
        }
        if (url.pathname === "/api/user/app-ad") {
          return withCors(await userAppAdRoute(req, env, ctxWithReq));
        }
        if (url.pathname === "/api/user/app-users") {
          return withCors(await userAppUsersRoute(req, env, url, ctxWithReq));
        }
        if (url.pathname === "/api/user/stats/series" && req.method === "GET") {
          return withCors(await statsRoute(req, env, url, ctxWithReq));
        }
        if (url.pathname === "/api/user/storage") {
          return withCors(await statsRoute(req, env, url, ctxWithReq));
        }
        if (url.pathname === "/api/user/stats" || url.pathname === "/api/user/app-cards/export") {
          return withCors(url.pathname.endsWith("/export") ? await exportRoute(req, env, url, ctxWithReq) : await statsRoute(req, env, url, ctxWithReq));
        }
        if (url.pathname.startsWith("/api/user/downloads")) {
          return withCors(await userDownloadsRoute(req, env, url, ctxWithReq));
        }
        if (url.pathname === "/api/user/email/bind/start" || url.pathname === "/api/user/email/bind/confirm") {
          return withCors(await userEmailBindRoute(req, env, url, ctxWithReq));
        }
        if (url.pathname === "/api/user/share-code") {
          return withCors(await userShareCodeRoute(req, env, url, ctxWithReq));
        }
        if (url.pathname === "/api/user/purchase-entry") {
          return withCors(await userPurchaseEntryRoute(req, env, url, ctxWithReq));
        }
        if (url.pathname.startsWith("/api/user/conv-groups")) {
          return withCors(await convGroupsRoute(req, env, url, ctxWithReq));
        }
        if (url.pathname === "/api/user/private-apply") {
    const adminId = ctx.effectiveId;
    const key = "private_apply:" + adminId;
    if (req.method === "GET") {
      const applyRow = await db.prepare("SELECT value FROM app_settings WHERE key = ?").bind(key).first().catch(() => null);
      const enabledRow = await db.prepare("SELECT value FROM app_settings WHERE key = ?").bind("private_enabled:" + adminId).first().catch(() => null);
      const buildRow = await db.prepare("SELECT value FROM app_settings WHERE key = ?").bind("private_build:" + adminId).first().catch(() => null);
      let apply = null, build = null;
      try { apply = applyRow ? JSON.parse(applyRow.value) : null; } catch { apply = null; }
      try { build = buildRow ? JSON.parse(buildRow.value) : null; } catch { build = null; }
      const codeRow = await db.prepare("SELECT code FROM admin_share_codes WHERE admin_user_id = ?").bind(adminId).first().catch(() => null);
      const vipDays = await adminVipDaysLeft(db, adminId);
      const noticeRow = await db.prepare("SELECT value FROM app_settings WHERE key = ?").bind("private_notice:" + adminId).first().catch(() => null);
      let notice = null;
      try { notice = noticeRow ? JSON.parse(noticeRow.value) : null; } catch { notice = null; }
      return json({ ok: true, data: {
        enabled: enabledRow ? String(enabledRow.value) === "1" : false,
        apply, build,
        vip_days: vipDays,
        notice,
        admin_code: codeRow ? codeRow.code : ""
      } });
    }
    if (req.method === "POST") {
      const body = await readJson(req);
      const url = s(body.url, 500);
      const backup = s(body.backup_url, 500);
      if (!/^https?:\/\//i.test(url)) return fail2("\u8BF7\u586B\u5199\u6B63\u786E\u7684\u8D2D\u5361\u94FE\u63A5", 400);
      if (backup && !/^https?:\/\//i.test(backup)) return fail2("\u5907\u7528\u94FE\u63A5\u5FC5\u987B\u4EE5 http(s):// \u5F00\u5934", 400);
      // 写入购卡入口，供私版内置与动态读取
      await db.prepare("INSERT INTO app_purchase_entries(admin_user_id,url,enabled,updated_by) VALUES(?,?,1,?) ON CONFLICT(admin_user_id) DO UPDATE SET url=excluded.url, enabled=1, updated_at=CURRENT_TIMESTAMP, updated_by=excluded.updated_by").bind(adminId, url, adminId).run().catch(() => {});
      const vipDays = await adminVipDaysLeft(db, adminId);
      if (vipDays < 365) {
        const pending = JSON.stringify({ status: "pending", at: new Date().toISOString(), url, backup_url: backup, vip_days: vipDays });
        await db.prepare("INSERT INTO app_settings(key,value,updated_at) VALUES(?,?,CURRENT_TIMESTAMP) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=CURRENT_TIMESTAMP").bind(key, pending).run();
        return fail2("\u7533\u8BF7\u79C1\u7248\u9700\u8981\u540E\u53F0 VIP \u5269\u4F59 \u2265 365 \u5929\uFF08\u5F53\u524D " + vipDays + " \u5929\uFF09", 403, { code: "VIP_NOT_ENOUGH", vip_days: vipDays });
      }
      await db.prepare("INSERT INTO app_settings(key,value,updated_at) VALUES(?,?,CURRENT_TIMESTAMP) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=CURRENT_TIMESTAMP").bind("private_enabled:" + adminId, "1").run();
      const dispatch = await dispatchPrivateBuildFor(db, env, adminId);
      const value = JSON.stringify({ status: dispatch.ok ? "building" : "approved", at: new Date().toISOString(), url, backup_url: backup, vip_days: vipDays });
      await db.prepare("INSERT INTO app_settings(key,value,updated_at) VALUES(?,?,CURRENT_TIMESTAMP) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=CURRENT_TIMESTAMP").bind(key, value).run();
      return json({ ok: true, data: { ...JSON.parse(value), build: dispatch.ok ? dispatch.data : null } });
    }
    return fail2("\u4E0D\u652F\u6301\u7684\u8BF7\u6C42", 405);
  }
  if (url.pathname === "/api/user/brand-config") {
    // 超管可通过 ?admin_id= 代某个管理员读写私版配置；普通管理员只能操作自己。
    const targetId = ctx.isSuper ? (s(url.searchParams.get("admin_id"), 80) || ctx.effectiveId) : ctx.effectiveId;
    const key = "brand_config:" + targetId;
    if (req.method === "GET") {
      const row = await db.prepare("SELECT value FROM app_settings WHERE key = ?").bind(key).first().catch(() => null);
      let value = null;
      try { value = row ? JSON.parse(row.value) : null; } catch { value = null; }
      const codeRow = await db.prepare("SELECT code FROM admin_share_codes WHERE admin_user_id = ?").bind(targetId).first().catch(() => null);
      return json({ ok: true, data: { ...(value || { enabled: false, version_code: 0, version_name: "", download_url: "", backup_url: "" }), admin_code: codeRow ? codeRow.code : "" } });
    }
    if (req.method === "POST") {
      const body = await readJson(req);
      const dl = s(body.download_url, 500);
      const backup = s(body.backup_url, 500);
      const okUrl = (u) => u === "" || /^https?:\/\//i.test(u);
      if (!okUrl(dl) || !okUrl(backup)) return fail2("\u94FE\u63A5\u5FC5\u987B\u4EE5 http(s):// \u5F00\u5934", 400);
      const value = JSON.stringify({
        enabled: body.enabled !== false,
        version_code: Number(body.version_code || 0),
        version_name: s(body.version_name, 40),
        download_url: dl,
        backup_url: backup
      });
      await db.prepare(
        "INSERT INTO app_settings(key,value,updated_at) VALUES(?,?,CURRENT_TIMESTAMP) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=CURRENT_TIMESTAMP"
      ).bind(key, value).run();
      return json({ ok: true, data: JSON.parse(value) });
    }
    return fail2("\u4E0D\u652F\u6301\u7684\u8BF7\u6C42", 405);
  }
  if (url.pathname === "/api/user/catalog-sync" && req.method === "POST") {
    await db.prepare(
      "INSERT INTO app_admin_catalog_state(admin_user_id, current_generation) VALUES(?, 1) " +
      "ON CONFLICT(admin_user_id) DO UPDATE SET current_generation = current_generation + 1"
    ).bind(ctx.effectiveId).run().catch(() => {});
    return json({ ok: true, data: { synced: true } });
  }
  if (url.pathname === "/api/user/purge-status" && req.method === "GET") {
    const cardId = s(url.searchParams.get("card_id"), 80);
    if (!cardId) return fail2("\u7F3A\u5C11\u5361\u5BC6 ID", 400);
    const rows = await db.prepare(
      "SELECT action, detail, device_id, created_at FROM app_card_events " +
      "WHERE card_id = ? AND admin_user_id = ? AND action = 'purged' ORDER BY created_at DESC LIMIT 20"
    ).bind(cardId, ctx.effectiveId).all().catch(() => ({ results: [] }));
    return json({ ok: true, data: rows.results || [] });
  }
  if (url.pathname === "/api/user/audit-logs" && req.method === "GET") {
    const limit = Math.max(1, Math.min(200, Number(url.searchParams.get("limit")) || 100));
    const rows = ctx.isSuper && ctx.actorId === ctx.effectiveId
      ? await db.prepare("SELECT id, action, detail, created_at FROM admin_audit_events ORDER BY id DESC LIMIT ?").bind(limit).all()
      : await db.prepare("SELECT id, action, detail, created_at FROM admin_audit_events WHERE actor_user_id = ? ORDER BY id DESC LIMIT ?").bind(ctx.effectiveId, limit).all();
    return json({ ok: true, data: rows.results || [] });
  }
  if (url.pathname === "/api/user/free-group") {
          return withCors(await freeGroupRoute(req, env, url, ctxWithReq));
        }
        if (url.pathname.startsWith("/api/user/conv-shares")) {
          return withCors(await convSharesRoute(req, env, url, ctxWithReq));
        }
        if (url.pathname.startsWith("/api/user/conv-batches")) {
          return withCors(await convBatchesRoute(req, env, url, ctxWithReq));
        }
        if (url.pathname.startsWith("/api/user/app-groups")) {
          return withCors(await userAppGroupsRoute(req, env, url, ctxWithReq));
        }
        if (url.pathname.startsWith("/api/user/app-links")) {
          return withCors(await userAppLinksRoute(req, env, url, ctxWithReq));
        }
        if (/^\/api\/user\/app-cards\/[A-Za-z0-9_-]{1,128}\/groups(?:\/history)?$/.test(url.pathname) && ["GET", "PUT"].includes(req.method)) {
          return withCors(await userAppCardGroupsRoute(req, env, url, ctxWithReq));
        }
        if (url.pathname.startsWith("/api/user/app-cards")) {
          return withCors(await userAppCardsRoute(req, env, url, ctxWithReq));
        }
        return withCors(fail2("\u63A5\u53E3\u4E0D\u5B58\u5728", 404));
      }
      if (url.pathname.startsWith("/api/super/releases") || url.pathname.startsWith("/api/super/announcements")) {
        if (!ctx || !ctx.isSuper || ctx.legacy)
          return withCors(fail2("\u9700\u8981\u8D85\u7EA7\u7BA1\u7406\u5458\u4F1A\u8BDD", 403));
        return withCors(await superReleasesRoute(req, env, url, ctxWithReq));
      }
      if (url.pathname.startsWith("/api/super/admins")) {
        if (!ctx || !ctx.isSuper || ctx.legacy)
          return withCors(fail2("\u9700\u8981\u8D85\u7EA7\u7BA1\u7406\u5458\u4F1A\u8BDD", 403));
        return withCors(await superShareCodeRoute(req, env, url, ctxWithReq));
      }
      if (url.pathname.startsWith("/api/super/downloads")) {
        if (!ctx || !ctx.isSuper || ctx.legacy)
          return withCors(fail2("\u9700\u8981\u8D85\u7EA7\u7BA1\u7406\u5458\u4F1A\u8BDD", 403));
        return withCors(await superDownloadsRoute(req, env, url, ctxWithReq));
      }
      if (/^\/api\/super\/app-cards\/[A-Za-z0-9_-]{1,80}\/transfer-owner$/.test(url.pathname) && req.method === "POST") {
        if (!ctx || !ctx.isSuper || ctx.legacy || ctx.actorId !== ctx.effectiveId) {
          return withCors(fail2("\u9700\u8981\u672C\u4EBA\u767B\u5F55\u7684\u8D85\u7EA7\u7BA1\u7406\u5458\u4F1A\u8BDD", 403));
        }
        return withCors(await superAppCardOwnerTransferRoute(req, env, url, ctxWithReq));
      }
      if (url.pathname.startsWith("/api/super/app-cards/") && url.pathname.endsWith("/groups/history") && req.method === "GET") {
        if (!ctx || !ctx.isSuper || ctx.legacy || ctx.actorId !== ctx.effectiveId) {
          return withCors(fail2("\u9700\u8981\u672C\u4EBA\u767B\u5F55\u7684\u8D85\u7EA7\u7BA1\u7406\u5458\u4F1A\u8BDD", 403));
        }
        return withCors(await superAppCardGroupHistoryRoute(req, env, url, ctxWithReq));
      }
      if (url.pathname.startsWith("/api/super/app-groups")) {
        if (!ctx || !ctx.isSuper || ctx.legacy)
          return withCors(fail2("\u9700\u8981\u8D85\u7EA7\u7BA1\u7406\u5458\u4F1A\u8BDD", 403));
        return withCors(await superAppGroupsRoute(req, env, url, ctxWithReq));
      }
      if (url.pathname.startsWith("/api/super/app-links") || url.pathname.startsWith("/api/super/app-perms") || url.pathname.startsWith("/api/super/app-entitlements") && url.pathname.endsWith("/rebind")) {
        if (!ctx || !ctx.isSuper || ctx.legacy)
          return withCors(fail2("\u9700\u8981\u8D85\u7EA7\u7BA1\u7406\u5458\u4F1A\u8BDD", 403));
        return withCors(await superAppLinksRoute(req, env, url, ctxWithReq));
      }
      if (url.pathname === "/api/super/purchase-entries" || url.pathname === "/api/super/purchase-settings" || /^\/api\/super\/purchase-entries\/[A-Za-z0-9_-]{1,80}$/.test(url.pathname)) {
        if (!ctx || !ctx.isSuper || ctx.legacy || ctx.actorId !== ctx.effectiveId) {
          return withCors(fail2("需要本人登录的超级管理员会话", 403));
        }
        return withCors(await superPurchaseRoute(req, env, url, ctxWithReq));
      }
      if (url.pathname === "/api/super/stats") {
        if (!ctx || !ctx.isSuper || ctx.legacy)
          return withCors(fail2("\u9700\u8981\u8D85\u7EA7\u7BA1\u7406\u5458\u4F1A\u8BDD", 403));
        return withCors(await statsRoute(req, env, url, ctxWithReq));
      }
      if (url.pathname === "/api/super/alerts") {
        if (!ctx || !ctx.isSuper || ctx.legacy)
          return withCors(fail2("\u9700\u8981\u8D85\u7EA7\u7BA1\u7406\u5458\u4F1A\u8BDD", 403));
        return withCors(await superAlertsRoute(req, env, url, ctxWithReq));
      }
      if (url.pathname === "/api/super/schema-status" || url.pathname === "/api/super/migrate") {
        if (!ctx || !ctx.isSuper || ctx.legacy || ctx.actorId !== ctx.effectiveId) {
          return withCors(fail2("\u9700\u8981\u672C\u4EBA\u767B\u5F55\u7684\u8D85\u7EA7\u7BA1\u7406\u5458\u4F1A\u8BDD", 403));
        }
        return withCors(await migrateRoute(req, env, url, ctxWithReq));
      }
      if (url.pathname.startsWith("/api/super/node-lifecycle")) {
        if (!ctx || !ctx.isSuper || ctx.legacy)
          return withCors(fail2("\u9700\u8981\u8D85\u7EA7\u7BA1\u7406\u5458\u4F1A\u8BDD", 403));
        return withCors(await superNodeLifecycleRoute(req, env, url, ctxWithReq));
      }
      if (url.pathname === "/api/super/app-ads/admins" || url.pathname.startsWith("/api/super/app-ads/admins/")) {
        if (!ctx || !ctx.isSuper || ctx.legacy || ctx.actorId !== ctx.effectiveId)
          return withCors(fail2("需要本人登录的超级管理员会话", 403));
        return withCors(await superAppAdAdminsRoute(req, env, ctxWithReq, url));
      }
      if (url.pathname === "/api/super/app-ads") {
        if (!ctx || !ctx.isSuper || ctx.legacy || ctx.actorId !== ctx.effectiveId)
          return withCors(fail2("需要本人登录的超级管理员会话", 403));
        return withCors(await superAppAdsRoute(req, env, ctxWithReq));
      }
      if (url.pathname === "/api/super/web-ads") {
        if (!ctx || !ctx.isSuper || ctx.legacy || ctx.actorId !== ctx.effectiveId)
          return withCors(fail2("需要本人登录的超级管理员会话", 403));
        return withCors(await superWebAdsRoute(req, env, ctxWithReq));
      }
      if (url.pathname === "/api/super/convert-domains") {
        if (!ctx || !ctx.isSuper || ctx.legacy || ctx.actorId !== ctx.effectiveId)
          return withCors(fail2("需要本人登录的超级管理员会话", 403));
        return withCors(await superConvertDomainsRoute(req, env, ctxWithReq));
      }
      if (url.pathname === "/api/super/maintenance/run" && req.method === "POST") {
        if (!ctx || !ctx.isSuper || ctx.legacy || ctx.actorId !== ctx.effectiveId)
          return withCors(fail2("需要本人登录的超级管理员会话", 403));
        return withCors(await superMaintenanceRunRoute(req, env, ctxWithReq));
      }
      if (url.pathname.startsWith("/api/super/vip-cards")) {
        if (!ctx)
          return withCors(fail2("\u672A\u767B\u5F55\u6216\u4F1A\u8BDD\u5DF2\u5931\u6548", 401));
        if (!ctx.isSuper || ctx.legacy || ctx.actorId !== ctx.effectiveId) {
          return withCors(fail2("\u9700\u8981\u8D85\u7EA7\u7BA1\u7406\u5458\u4F1A\u8BDD", 403));
        }
        return withCors(await superVipRoute(req, env, url, ctxWithReq));
      }
      if (isSuperApi(url.pathname)) {
        if (!ctx)
          return withCors(fail2("\u672A\u767B\u5F55\u6216\u4F1A\u8BDD\u5DF2\u5931\u6548", 401));
        if (ctx.legacy) {
          return withCors(fail2("\u8BE5\u63A5\u53E3\u9700\u8981\u4F7F\u7528\u8D85\u7EA7\u7BA1\u7406\u5458\u8D26\u53F7\u767B\u5F55\u540E\u7684\u4F1A\u8BDD\uFF0C\u4E0D\u63A5\u53D7 ADMIN_TOKEN", 403));
        }
        const isSelfEnd = url.pathname === "/api/super/impersonation/end" && req.method === "POST";
        if (ctx.actorId !== ctx.effectiveId && !isSelfEnd) {
          await auditDenied(env.DB, ctxWithReq, "super.impersonation.denied", "\u534F\u52A9\u4F1A\u8BDD\u5C1D\u8BD5\u8BBF\u95EE\u603B\u540E\u53F0\u63A5\u53E3", "path", url.pathname);
          return withCors(fail2("\u534F\u52A9\u4F1A\u8BDD\u4E0D\u80FD\u8BBF\u95EE\u603B\u7BA1\u7406\u5458\u63A5\u53E3", 403, { code: "IMPERSONATION_FORBIDDEN" }));
        }
        return withCors(await superRoute(req, env, url, ctxWithReq));
      }
      if (isLegacyApi(url.pathname)) {
        if (!ctx || !ctx.isSuper)
          return withCors(fail2("\u672A\u6388\u6743", 401));
        if (ctx.actorId !== ctx.effectiveId)
          return withCors(fail2("\u534F\u52A9\u4F1A\u8BDD\u4E0D\u80FD\u4F7F\u7528\u65E7\u540E\u53F0\u63A5\u53E3", 403));
        return withCors(await legacyAdminRoute(req, env, url, ctxWithReq));
      }
      return withCors(fail2("\u63A5\u53E3\u4E0D\u5B58\u5728", 404));
    } catch (e) {
      const message = String(e?.message || "");
      if (e?.code === "GUEST_KEY_REQUIRED")
        return withCors(fail2(message, 400, { code: e.code }));
      if (e?.code === "SECRET_NOT_CONFIGURED")
        return withCors(fail2("Worker \u8BA4\u8BC1\u5BC6\u94A5\u672A\u914D\u7F6E\u6216\u957F\u5EA6\u4E0D\u8DB3", 503, { code: e.code }));
      if (e?.code === "APP_CATALOG_GENERATION_UNSAFE")
        return withCors(fail2("\u76EE\u5F55\u4EE3\u6B21\u8D85\u51FA\u5B89\u5168\u6574\u6570\u8303\u56F4\uFF0C\u5DF2\u505C\u6B62\u540C\u6B65", 503, { code: e.code }));
      if (/^请求体|^JSON|^请求必须/.test(message))
        return withCors(fail2(message, 400));
      if (/fence-lost|assert-failed|malformed JSON/i.test(message)) {
        return withCors(fail2("\u64CD\u4F5C\u88AB\u5B89\u5168\u65AD\u8A00\u62D2\u7EDD\uFF1A\u4EFB\u52A1\u79DF\u7EA6\u3001\u6388\u6743\u6216\u4E0D\u53D8\u91CF\u5DF2\u53D8\u5316\uFF0C\u672C\u6B21\u5199\u5165\u5DF2\u56DE\u6EDA", 409, { code: "ASSERTION_FAILED" }));
      }
      if (String(env.DIAGNOSTICS || "") === "1") {
        try {
          console.error("[worker] request failed", ctxWithReq.requestId, String(e?.name || "Error"));
        } catch {
        }
        return withCors(fail2("\u670D\u52A1\u5668\u5904\u7406\u5931\u8D25\uFF0C\u8BF7\u68C0\u67E5 Worker \u65E5\u5FD7", 500, { code: "INTERNAL_ERROR" }));
      }
      return withCors(fail2("\u670D\u52A1\u5668\u5904\u7406\u5931\u8D25\uFF0C\u8BF7\u68C0\u67E5 Worker \u65E5\u5FD7", 500));
    }
  },
  /** Cloudflare Cron Trigger 入口：与手动同步共用同一套 fencing 锁与提交流程。 */
  async scheduled(event, env, ctx) {
    const db = env.DB;
    if (!db)
      return;
    // Owner rule (2026-12-07): the hourly trigger only purges expired/revoked entitlements;
    // the full daily maintenance still runs at 09:00 Beijing time.
    if (event && event.cron === "0 * * * *") {
      await purgeExpiredEntitlements(db);
      // 私版随公版自动重建：公版 versionCode 变化时，为所有已开通私版的管理员重新构建。
      try {
        const rel = await db.prepare("SELECT version_code FROM releases WHERE active = 1 ORDER BY version_code DESC LIMIT 1").first();
        const cur = String(rel ? rel.version_code : "");
        const lastRow = await db.prepare("SELECT value FROM app_settings WHERE key = 'private_last_public_code'").first().catch(() => null);
        const last = lastRow ? String(lastRow.value) : "";
        // VIP 到期前提醒与自动回退公版
        try {
          const enabled = await db.prepare("SELECT key FROM app_settings WHERE key LIKE 'private_enabled:%' AND value = '1'").all().catch(() => ({ results: [] }));
          for (const row of enabled.results || []) {
            const adminId = String(row.key).slice("private_enabled:".length);
            const days = await adminVipDaysLeft(db, adminId);
            if (days < 90) {
              await db.prepare("UPDATE app_settings SET value = '0', updated_at = CURRENT_TIMESTAMP WHERE key = ?").bind(row.key).run().catch(() => {});
              await db.prepare("INSERT INTO app_settings(key,value,updated_at) VALUES(?,?,CURRENT_TIMESTAMP) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=CURRENT_TIMESTAMP")
                .bind("private_apply:" + adminId, JSON.stringify({ status: "reverted_low_vip", at: new Date().toISOString(), vip_days: days })).run().catch(() => {});
              const revertText = "VIP 剩余不足 90 天，已自动转回公版";
              await db.prepare("INSERT INTO app_settings(key,value,updated_at) VALUES(?,?,CURRENT_TIMESTAMP) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=CURRENT_TIMESTAMP")
                .bind("private_notice:" + adminId, JSON.stringify({ level: "reverted", days, at: new Date().toISOString(), text: revertText })).run().catch(() => {});
              await sendPrivateNoticeEmail(db, env, adminId, revertText, days);
            } else if (days <= 105) {
              const level = days <= 92 ? "urgent" : (days <= 98 ? "high" : "warning");
              const text = days <= 92
                ? "紧急：VIP 剩余 " + days + " 天，不足 90 天将自动转回公版"
                : (days <= 98 ? "VIP 剩余 " + days + " 天，请尽快续费" : "VIP 剩余 " + days + " 天，低于 90 天后私版会自动转回公版");
              await db.prepare("INSERT INTO app_settings(key,value,updated_at) VALUES(?,?,CURRENT_TIMESTAMP) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=CURRENT_TIMESTAMP")
                .bind("private_notice:" + adminId, JSON.stringify({ level, days, at: new Date().toISOString(), text })).run().catch(() => {});
              await sendPrivateNoticeEmail(db, env, adminId, text, days);
            }
          }
        } catch {
        }
        if (cur && cur !== last) {
          const admins = await db.prepare("SELECT key FROM app_settings WHERE key LIKE 'private_enabled:%' AND value = '1'").all().catch(() => ({ results: [] }));
          for (const row of admins.results || []) {
            const adminId = String(row.key).slice("private_enabled:".length);
            await dispatchPrivateBuildFor(db, env, adminId).catch(() => {});
          }
          await db.prepare("INSERT INTO app_settings(key,value,updated_at) VALUES('private_last_public_code',?,CURRENT_TIMESTAMP) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=CURRENT_TIMESTAMP").bind(cur).run();
        }
      } catch {
      }
      return;
    }
    const rows3 = await db.prepare(
      // 公平轮转：用 sync_tasks.created_at 取“最近一次同步尝试”（含失败）。
      // 从未尝试 → 最早；尝试过的按时间升序，失败来源也会被排到队尾，不会永远占住前 N 个。
      `SELECT s.id, s.name, s.url, s.tier, so.user_id AS owner_user_id,
              (SELECT MAX(t.created_at) FROM sync_tasks t WHERE t.source_id = s.id) AS last_attempt_at
         FROM subscription_sources s
         JOIN source_ownership so ON so.source_id = s.id
         LEFT JOIN source_approvals ap ON ap.source_id = s.id
        WHERE s.enabled = 1 AND (ap.status IS NULL OR ap.status = 'approved')
        ORDER BY COALESCE((SELECT MAX(t.created_at) FROM sync_tasks t WHERE t.source_id = s.id), '1970-01-01 00:00:00') ASC,
                 s.priority ASC
        LIMIT ?`
    ).bind(MAX_SYNC_SOURCES).all();
    const sources = rows3.results || [];
    const cronCtx = {
      actorId: "scheduled",
      effectiveId: null,
      isSuper: false,
      legacy: false,
      requestId: `cron-${event?.cron || "manual"}-${Date.now()}`
    };
    try {
      await Promise.resolve().then(() => runVipCardMaintenance(db, cronCtx, env)).catch(() => {
      });
      await Promise.resolve().then(() => runVipExpiryReminders(db, env)).catch(() => {
      });
      await Promise.resolve().then(() => runNodeLifecycle(db, cronCtx, env)).catch(() => {
      });
      // Owner rule (2026-12-05): tier quotas are enforced daily (nodes first, then old links).
      await Promise.resolve().then(async () => {
        const owners = await db.prepare(
          "SELECT DISTINCT user_id AS id FROM source_ownership UNION SELECT DISTINCT owner_user_id FROM convert_links WHERE owner_user_id IS NOT NULL"
        ).all();
        for (const row of owners.results || []) {
          await enforceAdminQuota(db, row.id).catch(() => {
          });
        }
      }).catch(() => {
      });
      // Owner rule (2026-12-07): entitlements past their purge deadline are removed server-side;
      // record an event so the admin console can show "本地清理时间已到".
      await Promise.resolve().then(async () => {
        await db.prepare(
          "INSERT INTO app_card_events(card_id, admin_user_id, action, detail, device_id) " +
          "SELECT card_id, admin_user_id, 'purged', '\u672C\u5730\u6E05\u7406\u65F6\u95F4\u5DF2\u5230', device_id FROM app_entitlements " +
          "WHERE purge_at IS NOT NULL AND datetime(purge_at) <= datetime('now') " +
          "AND (status = 'revoked' OR datetime(expires_at) <= datetime('now'))"
        ).run().catch(() => {});
        await db.prepare(
          "DELETE FROM app_entitlements WHERE purge_at IS NOT NULL AND datetime(purge_at) <= datetime('now') " +
          "AND (status = 'revoked' OR datetime(expires_at) <= datetime('now'))"
        ).run().catch(() => {});
      }).catch(() => {
      });
      // Owner rule (2026-12-06): deleted APP cards are purged after 15 days.
      await Promise.resolve().then(async () => {
        await db.prepare(
          "DELETE FROM app_card_group_mappings WHERE card_id IN (SELECT id FROM app_cards WHERE deleted_at IS NOT NULL AND datetime(deleted_at) <= datetime('now','-15 days'))"
        ).run();
        await db.prepare(
          "DELETE FROM app_cards WHERE deleted_at IS NOT NULL AND datetime(deleted_at) <= datetime('now','-15 days')"
        ).run();
      }).catch(() => {
      });
      // Owner rule (2026-12-05): recycle-bin items older than 7 days are hard-deleted here.
      await Promise.resolve().then(async () => {
        await db.prepare(
          "DELETE FROM convert_links WHERE deleted_at IS NOT NULL AND datetime(deleted_at) <= datetime('now','-7 days')"
        ).run();
        await db.prepare(
          "DELETE FROM convert_payloads WHERE hash NOT IN (SELECT payload_hash FROM convert_links WHERE payload_hash IS NOT NULL)"
        ).run();
      }).catch(() => {
      });
      await Promise.resolve().then(() => runAccountLifecycle(db, env)).catch(() => {
      });
      await Promise.resolve().then(() => runEntitlementMaintenance(db)).catch(() => {
      });
      // Owner rule (2026-12-06): automatic sync is on by default and runs at most once per
      // 24 hours per source (the query above already carries last_attempt_at). Set CRON_SYNC=0
      // to switch the automatic run off; manual sync in the console is unaffected.
      if (String(env.CRON_SYNC || "1") !== "0" && sources.length) {
        const cutoff = Date.now() - 24 * 3600 * 1000;
        const due = sources.filter((row) => {
          if (!row.last_attempt_at) return true;
          const t = Date.parse(String(row.last_attempt_at).replace(" ", "T") + "Z");
          return !Number.isFinite(t) || t <= cutoff;
        });
        if (due.length) {
          const run = await runSync(db, due, { actorUserId: null, triggerKind: "scheduled", ctx: cronCtx, env });
          await db.prepare("INSERT INTO admin_audit(action, detail) VALUES('nodes.sync.scheduled', ?)").bind(JSON.stringify({ due: due.length, total: run.total, success: run.success, failed: run.failed, busy: run.busy })).run().catch(() => {
          });
        }
      }
    } catch {
    }
  }
};
export {
  Worker_default as default
};
//# sourceMappingURL=Worker.js.map
