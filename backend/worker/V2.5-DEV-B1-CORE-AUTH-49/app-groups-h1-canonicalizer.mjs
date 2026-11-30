const DOMAIN = "starjump.app.groups.h1";
const VERSION = 1;
const MAX_SAFE_INTEGER = Number.MAX_SAFE_INTEGER;
const ID_PATTERN = /^[A-Za-z0-9_-]{1,80}$/;
const MODES = new Set(["public", "assigned", "card", "free"]);
const HEX = "0123456789abcdef";

function requireId(value, label) {
  const match = typeof value === "string" ? ID_PATTERN.exec(value) : null;
  if (!match || match[0] !== value) {
    throw new TypeError(`H1_INVALID_ID:${label}`);
  }
  return value;
}

function requireString(value, label, { nonblank = false, noWhitespace = false } = {}) {
  if (typeof value !== "string") throw new TypeError(`H1_INVALID_STRING:${label}`);
  assertWellFormedUnicode(value);
  if (nonblank && value.trim().length === 0) throw new TypeError(`H1_BLANK_STRING:${label}`);
  if (noWhitespace && /\s/u.test(value)) throw new TypeError(`H1_WHITESPACE_STRING:${label}`);
  return value;
}

function assertWellFormedUnicode(value) {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      if (i + 1 >= value.length) throw new TypeError("H1_UNPAIRED_SURROGATE");
      const next = value.charCodeAt(i + 1);
      if (next < 0xdc00 || next > 0xdfff) throw new TypeError("H1_UNPAIRED_SURROGATE");
      i += 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      throw new TypeError("H1_UNPAIRED_SURROGATE");
    }
  }
}

function compareAscii(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function sortedIds(values, label) {
  if (!Array.isArray(values)) throw new TypeError(`H1_INVALID_ID_ARRAY:${label}`);
  const seen = new Set();
  for (const value of values) {
    requireId(value, label);
    if (seen.has(value)) throw new TypeError(`H1_DUPLICATE_ID:${label}`);
    seen.add(value);
  }
  return [...values].sort(compareAscii);
}

function optionalString(object, key) {
  const value = object[key];
  if (value === undefined || value === null) return null;
  return requireString(value, key);
}

function quote(value) {
  assertWellFormedUnicode(value);
  let out = '"';
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    switch (code) {
      case 0x22: out += '\\"'; break;
      case 0x5c: out += "\\\\"; break;
      case 0x08: out += "\\b"; break;
      case 0x09: out += "\\t"; break;
      case 0x0a: out += "\\n"; break;
      case 0x0c: out += "\\f"; break;
      case 0x0d: out += "\\r"; break;
      default:
        if (code < 0x20) {
          out += `\\u00${HEX[(code >>> 4) & 0x0f]}${HEX[code & 0x0f]}`;
        } else {
          out += value[i];
        }
    }
  }
  return out + '"';
}

function nullableString(value) {
  return value === null ? "null" : quote(value);
}

function canonicalNode(node) {
  if (!node || typeof node !== "object" || Array.isArray(node)) {
    throw new TypeError("H1_INVALID_NODE");
  }
  const id = requireId(node.id, "node.id");
  const name = optionalString(node, "name");
  const protocol = optionalString(node, "protocol");
  const server = optionalString(node, "server");
  const sourceName = optionalString(node, "source_name");
  const tier = optionalString(node, "tier");
  const portValue = node.port;
  const port = portValue === undefined || portValue === null ? null : portValue;
  if (port !== null && (!Number.isSafeInteger(port) || port < 1 || port > 65535)) {
    throw new TypeError("H1_INVALID_NODE_PORT");
  }
  const uri = requireString(node.uri, "node.uri", { nonblank: true, noWhitespace: true });
  if (name !== null && name.trim().length === 0) throw new TypeError("H1_BLANK_NODE_NAME");
  if (protocol !== null && protocol.trim().length === 0) throw new TypeError("H1_BLANK_NODE_PROTOCOL");
  if (server !== null && server.trim().length === 0) throw new TypeError("H1_BLANK_NODE_SERVER");
  return { id, name, port, protocol, server, sourceName, tier, uri };
}

