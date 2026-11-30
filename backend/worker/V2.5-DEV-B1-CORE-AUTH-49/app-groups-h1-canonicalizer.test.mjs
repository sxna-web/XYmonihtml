import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { canonicalizeH1Catalog, sha256Hex } from "./app-groups-h1-canonicalizer.mjs";

async function fixture(name) {
  return JSON.parse(await readFile(new URL(`./fixtures/h1-v1/${name}.json`, import.meta.url), "utf8"));
}

function hex(bytes) {
  return Buffer.from(bytes).toString("hex");
}

test("H1-06/H1-07 are a verified permutation pair with identical canonical bytes and SHA", async () => {
  const vectorA = await fixture("H1-06");
  const vectorB = await fixture("H1-07");
  const bytesA = canonicalizeH1Catalog(vectorA.input);
  const bytesB = canonicalizeH1Catalog(vectorB.input);
  assert.deepEqual(bytesA, bytesB);
  const hashA = await sha256Hex(bytesA);
  const hashB = await sha256Hex(bytesB);
  assert.equal(vectorA.status, "verified");
  assert.equal(vectorA.canonicalization_version, "h1-jcs-v1");
  assert.equal(hex(bytesA), vectorA.expected_canonical_bytes_hex);
  assert.equal(hashA, vectorA.expected_sha256);
  assert.equal(vectorB.expected_canonical_bytes_hex, vectorA.expected_canonical_bytes_hex);
  assert.equal(vectorB.expected_sha256, vectorA.expected_sha256);
  assert.equal(hashA, hashB);
  assert.match(hashA, /^[a-f0-9]{64}$/);
  console.log(`H1_VECTOR H1-06 ${hex(bytesA)} ${hashA}`);
  console.log(`H1_VECTOR H1-07 ${hex(bytesB)} ${hashB}`);
});

test("verified H1-01 through H1-05 fixtures match canonical bytes and SHA", async () => {
  const ids = ["H1-01", "H1-02", "H1-03", "H1-04", "H1-05"];
  const outputs = new Map();
  for (const id of ids) {
    const vector = await fixture(id);
    const bytes = canonicalizeH1Catalog(vector.input);
    const hash = await sha256Hex(bytes);
    const bytesHex = hex(bytes);
    assert.equal(vector.status, "verified", `${id} status`);
    assert.equal(vector.canonicalization_version, "h1-jcs-v1", `${id} canonicalization version`);
    assert.equal(bytesHex, vector.expected_canonical_bytes_hex, `${id} canonical bytes`);
    assert.equal(hash, vector.expected_sha256, `${id} SHA-256`);
    outputs.set(id, bytes);
    console.log(`H1_VECTOR_VERIFIED ${id} ${bytesHex} ${hash}`);
  }
  assert.notDeepEqual(outputs.get("H1-01"), outputs.get("H1-04"));
  assert.match(new TextDecoder().decode(outputs.get("H1-05")), /"mode":"free"/);
});

test("H1 canonical root and nested objects use the fixed JCS key set", async () => {
  const input = (await fixture("H1-06")).input;
  const text = new TextDecoder().decode(canonicalizeH1Catalog(input));
  const root = JSON.parse(text);
  assert.deepEqual(Object.keys(root), ["admin_user_id", "domain", "generation", "groups", "version"]);
  assert.equal(root.domain, "starjump.app.groups.h1");
  assert.equal(root.version, 1);
  assert.deepEqual(Object.keys(root.groups[0]), [
    "admin_user_id", "card_ids", "entitlement_ids", "free", "id", "locked", "mode", "name", "nodes",
  ]);
  assert.deepEqual(Object.keys(root.groups[0].nodes[0]), [
    "id", "name", "port", "protocol", "server", "source_name", "tier", "uri",
  ]);
});

test("unknown response properties do not enter the H1 whitelist projection", async () => {
  const input = structuredClone((await fixture("H1-06")).input);
  const expected = canonicalizeH1Catalog(input);
  input.untrusted_metadata = { request_id: "ignored", unexpected: true };
  input.groups[0].created_at = 123;
  input.groups[0].nodes[0].extra_field = "ignored";
  assert.deepEqual(canonicalizeH1Catalog(input), expected);
});

test("missing and null optional node fields normalize identically", async () => {
  const base = structuredClone((await fixture("H1-06")).input);
  const missing = structuredClone(base);
  const explicitNull = structuredClone(base);
  delete missing.groups[0].nodes[0].source_name;
  explicitNull.groups[0].nodes[0].source_name = null;
  assert.deepEqual(canonicalizeH1Catalog(missing), canonicalizeH1Catalog(explicitNull));
});

test("empty optional string remains distinct from null", async () => {
  const base = structuredClone((await fixture("H1-06")).input);
  const empty = structuredClone(base);
  const nil = structuredClone(base);
  empty.groups[0].nodes[0].source_name = "";
  nil.groups[0].nodes[0].source_name = null;
  assert.notDeepEqual(canonicalizeH1Catalog(empty), canonicalizeH1Catalog(nil));
});

