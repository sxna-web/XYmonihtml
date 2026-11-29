import test from "node:test";
import assert from "node:assert/strict";
import {
  CARD_GROUP_READ_SQL,
  buildCardGroupReadStatements,
  buildCardGroupReplaceStatements,
  canonicalCardGroupPayload,
} from "./card-group-admin-sql-plan.mjs";

function dbCapture() {
  const calls=[];
  return {
    calls,
    prepare(sql) {
      const item = { sql, binds: [] };
      calls.push(item);
      return { bind(...binds) { item.binds = binds; return item; } };
    },
  };
}

test("read plan scopes card and groups to one admin and never selects redeem code",()=>{
  const db=dbCapture();
  const stmts=buildCardGroupReadStatements(db,{adminId:"admin1",cardId:"card1"});
  assert.equal(stmts.length,3);
  assert.match(db.calls[0].sql,/id = \? AND admin_user_id = \?/);
  assert.match(db.calls[1].sql,/admin_user_id = \? AND mode = 'card'/);
  assert.match(db.calls[2].sql,/admin_user_id = \? AND card_id = \? AND status = 'active'/);
  assert.equal(db.calls.some(x=>/\bcode\b|redeem/i.test(x.sql)),false);
  assert.equal(CARD_GROUP_READ_SQL.card.includes("code"),false);
  assert.match(CARD_GROUP_READ_SQL.history,/admin_user_id = \? AND card_id = \?/);
  assert.match(CARD_GROUP_READ_SQL.history,/created_at < \?/);
  assert.match(CARD_GROUP_READ_SQL.history,/created_at = \? AND event_id < \?/);
  assert.match(CARD_GROUP_READ_SQL.history,/ORDER BY created_at DESC, event_id DESC/);
});

test("replace plan final assertion includes active VIP, card state, owner/mode and CAS",()=>{
  const db=dbCapture();
  const plan=buildCardGroupReplaceStatements(db,{
    adminId:"admin1",actorId:"admin1",idempotencyKey:"idem-key-12345678",requestId:"trace-req-1",cardId:"card1",
    groupIds:["g2","g1"],expectedGroupIds:["old1"],mappingIds:["map-id-1","map-id-2"],
    payloadSha256:"a".repeat(64),beforeJson:'["old1"]',catalogEventIds:["evt-old","evt-new1","evt-new2"],catalogEventIds:["evt-old","evt-new1","evt-new2"],
  });
  assert.ok(plan.length>=7);
  const assertion=db.calls.find(x=>x.sql.includes("admin_vip_activations"));
  assert.match(assertion.sql,/admin_vip_activations/);
  assert.match(assertion.sql,/kind IN \('formal','trial'\)/);
  assert.match(assertion.sql,/status IN \('normal','used'\)/);
  assert.match(assertion.sql,/manual_disabled/);
  assert.match(assertion.sql,/expires_at/);
  assert.match(assertion.sql,/mode = 'card'/);
  assert.match(assertion.sql,/group_id = \?/);
  assert.deepEqual(assertion.binds.slice(0,6),[0,"admin1","card1","admin1","admin1","card1"]);
});

test("direct super-admin bypass is server-bound in the final atomic assertion",()=>{
  const db=dbCapture();
  buildCardGroupReplaceStatements(db,{
    adminId:"admin1",actorId:"admin1",isSuperAdmin:true,idempotencyKey:"idem-super-12345678",requestId:"trace-super",cardId:"card1",
    groupIds:[],expectedGroupIds:[],mappingIds:[],payloadSha256:"e".repeat(64),
  });
  assert.equal(db.calls[0].binds[0],1);
  assert.match(db.calls[0].sql,/\? = 1 OR EXISTS/);
});

test("replace plan uses soft removal, upsert restore and audit in one batch",()=>{
  const db=dbCapture();
  const plan=buildCardGroupReplaceStatements(db,{
    adminId:"admin1",actorId:"admin1",idempotencyKey:"idem-key-12345678",requestId:"trace-req-1",cardId:"card1",
    groupIds:["g1","g2"],expectedGroupIds:[],mappingIds:["map-id-1","map-id-2"],
    payloadSha256:"b".repeat(64),catalogEventIds:["evt-g1","evt-g2"],
  });
  const sql=db.calls.map(x=>x.sql).join("\n");
  assert.match(sql,/status = 'removed'/);
  assert.match(sql,/ON CONFLICT\(admin_user_id, card_id, group_id\) DO UPDATE/);
  assert.match(sql,/removed_at = NULL/);
  assert.match(sql,/INSERT INTO admin_audit_events/);
  assert.match(sql,/INSERT INTO app_card_group_admin_requests/);
  assert.equal(plan.length,13);
  assert.equal(db.calls.filter(x=>x.sql.includes("INSERT INTO app_card_group_mapping_history")).length,2);
  assert.equal(db.calls.filter(x=>x.sql.includes("INSERT INTO app_admin_catalog_events")).length,2);
});

test("empty replacement soft-removes every active mapping without empty IN()",()=>{
  const db=dbCapture();
  buildCardGroupReplaceStatements(db,{
    adminId:"admin1",actorId:"admin1",idempotencyKey:"idem-key-22345678",requestId:"trace-req-2",cardId:"card1",
    groupIds:[],expectedGroupIds:["g1"],mappingIds:[],
    payloadSha256:"c".repeat(64),catalogEventIds:["evt-g1"],
  });
  const update=db.calls.find(x=>x.sql.startsWith("UPDATE app_card_group_mappings"));
  assert.ok(update);
  assert.doesNotMatch(update.sql,/NOT IN\s*\(\s*\)/);
});

