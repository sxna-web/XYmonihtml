import test from "node:test";
import assert from "node:assert/strict";
import worker from "./Worker.js";

const now = "2026-11-27T12:00:00.000Z";
const activeTrial = [{kind:"trial",starts_at:"2026-11-20T00:00:00Z",ends_at:"2099-11-28T00:00:00Z"}];
const expiredTrial = [{kind:"trial",starts_at:"2026-11-01T00:00:00Z",ends_at:"2026-11-02T00:00:00Z"}];
const expiredFormal = [{kind:"formal",starts_at:"2026-10-01T00:00:00Z",ends_at:"2026-11-01T00:00:00Z"}];

function mockDb({role="user", actingAs=null, scope="manage", activations=[], activationFailure=false, schemaTables=[],
  resource={id:"g1",admin_user_id:"u1",name:"group",mode:"assigned",created_at:"2026-10-20 00:00:00"}}={}) {
  const writes=[];
  const sessionRow={
    id:"session-1",user_id:role==="super_admin"?"root":"u1",acting_as_user_id:actingAs,
    scope_id:actingAs?"scope-1":null,expires_at:"2099-01-01 00:00:00",revoked_at:null,
    u_id:role==="super_admin"?"root":"u1",username:"tester",role,status:"active",display_name:"Tester",
  };
  return {
    writes,
    prepare(sql) {
      return {
        bind(...args) {
          return {
            async first() {
              if (sql.includes("SELECT MAX(ends_at) AS until")) {
                if (activationFailure) throw new Error("activation store unavailable");
                const until = activations.map(x => x.ends_at).filter(Boolean).sort().at(-1) || null;
                return {
                  until,
                  formal_count: activations.filter(x => x.kind === "formal").length,
                  trial_count: activations.filter(x => x.kind === "trial").length,
                };
              }
              if (sql.includes("FROM user_sessions s")) return sessionRow;
              if (sql.includes("SELECT 1 AS ok WHERE datetime(?)")) return {ok:1};
              if (sql.includes("FROM admin_user_scopes")) return actingAs ? {scope} : null;
              if (sql.includes("FROM app_groups WHERE id = ? AND admin_user_id = ?")) return resource;
              if (sql.includes("FROM subscription_sources s JOIN source_ownership")) return {id:"src1"};
              return null;
            },
            async all() {
              if (sql.includes("FROM sqlite_master")) return {results:schemaTables.map(name=>({name}))};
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

test("legacy ADMIN_TOKEN is rejected by schema-status and migrate endpoints",async()=>{
  for (const [path,method,body] of [
    ["/api/super/schema-status","GET",undefined],
    ["/api/super/migrate","POST",JSON.stringify({confirm:"yes"})],
  ]) {
    const db=mockDb();
    const req=new Request("https://worker.test"+path,{
      method,headers:{"Authorization":"Bearer "+("x".repeat(40)),"Content-Type":"application/json"},
      ...(body===undefined?{}:{body}),
    });
    const res=await worker.fetch(req,{DB:db,ADMIN_TOKEN:"x".repeat(40),SESSION_PEPPER:"test-pepper"});
    assert.equal(res.status,403,path);
    assert.equal(db.writes.length,0,path);
  }
});

test("schema-status never claims complete readiness from table-name presence alone",async()=>{
  const required=[
    "download_links","convert_links","admin_vip_cards","admin_vip_activations","app_cards","node_lifecycle",
    "app_entitlements","rate_limits","app_links","admin_app_perms","app_groups","app_group_sources",
    "app_group_members","app_free_grants","admin_share_codes","releases","announcements","app_card_events",
  ];
  const db=mockDb({role:"super_admin",schemaTables:required});
  const {res,json}=await call(db,{path:"/api/super/schema-status",method:"GET",role:"super_admin"});
  assert.equal(res.status,200);
  assert.equal(json.data.listed_tables_present,true);
  assert.equal(json.data.ready,false);
  assert.equal(json.data.schema_complete,false);
  assert.deepEqual(json.data.checked,["listed_required_table_names_only"]);
  assert.ok(json.data.not_checked.includes("columns"));
  assert.equal(json.data.missing.length,0);
});

test("super-admin impersonation session is rejected by schema-status",async()=>{
  const db=mockDb({role:"super_admin",actingAs:"u1",scope:"read"});
  const {res,json}=await call(db,{path:"/api/super/schema-status",method:"GET",role:"super_admin"});
  assert.equal(res.status,403);
  assert.equal(json.ok,false);
  assert.equal(db.writes.some(x=>/CREATE|ALTER|DROP|INSERT|DELETE/i.test(x.sql)),false);
});

test("direct super-admin POST migrate is disabled without executing DDL",async()=>{
  const db=mockDb({role:"super_admin"});
  const {res,json}=await call(db,{path:"/api/super/migrate",method:"POST",role:"super_admin",body:{confirm:"yes"}});
  assert.equal(res.status,503);
  assert.equal(json.ok,false);
  // Session resolution may update last-seen metadata; the migration endpoint must perform no DDL or business-table writes.
  const ddlPattern = /\b(CREATE|ALTER|DROP)\b/i;
  assert.ok(ddlPattern.test("CREATE TABLE sample(id TEXT)"));
  assert.ok(ddlPattern.test("ALTER TABLE sample ADD COLUMN note TEXT"));
  assert.ok(ddlPattern.test("DROP TABLE sample"));
  assert.equal(db.writes.some(x => ddlPattern.test(x.sql) || /INSERT INTO (admin_vip_cards|admin_vip_activations)|UPDATE admin_vip_cards/i.test(x.sql)),false);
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
