import test from "node:test";
import assert from "node:assert/strict";
import {
  buildCardOwnerTransferStatements,
  canonicalCardOwnerTransferPayload,
} from "./card-owner-transfer-sql-plan.mjs";

function capture() {
  const calls=[];
  return {calls,prepare(sql){const x={sql,binds:[]};calls.push(x);return {bind(...binds){x.binds=binds;return x;}};}};
}
const base={
  actorId:"super1",fromAdminId:"old1",toAdminId:"new1",cardId:"card1",
  requestId:"req-transfer-1",idempotencyKey:"transfer-key-1234",
  payloadSha256:"a".repeat(64),
  activeMappings:[
    {admin_user_id:"old1",card_id:"card1",group_id:"g1",status:"active"},
    {admin_user_id:"old1",card_id:"card1",group_id:"g2",status:"active"},
  ],
  historyEventIds:["hist-g1","hist-g2"],catalogEventIds:["evt-g1","evt-g2"],
};

test("transfer plan removes old mappings, appends history/upsert events, changes owner and audits in one ordered batch",()=>{
  const db=capture();const p=buildCardOwnerTransferStatements(db,base);const sql=db.calls.map(x=>x.sql);
  const indexOf=x=>sql.findIndex(s=>s.startsWith(x));
  const request=indexOf("INSERT INTO app_card_owner_transfer_requests");
  const remove=indexOf("UPDATE app_card_group_mappings");
  const history=indexOf("INSERT INTO app_card_group_mapping_history");
  const catalog=indexOf("INSERT INTO app_admin_catalog_events");
  const owner=indexOf("UPDATE app_cards");
  const audit=indexOf("INSERT INTO admin_audit_events");
  assert.ok(request>0&&remove>request&&history>remove&&tombstone>history&&owner>catalog&&audit>owner);
  assert.equal(db.calls.filter(x=>x.sql.startsWith("INSERT INTO app_card_group_mapping_history")).length,2);
  assert.equal(db.calls.filter(x=>x.sql.startsWith("INSERT INTO app_admin_catalog_events")).length,2);
  assert.match(db.calls[catalog].sql,/'upsert', 'group'/);
  assert.match(db.calls[tombstone].sql,/unixepoch\(\) \+ 86400/);
  assert.deepEqual(db.calls[remove].binds,["old1","card1"]);
  assert.deepEqual(db.calls[owner].binds,["new1","card1","old1"]);
  assert.equal(p.length,12);
});

test("zero active mappings transfers owner without fake history or catalog generation",()=>{
  const db=capture();
  const p=buildCardOwnerTransferStatements(db,{...base,activeMappings:[],historyEventIds:[],catalogEventIds:[]});
  assert.equal(db.calls.some(x=>x.sql.includes("app_card_group_mapping_history")),false);
  assert.equal(db.calls.some(x=>x.sql.includes("app_admin_catalog_events")),false);
  assert.equal(db.calls.some(x=>x.sql.includes("UPDATE app_cards")),true);
  assert.equal(p.length,6);
});

test("final guard pins source owner, active destination VIP, exact mapping snapshot and cross-owner contamination",()=>{
  const db=capture();buildCardOwnerTransferStatements(db,base);
  const guard=db.calls[0];
  assert.match(guard.sql,/c\.admin_user_id = \?/);
  assert.match(guard.sql,/u\.role = 'user' AND u\.status = 'active'/);
  assert.match(guard.sql,/admin_vip_activations/);
  assert.match(guard.sql,/m\.admin_user_id = \? AND m\.card_id = \? AND m\.group_id = \? AND m\.status = 'active'/);
  assert.match(guard.sql,/m\.admin_user_id <> \?/);
  assert.deepEqual(guard.binds.slice(0,6),["card1","old1","new1","new1","old1","card1"]);
});

test("history events retain original admin owner and exact before/after mapping provenance",()=>{
  const db=capture();buildCardOwnerTransferStatements(db,base);
  const h=db.calls.filter(x=>x.sql.startsWith("INSERT INTO app_card_group_mapping_history"));
  assert.deepEqual(h[0].binds.slice(0,7),["hist-g1","old1","card1","g1","super1","req-transfer-1",JSON.stringify({active_group_ids:["g1","g2"],group_id:"g1",mapped:true})]);
  assert.equal(JSON.parse(h[0].binds[7]).mapped,false);
  assert.equal(h[0].binds[1],"old1");
});

test("catalog upserts are old-admin scoped and revoke only this card mapping",()=>{
  const db=capture();buildCardOwnerTransferStatements(db,base);
  const e=db.calls.filter(x=>x.sql.startsWith("INSERT INTO app_admin_catalog_events"));
  assert.equal(e[0].binds[1],"g1");
  assert.deepEqual(JSON.parse(e[0].binds[2]),{reason:"card_owner_transferred",card_id:"card1",mapped:false,new_admin_user_id:"new1"});
  assert.equal(e[0].binds[3],"old1");
  assert.match(e[0].sql,/'upsert', 'group'/);
  assert.doesNotMatch(e[0].sql,/delete_after/);
});

test("invalid mappings, duplicate IDs, same owner and missing event IDs fail closed",()=>{
  const db=capture();
  assert.throws(()=>buildCardOwnerTransferStatements(db,{...base,fromAdminId:"new1"}));
  assert.throws(()=>buildCardOwnerTransferStatements(db,{...base,activeMappings:[...base.activeMappings,base.activeMappings[0]]}));
  assert.throws(()=>buildCardOwnerTransferStatements(db,{...base,historyEventIds:["one"]}));
  assert.throws(()=>buildCardOwnerTransferStatements(db,{...base,activeMappings:[{...base.activeMappings[0],admin_user_id:"other"}]}));
});

test("canonical owner-transfer digest is stable and includes both owners",()=>{
  assert.equal(
    canonicalCardOwnerTransferPayload("card1","old1","new1"),
    JSON.stringify({cardId:"card1",fromAdminId:"old1",toAdminId:"new1",operation:"owner_transfer"}),
  );
  assert.notEqual(canonicalCardOwnerTransferPayload("card1","old1","new1"),
    canonicalCardOwnerTransferPayload("card1","old1","other"));
});
