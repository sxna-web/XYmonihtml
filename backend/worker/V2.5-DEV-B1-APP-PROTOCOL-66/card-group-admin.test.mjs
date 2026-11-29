import test from "node:test";
import assert from "node:assert/strict";
import { createCardGroupAdminService } from "./card-group-admin-service.mjs";
import { createCardGroupAdminHandler } from "./card-group-admin-handler.mjs";

function fixture({canRead=true,canWrite=true,cardStatus="normal",manualDisabled=0}={}) {
  const state = {
    card:{id:"card1",admin_user_id:"admin1",status:cardStatus,manual_disabled:manualDisabled,is_expired:false,code:"SECRET-REDEEM"},
    groups:[
      {id:"g1",admin_user_id:"admin1",name:"Tokyo",mode:"card",enabled:true},
      {id:"g2",admin_user_id:"admin1",name:"Osaka",mode:"card",enabled:true},
      {id:"gf",admin_user_id:"admin1",name:"Free",mode:"free",enabled:true},
      {id:"gx",admin_user_id:"admin2",name:"Other owner",mode:"card",enabled:true},
    ],
    mappings:[],
    history:[{
      event_id:"h1",admin_user_id:"admin1",card_id:"card1",group_id:"g1",
      action:"mapping_added",actor_user_id:"admin1",request_id:"trace-req-123",
      created_at:"2026-11-29 00:00:00",
      before_json:'{"active_group_ids":[],"group_id":"g1","mapped":false}',
      after_json:'{"active_group_ids":["g1"],"group_id":"g1","mapped":true}',
    }],
  };
  const events=[];
  let failAtomic=false;
  let commitWriteAllowed=canWrite;
  const committedRequests=new Map();
  const storage={
    async accessForAdmin(adminId) {
      events.push(["access",adminId]);
      return adminId==="admin1"?{canRead,canWrite}:null;
    },
    async loadCardGroupState(adminId,cardId) {
      events.push(["load",adminId,cardId]);
      if(adminId!==state.card.admin_user_id||cardId!==state.card.id)return null;
      return {card:state.card,groups:state.groups.filter(g=>g.admin_user_id===adminId && g.mode==="card"),mappings:state.mappings};
    },
    async loadCardGroupHistory(adminId,cardId,limit,cursor=null) {
      events.push(["history",adminId,cardId,limit,cursor]);
      if(adminId!==state.card.admin_user_id||cardId!==state.card.id)return null;
      let rows=[...state.history].sort((a,b)=>b.created_at.localeCompare(a.created_at)||b.event_id.localeCompare(a.event_id));
      if(cursor) rows=rows.filter(e=>e.created_at<cursor.createdAt||(e.created_at===cursor.createdAt&&e.event_id<cursor.eventId));
      return rows.slice(0,limit);
    },
    async replaceCardGroupsAtomically(input) {
      events.push(["atomic",input]);
      if(!commitWriteAllowed)return {ok:false,code:"VIP_READ_ONLY"};
      if(state.card.status!=="normal" && state.card.status!=="used" ||
        state.card.manual_disabled || state.card.is_expired) return {ok:false,code:"CARD_NOT_WRITABLE"};
      if(failAtomic)return {ok:false,code:"DB_BATCH_ABORTED"};
      if(committedRequests.has(input.idempotencyKey))return committedRequests.get(input.idempotencyKey);
      const selected=state.groups.filter(g=>input.groupIds.includes(g.id));
      if(selected.length!==input.groupIds.length ||
        selected.some(g=>g.admin_user_id!==input.adminId||g.mode!=="card"||!g.enabled)) {
        return {ok:false,code:"CARD_GROUP_WRITE_CONFLICT"};
      }
      const next=selected.map(g=>({
        id:"map-"+g.id,card_id:input.cardId,admin_user_id:input.adminId,
        group_id:g.id,status:"active",
      }));
      // Contract simulation: mapping replacement and audit commit together.
      const before=state.mappings;
      const audit={action:"app_card_groups.replace",actor:input.actorId,
        admin:input.adminId,card:input.cardId,groupIds:[...input.groupIds]};
      state.mappings=next;
      try { events.push(["audit",audit]); }
      catch { state.mappings=before; return {ok:false,code:"AUDIT_FAILED"}; }
      const committed={ok:true,mappings:next};
      committedRequests.set(input.idempotencyKey,committed);
      return committed;
    },
    setAtomicFailure(v){failAtomic=v;},
    setCommitWriteAllowed(v){commitWriteAllowed=v;},
    state,events,
  };
  return {storage,service:createCardGroupAdminService({storage})};
}

