import test from "node:test";
import assert from "node:assert/strict";
import { buildCardOwnerTransferStatements, canonicalOwnerTransferPayload } from "./card-owner-transfer-sql-plan.mjs";
import { createCardOwnerTransferAdapter } from "./card-owner-transfer-d1-adapter.mjs";

function planDb() {
  const calls=[];
  return {
    calls,
    prepare(sql) {
      return { sql, binds: [], bind(...binds) { this.binds=binds; calls.push({sql,binds}); return this; } };
    },
  };
}

test("canonical payload is stable and rejects invalid identifiers", () => {
  assert.equal(canonicalOwnerTransferPayload("card_1","admin_2"), '{"cardId":"card_1","targetAdminId":"admin_2"}');
  assert.throws(() => canonicalOwnerTransferPayload("bad/id","admin_2"));
});

test("SQL plan orders mapping revoke/history/catalog before owner and entitlement transfer", () => {
  const db=planDb();
  const statements=buildCardOwnerTransferStatements(db,{
    actorId:"root1",sessionId:"session1",requestId:"req_123",idempotencyKey:"transfer-123",
    payloadSha256:"a".repeat(64),
    responseJson:JSON.stringify({ok:true,cardId:"card1",oldAdminId:"old1",newAdminId:"new1",entitlementCount:1,revokedMappingCount:1,requestId:"req_123"}),
    cardId:"card1",oldAdminId:"old1",targetAdminId:"new1",
    expectedCardStatus:"used",expectedManualDisabled:0,expectedCardExpiresAt:"2099-01-01",
    entitlements:[{id:"ent1",admin_user_id:"old1",device_id:"device1",starts_at:"2026-01-01",expires_at:"2027-01-01",purge_at:"2027-01-02",status:"active"}],
    mappings:[{id:"map1",card_id:"card1",admin_user_id:"old1",group_id:"group1",group_admin_user_id:"old1",mode:"card"}],
    historyEventIds:["hist1"],catalogEventIds:["event1"],
  });
  const sql=statements.map(x=>x.sql || "").join("\n");
  const revoke=sql.indexOf("SET status='removed'");
  const history=sql.indexOf("INSERT INTO app_card_group_mapping_history");
  const catalog=sql.indexOf("INSERT INTO app_admin_catalog_events");
  const card=sql.indexOf("UPDATE app_cards SET admin_user_id");
  const entitlement=sql.indexOf("UPDATE app_entitlements SET admin_user_id");
  const audit=sql.indexOf("INSERT INTO admin_audit_events");
  assert.ok(revoke>=0 && history>revoke && catalog>history && card>catalog && entitlement>card && audit>entitlement);
  assert.match(sql,/app_users u WHERE u\.id = \? AND u\.status='active'/);
  assert.match(sql,/user_sessions s/);
  assert.match(sql,/acting_as_user_id IS NULL/);
  assert.match(sql,/actor\.role='super_admin' AND actor\.status='active'/);
  assert.match(sql,/app_card_group_mapping_history/);
  assert.match(sql,/app_admin_catalog_events/);
  assert.match(sql,/app_card_owner_transfer_requests/);
  assert.doesNotMatch(sql,/app_free_grants/i);
  assert.doesNotMatch(sql,/SET (?:device_id|expires_at|starts_at|purge_at|id)\s*=/i);
});

function fakeDb({request=null,card=null,target=null,entitlements=[],mappings=[],batchError=false}={}) {
  const calls=[];
  const db={
    calls,
    prepare(sql) {
      const stmt={sql,binds:[],bind(...values){this.binds=values;return this;},
        async first(){
          calls.push(["first",sql,this.binds]);
          if(sql.includes("app_card_owner_transfer_requests"))return request;
          if(sql.includes("FROM app_cards"))return card;
          if(sql.includes("FROM app_users"))return target;
          return null;
        },
        async all(){
          calls.push(["all",sql,this.binds]);
          if(sql.includes("sqlite_master"))return {results:[
            "app_cards","app_users","user_sessions","app_entitlements","app_groups","app_card_group_mappings",
            "app_card_group_mapping_history","app_admin_catalog_state","app_admin_catalog_events",
            "app_card_owner_transfer_requests","admin_audit_events",
          ].map(name=>({name}))};
          if(sql.includes("FROM app_entitlements"))return {results:entitlements};
          if(sql.includes("FROM app_card_group_mappings"))return {results:mappings};
          return {results:[]};
        },
      }; return stmt;
    },
    async batch(statements){
      calls.push(["batch",statements]);
      if(batchError)throw new Error("simulated atomic batch failure");
      return [{results:[]},{results:[{id:"card1",admin_user_id:"new1",entitlement_count:entitlements.length}]}];
    },
  };
  return db;
}

const base={
  card:{id:"card1",admin_user_id:"old1",status:"used",manual_disabled:0,expires_at:"2099-01-01",is_expired:0},
  target:{id:"new1",status:"active"},
  entitlements:[{id:"ent1",admin_user_id:"old1",device_id:"device1",starts_at:"2026-01-01",expires_at:"2027-01-01",purge_at:"2027-01-02",status:"active"}],
  mappings:[{id:"map1",card_id:"card1",admin_user_id:"old1",group_id:"group1",status:"active",group_admin_user_id:"old1",mode:"card"}],
};