function canonicalGroup(group, rootAdmin) {
  if (!group || typeof group !== "object" || Array.isArray(group)) {
    throw new TypeError("H1_INVALID_GROUP");
  }
  const id = requireId(group.id, "group.id");
  const adminId = requireId(group.admin_user_id, "group.admin_user_id");
  if (adminId !== rootAdmin) throw new TypeError("H1_CROSS_ADMIN_GROUP");
  const name = requireString(group.name, "group.name", { nonblank: true });
  if (!MODES.has(group.mode)) throw new TypeError("H1_INVALID_GROUP_MODE");
  if (group.locked !== true || group.free !== (group.mode === "free")) {
    throw new TypeError("H1_INVALID_GROUP_LOCK_FREE");
  }
  if (group.nodes_complete === false) throw new TypeError("H1_INCOMPLETE_GROUP_NODES");
  if (!Array.isArray(group.nodes)) throw new TypeError("H1_INVALID_NODES");
  const nodeIds = new Set();
  const nodes = group.nodes.map(canonicalNode);
  for (const node of nodes) {
    if (nodeIds.has(node.id)) throw new TypeError("H1_DUPLICATE_NODE_ID");
    nodeIds.add(node.id);
  }
  nodes.sort((a, b) => compareAscii(a.id, b.id));
  return {
    id,
    adminId,
    name,
    mode: group.mode,
    locked: group.locked,
    free: group.free,
    cardIds: sortedIds(group.card_ids, "card_ids"),
    entitlementIds: sortedIds(group.entitlement_ids, "entitlement_ids"),
    nodes,
  };
}

/**
 * Return canonical UTF-8 bytes for one admin catalog using the constrained
 * RFC 8785/JCS profile defined in H1-CANONICALIZATION-PROFILE-CANDIDATE-v1.
 * Completeness/URI parser gates must run before this pure projection.
 */
export function canonicalizeH1Catalog(catalog) {
  if (!catalog || typeof catalog !== "object" || Array.isArray(catalog)) {
    throw new TypeError("H1_INVALID_CATALOG");
  }
  const adminId = requireId(catalog.admin_user_id, "admin_user_id");
  const generation = catalog.generation;
  if (!Number.isSafeInteger(generation) || generation < 0 || generation > MAX_SAFE_INTEGER) {
    throw new TypeError("H1_INVALID_GENERATION");
  }
  if (!Array.isArray(catalog.groups)) throw new TypeError("H1_INVALID_GROUPS");
  const groups = catalog.groups.map(group => canonicalGroup(group, adminId));
  if (groups.filter(group => group.free).length > 1) throw new TypeError("H1_MULTIPLE_FREE_GROUPS");
  const groupIds = new Set();
  for (const group of groups) {
    if (groupIds.has(group.id)) throw new TypeError("H1_DUPLICATE_GROUP_ID");
    groupIds.add(group.id);
  }
  if (groups.filter(group => group.free).length > 1) {
    throw new TypeError("H1_MULTIPLE_FREE_GROUPS");
  }
  groups.sort((a, b) => compareAscii(a.id, b.id));

  const groupJson = groups.map(group => {
    const nodesJson = group.nodes.map(node =>
      "{" +
      '"id":' + quote(node.id) + "," +
      '"name":' + nullableString(node.name) + "," +
      '"port":' + (node.port === null ? "null" : String(node.port)) + "," +
      '"protocol":' + nullableString(node.protocol) + "," +
      '"server":' + nullableString(node.server) + "," +
      '"source_name":' + nullableString(node.sourceName) + "," +
      '"tier":' + nullableString(node.tier) + "," +
      '"uri":' + quote(node.uri) +
      "}"
    ).join(",");
    return "{" +
      '"admin_user_id":' + quote(group.adminId) + "," +
      '"card_ids":[' + group.cardIds.map(quote).join(",") + "]," +
      '"entitlement_ids":[' + group.entitlementIds.map(quote).join(",") + "]," +
      '"free":' + String(group.free) + "," +
      '"id":' + quote(group.id) + "," +
      '"locked":' + String(group.locked) + "," +
      '"mode":' + quote(group.mode) + "," +
      '"name":' + quote(group.name) + "," +
      '"nodes":[' + nodesJson + "]" +
      "}";
  }).join(",");

  const canonicalJson =
    "{" +
    '"admin_user_id":' + quote(adminId) + "," +
    '"domain":' + quote(DOMAIN) + "," +
    '"generation":' + String(generation) + "," +
    '"groups":[' + groupJson + "]," +
    '"version":' + String(VERSION) +
    "}";
  return new TextEncoder().encode(canonicalJson);
}

export async function sha256Hex(bytes) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
}