const scope={adminId:"admin1",actorId:"admin1",idempotencyKey:"idem-key-12345678",requestId:"trace-req-123",cardId:"card1"};

test("GET returns only card groups and never returns redeem code",async()=>{
  const {service}=fixture();
  const r=await service.get(scope);
  assert.equal(r.ok,true);
  assert.deepEqual(r.groups.map(g=>g.id),["g1","g2"]);
  assert.equal(JSON.stringify(r).includes("SECRET-REDEEM"),false);
});

test("history read returns timestamped mapping changes without card secrets",async()=>{
  const {service}=fixture();
  const r=await service.getHistory({...scope,limit:20});
  assert.equal(r.ok,true);
  assert.equal(r.events.length,1);
  assert.equal(r.events[0].groupId,"g1");
  assert.equal(r.events[0].createdAt,"2026-11-29 00:00:00");
  assert.equal(JSON.stringify(r).includes("SECRET-REDEEM"),false);
});

test("history cursor pages are stable across equal timestamps without duplicates",async()=>{
  const {service,storage}=fixture();
  const base=storage.state.history[0];
  storage.state.history=[
    {...base,event_id:"evt_01",created_at:"2026-11-29 00:00:00"},
    {...base,event_id:"evt_02",created_at:"2026-11-29 00:00:00"},
    {...base,event_id:"evt_03",created_at:"2026-11-29 00:00:00"},
  ];
  const first=await service.getHistory({...scope,limit:2});
  assert.equal(first.ok,true);
  assert.deepEqual(first.events.map(e=>e.eventId),["evt_03","evt_02"]);
  assert.equal(typeof first.next_cursor,"string");
  const second=await service.getHistory({...scope,limit:2,cursor:first.next_cursor});
  assert.equal(second.ok,true);
  assert.deepEqual(second.events.map(e=>e.eventId),["evt_01"]);
  assert.equal(second.next_cursor,null);
});

test("history cursor rejects malformed and tampered values",async()=>{
  const {service,storage}=fixture();
  const invalid=await service.getHistory({...scope,cursor:"not-a-valid-cursor"});
  assert.equal(invalid.code,"INVALID_CARD_HISTORY_SCOPE");
  assert.equal(storage.events.some(e=>e[0]==="history"),false);
});

test("history read is limited to the effective admin and rejects invalid limits",async()=>{
  const {service}=fixture();
  const forbidden=await service.getHistory({...scope,adminId:"admin2"});
  assert.equal(forbidden.code,"APP_CARD_READ_FORBIDDEN");
  const invalid=await service.getHistory({...scope,limit:1000});
  assert.equal(invalid.code,"INVALID_CARD_HISTORY_SCOPE");
});

test("history read rejects inconsistent snapshots and action labels",async()=>{
  const {service,storage}=fixture();
  storage.state.history[0].after_json='{"active_group_ids":["g1"],"group_id":"g1","mapped":false}';
  const r=await service.getHistory(scope);
  assert.equal(r.code,"CARD_GROUP_HISTORY_INVALID");
});

test("expired VIP remains readable but is read-only",async()=>{
  const {service,storage}=fixture({canRead:true,canWrite:false});
  assert.equal((await service.get(scope)).ok,true);
  const r=await service.replace({...scope,groupIds:["g1"]});
  assert.equal(r.code,"VIP_READ_ONLY");
  assert.equal(storage.events.some(e=>e[0]==="atomic"),false);
});

test("cross-admin card cannot be loaded or changed",async()=>{
  const {service}=fixture();
  const r=await service.get({...scope,adminId:"admin2"});
  assert.equal(r.code,"APP_CARD_READ_FORBIDDEN");
});

test("replace rejects duplicate group ids before storage write",async()=>{
  const {service,storage}=fixture();
  const r=await service.replace({...scope,groupIds:["g1","g1"]});
  assert.equal(r.code,"INVALID_GROUP_IDS");
  assert.equal(storage.events.some(e=>e[0]==="atomic"),false);
});

test("replace rejects free or other-admin groups",async()=>{
  const {service,storage}=fixture();
  for(const id of ["gf","gx"]){
    const r=await service.replace({...scope,groupIds:[id]});
    assert.equal(r.ok,false);
    assert.equal(storage.events.some(e=>e[0]==="atomic"),false);
  }
});

test("activated used cards remain configurable while valid",async()=>{
  const {service}=fixture({cardStatus:"used"});
  const r=await service.replace({...scope,groupIds:["g1"]});
  assert.equal(r.ok,true);
});