test("adapter requires a direct session identifier", async () => {
  const db=fakeDb(base);
  const result=await createCardOwnerTransferAdapter({db}).transfer({
    actorId:"root1",requestId:"req_123",idempotencyKey:"transfer-123",cardId:"card1",targetAdminId:"new1",
  });
  assert.equal(result.code,"INVALID_CARD_OWNER_TRANSFER");
  assert.equal(db.calls.some(x=>x[0]==="batch"),false);
});

test("adapter accepts used card and returns committed transfer result", async () => {
  const db=fakeDb(base);
  const adapter=createCardOwnerTransferAdapter({db});
  const result=await adapter.transfer({actorId:"root1",sessionId:"session1",requestId:"req_123",idempotencyKey:"transfer-123",cardId:"card1",targetAdminId:"new1"});
  assert.equal(result.ok,true);
  assert.equal(result.oldAdminId,"old1");
  assert.equal(result.newAdminId,"new1");
  assert.equal(result.entitlementCount,1);
  assert.equal(result.revokedMappingCount,1);
  const batch=db.calls.find(x=>x[0]==="batch")[1];
  assert.ok(batch.length>8);
});

test("adapter rejects inactive target before any write", async () => {
  const db=fakeDb({...base,target:{id:"new1",status:"disabled"}});
  const result=await createCardOwnerTransferAdapter({db}).transfer({
    actorId:"root1",sessionId:"session1",requestId:"req_123",idempotencyKey:"transfer-123",cardId:"card1",targetAdminId:"new1",
  });
  assert.equal(result.code,"TARGET_ADMIN_NOT_ACTIVE");
  assert.equal(db.calls.some(x=>x[0]==="batch"),false);
});

test("adapter fails closed on entitlement owner mismatch", async () => {
  const db=fakeDb({...base,entitlements:[{...base.entitlements[0],admin_user_id:"other"}]});
  const result=await createCardOwnerTransferAdapter({db}).transfer({
    actorId:"root1",sessionId:"session1",requestId:"req_123",idempotencyKey:"transfer-123",cardId:"card1",targetAdminId:"new1",
  });
  assert.equal(result.code,"CARD_ENTITLEMENT_OWNER_MISMATCH");
  assert.equal(db.calls.some(x=>x[0]==="batch"),false);
});

test("same idempotency payload replays without a second batch", async () => {
  const payload=canonicalOwnerTransferPayload("card1","new1");
  const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(payload));
  const hash=[...new Uint8Array(digest)].map(x=>x.toString(16).padStart(2,"0")).join("");
  const saved={ok:true,cardId:"card1",oldAdminId:"old1",newAdminId:"new1",entitlementCount:1,revokedMappingCount:1,requestId:"req_old"};
  const db=fakeDb({...base,request:{payload_sha256:hash,response_json:JSON.stringify(saved)}});
  const result=await createCardOwnerTransferAdapter({db}).transfer({
    actorId:"root1",sessionId:"session1",requestId:"req_new",idempotencyKey:"transfer-123",cardId:"card1",targetAdminId:"new1",
  });
  assert.equal(result.idempotent,true);
  assert.equal(result.requestId,"req_old");
  assert.equal(db.calls.some(x=>x[0]==="batch"),false);
});

test("same key with a different target is rejected", async () => {
  const db=fakeDb({...base,request:{payload_sha256:"b".repeat(64),response_json:"{}"}});
  const result=await createCardOwnerTransferAdapter({db}).transfer({
    actorId:"root1",sessionId:"session1",requestId:"req_123",idempotencyKey:"transfer-123",cardId:"card1",targetAdminId:"new1",
  });
  assert.equal(result.code,"IDEMPOTENCY_CONFLICT");
});


test("adapter rejects disabled or expired cards before batch", async()=>{
  for (const card of [
    {...base.card,manual_disabled:1},
    {...base.card,is_expired:1},
    {...base.card,status:"inactive"},
  ]) {
    const db=fakeDb({...base,card});
    const result=await createCardOwnerTransferAdapter({db}).transfer({
      actorId:"root1",sessionId:"session1",requestId:"req_123",idempotencyKey:"transfer-123",cardId:"card1",targetAdminId:"new1",
    });
    assert.equal(result.code,"CARD_NOT_TRANSFERABLE");
    assert.equal(db.calls.some(x=>x[0]==="batch"),false);
  }
});

test("batch failure without a committed idempotency row fails closed", async()=>{
  const db=fakeDb({...base,batchError:true});
  const result=await createCardOwnerTransferAdapter({db}).transfer({
    actorId:"root1",sessionId:"session1",requestId:"req_123",idempotencyKey:"transfer-123",cardId:"card1",targetAdminId:"new1",
  });
  assert.equal(result.code,"OWNER_TRANSFER_ROLLED_BACK_OR_CONFLICT");
  assert.equal(result.status,503);
});
