import test from "node:test";
import assert from "node:assert/strict";
import { createCardOwnerTransferD1Adapter } from "./card-owner-transfer-d1-adapter.mjs";

function fakeDb(overrides={}) {
  const state={
    card:{id:"card1",admin_user_id:"old1",status:"used"},
    target:{id:"new1",role:"user",status:"active"},
    mappings:[
      {id:"m1",card_id:"card1",admin_user_id:"old1",group_id:"g1",status:"active",group_admin_user_id:"old1",group_mode:"card"},
      {id:"m2",card_id:"card1",admin_user_id:"old1",group_id:"g2",status:"active",group_admin_user_id:"old1",group_mode:"card"},
    ],
    request:null,
    calls:[],
    ...overrides,
  };
  return {
    state,
    prepare(sql){
      const item={sql,binds:[]};
      return {
        sql,
        bind(...binds){item.binds=binds;this.binds=binds;return this;},
        async first(){
          state.calls.push({kind:"first",sql,binds:item.binds});
          if(sql.includes("app_card_owner_transfer_requests")) return state.request;
          if(sql.includes("FROM app_cards")) return state.card;
          if(sql.includes("FROM app_users")) return state.target;
          return null;
        },
        async all(){
          state.calls.push({kind:"all",sql,binds:item.binds});
          if(sql.includes("app_card_group_mappings")) return {results:state.mappings};
          return {results:[]};
        },
      };
    },
    async batch(stmts){
      state.calls.push({kind:"batch",stmts});
      const req=stmts.find(x=>x.sql.includes("INSERT INTO app_card_owner_transfer_requests"));
      if(overrides.failBatch){
        if(overrides.commitBeforeFailure && req){
          state.request={
            actor_user_id:req.binds[0],from_admin_user_id:req.binds[1],
            idempotency_key:req.binds[2],card_id:req.binds[3],
            to_admin_user_id:req.binds[4],payload_sha256:req.binds[5],
            response_json:req.binds[6],
          };
          state.card.admin_user_id=req.binds[4];
        }
        throw new Error("synthetic D1 batch failure");
      }
      if(req){
        state.request={
          actor_user_id:req.binds[0],from_admin_user_id:req.binds[1],
          idempotency_key:req.binds[2],card_id:req.binds[3],
          to_admin_user_id:req.binds[4],payload_sha256:req.binds[5],
          response_json:req.binds[6],
        };
      }
      const owner=stmts.find(x=>x.sql.startsWith("UPDATE app_cards"));
      if(owner) state.card.admin_user_id=owner.binds[0];
      return stmts.map((_,i)=>i===stmts.length-1
        ? {success:true,results:[{id:"card1",admin_user_id:state.card.admin_user_id,status:"used"}]}
        : {success:true,results:[]});
    },
  };
}

const base={actorId:"super1",cardId:"card1",toAdminId:"new1",requestId:"req-1",idempotencyKey:"transfer-key-1234"};

test("successful transfer submits one atomic plan with old-owner mapping history and catalog updates",async()=>{
  const db=fakeDb();const adapter=createCardOwnerTransferD1Adapter({db});
  const result=await adapter.transfer(base);
  assert.equal(result.ok,true);
  assert.equal(result.from_admin_id,"old1");
  assert.equal(result.to_admin_id,"new1");
  assert.equal(result.revoked_mapping_count,2);
  const batch=db.state.calls.find(x=>x.kind==="batch");
  assert.ok(batch);
  assert.equal(batch.stmts.filter(x=>x.sql.startsWith("INSERT INTO app_card_group_mapping_history")).length,2);
  assert.equal(batch.stmts.filter(x=>x.sql.startsWith("INSERT INTO app_admin_catalog_events")).length,2);
  assert.equal(batch.stmts.filter(x=>x.sql.startsWith("INSERT INTO admin_audit_events")).length,1);
});

test("same actor key and same transfer replays stored success without second batch",async()=>{
  const db=fakeDb();const adapter=createCardOwnerTransferD1Adapter({db});
  const first=await adapter.transfer(base);
  const second=await adapter.transfer(base);
  assert.equal(first.ok,true);
  assert.equal(second.ok,true);
  assert.equal(second.idempotent,true);
  assert.equal(db.state.calls.filter(x=>x.kind==="batch").length,1);
});

test("same actor key with a different target conflicts",async()=>{
  const db=fakeDb();const adapter=createCardOwnerTransferD1Adapter({db});
  await adapter.transfer(base);
  const result=await adapter.transfer({...base,toAdminId:"another1"});
  assert.equal(result.code,"IDEMPOTENCY_CONFLICT");
  assert.equal(db.state.calls.filter(x=>x.kind==="batch").length,1);
});

test("inactive or non-user target is rejected before batch",async()=>{
  const db=fakeDb({target:{id:"new1",role:"super_admin",status:"active"}});
  const adapter=createCardOwnerTransferD1Adapter({db});
  const result=await adapter.transfer(base);
  assert.equal(result.code,"TARGET_ADMIN_NOT_ACTIVE");
  assert.equal(db.state.calls.some(x=>x.kind==="batch"),false);
});

test("mapping with a foreign group owner fails closed before batch",async()=>{
  const db=fakeDb({mappings:[{...fakeDb().state.mappings[0],group_admin_user_id:"other1"}]});
  const adapter=createCardOwnerTransferD1Adapter({db});
  const result=await adapter.transfer(base);
  assert.equal(result.code,"CARD_OWNER_TRANSFER_MAPPING_STATE_INVALID");
  assert.equal(db.state.calls.some(x=>x.kind==="batch"),false);
});

test("batch failure after request commit is recovered by idempotency record",async()=>{
  const db=fakeDb({failBatch:true,commitBeforeFailure:true});
  const adapter=createCardOwnerTransferD1Adapter({db});
  const result=await adapter.transfer(base);
  assert.equal(result.ok,true);
  assert.equal(result.idempotent,true);
});

test("batch failure without committed request fails closed",async()=>{
  const db=fakeDb({failBatch:true});
  const adapter=createCardOwnerTransferD1Adapter({db});
  const result=await adapter.transfer(base);
  assert.equal(result.code,"CARD_OWNER_TRANSFER_BATCH_ABORTED");
  assert.equal(result.status,503);
});

test("invalid request and same-owner transfer are rejected",async()=>{
  const db=fakeDb();const adapter=createCardOwnerTransferD1Adapter({db});
  assert.equal((await adapter.transfer({...base,idempotencyKey:"bad"})).code,"INVALID_CARD_OWNER_TRANSFER");
  db.state.card.admin_user_id="new1";
  assert.equal((await adapter.transfer({...base,idempotencyKey:"another-key-1234"})).code,"CARD_ALREADY_OWNED_BY_TARGET");
});