test("JCS string escaping preserves valid Unicode and does not normalize", async () => {
  const input = structuredClone((await fixture("H1-06")).input);
  const value = 'quote" slash/ backslash\\ line\n control\u0001 e\u0301 🚀 \u2028\u2029';
  input.groups[0].nodes[0].source_name = value;
  const bytes = canonicalizeH1Catalog(input);
  const json = new TextDecoder().decode(bytes);
  assert.match(json, /\\n/);
  assert.match(json, /\\u0001/);
  assert.equal(JSON.parse(json).groups[0].nodes[0].source_name, value);
});

test("accepts the maximum safe generation and nullable/minimum/maximum node ports", async () => {
  const base = structuredClone((await fixture("H1-06")).input);
  base.generation = Number.MAX_SAFE_INTEGER;
  base.groups[0].nodes[0].port = null;
  let canonical = new TextDecoder().decode(canonicalizeH1Catalog(base));
  assert.match(canonical, /"generation":9007199254740991/);
  assert.match(canonical, /"port":null/);

  for (const port of [1, 65535]) {
    const input = structuredClone(base);
    input.groups[0].nodes[0].port = port;
    assert.doesNotThrow(() => canonicalizeH1Catalog(input));
  }
});

test("rejects unsafe or non-integer generation values", async () => {
  const base = structuredClone((await fixture("H1-06")).input);
  for (const generation of [Number.MAX_SAFE_INTEGER + 1, -1, 1.5, "12"]) {
    const input = structuredClone(base);
    input.generation = generation;
    assert.throws(() => canonicalizeH1Catalog(input));
  }
});

test("rejects invalid and duplicate card/entitlement IDs", async () => {
  const base = structuredClone((await fixture("H1-06")).input);
  const invalid = structuredClone(base);
  invalid.groups[0].card_ids = ["bad id"];
  assert.throws(() => canonicalizeH1Catalog(invalid));
  const trailingLineBreak = structuredClone(base);
  trailingLineBreak.groups[0].card_ids = ["card_a\\n"];
  assert.throws(() => canonicalizeH1Catalog(trailingLineBreak));
  const duplicate = structuredClone(base);
  duplicate.groups[0].entitlement_ids.push(duplicate.groups[0].entitlement_ids[0]);
  assert.throws(() => canonicalizeH1Catalog(duplicate));
});

test("rejects more than one FREE group for an administrator", async () => {
  const input = structuredClone((await fixture("H1-05")).input);
  const second = structuredClone(input.groups[0]);
  second.id = "group_free_2";
  second.nodes[0].id = "node_free_2";
  input.groups.push(second);
  assert.throws(() => canonicalizeH1Catalog(input), /H1_MULTIPLE_FREE_GROUPS/);
});

test("rejects duplicate group/node identity and cross-admin groups", async () => {
  const base = structuredClone((await fixture("H1-06")).input);
  const duplicateGroup = structuredClone(base);
  duplicateGroup.groups.push(structuredClone(duplicateGroup.groups[0]));
  assert.throws(() => canonicalizeH1Catalog(duplicateGroup));
  const duplicateNode = structuredClone(base);
  duplicateNode.groups[0].nodes.push(structuredClone(duplicateNode.groups[0].nodes[0]));
  assert.throws(() => canonicalizeH1Catalog(duplicateNode));
  const crossAdmin = structuredClone(base);
  crossAdmin.groups[0].admin_user_id = "admin_other";
  assert.throws(() => canonicalizeH1Catalog(crossAdmin));
});

test("ECMAScript whitespace-only names and URI whitespace are rejected", async () => {
  const base = structuredClone((await fixture("H1-06")).input);
  const blankGroup = structuredClone(base);
  blankGroup.groups[0].name = "\ufeff";
  assert.throws(() => canonicalizeH1Catalog(blankGroup));
  const blankNode = structuredClone(base);
  blankNode.groups[0].nodes[0].name = "\u00a0";
  assert.throws(() => canonicalizeH1Catalog(blankNode));
  const uriWhitespace = structuredClone(base);
  uriWhitespace.groups[0].nodes[0].uri = "vless://host\ufeff";
  assert.throws(() => canonicalizeH1Catalog(uriWhitespace));
});

test("rejects unpaired surrogate and whitespace URI", async () => {
  const base = structuredClone((await fixture("H1-06")).input);
  const surrogate = structuredClone(base);
  surrogate.groups[0].nodes[0].source_name = "\ud800";
  assert.throws(() => canonicalizeH1Catalog(surrogate), /H1_UNPAIRED_SURROGATE/);
  const whitespaceUri = structuredClone(base);
  whitespaceUri.groups[0].nodes[0].uri = "vless://host with-space";
  assert.throws(() => canonicalizeH1Catalog(whitespaceUri));
});