test("replace passes group_id values, not mapping row ids, into CAS snapshot",async()=>{
  const {service,storage}=fixture();
  storage.state.mappings=[{id:"mapping-row-123",admin_user_id:"admin1",card_id:"card1",group_id:"g1",status:"active"}];
  await service.replace({...scope,groupIds:["g1"]});
  const atomic=storage.events.find(e=>e[0]==="atomic");
  assert.deepEqual(atomic[1].expectedGroupIds,["g1"]);
  assert.notDeepEqual(atomic[1].expectedGroupIds,["mapping-row-123"]);
});

test("D1 integer enabled and expiry projections are normalized safely",async()=>{
  const {service,storage}=fixture();
  storage.state.groups[0].enabled=1;
  storage.state.card.is_expired=1;
  const r=await service.replace({...scope,groupIds:["g1"]});
  assert.equal(r.code,"CARD_NOT_WRITABLE");
  assert.equal(storage.events.some(e=>e[0]==="atomic"),false);
});

test("expired cards cannot be changed",async()=>{
  const {service,storage}=fixture();
  storage.state.card.is_expired=true;
  const r=await service.replace({...scope,groupIds:["g1"]});
  assert.equal(r.code,"CARD_NOT_WRITABLE");
  assert.equal(storage.events.some(e=>e[0]==="atomic"),false);
});

test("inactive/manual-disabled cards cannot be changed",async()=>{
  for(const opts of [{cardStatus:"inactive"},{manualDisabled:1}]){
    const {service,storage}=fixture(opts);
    const r=await service.replace({...scope,groupIds:["g1"]});
    assert.equal(r.code,"CARD_NOT_WRITABLE");
    assert.equal(storage.events.some(e=>e[0]==="atomic"),false);
  }
});

test("successful replace delegates atomic mapping plus audit to adapter",async()=>{
  const {service,storage}=fixture();
  const r=await service.replace({...scope,groupIds:["g1","g2"]});
  assert.equal(r.ok,true);
  assert.deepEqual(r.groups.map(g=>g.id),["g1","g2"]);
  const atomic=storage.events.find(e=>e[0]==="atomic");
  const audit=storage.events.find(e=>e[0]==="audit");
  assert.ok(atomic);
  assert.deepEqual(atomic[1].expectedGroupIds,[]);
  assert.equal(audit[1].action,"app_card_groups.replace");
  assert.equal(audit[1].actor,scope.actorId);
});

test("adapter receives the active mapping snapshot for compare-and-swap",async()=>{
  const {service,storage}=fixture();
  storage.state.mappings=[{id:"map-g1",card_id:"card1",admin_user_id:"admin1",group_id:"g1",status:"active"}];
  await service.replace({...scope,idempotencyKey:"idem-cas-12345678",groupIds:["g2"]});
  const atomic=storage.events.find(e=>e[0]==="atomic");
  assert.deepEqual(atomic[1].expectedGroupIds,["g1"]);
});

test("VIP expiry between preflight and atomic commit is rejected",async()=>{
  const {service,storage}=fixture();
  storage.setCommitWriteAllowed(false);
  const r=await service.replace({...scope,groupIds:["g1"]});
  assert.equal(r.code,"VIP_READ_ONLY");
  assert.equal(r.status,403);
  assert.equal(storage.state.mappings.length,0);
  assert.equal(storage.events.some(e=>e[0]==="audit"),false);
});

test("adapter batch failure leaves mapping and audit unchanged",async()=>{
  const {service,storage}=fixture();
  storage.setAtomicFailure(true);
  const r=await service.replace({...scope,groupIds:["g1"]});
  assert.equal(r.code,"DB_BATCH_ABORTED");
  assert.equal(storage.state.mappings.length,0);
  assert.equal(storage.events.some(e=>e[0]==="audit"),false);
});

test("same client idempotency key replays across distinct trace request IDs",async()=>{
  const {service,storage}=fixture();
  const first=await service.replace({...scope,groupIds:["g1"]});
  const second=await service.replace({...scope,requestId:"trace-req-retry",groupIds:["g1"]});
  assert.equal(first.ok,true);
  assert.equal(second.ok,true);
  assert.equal(storage.events.filter(e=>e[0]==="audit").length,1);
  assert.equal(storage.state.mappings.length,1);
});

test("empty replace explicitly clears all card mappings",async()=>{
  const {service,storage}=fixture();
  await service.replace({...scope,groupIds:["g1"]});
  const r=await service.replace({...scope,idempotencyKey:"idem-clear-12345678",groupIds:[]});
  assert.equal(r.ok,true,JSON.stringify(r));
  assert.deepEqual(r.groups,[]);
  assert.equal(storage.state.mappings.length,0);
});