test("duplicate request is guarded by unique insert and changes assertion",()=>{
  const db=dbCapture();
  buildCardGroupReplaceStatements(db,{
    adminId:"admin1",actorId:"admin1",idempotencyKey:"idem-key-32345678",requestId:"trace-req-3",cardId:"card1",
    groupIds:[],expectedGroupIds:[],mappingIds:[],
    payloadSha256:"d".repeat(64),
  });
  assert.match(db.calls[1].sql,/ON CONFLICT\(admin_user_id, idempotency_key\) DO NOTHING/);
  assert.match(db.calls[2].sql,/changes\(\) = 1/);
  assert.equal(db.calls[1].binds[1], "idem-key-32345678");
  const audit = db.calls.find(x => x.sql.startsWith("INSERT INTO admin_audit_events"));
  assert.equal(audit.binds[3], "trace-req-3");
});


test("CARD mapping replacement appends admin-scoped catalog events in the same batch",()=>{
  const db=dbCapture();
  const plan=buildCardGroupReplaceStatements(db,{
    adminId:"admin1",actorId:"admin1",idempotencyKey:"idem-event-12345678",requestId:"trace-event",cardId:"card1",
    groupIds:["g2"],expectedGroupIds:["g1"],mappingIds:["map-g2"],
    catalogEventIds:["evt-g1","evt-g2"],payloadSha256:"f".repeat(64),
  });
  const events=db.calls.filter(x=>x.sql.includes("INSERT INTO app_admin_catalog_events"));
  assert.equal(events.length,2);
  assert.match(events[0].sql,/current_generation \+ 1/);
  assert.match(events[0].sql,/'upsert', 'group'/);
  assert.deepEqual(events[0].binds,["evt-g1","g1",JSON.stringify({reason:"card_group_mapping_changed",card_id:"card1",mapped:false}),"admin1"]);
  assert.deepEqual(events[1].binds,["evt-g2","g2",JSON.stringify({reason:"card_group_mapping_changed",card_id:"card1",mapped:true}),"admin1"]);
  assert.ok(plan.indexOf(events[0]) < db.calls.findIndex(x=>x.sql.startsWith("INSERT INTO admin_audit_events")));
});

test("unchanged CARD mapping snapshot emits no catalog generation event",()=>{
  const db=dbCapture();
  buildCardGroupReplaceStatements(db,{
    adminId:"admin1",actorId:"admin1",idempotencyKey:"idem-same-12345678",requestId:"trace-same",cardId:"card1",
    groupIds:["g1"],expectedGroupIds:["g1"],mappingIds:["map-g1"],
    catalogEventIds:[],payloadSha256:"1".repeat(64),
  });
  assert.equal(db.calls.some(x=>x.sql.includes("app_admin_catalog_events")),false);
});

test("canonical payload is stable independent of selection order",()=>{
  assert.equal(
    canonicalCardGroupPayload("card1",["g2","g1"]),
    canonicalCardGroupPayload("card1",["g1","g2"]),
  );
});

test("invalid scope, duplicate IDs and malformed digest fail closed",()=>{
  const db=dbCapture();
  assert.throws(()=>buildCardGroupReadStatements(db,{adminId:"",cardId:"card1"}));
  assert.throws(()=>buildCardGroupReplaceStatements(db,{
    adminId:"admin1",actorId:"admin1",idempotencyKey:"idem-invalid-12345678",requestId:"trace-invalid",cardId:"card1",
    groupIds:["g1","g1"],expectedGroupIds:[],mappingIds:["map-1","map-2"],payloadSha256:"a".repeat(64),
  }));
  assert.throws(()=>buildCardGroupReplaceStatements(db,{
    adminId:"admin1",actorId:"admin1",idempotencyKey:"idem-invalid-12345678",requestId:"trace-invalid",cardId:"card1",
    groupIds:[],expectedGroupIds:[],mappingIds:[],payloadSha256:"not-a-hash",
  }));
});

test("replace SQL plan binds delegated actor and scope for final batch guard", () => {
  const db = {
    prepare: (sql) => ({
      sql,
      binds: [],
      bind(...binds) {
        this.binds = binds;
        return this;
      },
    }),
  };
  const statements = buildCardGroupReplaceStatements(db, {
    adminId: "admin1",
    actorId: "super1",
    scopeId: "scope-1",
    idempotencyKey: "idem-scope-12345678",
    requestId: "trace-scope",
    cardId: "card1",
    groupIds: ["g1"],
    expectedGroupIds: [],
    mappingIds: ["map-id-1"],
    payloadSha256: "a".repeat(64),
    catalogEventIds: ["evt-g1"],
  });
  assert.match(statements[0].sql, /admin_user_scopes/);
  assert.ok(statements[0].binds.includes("scope-1"));
  assert.ok(statements[0].binds.includes("super1"));
});


test("mapping history and catalog events include only changed card-group pairs",()=>{
  const db=dbCapture();
  buildCardGroupReplaceStatements(db,{
    adminId:"admin1",actorId:"admin1",idempotencyKey:"idem-delta-12345678",requestId:"trace-delta",cardId:"card1",
    groupIds:["g2","g3"],expectedGroupIds:["g1","g2"],mappingIds:["map-g2","map-g3"],
    payloadSha256:"2".repeat(64),catalogEventIds:["evt-g1","evt-g3"],historyEventIds:["hist-g1","hist-g3"],
  });
  const history=db.calls.filter(x=>x.sql.includes("INSERT INTO app_card_group_mapping_history"));
  const catalog=db.calls.filter(x=>x.sql.includes("INSERT INTO app_admin_catalog_events"));
  assert.equal(history.length,2);
  assert.deepEqual(history.map(x=>x.binds[3]),["g1","g3"]);
  assert.deepEqual(history.map(x=>x.binds[4]),["mapping_removed","mapping_added"]);
  assert.equal(catalog.length,2);
});
