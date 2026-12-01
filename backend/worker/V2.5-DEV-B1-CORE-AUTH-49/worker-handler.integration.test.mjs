import test from "node:test";
import assert from "node:assert/strict";
import worker from "./Worker.js";

const now = "2026-11-27T12:00:00.000Z";
const activeTrial = [{kind:"trial",starts_at:"2026-11-20T00:00:00Z",ends_at:"2099-11-28T00:00:00Z"}];
const expiredTrial = [{kind:"trial",starts_at:"2026-11-01T00:00:00Z",ends_at:"2026-11-02T00:00:00Z"}];
const expiredFormal = [{kind:"formal",starts_at:"2026-10-01T00:00:00Z",ends_at:"2026-11-01T00:00:00Z"}];

function mockDb({role="user", actingAs=null, scope="manage", activations=[], activationFailure=false,
  vipActivationFailure=false, vipCard={id:"card1",days:30,status:"unused"}, batchFailureOnTrial=false,
  resource={id:"g1",admin_user_id:"u1",name:"group",mode:"assigned",created_at:"2026-10-20 00:00:00"}}={}) {
  const writes=[];
  const batches=[];
  const sessionRow={
    id:"session-1",user_id:role==="super_admin"?"root":"u1",acting_as_user_id:actingAs,
    scope_id:actingAs?"scope-1":null,expires_at:"2099-01-01 00:00:00",revoked_at:null,
    u_id:role==="super_admin"?"root":"u1",username:"tester",role,status:"active",display_name:"Tester",
  };
  return {
    writes,
    batches,
    async batch(stmts) {
      batches.push(stmts.map(x=>({sql:x.sql,args:x.args})));
      if (batchFailureOnTrial && stmts.some(x=>/INSERT INTO admin_vip_activations/i.test(x.sql))) {
        throw new Error("trial grant write failed");
      }
      // Mock D1 batch as atomic: only append writes after every statement is accepted.
      writes.push(...stmts.map(x=>({sql:x.sql,args:x.args})));
      return stmts.map(()=>({meta:{changes:1}}));
    },
    prepare(sql) {
      return {
        bind(...args) {
          return {
            sql,args,
            async first() {
              if (sql.includes("SELECT MAX(ends_at) AS until")) {
                if (activationFailure || vipActivationFailure) throw new Error("activation store unavailable");
                const until = activations.map(x => x.ends_at).filter(Boolean).sort().at(-1) || null;
                return {
                  until,
                  formal_count: activations.filter(x => x.kind === "formal").length,
                  trial_count: activations.filter(x => x.kind === "trial").length,
                };
              }
              if (sql.includes("FROM user_sessions s")) return sessionRow;
              if (sql.includes("SELECT 1 AS ok WHERE datetime(?)")) return {ok:1};
              if (sql.includes("FROM admin_vip_cards WHERE code = ?")) return vipCard;
              if (sql.includes("FROM admin_vip_activations") && sql.includes("MAX(ends_at)")) {
                if (vipActivationFailure) throw new Error("VIP activation store unavailable");
                return {until:null,formal_count:0,trial_count:0};
              }
              if (sql.includes("FROM admin_user_scopes")) return actingAs ? {scope} : null;
              if (sql.includes("FROM app_groups WHERE id = ? AND admin_user_id = ?")) return resource;
              if (sql.includes("FROM subscription_sources s JOIN source_ownership")) return {id:"src1"};
              return null;
            },
            async all() {
              if (sql.includes("FROM admin_vip_activations")) {
                if (activationFailure) throw new Error("activation store unavailable");
                return {results:activations};
              }
              return {results:[]};
            },
            async run() {
              writes.push({sql,args});
              return {meta:{changes:1}};
            },
          };
        },
      };
    },
  };
}
function businessWrites(db) {
  return db.writes.filter(x => /^(INSERT INTO app_groups|UPDATE app_groups|DELETE FROM app_groups|INSERT OR IGNORE INTO app_group_sources|DELETE FROM app_group_sources|INSERT OR IGNORE INTO app_group_members|DELETE FROM app_group_members|INSERT INTO app_links|DELETE FROM app_links|INSERT INTO app_cards|UPDATE app_cards)/i.test(x.sql.trim()));
}
async function call(db,{path="/api/user/app-groups",method="POST",role="user",body={name:"Test group",mode:"assigned"}}={}) {
  const req=new Request("https://worker.test"+path,{
    method,headers:{"Authorization":"Bearer test-session","Content-Type":"application/json"},
    ...(method==="GET"||method==="DELETE"?{}:{body:JSON.stringify(body)}),
  });
  const res=await worker.fetch(req,{DB:db,SESSION_PEPPER:"test-pepper"});
  return {res,json:await res.json()};
}