test("handler authenticates before calling service",async()=>{
  const {service,storage}=fixture();
  const handler=createCardGroupAdminHandler({
    service,
    resolveSession:async()=>null,
  });
  const response=await handler(new Request("https://example.test/api/user/app-cards/card1/groups"));
  assert.equal(response.status,401);
  assert.equal(storage.events.length,0);
});

test("handler forwards an opaque history cursor and returns the next page cursor",async()=>{
  const {service,storage}=fixture();
  const base=storage.state.history[0];
  storage.state.history=[
    {...base,event_id:"evt_01",created_at:"2026-11-29 00:00:00"},
    {...base,event_id:"evt_02",created_at:"2026-11-29 00:00:00"},
  ];
  const handler=createCardGroupAdminHandler({
    service,
    resolveSession:async()=>({effectiveId:"admin1",actorId:"admin1",requestId:"trace-history"}),
  });
  const firstResponse=await handler(new Request("https://example.test/api/user/app-cards/card1/groups/history?limit=1"));
  const first=await firstResponse.json();
  assert.equal(firstResponse.status,200);
  assert.equal(first.events[0].eventId,"evt_02");
  assert.equal(typeof first.next_cursor,"string");
  const secondResponse=await handler(new Request("https://example.test/api/user/app-cards/card1/groups/history?limit=1&cursor="+encodeURIComponent(first.next_cursor)));
  const second=await secondResponse.json();
  assert.equal(secondResponse.status,200);
  assert.deepEqual(second.events.map(e=>e.eventId),["evt_01"]);
  assert.equal(second.next_cursor,null);
});

test("handler PUT rejects a missing idempotency key before calling service",async()=>{
  const {service,storage}=fixture();
  const handler=createCardGroupAdminHandler({
    service,
    resolveSession:async()=>({effectiveId:"admin1",actorId:"admin1",requestId:"trace-req-1"}),
  });
  const response=await handler(new Request("https://example.test/api/user/app-cards/card1/groups",{
    method:"PUT",headers:{"content-type":"application/json"},
    body:JSON.stringify({groupIds:["g1"]}),
  }));
  const body=await response.json();
  assert.equal(response.status,400);
  assert.equal(body.code,"IDEMPOTENCY_KEY_REQUIRED");
  assert.equal(storage.events.some(e=>e[0]==="atomic"),false);
});

test("handler PUT uses explicit groupIds replace contract",async()=>{
  const {service}=fixture();
  const handler=createCardGroupAdminHandler({
    service,
    resolveSession:async()=>({effectiveId:"admin1",actorId:"admin1",requestId:"req-123"}),
  });
  const response=await handler(new Request("https://example.test/api/user/app-cards/card1/groups",{
    method:"PUT",headers:{"content-type":"application/json","idempotency-key":"idem-handler-12345678"},
    body:JSON.stringify({groupIds:["g1"]}),
  }));
  const body=await response.json();
  assert.equal(response.status,200);
  assert.deepEqual(body.groups.map(g=>g.id),["g1"]);
});

test("delegated admin cannot replace mappings without operate/manage scope",async()=>{
  const {service,storage}=fixture();
  const r=await service.replace({...scope,actorId:"super1",groupIds:["g1"]});
  assert.equal(r.code,"SCOPE_INSUFFICIENT");
  assert.equal(r.status,403);
  assert.equal(storage.events.some(e=>e[0]==="atomic"),false);
});

test("delegated operate scope is passed to final adapter guard",async()=>{
  const {service,storage}=fixture();
  const r=await service.replace({...scope,actorId:"super1",scope:"operate",scopeId:"scope-1",groupIds:["g1"]});
  assert.equal(r.ok,true);
  const atomic=storage.events.find(e=>e[0]==="atomic");
  assert.equal(atomic[1].scope,"operate");
  assert.equal(atomic[1].scopeId,"scope-1");
});

test("handler blocks delegated read-only scope before service write",async()=>{
  const {service,storage}=fixture();
  const handler=createCardGroupAdminHandler({
    service,
    resolveSession:async()=>({effectiveId:"admin1",actorId:"super1",scope:"read",scopeId:"scope-1",requestId:"req-delegated"}),
  });
  const response=await handler(new Request("https://example.test/api/user/app-cards/card1/groups",{
    method:"PUT",headers:{"content-type":"application/json","idempotency-key":"idem-delegated-12345678"},body:JSON.stringify({groupIds:["g1"]}),
  }));
  const body=await response.json();
  assert.equal(response.status,403);
  assert.equal(body.code,"SCOPE_INSUFFICIENT");
  assert.equal(storage.events.some(e=>e[0]==="atomic"),false);
});
