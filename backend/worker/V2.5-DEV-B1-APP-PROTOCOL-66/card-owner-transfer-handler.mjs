const HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
};

function reply(status, body) {
  return new Response(JSON.stringify(body), { status, headers: HEADERS });
}

export function createCardOwnerTransferHandler({ service, resolveSession }) {
  if (!service || typeof service.transfer !== "function" ||
      typeof resolveSession !== "function") {
    throw new TypeError("CARD_OWNER_TRANSFER_HANDLER_DEPENDENCIES_REQUIRED");
  }

  return async function handle(request) {
    const match = new URL(request.url).pathname.match(
      /^\/api\/super\/app-cards\/([A-Za-z0-9_-]{1,128})\/transfer-owner$/,
    );
    if (!match || request.method !== "POST") {
      return reply(404, { ok: false, code: "NOT_FOUND" });
    }

    let session;
    try { session = await resolveSession(request); }
    catch { return reply(401, { ok: false, code: "UNAUTHENTICATED" }); }
    if (!session || session.isSuperAdmin !== true || session.legacy === true ||
        session.actorId !== session.effectiveId ||
        !/^[A-Za-z0-9_-]{1,128}$/.test(session.actorId || "") ||
        typeof session.requestId !== "string" || !session.requestId.trim()) {
      return reply(403, { ok: false, code: "SUPER_ADMIN_SELF_SESSION_REQUIRED" });
    }

    let body;
    try {
      const raw = await request.text();
      if (new TextEncoder().encode(raw).byteLength > 4096) {
        return reply(413, { ok: false, code: "REQUEST_TOO_LARGE" });
      }
      body = JSON.parse(raw);
    } catch {
      return reply(400, { ok: false, code: "INVALID_JSON" });
    }
    if (!body || Object.keys(body).length !== 1 ||
        !Object.hasOwn(body, "target_admin_id") ||
        !/^[A-Za-z0-9_-]{1,128}$/.test(body.target_admin_id || "")) {
      return reply(400, { ok: false, code: "INVALID_TARGET_ADMIN" });
    }

    const idempotencyKey = request.headers.get("idempotency-key")?.trim() || "";
    if (!/^[A-Za-z0-9._:-]{8,128}$/.test(idempotencyKey)) {
      return reply(400, { ok: false, code: "IDEMPOTENCY_KEY_REQUIRED" });
    }

    let result;
    try {
      result = await service.transfer({
        actorId: session.actorId,
        cardId: match[1],
        toAdminId: body.target_admin_id,
        idempotencyKey,
        requestId: session.requestId,
      });
    } catch {
      return reply(503, { ok: false, code: "CARD_OWNER_TRANSFER_UNAVAILABLE" });
    }
    return reply(result.ok ? 200 : result.status || 409, result);
  };
}