test("Worker handler rejects L1 group creation before business write",async()=>{
  const db=mockDb();
  const {res,json}=await call(db);
  assert.equal(res.status,403);assert.equal(json.code,"VIP_REQUIRED");assert.equal(businessWrites(db).length,0);
});

test("Worker handler allows active trial group creation",async()=>{
  const db=mockDb({activations:activeTrial});
  const {res,json}=await call(db);
  assert.equal(res.status,201);assert.equal(json.ok,true);assert.equal(businessWrites(db).filter(x=>x.sql.startsWith("INSERT INTO app_groups")).length,1);
});

test("Worker handler rejects expired trial group deletion before business write",async()=>{
  const db=mockDb({activations:expiredTrial});
  const {res,json}=await call(db,{path:"/api/user/app-groups/g1",method:"DELETE"});
  assert.equal(res.status,403);assert.equal(json.code,"HISTORY_DELETE_NOT_ALLOWED");assert.equal(businessWrites(db).length,0);
});

test("Worker handler allows expired formal deletion only through owner and cutoff SQL",async()=>{
  const db=mockDb({activations:expiredFormal});
  const {res,json}=await call(db,{path:"/api/user/app-groups/g1",method:"DELETE"});
  assert.equal(res.status,200);assert.equal(json.ok,true);
  const del=businessWrites(db).find(x=>x.sql.startsWith("DELETE FROM app_groups"));
  assert.ok(del);assert.match(del.sql,/admin_user_id = \?/);assert.match(del.sql,/datetime\(created_at\) <= datetime\(\?\)/);
  assert.deepEqual(del.args,["g1","u1","2026-11-01T00:00:00.000Z"]);
});

test("Worker handler rejects formal-expiry delete of post-cutoff resource",async()=>{
  const db=mockDb({activations:expiredFormal,resource:{id:"g1",admin_user_id:"u1",created_at:"2026-11-10 00:00:00"}});
  const {res,json}=await call(db,{path:"/api/user/app-groups/g1",method:"DELETE"});
  assert.equal(res.status,403);assert.equal(json.code,"RESOURCE_AFTER_VIP_EXPIRY");assert.equal(businessWrites(db).length,0);
});

test("direct super-admin Worker session creates group without VIP",async()=>{
  const db=mockDb({role:"super_admin"});
  const {res,json}=await call(db);
  assert.equal(res.status,201);assert.equal(json.ok,true);assert.equal(businessWrites(db).length,1);
});

test("assist manage session still cannot create for target without VIP",async()=>{
  const db=mockDb({role:"super_admin",actingAs:"u1",scope:"manage"});
  const {res,json}=await call(db);
  assert.equal(res.status,403);assert.equal(json.code,"VIP_REQUIRED");assert.equal(businessWrites(db).length,0);
});

test("activation query failure fails closed in actual Worker handler",async()=>{
  const db=mockDb({activationFailure:true});
  const {res,json}=await call(db);
  assert.equal(res.status,403);assert.equal(json.code,"VIP_STATUS_UNAVAILABLE");assert.equal(businessWrites(db).length,0);
});

test("registration creates user and trial entitlement in one atomic batch",async()=>{
  const db=mockDb();
  const req=new Request("https://worker.test/api/auth/register",{
    method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({username:"newuser",password:"long-enough-password",display_name:"New User"}),
  });
  const res=await worker.fetch(req,{DB:db,ALLOW_REGISTRATION:"1",SESSION_PEPPER:"test-pepper"});
  const json=await res.json();
  assert.equal(res.status,201);
  assert.equal(json.data.trial_days,7);
  assert.equal(db.batches.length,1);
  assert.ok(db.batches[0].some(x=>/INSERT INTO app_users/i.test(x.sql)));
  assert.ok(db.batches[0].some(x=>/INSERT INTO admin_vip_activations/i.test(x.sql)));
});

test("registration does not leave a user or promise trial when trial write fails",async()=>{
  const db=mockDb({batchFailureOnTrial:true});
  const req=new Request("https://worker.test/api/auth/register",{
    method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({username:"newuser",password:"long-enough-password",display_name:"New User"}),
  });
  const res=await worker.fetch(req,{DB:db,ALLOW_REGISTRATION:"1",SESSION_PEPPER:"test-pepper"});
  assert.notEqual(res.status,201);
  assert.equal(db.writes.length,0);
  assert.equal(db.batches.length,1);
});

test("super-admin user creation does not persist user or audit when trial grant batch fails",async()=>{
  const db=mockDb({role:"super_admin",batchFailureOnTrial:true});
  const {res}=await call(db,{
    path:"/api/super/users",method:"POST",role:"super_admin",
    body:{username:"newuser",password:"long-enough-password",role:"user",display_name:"New User"},
  });
  assert.notEqual(res.status,201);
  assert.equal(db.batches.length,1);
  const attempted=db.batches[0];
  assert.ok(attempted.some(x=>/INSERT INTO app_users/i.test(x.sql)));
  assert.ok(attempted.some(x=>/INSERT INTO admin_vip_activations/i.test(x.sql)));
  assert.ok(attempted.some(x=>/INSERT INTO admin_audit_events/i.test(x.sql)));
  assert.equal(db.writes.some(x=>/INSERT INTO (app_users|admin_vip_activations|admin_audit_events)/i.test(x.sql)),false);
});

test("VIP activation fails closed when VIP status lookup is unavailable",async()=>{
  const db=mockDb({vipActivationFailure:true});
  const {res,json}=await call(db,{path:"/api/user/vip/activate",method:"POST",body:{code:"ABCDEFGH12345678"}});
  assert.equal(res.status,503);
  assert.equal(json.code,"VIP_STATUS_UNAVAILABLE");
  assert.equal(db.writes.some(x=>/UPDATE admin_vip_cards|INSERT INTO admin_vip_activations/i.test(x.sql)),false);
});

test("Worker handler rejects cross-owner group update before business write",async()=>{
  const db=mockDb({activations:activeTrial,resource:null});
  const {res}=await call(db,{path:"/api/user/app-groups/g1",method:"PUT",body:{name:"Hijack",mode:"assigned"}});
  assert.equal(res.status,404);assert.equal(businessWrites(db).length,0);
});

test("Worker handler rejects cross-owner source association before business write",async()=>{
  const db=mockDb({activations:activeTrial,resource:null});
  const {res}=await call(db,{path:"/api/user/app-groups/g1/sources",method:"POST",body:{source_id:"src1"}});
  assert.equal(res.status,404);assert.equal(businessWrites(db).length,0);
});

test("Worker handler associates only through group-owner and source-owner SQL predicates",async()=>{
  const db=mockDb({activations:activeTrial});
  const {res}=await call(db,{path:"/api/user/app-groups/g1/sources",method:"POST",body:{source_id:"src1"}});
  assert.equal(res.status,201);
  const write=businessWrites(db).find(x=>x.sql.includes("app_group_sources"));
  assert.ok(write);assert.match(write.sql,/app_groups WHERE id = \? AND admin_user_id = \?/);assert.match(write.sql,/source_ownership WHERE source_id = \? AND user_id = \?/);
});

test("Worker handler associates APP member only through group-owner SQL predicate",async()=>{
  const db=mockDb({activations:activeTrial});
  const {res}=await call(db,{path:"/api/user/app-groups/g1/members",method:"POST",body:{device_id:"device12345678"}});
  assert.equal(res.status,201);
  const write=businessWrites(db).find(x=>x.sql.includes("app_group_members"));
  assert.ok(write);assert.match(write.sql,/app_groups WHERE id = \? AND admin_user_id = \?/);
});
