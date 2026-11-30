import test from "node:test";
import assert from "node:assert/strict";
import worker, { canonicalizeAppCatalogH1, hashAppCatalogH1 } from "./Worker.js";

const now = "2026-11-27T12:00:00.000Z";
const activeTrial = [{kind:"trial",starts_at:"2020-01-01T00:00:00Z",ends_at:"2099-01-01T00:00:00Z"}];
const expiredTrial = [{kind:"trial",starts_at:"2026-11-01T00:00:00Z",ends_at:"2026-11-02T00:00:00Z"}];
const expiredFormal = [{kind:"formal",starts_at:"2026-10-01T00:00:00Z",ends_at:"2026-11-01T00:00:00Z"}];

function mockDb({role="user", actingAs=null, scope="manage", activations=[], activationFailure=false, schemaFailure=false, schemaDefault=null, rateLimitFailure=false, cardLookupMissing=false, cardOverride=null, replayEntitlement=null, missingCardGroupTables=false, cardGroupMappingTable=false, cardGroupMappings=[], appEntitlements=[], expiredEntitlements=[], appCards=[], forceInitialEntitlements=false, freeGroupDisabledAdminIds=[], appGroups=[], appGroupNodes=[], appFreeGrants=[], shareCodes=[], appLinks=[], failCapacityAssertion=false, failCardDeleteAssertion=false, failAppLinkCapacityAssertion=false, failDownloadQuotaAssertion=false, failNodeOwnerAssertion=false,
  resource={id:"g1",admin_user_id:"u1",name:"group",mode:"assigned",created_at:"2026-10-20 00:00:00"},
  catalogGroupsForSource=[],catalogNodes=[],sourceEnabled=1,sourceRowEnabled=1,existingFreeGroupId=null,sourceApprovalStatus="pending",groupSourceAttached=false,catalogGenerations=[],catalogTombstones=[],catalogAckEvent=null,catalogAckEvents=[],deviceAdminSyncRows=[],cardGroupHistory=[],cardOwnerOverride=null,serverTime=1795910400,failCatalogAppliedAckAssertion=false,failAckInsertEventId=null,failAckInsertError=null,failAuditWrite=false}={}) {
  const writes=[];
  const batches=[];
  const reads=[];
  const eventAckRows=new Map();
  const deviceAdminSyncState=new Map(deviceAdminSyncRows.map(row=>[`${row.device_id}|${row.admin_user_id}`,{...row}]));
  const rateBuckets=new Map();
  const sessionRow={
    id:"session-1",user_id:role==="super_admin"?"root":"u1",acting_as_user_id:actingAs,
    scope_id:actingAs?"scope-1":null,expires_at:"2099-01-01 00:00:00",revoked_at:null,
    u_id:role==="super_admin"?"root":"u1",username:"tester",role,status:"active",display_name:"Tester",
  };
  return {
    writes,
    batches,
    reads,
    eventAckRows,
    deviceAdminSyncState,
    prepare(sql) {
      return {
        bind(...args) {
          return {
            sql, args,
            async first() {
              if (sql.includes("SELECT unixepoch() AS server_time")) return {server_time:serverTime};
              if (sql.includes("FROM app_admin_catalog_events WHERE event_id = ?")) return catalogAckEvents.find(row=>row.event_id===args[0]) || catalogAckEvent;
              if (sql.includes("SELECT enabled FROM subscription_sources WHERE id = ?")) return {enabled:sourceEnabled};
              if (sql.includes("SELECT 1 AS ok FROM app_group_sources WHERE group_id = ? AND source_id = ?")) return groupSourceAttached ? {ok:1} : null;
              if (sql.includes("FROM rate_limits WHERE bucket = ?")) {
                if (rateLimitFailure) throw new Error("rate limit store unavailable");
                return rateBuckets.has(args[0]) ? {count:rateBuckets.get(args[0]),updated_at:"2099-01-01 00:00:00"} : null;
              }
              if (sql.includes("FROM user_sessions s")) return sessionRow;
              if (sql.includes("FROM admin_share_codes c LEFT JOIN app_users u")) return shareCodes.find(row=>row.code===args[0]) || null;
              if (sql.includes("FROM app_free_grants WHERE device_id = ? AND admin_user_id = ?")) return appFreeGrants.find(row=>row.device_id===args[0]&&row.admin_user_id===args[1]) || null;
              if (sql.includes("SELECT 1 AS ok WHERE datetime(?)")) return {ok:1};
              if (sql.includes("SELECT * FROM admin_user_scopes WHERE id = ?")) return {id:args[0],target_user_id:"u1",scope:"manage",revoked_at:null};
              if (sql.includes("FROM admin_user_scopes")) return actingAs ? {scope} : null;
              if (sql.includes("sqlite_master") && sql.includes("name = ?") && args[0] === "app_card_group_mappings") return cardGroupMappingTable ? {name:"app_card_group_mappings"} : null;
              if (sql.includes("SELECT COUNT(*) AS n FROM convert_links WHERE group_name = ?")) return {n:2};
              if (sql.includes("SELECT id, group_name FROM convert_links WHERE id = ?")) return {id:args[0],group_name:"Old"};
              if (sql.includes("SELECT id, group_name, revoked_at FROM convert_links WHERE id = ?")) return {id:args[0],group_name:"Old",revoked_at:null};
              if (sql.includes("FROM app_groups WHERE id = ? AND admin_user_id = ?")) return resource;
              if (sql.includes("SELECT * FROM app_groups WHERE id = ?")) return resource;
              if (sql.includes("SELECT id FROM app_groups WHERE admin_user_id = ? AND mode = 'free'")) return existingFreeGroupId ? {id:existingFreeGroupId} : null;
              if (sql.includes("FROM node_groups WHERE id = ? AND user_id = ?")) return {id:args[0],user_id:args[1],name:"group",sort_order:0,remark:""};
              if (sql.includes("FROM user_manual_nodes WHERE id = ? AND user_id = ?")) return {id:args[0],user_id:args[1],name:"Manual",protocol:"vless",server:"example.test",port:443,tier:"free",enabled:1,remark:""};
              if (sql.includes("FROM node_records WHERE id = ?")) return {id:args[0],source_id:"src1",name:"Node",protocol:"vless",server:"example.test",port:443,tier:"free",enabled:1};
              if (sql.includes("SELECT user_id FROM source_ownership WHERE source_id = ?")) return {user_id:"u1"};
              if (sql.includes("FROM source_ownership WHERE source_id = ? AND user_id = ?")) return {ok:1};
              if (sql.includes("SELECT id, role, status, display_name FROM app_users WHERE id = ?")) return {id:args[0],role:"user",status:"active",display_name:"Tester"};
              if (sql.includes("SELECT id, status FROM app_users WHERE id = ?")) return {id:args[0],status:"active"};
              if (sql.includes("SELECT * FROM subscription_sources WHERE id = ?")) return {id:args[0],name:"Source",url:"https://example.com/sub",tier:"free",enabled:sourceRowEnabled,priority:100,remark:""};
              if (sql.includes("SELECT id, name, enabled FROM subscription_sources WHERE id = ?")) return {id:args[0],name:"Source",enabled:sourceRowEnabled};
              if (sql.includes("SELECT id, name FROM subscription_sources WHERE id = ?")) return {id:args[0],name:"Source"};
              if (sql.includes("SELECT status FROM source_approvals WHERE source_id = ?")) return {status:sourceApprovalStatus};
              if (sql.includes("FROM app_users WHERE id = ?")) return {id:args[0]};
              if (sql.includes("FROM app_cards WHERE code = ?")) return cardLookupMissing ? null : (cardOverride || {id:"card-1",admin_user_id:"u1",days:30,status:"normal",manual_disabled:0,activated_at:null,used_at:null,expires_at:"2099-01-01 00:00:00"});
              if (sql.includes("FROM app_entitlements") && sql.includes("card_id = ? AND device_id = ?")) { reads.push({sql,args}); return replayEntitlement; }
              if (sql.includes("FROM app_cards") && sql.includes("WHERE id = ? AND admin_user_id = ?")) return {id:args[0],admin_user_id:args[1],status:"normal",activated_at:null,used_at:null};
              if (sql.includes("FROM app_cards") && sql.includes("WHERE id = ?") && !sql.includes("admin_user_id = ?")) return cardOwnerOverride || {id:args[0],admin_user_id:"u1"};
              if (sql.includes("FROM admin_app_perms WHERE admin_user_id = ?")) return {links_enabled:1,max_links:3,free_group_enabled:freeGroupDisabledAdminIds.includes(args[0])?0:1};
              if (sql.includes("COUNT(*) AS n FROM app_links WHERE admin_user_id = ?")) return {n:0};
              if (sql.includes("COUNT(*) AS n FROM download_links")) return {n:0};
              if (sql.includes("FROM download_links WHERE id = ?")) return {id:args[0],scope:"admin",admin_user_id:"u1",title:"Downloads",url:"https://example.test/file.apk"};
              if (sql.includes("FROM app_entitlements WHERE id = ?")) return {id:args[0],admin_user_id:"u1",device_id:"old-device-123456"};
              if (sql.includes("FROM app_links WHERE id = ?")) return {id:args[0],admin_user_id:"u1",title:"Support",url:"https://example.test"};
              if (sql.includes("FROM releases WHERE id = ?")) return {id:args[0],platform:"android",version_code:10,version_name:"1.0.0"};
              if (sql.includes("FROM announcements WHERE id = ?")) return {id:args[0],title:"Notice",scope:"app",active:1};
              if (sql.includes("FROM subscription_sources s JOIN source_ownership")) return {id:"src1"};
              return null;
            },
            async all() {
              reads.push({sql,args});
              if (sql.includes("FROM admin_vip_activations")) {
                if (activationFailure) throw new Error("activation store unavailable");
                return {results:activations};
              }
              if (sql.includes("FROM app_card_group_mappings WHERE admin_user_id = ? AND group_id = ?")) return {results:cardGroupMappings};
              if (sql.includes("FROM app_card_group_mapping_history")) {
                const [adminId,cardId,cursorCreatedAt,, ,cursorEventId,limit]=args;
                let rows=cardGroupHistory.filter(e=>e.admin_user_id===adminId&&e.card_id===cardId)
                  .sort((a,b)=>b.created_at.localeCompare(a.created_at)||b.event_id.localeCompare(a.event_id));
                if(cursorCreatedAt!==null&&cursorCreatedAt!==undefined) {
                  rows=rows.filter(e=>e.created_at<cursorCreatedAt||
                    (e.created_at===cursorCreatedAt&&e.event_id<cursorEventId));
                }
                return {results:rows.slice(0,limit)};
              }
              if (sql.includes("FROM app_links WHERE admin_user_id = ? AND enabled = 1")) {
                return {results:appLinks.filter(link=>link.admin_user_id===args[0])};
              }
              if (sql.includes("SELECT e.id, e.admin_user_id FROM app_entitlements e") && sql.includes("datetime(e.expires_at) <= datetime('now')")) return {results:expiredEntitlements};
              if (sql.includes("FROM app_entitlements e") && sql.includes("JOIN app_cards c")) {
                const rows = forceInitialEntitlements || !appCards.length ? appEntitlements : appEntitlements.filter(ent => {
                  const card = appCards.find(c => c.id === ent.card_id && c.admin_user_id === ent.admin_user_id);
                  return card && card.status === "used" && !card.manual_disabled &&
                    (!card.expires_at || new Date(card.expires_at).getTime() > Date.now());
                });
                return {results:rows.map(ent => {
                  const card = appCards.find(c => c.id === ent.card_id && c.admin_user_id === ent.admin_user_id);
                  const cardValid = !appCards.length || !!(card && card.status === "used" && !card.manual_disabled &&
                    (!card.expires_at || new Date(card.expires_at).getTime() > Date.now()));
                  const timeValid = !ent.expires_at || new Date(ent.expires_at).getTime() > Date.now();
                  return {
                    ...ent,
                    entitlement_current: ent.entitlement_current ?? (ent.status === "active" && cardValid && timeValid ? 1 : 0),
                    expiry_pending: ent.expiry_pending ?? (ent.status === "active" && (!cardValid || !timeValid) ? 1 : 0),
                    expires_at_epoch: ent.expires_at_epoch ?? (ent.expires_at ? Math.floor(new Date(ent.expires_at).getTime()/1000) : 0),
                    purge_at_epoch: ent.purge_at_epoch ?? (ent.purge_at ? Math.floor(new Date(ent.purge_at).getTime()/1000) : 0),
                  };
                })};
              }
              if (sql.includes("FROM app_entitlements e") && sql.includes("WHERE e.device_id = ?") && !sql.includes("JOIN app_cards c")) {
                return {results:appEntitlements};
              }
              if (sql.includes("FROM app_entitlements") && sql.includes("device_id = ?") && sql.includes("status = 'active'")) return {results:appEntitlements};
              if (sql.includes("SELECT id AS group_id, admin_user_id FROM app_groups WHERE admin_user_id = ? ORDER BY id")) return {results:appGroups.filter(g=>g.admin_user_id===args[0]).map(g=>({group_id:g.id,admin_user_id:g.admin_user_id}))};
              if (sql.includes("FROM app_groups WHERE admin_user_id = ? ORDER BY id")) return {results:appGroups.filter(g=>g.admin_user_id===args[0]).map(g=>({group_id:g.id,admin_user_id:g.admin_user_id}))};
              if (sql.includes("FROM app_groups g")) return {results:appGroups.filter(g=>args.slice(0,-1).includes(g.admin_user_id)&&g.mode!=="free"&&g.mode!=="card")};
              if (sql.includes("FROM app_card_group_mappings m")) {
                const deviceId = args[0];
                const rows = [];
                for (const mapping of cardGroupMappings) {
                  const card = appCards.find(c=>c.id===mapping.card_id&&c.admin_user_id===mapping.admin_user_id);
                  if (appCards.length && (!card || card.status!=="used" || card.manual_disabled ||
                      (card.expires_at && new Date(card.expires_at.replace(" ","T")+"Z").getTime()<=Date.now()))) continue;
                  const entitlement = appEntitlements.find(e =>
                    e.card_id === mapping.card_id &&
                    e.admin_user_id === mapping.admin_user_id &&
                    (!e.device_id || e.device_id === deviceId) &&
                    e.status === "active" &&
                    (!e.expires_at || new Date(e.expires_at.replace(" ", "T") + (e.expires_at.includes("Z") ? "" : "Z")).getTime() > Date.now())
                  );
                  if (!entitlement) continue;
                  const groupId = mapping.group_id || mapping.id;
                  const group = appGroups.find(g=>g.id===groupId&&g.admin_user_id===mapping.admin_user_id&&g.mode==="card"&&(g.enabled===true||g.enabled===1))
                    || (mapping.mode==="card"&&(mapping.enabled===true||mapping.enabled===1)?mapping:null);
                  if (group) rows.push({...group,id:groupId,card_id:mapping.card_id,entitlement_id:entitlement.id});
                }
                return {results:rows};
              }
              if (sql.includes("FROM app_free_grants WHERE device_id = ?")) return {results:appFreeGrants};
              if (sql.includes("FROM app_admin_catalog_state") && sql.includes("current_generation")) {
                const rows = catalogGenerations.filter(row=>args.includes(row.admin_user_id));
                // readAppCatalogGenerations first INSERTs missing state rows at generation zero.
                for (const adminId of args) {
                  if (!rows.some(row=>row.admin_user_id===adminId)) {
                    rows.push({admin_user_id:adminId,current_generation:0});
                  }
                }
                return {results:rows};
              }
              if (sql.includes("FROM app_admin_catalog_events e") && sql.includes("app_device_catalog_event_acks")) return {results:catalogTombstones.filter(row=>args.includes(row.admin_user_id))};
              if (sql.includes("FROM app_groups") && sql.includes("mode = 'free'")) return {results:appGroups.filter(g=>g.mode==="free" && args.includes(g.admin_user_id) && !freeGroupDisabledAdminIds.includes(g.admin_user_id))};
              if (sql.includes("SELECT DISTINCT g.id AS group_id, g.admin_user_id")) return {results:catalogGroupsForSource};
              if (sql.includes("SELECT n.id AS node_id, n.fingerprint") && sql.includes("JOIN subscription_sources s")) return {results:catalogNodes};
              if (sql.includes("SELECT id AS node_id, fingerprint FROM node_records WHERE source_id = ? AND enabled = 1 ORDER BY id")) return {results:catalogNodes};
              if (sql.includes("FROM node_records n") && sql.includes("app_admin_catalog_events e")) return {results:catalogNodes};
              if (sql.includes("FROM app_group_sources gs")) return {results:appGroupNodes.filter(n=>!n.group_id || n.group_id===args[0])};
              if (sql.includes("sqlite_master") && /type\s*=\s*'table'/.test(sql)) {
                const missing = new Set();
                if (missingCardGroupTables) for (const name of ["app_card_group_mappings","app_card_group_admin_requests","app_card_group_mapping_history"]) missing.add(name);
                return {results:args.filter(name=>!missing.has(name)).map(name=>({name}))};
              }
              if (sql.startsWith("PRAGMA table_info(")) {
                if (schemaFailure) throw new Error("schema metadata unavailable");
                return {results:[
                  {cid:0,name:"id",type:"TEXT",notnull:1,dflt_value:null,pk:1},
                  {cid:1,name:"admin_user_id",type:"TEXT",notnull:1,dflt_value:schemaDefault,pk:0},
                ]};
              }
              if (sql.startsWith("PRAGMA index_list(")) {
                return {results:[{seq:0,name:"idx_schema_admin",unique:0,origin:"c",partial:0}]};
              }
              if (sql.startsWith("PRAGMA index_info(")) {
                return {results:[{seqno:0,cid:1,name:"admin_user_id"}]};
              }
              if (sql.startsWith("PRAGMA foreign_key_list(")) return {results:[]};
              if (sql.includes("FROM sqlite_master") && sql.includes("type IN ('trigger','view')")) return {results:[]};
              return {results:[]};
            },
            async run() {
              writes.push({sql,args});
              if (sql.includes("INSERT OR IGNORE INTO app_device_catalog_event_acks")) {
                if (args[1]===failAckInsertEventId) throw new Error(failAckInsertError || "injected ACK insert failure");
                const key=`${args[0]}|${args[1]}`;
                if(!eventAckRows.has(key)) eventAckRows.set(key,{device_id:args[0],event_id:args[1],admin_user_id:args[2],generation:args[3],result_hash:args[4]});
              }
              if (sql.includes("INSERT INTO app_device_admin_sync_state")) { const key=`${args[0]}|${args[1]}`; const previous=deviceAdminSyncState.get(key); if(previous && Number(args[2])===Number(previous.applied_generation) && String(args[3])!==String(previous.snapshot_hash)) throw new Error("H2_RECEIPT_HASH_CONFLICT"); if(!previous || Number(args[2])>=Number(previous.applied_generation)) deviceAdminSyncState.set(key,{device_id:args[0],admin_user_id:args[1],applied_generation:Number(args[2]),snapshot_hash:args[3]}); }
              if (failAuditWrite && sql.includes("INSERT INTO admin_audit_events")) throw new Error("audit store unavailable");
              if (sql.includes("INSERT OR IGNORE INTO app_free_grants")) { const [deviceId,adminId]=args; const existed=appFreeGrants.some(row=>row.device_id===deviceId&&row.admin_user_id===adminId); if(!existed) appFreeGrants.push({device_id:deviceId,admin_user_id:adminId,created_at:"2099-01-01 00:00:00"}); return {meta:{changes:existed?0:1}}; }
              if (sql.includes("INSERT INTO rate_limits(bucket, count, updated_at)")) {
                if (rateLimitFailure) throw new Error("rate limit store unavailable");
                const current=rateBuckets.get(args[0]) || 0;
                rateBuckets.set(args[0], current + 1);
              }
              if (failCapacityAssertion && sql.includes("COUNT(*) FROM app_cards")) throw new Error("assert-failed");
              if (failCardDeleteAssertion && sql.includes("activated_at IS NULL AND used_at IS NULL AND status <> 'used'")) throw new Error("assert-failed");
              if (failCatalogAppliedAckAssertion && sql.includes("FROM app_device_admin_sync_state") && sql.includes("applied_generation >= ?")) throw new Error("assert-failed");
              if (failAppLinkCapacityAssertion && sql.includes("COUNT(*) FROM app_links WHERE admin_user_id = ?")) throw new Error("assert-failed");
              if (failDownloadQuotaAssertion && sql.includes("COUNT(*) FROM download_links WHERE scope = ?")) throw new Error("assert-failed");
              if (failNodeOwnerAssertion && (sql.includes("EXISTS (SELECT 1 FROM user_manual_nodes WHERE id = ? AND user_id = ?)") || sql.includes("EXISTS (SELECT 1 FROM node_records n JOIN source_ownership so ON so.source_id = n.source_id"))) throw new Error("assert-failed");
              return {meta:{changes:1}};
            },
          };
        },
        async first() { return this.bind().first(); },
        async all() { return this.bind().all(); },
        async run() { return this.bind().run(); },
      };
    },
    async batch(statements) {
      batches.push(statements.map(statement => statement.sql || ""));
      const isAckBatch = statements.some(statement =>
        String(statement.sql || "").includes("INSERT OR IGNORE INTO app_device_catalog_event_acks"));
      const writesBefore = writes.length;
      const ackRowsBefore = new Map(eventAckRows);
      const syncStateBefore = new Map([...deviceAdminSyncState].map(([key,row])=>[key,{...row}]));
      const results = [];
      try {
        for (const statement of statements) results.push(await statement.run());
        return results;
      } catch (error) {
        // Model D1 atomic rollback only for the ACK batch under test; preserve
        // legacy mock behavior for unrelated handlers and their existing tests.
        if (isAckBatch) {
          writes.splice(writesBefore);
          eventAckRows.clear();
          for (const [key,row] of ackRowsBefore) eventAckRows.set(key,row);
          deviceAdminSyncState.clear();
          for (const [key,row] of syncStateBefore) deviceAdminSyncState.set(key,row);
        }
        throw error;
      }
    },
  };
}
function businessWrites(db) {
  return db.writes.filter(x => /^(INSERT INTO app_groups|UPDATE app_groups|DELETE FROM app_groups|INSERT OR IGNORE INTO app_group_sources|DELETE FROM app_group_sources|INSERT OR IGNORE INTO app_group_members|DELETE FROM app_group_members|INSERT INTO app_links|DELETE FROM app_links|INSERT INTO app_cards|UPDATE app_cards|INSERT INTO download_links|DELETE FROM download_links|INSERT INTO releases|DELETE FROM releases|INSERT INTO announcements|UPDATE announcements|DELETE FROM announcements|INSERT INTO node_user_metadata|INSERT INTO node_overrides|DELETE FROM node_overrides)/i.test(x.sql.trim()));
}
test("retired legacy APP node subscription routes return 410 without reading node feeds",async()=>{
  for (const path of ["/api/app/nodes?device_id=device12345678&token=legacy-token",
                      "/api/app/free?admin=u1"]) {
    const db=mockDb();
    const {res,json}=await call(db,{path,method:"GET"});
    assert.equal(res.status,410,JSON.stringify(json));
    assert.equal(json.code,"LEGACY_SUBSCRIPTION_DISABLED");
    assert.equal(db.reads.some(x=>/FROM (node_records|subscription_sources|source_ownership)/i.test(x.sql)),false);
    assert.equal(db.batches.length,0);
  }
});

async function call(db,{path="/api/user/app-groups",method="POST",role="user",body={name:"Test group",mode:"assigned"},
  authorization="Bearer test-session",sessionPepper="test-pepper-test-pepper-test-pepper"}={}) {
  const req=new Request("https://worker.test"+path,{
    method,headers:{"Authorization":authorization,"Content-Type":"application/json"},
    ...(method==="GET"||method==="DELETE"?{}:{body:JSON.stringify(body)}),
  });
  const res=await worker.fetch(req,{DB:db,SESSION_PEPPER:sessionPepper});
  return {res,json:await res.json()};
}

test("schema diagnostics expose APP metadata only to a direct super-admin session and hash defaults",async()=>{
  const db=mockDb({role:"super_admin",schemaDefault:"'DO_NOT_ECHO_SCHEMA_DEFAULT'"});
  const {res,json}=await call(db,{path:"/api/super/schema-status",method:"GET",role:"super_admin"});
  assert.equal(res.status,200);assert.equal(json.ok,true);
  assert.equal(json.data.verification,"TABLE_NAMES_ONLY");
  assert.equal(json.data.app_structure.verification,"OBSERVED_SCHEMA_ONLY");
  assert.equal(json.data.app_structure.baseline_comparison,"NOT_CONFIGURED");
  assert.equal(json.data.app_structure.compatibility_verdict,"NOT_EVALUATED");
  assert.equal(json.data.app_structure.tables.length,10);
  const diagnosticNames=json.data.app_structure.tables.map(table=>table.name);
  assert.ok(diagnosticNames.includes("app_card_group_mappings"));
  assert.ok(diagnosticNames.includes("app_card_group_admin_requests"));
  assert.ok(diagnosticNames.includes("app_card_group_mapping_history"));
  assert.ok(db.reads.some(x=>x.sql.startsWith("PRAGMA table_info(") && x.sql.includes("app_card_group_mappings")));
  assert.ok(db.reads.some(x=>x.sql.startsWith("PRAGMA table_info(") && x.sql.includes("app_card_group_admin_requests")));
  assert.ok(db.reads.some(x=>x.sql.startsWith("PRAGMA table_info(") && x.sql.includes("app_card_group_mapping_history")));
  assert.ok(db.reads.some(x=>x.sql.includes("type IN ('trigger','view')") &&
    x.args.includes("app_card_group_mappings") && x.args.includes("app_card_group_admin_requests") &&
    x.args.includes("app_card_group_mapping_history")));
  assert.equal(db.reads.some(x=>/SELECT .*response_json|SELECT .*payload_sha256/i.test(x.sql)),false);
  assert.equal(json.data.app_structure.tables[0].columns[1].name,"admin_user_id");
  assert.equal(json.data.app_structure.tables[0].columns[1].default_present,true);
  assert.match(json.data.app_structure.tables[0].columns[1].default_sha256,/^[a-f0-9]{64}$/);
  assert.equal(JSON.stringify(json).includes("DO_NOT_ECHO_SCHEMA_DEFAULT"),false);
  assert.equal("default_value" in json.data.app_structure.tables[0].columns[1],false);
  assert.equal(json.data.app_structure.tables[0].indexes[0].columns[0].name,"admin_user_id");
  assert.equal(businessWrites(db).length,0);
  assert.equal(db.reads.some(x=>x.sql.startsWith("PRAGMA table_info(")),true);
  assert.equal(JSON.stringify(json).includes("redeem_code_value"),false);
});
test("schema diagnostics reject non-super-admin sessions before metadata reads",async()=>{
  const db=mockDb({role:"user"});
  const {res,json}=await call(db,{path:"/api/super/schema-status",method:"GET"});
  assert.equal(res.status,403);assert.equal(json.ok,false);
  assert.equal(db.reads.some(x=>x.sql.startsWith("PRAGMA table_info(")),false);
});
test("schema metadata failures remain PARTIAL_NOT_VERIFIED and never become a pass",async()=>{
  const db=mockDb({role:"super_admin",schemaFailure:true});
  const {res,json}=await call(db,{path:"/api/super/schema-status",method:"GET",role:"super_admin"});
  assert.equal(res.status,200);assert.equal(json.ok,true);
  assert.equal(json.data.app_structure.verification,"PARTIAL_NOT_VERIFIED");
  assert.equal(json.data.app_structure.compatibility_verdict,"NOT_EVALUATED");
  assert.equal(json.data.app_structure.tables[0].verification,"PARTIAL_NOT_VERIFIED");
  assert.equal(json.data.app_structure.tables[0].columns,null);
  assert.equal(businessWrites(db).length,0);
});

test("anonymous conversion requires a per-user guest key",async()=>{
  const db=mockDb();
  const {res,json}=await call(db,{path:"/api/convert/groups",method:"GET",authorization:""});
  assert.equal(res.status,400);assert.equal(json.code,"GUEST_KEY_REQUIRED");
});

test("anonymous conversion accepts a valid guest key",async()=>{
  const db=mockDb();
  const {res,json}=await call(db,{path:"/api/convert/groups?guest_key=guest-key-123456789",method:"GET",authorization:""});
  assert.equal(res.status,200);assert.equal(json.ok,true);
});

test("malformed Authorization cannot downgrade to anonymous",async()=>{
  const db=mockDb();
  const {res,json}=await call(db,{authorization:"Basic invalid"});
  assert.equal(res.status,401);assert.equal(json.code,"INVALID_SESSION");assert.equal(businessWrites(db).length,0);
});

test("short SESSION_PEPPER fails closed before session lookup",async()=>{
  const db=mockDb();
  const {res,json}=await call(db,{sessionPepper:"too-short"});
  assert.equal(res.status,503);assert.equal(json.code,"SECRET_NOT_CONFIGURED");assert.equal(businessWrites(db).length,0);
});

test("Worker handler rejects L1 group creation before business write",async()=>{
  const db=mockDb();
  const {res,json}=await call(db);
  assert.equal(res.status,403);assert.equal(json.code,"VIP_REQUIRED");assert.equal(businessWrites(db).length,0);
});

test("Worker handler allows active trial group creation",async()=>{
  const db=mockDb({activations:activeTrial});
  const {res,json}=await call(db);
  assert.equal(res.status,201);assert.equal(json.ok,true);assert.equal(businessWrites(db).filter(x=>x.sql.startsWith("INSERT INTO app_groups")).length,1);
  const catalogEvent=db.writes.find(x=>x.sql.includes("INSERT INTO app_admin_catalog_events"));
  assert.ok(catalogEvent);assert.match(catalogEvent.sql,/current_generation \+ 1/);assert.ok(catalogEvent.args.includes("upsert"));assert.match(catalogEvent.sql,/'group'/);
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
  const tombstone=db.writes.find(x=>x.sql.includes("INSERT INTO app_admin_catalog_events"));
  assert.ok(tombstone);
  assert.equal(tombstone.args[1],"tombstone");
  assert.equal(tombstone.args[2],"g1");
  assert.equal(tombstone.args[4],"tombstone");
  assert.equal(tombstone.args[5],"u1");
  assert.ok(tombstone.sql.includes("SELECT ?, c.admin_user_id, c.current_generation + 1, ?, 'group',"));
  assert.ok(tombstone.sql.includes("?, NULL, ?, '', clock.now,"));
  assert.match(tombstone.sql,/clock\.now \+ 86400/);
  const payload=JSON.parse(tombstone.args[3]);
  assert.equal(payload.deleted,true);
  assert.equal(payload.mode,"assigned");
  const deleteBatch=db.batches.find(items=>
    items.some(sql=>sql.startsWith("DELETE FROM app_groups WHERE id = ? AND admin_user_id = ?")) &&
    items.some(sql=>sql.includes("INSERT INTO app_admin_catalog_events")));
  assert.ok(deleteBatch);
  assert.ok(deleteBatch.some(sql=>sql.startsWith("DELETE FROM app_group_sources")));
  assert.ok(deleteBatch.some(sql=>sql.startsWith("DELETE FROM app_group_members")));
  assert.ok(deleteBatch.some(sql=>sql.startsWith("DELETE FROM app_groups WHERE id = ? AND admin_user_id = ?")));
  assert.ok(deleteBatch.some(sql=>sql.includes("INSERT INTO admin_audit_events")));
  assert.equal(deleteBatch.some(sql=>sql.startsWith("DELETE FROM node_records")),false);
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
  assert.ok(db.writes.some(x=>x.sql.includes("INSERT INTO app_admin_catalog_events") && x.args.includes("upsert") && /'group'/.test(x.sql)));
});

test("APP group source attach emits per-node upserts for the attached group in the same batch",async()=>{
  const db=mockDb({
    activations:activeTrial,
    catalogNodes:[{node_id:"node-attach-1",fingerprint:"fp-attach"}],
    sourceEnabled:1,sourceApprovalStatus:"approved",
  });
  const {res}=await call(db,{path:"/api/user/app-groups/g1/sources",method:"POST",body:{source_id:"src1"}});
  assert.equal(res.status,201);
  const nodeEvent=db.writes.find(x=>x.sql.includes("WITH base AS") && x.sql.includes("json_each(?)"));
  assert.ok(nodeEvent);
  const events=JSON.parse(nodeEvent.args[1]);
  assert.equal(events.length,1);assert.equal(events[0].kind,"upsert");
  assert.equal(events[0].group_id,"g1");assert.equal(events[0].node_id,"node-attach-1");
});

test("APP group source detach emits group-scoped node tombstones in the same batch",async()=>{
  const db=mockDb({
    role:"super_admin",actingAs:"u1",scope:"manage",activations:activeTrial,
    groupSourceAttached:true,
    catalogNodes:[{node_id:"node-detach-1",fingerprint:"fp-detach"}],
  });
  const {res}=await call(db,{path:"/api/user/app-groups/g1/sources/src1",method:"DELETE"});
  assert.equal(res.status,200);
  const batch=db.batches.find(items=>items.some(sql=>sql.startsWith("DELETE FROM app_group_sources")));
  assert.ok(batch);
  const nodeEvent=db.writes.find(x=>x.sql.includes("WITH base AS") && x.sql.includes("json_each(?)"));
  assert.ok(nodeEvent);
  const events=JSON.parse(nodeEvent.args[1]);
  assert.equal(events.length,1);assert.equal(events[0].kind,"tombstone");
  assert.equal(events[0].group_id,"g1");assert.equal(events[0].node_id,"node-detach-1");
});

test("Worker handler associates APP member only through group-owner SQL predicate",async()=>{
  const db=mockDb({activations:activeTrial});
  const {res}=await call(db,{path:"/api/user/app-groups/g1/members",method:"POST",body:{device_id:"device12345678"}});
  assert.equal(res.status,201);
  const write=businessWrites(db).find(x=>x.sql.includes("app_group_members"));
  assert.ok(write);assert.match(write.sql,/app_groups WHERE id = \? AND admin_user_id = \?/);
  assert.ok(db.writes.some(x=>x.sql.includes("INSERT INTO app_admin_catalog_events") && x.args.includes("upsert") && /'group'/.test(x.sql)));
});


test("delegated APP group mutation includes the live scope guard in the same D1 batch",async()=>{
  const db=mockDb({role:"super_admin",actingAs:"u1",scope:"manage",activations:activeTrial});
  const {res}=await call(db,{path:"/api/user/app-groups",method:"POST",body:{name:"Scoped",mode:"assigned"}});
  assert.equal(res.status,201);
  assert.ok(db.writes.some(x=>x.sql.includes("FROM admin_user_scopes") && x.sql.includes("revoked_at IS NULL")));
  assert.equal(businessWrites(db).filter(x=>x.sql.startsWith("INSERT INTO app_groups")).length,1);
});

test("expired formal VIP cannot remove an APP group source association as a configuration mutation",async()=>{
  const db=mockDb({activations:expiredFormal});
  const {res,json}=await call(db,{path:"/api/user/app-groups/g1/sources/src1",method:"DELETE"});
  assert.equal(res.status,403);
  assert.equal(json.code,"VIP_REQUIRED");
  assert.equal(businessWrites(db).filter(x=>x.sql.startsWith("DELETE FROM app_group_sources")).length,0);
});

test("APP group source removal checks group ownership in the final SQL and scope batch",async()=>{
  const db=mockDb({role:"super_admin",actingAs:"u1",scope:"manage",activations:activeTrial});
  const {res,json}=await call(db,{path:"/api/user/app-groups/g1/sources/src1",method:"DELETE"});
  assert.equal(res.status,200);
  assert.equal(json.data.removed,true);
  const del=businessWrites(db).find(x=>x.sql.startsWith("DELETE FROM app_group_sources"));
  assert.ok(del);
  assert.match(del.sql,/EXISTS \(SELECT 1 FROM app_groups WHERE id = \? AND admin_user_id = \?\)/);
  assert.ok(db.writes.some(x=>x.sql.includes("FROM admin_user_scopes") && x.sql.includes("revoked_at IS NULL")));
});



test("APP FREE grant claim is device/admin scoped, idempotent and advances catalog atomically",async()=>{
  const db=mockDb({
    shareCodes:[{code:"ABCD1234",admin_user_id:"admin-free-1",username:"Free Admin"}],
    appGroups:[
      {id:"free-admin-1",admin_user_id:"admin-free-1",mode:"free"},
      {id:"free-admin-2",admin_user_id:"admin-free-2",mode:"free"},
    ],
  });
  const body={code:"abcd1234",device_id:"device-free-0001"};
  const first=await call(db,{path:"/api/app/free-grant",method:"POST",body});
  assert.equal(first.res.status,200,JSON.stringify(first.json));
  assert.equal(first.json.data.admin_user_id,"admin-free-1");
  assert.equal(first.json.data.already_granted,false);
  assert.equal(db.writes.filter(x=>x.sql.includes("INSERT OR IGNORE INTO app_free_grants")).length,1);
  const grantBatch=db.batches.find(items=>
    items.some(sql=>sql.includes("INSERT OR IGNORE INTO app_free_grants")) &&
    items.some(sql=>sql.includes("INSERT INTO app_admin_catalog_events")));
  assert.ok(grantBatch,"grant and target-admin catalog refresh must share one batch");
  assert.ok(grantBatch.some(sql=>sql.includes("NOT EXISTS (SELECT 1 FROM app_free_grants WHERE device_id = ? AND admin_user_id = ?)")));
  const eventWrites=db.writes.filter(x=>x.sql.includes("INSERT INTO app_admin_catalog_events"));
  assert.equal(eventWrites.length,1);
  assert.equal(eventWrites[0].args[5],"admin-free-1");

  const repeat=await call(db,{path:"/api/app/free-grant",method:"POST",body});
  assert.equal(repeat.res.status,200,JSON.stringify(repeat.json));
  assert.equal(repeat.json.data.already_granted,true);
  assert.equal(db.writes.filter(x=>x.sql.includes("INSERT OR IGNORE INTO app_free_grants")).length,1);
  assert.equal(db.writes.filter(x=>x.sql.includes("INSERT INTO app_admin_catalog_events")).length,1);

  const secondDevice=await call(db,{path:"/api/app/free-grant",method:"POST",
    body:{code:"ABCD1234",device_id:"device-free-0002"}});
  assert.equal(secondDevice.res.status,200,JSON.stringify(secondDevice.json));
  assert.equal(secondDevice.json.data.already_granted,false);
  assert.equal(db.writes.filter(x=>x.sql.includes("INSERT OR IGNORE INTO app_free_grants")).length,2);
  assert.equal(db.writes.filter(x=>x.sql.includes("INSERT INTO app_admin_catalog_events")).length,2);
});

test("APP FREE grant invalid share-code attempts use an isolated rate-limit bucket",async()=>{
  const db=mockDb();
  const {res,json}=await call(db,{path:"/api/app/free-grant",method:"POST",
    body:{code:"BADCODE1",device_id:"device-free-0001"}});
  assert.equal(res.status,404);
  assert.equal(json.code,"ADMIN_SHARE_CODE_NOT_FOUND");
  const rateWrites=db.writes.filter(x=>x.sql.includes("INSERT INTO rate_limits(bucket, count, updated_at)"));
  assert.ok(rateWrites.length>=1);
  assert.ok(rateWrites.every(x=>String(x.args[0]).startsWith("app:free-grant:failed:v1:")));
});

test("APP FREE grant claim refuses admins that have disabled FREE sharing",async()=>{
  const db=mockDb({
    shareCodes:[{code:"ABCD1234",admin_user_id:"admin-free-1",username:"Free Admin"}],
    freeGroupDisabledAdminIds:["admin-free-1"],
  });
  const {res,json}=await call(db,{path:"/api/app/free-grant",method:"POST",
    body:{code:"ABCD1234",device_id:"device-free-0001"}});
  assert.equal(res.status,403);
  assert.equal(json.code,"FREE_GROUP_DISABLED");
  assert.equal(db.writes.some(x=>x.sql.includes("INSERT OR IGNORE INTO app_free_grants")),false);
});

test("APP groups schema v2 returns separate admin catalogs and generation for FREE-only device",async()=>{
  const db=mockDb({
    appFreeGrants:[{admin_user_id:"u1"}],
    appGroups:[{id:"free-g1",admin_user_id:"u1",name:"Free",mode:"free",enabled:1}],
    catalogGenerations:[{admin_user_id:"u1",current_generation:7}],
  });
  const {res,json}=await call(db,{path:"/api/app/groups?device_id=device12345678&schema_version=2",method:"GET"});
  assert.equal(res.status,200,JSON.stringify(json));assert.equal(json.data.schema_version,2);
  assert.equal(json.data.snapshot_complete,true);
  assert.equal(json.data.catalogs.length,1);
  assert.equal(json.data.catalogs[0].admin_user_id,"u1");
  assert.equal(json.data.catalogs[0].generation,7);
  assert.equal(json.data.catalogs[0].groups[0].id,"free-g1");
  assert.deepEqual(json.data.tombstones,[]);
});

test("entitlement maintenance anchors purge_at to the earliest effective expiry",async()=>{
  const db=mockDb({
    expiredEntitlements:[{id:"ent-card-expiry",admin_user_id:"u1"}],
    appGroups:[{id:"group-expiry",admin_user_id:"u1",name:"Card group",mode:"card",enabled:1}],
  });
  await worker.scheduled({cron:"test"},{DB:db},{});
  const update=(db.batches.flat().find(sql=>sql.startsWith("UPDATE app_entitlements AS e"))||"");
  assert.match(update,/purge_at = CASE/);
  assert.match(update,/datetime\(c\.expires_at\) < datetime\(e\.expires_at\)/);
  assert.match(update,/datetime\(\(\s*SELECT c\.expires_at/);
  assert.match(update,/ELSE datetime\('now', '\+24 hours'\)/);
});

test("APP groups schema v2 includes only supplied unacknowledged tombstone rows",async()=>{
  const tombstone={event_id:"evt-delete-1",admin_user_id:"u1",generation:8,resource_type:"node",group_id:"free-g1",node_id:"node-1",created_at:1795910000,delete_after:1795996400};
  const db=mockDb({
    appFreeGrants:[{admin_user_id:"u1"}],
    appGroups:[{id:"free-g1",admin_user_id:"u1",name:"Free",mode:"free",enabled:1}],
    catalogGenerations:[{admin_user_id:"u1",current_generation:8}],
    catalogTombstones:[tombstone],
  });
  const {res,json}=await call(db,{path:"/api/app/groups?device_id=device12345678&schema_version=2",method:"GET"});
  assert.equal(res.status,200);
  assert.deepEqual(json.data.tombstones,[tombstone]);
  const tombstoneQuery=db.reads.find(read=>read.sql.includes("FROM app_admin_catalog_events e"));
  assert.ok(tombstoneQuery);
  assert.match(tombstoneQuery.sql,/newer\.generation > e\.generation/);
});

test("entitlement maintenance expires entitlements when card expiry or disable removes APP visibility",async()=>{
  const db=mockDb({
    expiredEntitlements:[{id:"ent-expired-card",admin_user_id:"u1"}],
    appGroups:[{id:"group-expiry",admin_user_id:"u1",name:"Card group",mode:"card",enabled:1}],
  });
  await worker.scheduled({cron:"test"},{DB:db},{});
  const batch=db.batches[0] || [];
  assert.ok(batch.join("\n").includes("UPDATE app_entitlements"),JSON.stringify(batch));
  assert.ok(batch.join("\n").includes("INSERT INTO app_admin_catalog_events"));
  const update=batch.find(sql=>sql.startsWith("UPDATE app_entitlements"));
  assert.match(update,/app_cards c/);
  assert.match(update,/manual_disabled/);
  assert.match(update,/c\.expires_at/);
  const event=db.writes.find(write=>write.sql.includes("INSERT INTO app_admin_catalog_events"));
  assert.ok(event);
  assert.ok(event.args.some(value=>String(value).includes('"entitlement_expired":true')));
});

test("APP groups schema version rejects unsupported explicit versions",async()=>{
  const db=mockDb();
  const {res,json}=await call(db,{path:"/api/app/groups?device_id=device12345678&schema_version=3",method:"GET"});
  assert.equal(res.status,400);assert.equal(json.code,"UNSUPPORTED_GROUP_SCHEMA");
});


test("FREE-only grant can advance its own catalog and ACK an expired tombstone atomically",async()=>{
  const db=mockDb({
    appFreeGrants:[{admin_user_id:"u1"}],
    catalogGenerations:[{admin_user_id:"u1",current_generation:4}],
    catalogAckEvent:{event_id:"evt-delete-1",admin_user_id:"u1",generation:4,event_kind:"tombstone",delete_after:1500},
    serverTime:2000,
  });
  const {res,json}=await call(db,{
    path:"/api/app/groups/ack?device_id=device12345678",method:"POST",
    body:{schema_version:2,
      applied_generations:[{admin_user_id:"u1",generation:4,snapshot_hash:"a".repeat(64)}],
      acks:[{event_id:"evt-delete-1",generation:4,result_hash:"b".repeat(64)}]},
  });
  assert.equal(res.status,200);assert.equal(json.data.applied_admin_count,1);assert.equal(json.data.ack_count,1);
  const batch=db.batches.find(items=>items.some(sql=>sql.includes("INSERT OR IGNORE INTO app_device_catalog_event_acks")));
  assert.ok(batch);
  assert.ok(batch.some(sql=>sql.includes("INSERT INTO app_device_admin_sync_state")));
  assert.ok(batch.some(sql=>sql.includes("applied_generation >= ?")));
  assert.ok(batch.some(sql=>sql.includes("event_kind = 'tombstone'")));
});

test("ACK duplicate event replay is idempotent and returns the request count",async()=>{
  const db=mockDb({
    appFreeGrants:[{device_id:"device12345678",admin_user_id:"u1"}],
    catalogGenerations:[{admin_user_id:"u1",current_generation:4}],
    catalogAckEvent:{event_id:"evt-replay-1",admin_user_id:"u1",generation:4,event_kind:"tombstone",delete_after:1500},
    serverTime:2000,
  });
  const body={schema_version:2,acks:[{event_id:"evt-replay-1",generation:4,result_hash:"a".repeat(64)}]};
  const first=await call(db,{path:"/api/app/groups/ack?device_id=device12345678",method:"POST",body});
  const second=await call(db,{path:"/api/app/groups/ack?device_id=device12345678",method:"POST",body});
  assert.equal(first.res.status,200);assert.equal(second.res.status,200);
  assert.equal(first.json.data.ack_count,1);assert.equal(second.json.data.ack_count,1);
  assert.equal(first.json.data.device_id,"device12345678");
  assert.equal(db.eventAckRows.size,1);
});

test("ACK different result_hash replay is currently silently ignored and keeps the first stored hash",async()=>{
  const db=mockDb({
    appFreeGrants:[{device_id:"device12345678",admin_user_id:"u1"}],
    catalogGenerations:[{admin_user_id:"u1",current_generation:4}],
    catalogAckEvents:[{event_id:"evt-hash-conflict",admin_user_id:"u1",generation:4,event_kind:"tombstone",delete_after:1500}],
    serverTime:2000,
  });
  const path="/api/app/groups/ack?device_id=device12345678";
  const first=await call(db,{path,method:"POST",body:{schema_version:2,acks:[{event_id:"evt-hash-conflict",generation:4,result_hash:"a".repeat(64)}]}});
  const replay=await call(db,{path,method:"POST",body:{schema_version:2,acks:[{event_id:"evt-hash-conflict",generation:4,result_hash:"b".repeat(64)}]}});
  assert.equal(first.res.status,200);assert.equal(replay.res.status,200);
  assert.equal(replay.json.data.ack_count,1);
  assert.equal(db.eventAckRows.size,1);
  assert.equal(db.eventAckRows.get("device12345678|evt-hash-conflict").result_hash,"a".repeat(64));
});

test("ACK mixed replay with a new event stores the new row but ack_count remains request count",async()=>{
  const db=mockDb({
    appFreeGrants:[{device_id:"device12345678",admin_user_id:"u1"}],
    catalogGenerations:[{admin_user_id:"u1",current_generation:4}],
    catalogAckEvents:[
      {event_id:"evt-existing",admin_user_id:"u1",generation:4,event_kind:"tombstone",delete_after:1500},
      {event_id:"evt-new",admin_user_id:"u1",generation:4,event_kind:"tombstone",delete_after:1500},
    ],
    serverTime:2000,
  });
  const path="/api/app/groups/ack?device_id=device12345678";
  const first=await call(db,{path,method:"POST",body:{schema_version:2,acks:[{event_id:"evt-existing",generation:4,result_hash:"a".repeat(64)}]}});
  assert.equal(first.res.status,200);
  const mixed=await call(db,{path,method:"POST",body:{schema_version:2,acks:[
    {event_id:"evt-existing",generation:4,result_hash:"b".repeat(64)},
    {event_id:"evt-new",generation:4,result_hash:"c".repeat(64)},
  ]}});
  assert.equal(mixed.res.status,200,JSON.stringify(mixed.json));
  assert.equal(mixed.json.data.ack_count,2);
  assert.equal(db.eventAckRows.size,2);
  assert.equal(db.eventAckRows.get("device12345678|evt-existing").result_hash,"a".repeat(64));
  assert.equal(db.eventAckRows.get("device12345678|evt-new").result_hash,"c".repeat(64));
});

test("ACK uniqueness is device/event scoped and stores independent hashes per device",async()=>{
  const db=mockDb({
    appFreeGrants:[
      {device_id:"device12345678",admin_user_id:"u1"},
      {device_id:"device87654321",admin_user_id:"u1"},
    ],
    catalogGenerations:[{admin_user_id:"u1",current_generation:4}],
    catalogAckEvents:[{event_id:"evt-two-devices",admin_user_id:"u1",generation:4,event_kind:"tombstone",delete_after:1500}],
    serverTime:2000,
  });
  for (const [deviceId,hash] of [["device12345678","a".repeat(64)],["device87654321","b".repeat(64)]]) {
    const {res}=await call(db,{path:`/api/app/groups/ack?device_id=${deviceId}`,method:"POST",
      body:{schema_version:2,acks:[{event_id:"evt-two-devices",generation:4,result_hash:hash}]}});
    assert.equal(res.status,200);
  }
  assert.equal(db.eventAckRows.size,2);
  assert.equal(db.eventAckRows.get("device12345678|evt-two-devices").result_hash,"a".repeat(64));
  assert.equal(db.eventAckRows.get("device87654321|evt-two-devices").result_hash,"b".repeat(64));
});

test("H2 same-generation different snapshot hash is rejected with HTTP 409 and immutable receipt retained",async()=>{
  const db=mockDb({
    appFreeGrants:[{device_id:"device12345678",admin_user_id:"u1"}],
    catalogGenerations:[{admin_user_id:"u1",current_generation:4}],
  });
  const path="/api/app/groups/ack?device_id=device12345678";
  const first=await call(db,{path,method:"POST",body:{schema_version:2,
    applied_generations:[{admin_user_id:"u1",generation:4,snapshot_hash:"a".repeat(64)}]}});
  const exactReplay=await call(db,{path,method:"POST",body:{schema_version:2,
    applied_generations:[{admin_user_id:"u1",generation:4,snapshot_hash:"a".repeat(64)}]}});
  const conflict=await call(db,{path,method:"POST",body:{schema_version:2,
    applied_generations:[{admin_user_id:"u1",generation:4,snapshot_hash:"b".repeat(64)}]}});
  assert.equal(first.res.status,200);
  assert.equal(exactReplay.res.status,200,"exact evidence replay must remain idempotent");
  assert.equal(conflict.res.status,409);
  assert.equal(conflict.json.code,"H2_RECEIPT_HASH_CONFLICT");
  assert.equal(db.deviceAdminSyncState.size,1);
  assert.equal(db.deviceAdminSyncState.get("device12345678|u1").applied_generation,4);
  assert.equal(db.deviceAdminSyncState.get("device12345678|u1").snapshot_hash,"a".repeat(64),
    "conflicting evidence must never overwrite the original H2 receipt");
});

test("ACK rejects duplicate event_id entries in one request before submitting a batch",async()=>{
  const db=mockDb({
    appFreeGrants:[{device_id:"device12345678",admin_user_id:"u1"}],
    catalogGenerations:[{admin_user_id:"u1",current_generation:4}],
    catalogAckEvent:{event_id:"evt-duplicate-input",admin_user_id:"u1",generation:4,event_kind:"tombstone",delete_after:1500},
    serverTime:2000,
  });
  const {res,json}=await call(db,{path:"/api/app/groups/ack?device_id=device12345678",method:"POST",
    body:{schema_version:2,acks:[
      {event_id:"evt-duplicate-input",generation:4,result_hash:"a".repeat(64)},
      {event_id:"evt-duplicate-input",generation:4,result_hash:"a".repeat(64)},
    ]}});
  assert.equal(res.status,400);assert.equal(json.code,"DUPLICATE_ACK_EVENT");
  assert.equal(db.batches.some(batch=>batch.some(sql=>sql.includes("INSERT OR IGNORE INTO app_device_catalog_event_acks"))),false);
});

test("ACK response exposes counts only and no per-event inserted or conflict receipts",async()=>{
  const db=mockDb({
    appFreeGrants:[{device_id:"device12345678",admin_user_id:"u1"}],
    catalogGenerations:[{admin_user_id:"u1",current_generation:4}],
    catalogAckEvent:{event_id:"evt-count-only",admin_user_id:"u1",generation:4,event_kind:"tombstone",delete_after:1500},
    serverTime:2000,
  });
  const {res,json}=await call(db,{path:"/api/app/groups/ack?device_id=device12345678",method:"POST",
    body:{schema_version:2,acks:[{event_id:"evt-count-only",generation:4,result_hash:"a".repeat(64)}]}});
  assert.equal(res.status,200);
  assert.deepEqual(Object.keys(json.data).sort(),["ack_count","applied_admin_count","device_id"]);
  assert.equal(json.data.ack_count,1);
});

test("ACK accepts exactly 100 events and rejects 101 before event lookup",async()=>{
  const makeEvents=count=>Array.from({length:count},(_,i)=>({
    event_id:`evt-batch-${String(i).padStart(3,"0")}`,generation:4,result_hash:"b".repeat(64),
  }));
  const db=mockDb({
    appFreeGrants:[{device_id:"device12345678",admin_user_id:"u1"}],
    catalogGenerations:[{admin_user_id:"u1",current_generation:4}],
    catalogAckEvent:{event_id:"evt-placeholder",admin_user_id:"u1",generation:4,event_kind:"tombstone",delete_after:1500},
    serverTime:2000,
  });
  const accepted=await call(db,{path:"/api/app/groups/ack?device_id=device12345678",method:"POST",
    body:{schema_version:2,acks:makeEvents(100)}});
  assert.equal(accepted.res.status,200);
  assert.equal(accepted.json.data.ack_count,100);
  const rejectedDb=mockDb({appFreeGrants:[{device_id:"device12345678",admin_user_id:"u1"}]});
  const rejected=await call(rejectedDb,{path:"/api/app/groups/ack?device_id=device12345678",method:"POST",
    body:{schema_version:2,acks:makeEvents(101)}});
  assert.equal(rejected.res.status,400);assert.equal(rejected.json.code,"ACK_BATCH_TOO_LARGE");
  assert.equal(rejectedDb.reads.some(x=>x.sql.includes("FROM app_admin_catalog_events WHERE event_id = ?")),false);
});

test("ACK accepts exactly 100 applied administrators and rejects 101",async()=>{
  const admins=Array.from({length:100},(_,i)=>`admin-${String(i).padStart(3,"0")}`);
  const db=mockDb({
    appFreeGrants:admins.map(admin_user_id=>({device_id:"device12345678",admin_user_id})),
    catalogGenerations:admins.map(admin_user_id=>({admin_user_id,current_generation:4})),
  });
  const accepted=await call(db,{path:"/api/app/groups/ack?device_id=device12345678",method:"POST",
    body:{schema_version:2,applied_generations:admins.map(admin_user_id=>({
      admin_user_id,generation:4,snapshot_hash:"c".repeat(64),
    }))}});
  assert.equal(accepted.res.status,200);
  assert.equal(accepted.json.data.applied_admin_count,100);
  const rejectedDb=mockDb({appFreeGrants:[{device_id:"device12345678",admin_user_id:"u1"}]});
  const overLimit=Array.from({length:101},(_,i)=>({
    admin_user_id:`admin-${String(i).padStart(3,"0")}`,generation:0,snapshot_hash:"d".repeat(64),
  }));
  const rejected=await call(rejectedDb,{path:"/api/app/groups/ack?device_id=device12345678",method:"POST",
    body:{schema_version:2,applied_generations:overLimit}});
  assert.equal(rejected.res.status,400);assert.equal(rejected.json.code,"ACK_BATCH_TOO_LARGE");
  assert.equal(rejectedDb.batches.length,0);
});

test("mixed applied-generation and event ACK batch rolls back every write on assertion failure",async()=>{
  const db=mockDb({
    appFreeGrants:[{device_id:"device12345678",admin_user_id:"u1"}],
    catalogGenerations:[{admin_user_id:"u1",current_generation:4}],
    catalogAckEvent:{event_id:"evt-mixed-atomic",admin_user_id:"u1",generation:4,event_kind:"tombstone",delete_after:1500},
    serverTime:2000,failCatalogAppliedAckAssertion:true,
  });
  const {res,json}=await call(db,{path:"/api/app/groups/ack?device_id=device12345678",method:"POST",
    body:{schema_version:2,
      applied_generations:[{admin_user_id:"u1",generation:4,snapshot_hash:"e".repeat(64)}],
      acks:[{event_id:"evt-mixed-atomic",generation:4,result_hash:"f".repeat(64)}]}});
  assert.equal(res.status,409);assert.equal(json.code,"ACK_STATE_CHANGED");
  assert.equal(db.writes.some(x=>x.sql.includes("INSERT INTO app_device_admin_sync_state")),false);
  assert.equal(db.eventAckRows.size,0);
  assert.equal(db.deviceAdminSyncState.size,0,"H2 state must roll back with the failed ACK batch");
});

test("ACK batch rolls back H2 and earlier event receipts when a later event insert fails",async()=>{
  const db=mockDb({
    appFreeGrants:[{device_id:"device12345678",admin_user_id:"u1"}],
    catalogGenerations:[{admin_user_id:"u1",current_generation:4}],
    catalogAckEvents:[
      {event_id:"evt-atomic-first",admin_user_id:"u1",generation:4,event_kind:"tombstone",delete_after:1500},
      {event_id:"evt-atomic-second",admin_user_id:"u1",generation:4,event_kind:"tombstone",delete_after:1500},
    ],
    deviceAdminSyncRows:[{device_id:"device12345678",admin_user_id:"u1",applied_generation:2,snapshot_hash:"1".repeat(64)}],
    serverTime:2000,
    failAckInsertEventId:"evt-atomic-second",
  });
  const {res}=await call(db,{path:"/api/app/groups/ack?device_id=device12345678",method:"POST",
    body:{schema_version:2,
      applied_generations:[{admin_user_id:"u1",generation:4,snapshot_hash:"4".repeat(64)}],
      acks:[
        {event_id:"evt-atomic-first",generation:4,result_hash:"a".repeat(64)},
        {event_id:"evt-atomic-second",generation:4,result_hash:"b".repeat(64)},
      ]}});
  assert.equal(res.status,500);
  assert.equal(db.eventAckRows.size,0,"first event insert must roll back after second insert fails");
  assert.equal(db.deviceAdminSyncState.get("device12345678|u1").applied_generation,2);
  assert.equal(db.deviceAdminSyncState.get("device12345678|u1").snapshot_hash,"1".repeat(64));
  assert.equal(db.writes.some(x=>x.sql.includes("INSERT INTO app_device_admin_sync_state")||
    x.sql.includes("INSERT OR IGNORE INTO app_device_catalog_event_acks")),false);
});

test("H3 immutable ACK evidence conflicts map to stable HTTP 409",async()=>{
  const db=mockDb({
    appFreeGrants:[{device_id:"device12345678",admin_user_id:"u1"}],
    catalogGenerations:[{admin_user_id:"u1",current_generation:4}],
    catalogAckEvent:{event_id:"evt-h3-conflict",admin_user_id:"u1",generation:4,event_kind:"tombstone",delete_after:1500},
    deviceAdminSyncRows:[{device_id:"device12345678",admin_user_id:"u1",applied_generation:4,snapshot_hash:"a".repeat(64)}],
    serverTime:2000,
    failAckInsertEventId:"evt-h3-conflict",
    failAckInsertError:"H3_ACK_RESULT_HASH_CONFLICT",
  });
  const {res,json}=await call(db,{path:"/api/app/groups/ack?device_id=device12345678",method:"POST",
    body:{schema_version:2,acks:[{event_id:"evt-h3-conflict",generation:4,result_hash:"b".repeat(64)}]}});
  assert.equal(res.status,409);
  assert.equal(json.code,"H3_ACK_RESULT_HASH_CONFLICT");
  assert.equal(db.eventAckRows.size,0);
});

test("FREE grant cannot ACK a tombstone belonging to another administrator",async()=>{
  const db=mockDb({
    appFreeGrants:[{admin_user_id:"u1"}],
    catalogGenerations:[{admin_user_id:"u1",current_generation:4}],
    catalogAckEvent:{event_id:"evt-cross-admin",admin_user_id:"u2",generation:4,event_kind:"tombstone",delete_after:1500},
    serverTime:2000,
  });
  const {res,json}=await call(db,{
    path:"/api/app/groups/ack?device_id=device12345678",method:"POST",
    body:{schema_version:2,acks:[{event_id:"evt-cross-admin",generation:4,result_hash:"c".repeat(64)}]},
  });
  assert.equal(res.status,403);assert.equal(json.code,"ACK_SCOPE_DENIED");
  assert.equal(db.batches.some(batch=>batch.some(sql=>sql.includes("INSERT OR IGNORE INTO app_device_catalog_event_acks"))),false);
});

test("APP ACK accepts v1 JSON body credentials while keeping ACK evidence in the same body",async()=>{
  const deviceId="device-expired-123",secret="test-pepper-test-pepper-test-pepper";
  const token=await appEntitlementToken(secret,"ent-body-ack",deviceId);
  const db=mockDb({
    appEntitlements:[{id:"ent-body-ack",admin_user_id:"admin-body",device_id:deviceId,status:"expired"}],
    catalogGenerations:[{admin_user_id:"admin-body",current_generation:9}],
    catalogAckEvent:{event_id:"evt-body-ack",admin_user_id:"admin-body",generation:9,event_kind:"tombstone",delete_after:1500},
    deviceAdminSyncRows:[{device_id:deviceId,admin_user_id:"admin-body",applied_generation:9,snapshot_hash:"a".repeat(64)}],
    serverTime:2000,
  });
  const {res,json}=await call(db,{path:"/api/app/groups/ack",method:"POST",sessionPepper:secret,
    body:{transport_version:1,device_id:deviceId,tokens:[token],schema_version:2,
      acks:[{event_id:"evt-body-ack",generation:9,result_hash:"b".repeat(64)}],
      padding:"x".repeat(40*1024)}});
  assert.equal(res.status,200,JSON.stringify(json));
  assert.equal(json.data.ack_count,1);
});

test("ACK is rejected before the server tombstone deadline",async()=>{
  const db=mockDb({
    appFreeGrants:[{admin_user_id:"u1"}],
    catalogGenerations:[{admin_user_id:"u1",current_generation:4}],
    catalogAckEvent:{event_id:"evt-too-early",admin_user_id:"u1",generation:4,event_kind:"tombstone",delete_after:2500},
    serverTime:2000,
  });
  const {res,json}=await call(db,{
    path:"/api/app/groups/ack?device_id=device12345678",method:"POST",
    body:{schema_version:2,acks:[{event_id:"evt-too-early",generation:4,result_hash:"d".repeat(64)}]},
  });
  assert.equal(res.status,409);assert.equal(json.code,"ACK_BEFORE_DELETE_DEADLINE");
  assert.equal(db.batches.some(batch=>batch.some(sql=>sql.includes("INSERT OR IGNORE INTO app_device_catalog_event_acks"))),false);
});

test("ACK fails closed when device has not applied the tombstone generation",async()=>{
  const db=mockDb({
    appFreeGrants:[{admin_user_id:"u1"}],
    catalogGenerations:[{admin_user_id:"u1",current_generation:4}],
    catalogAckEvent:{event_id:"evt-not-applied",admin_user_id:"u1",generation:4,event_kind:"tombstone",delete_after:1500},
    serverTime:2000,failCatalogAppliedAckAssertion:true,
  });
  const {res,json}=await call(db,{
    path:"/api/app/groups/ack?device_id=device12345678",method:"POST",
    body:{schema_version:2,acks:[{event_id:"evt-not-applied",generation:4,result_hash:"f".repeat(64)}]},
  });
  assert.equal(res.status,409);assert.equal(json.code,"ACK_STATE_CHANGED");
  const batch=db.batches.find(items=>items.some(sql=>sql.includes("INSERT OR IGNORE INTO app_device_catalog_event_acks")));
  assert.ok(batch);
  assert.ok(batch.some(sql=>sql.includes("FROM app_device_admin_sync_state") && sql.includes("applied_generation >= ?")));
  assert.equal(db.writes.some(write=>write.sql.includes("INSERT OR IGNORE INTO app_device_catalog_event_acks")),false);
});

test("ACK rejects applied generation newer than the server catalog",async()=>{
  const db=mockDb({
    appFreeGrants:[{admin_user_id:"u1"}],
    catalogGenerations:[{admin_user_id:"u1",current_generation:3}],
  });
  const {res,json}=await call(db,{
    path:"/api/app/groups/ack?device_id=device12345678",method:"POST",
    body:{schema_version:2,applied_generations:[{admin_user_id:"u1",generation:4,snapshot_hash:"e".repeat(64)}]},
  });
  assert.equal(res.status,409);assert.equal(json.code,"INVALID_APPLIED_GENERATION");
});

test("APP card generation rechecks total and unactivated stock limits inside its batch",async()=>{
  const db=mockDb({activations:activeTrial});
  const {res}=await call(db,{path:"/api/user/app-cards",method:"POST",body:{count:2,days:30}});
  assert.equal(res.status,201);
  const capacityChecks=db.writes.filter(x=>x.sql.includes("COUNT(*) FROM app_cards"));
  assert.equal(capacityChecks.length,2);
  assert.ok(businessWrites(db).some(x=>x.sql.startsWith("INSERT INTO app_cards")));
});

test("APP card generation fails closed when the in-batch capacity assertion detects a concurrent fill",async()=>{
  const db=mockDb({activations:activeTrial,failCapacityAssertion:true});
  const {res,json}=await call(db,{path:"/api/user/app-cards",method:"POST",body:{count:2,days:30}});
  assert.equal(res.status,409);
  assert.equal(json.code,"APP_CARD_CAPACITY_CHANGED");
  assert.equal(businessWrites(db).filter(x=>x.sql.startsWith("INSERT INTO app_cards")).length,0);
});


test("super APP permission update batches admin existence, upsert and audit while preserving omitted free-group setting",async()=>{
  const db=mockDb({role:"super_admin"});
  const {res,json}=await call(db,{path:"/api/super/app-perms/u1",method:"PUT",body:{links_enabled:0,max_links:4}});
  assert.equal(res.status,200);assert.equal(json.ok,true);
  const upsert=db.writes.find(x=>x.sql.includes("INSERT INTO admin_app_perms"));
  assert.ok(upsert);assert.match(upsert.sql,/free_group_enabled=CASE WHEN \? = 1 THEN excluded\.free_group_enabled ELSE admin_app_perms\.free_group_enabled END/);
  assert.equal(upsert.args[4],0);
  assert.ok(db.writes.some(x=>x.sql.includes("FROM app_users WHERE id = ?")));
  assert.ok(db.writes.some(x=>x.sql.includes("INSERT INTO admin_audit_events")));
});

test("super APP FREE visibility toggle advances only the target admin catalog in the same batch",async()=>{
  const db=mockDb({role:"super_admin",appGroups:[
    {id:"free-u1",admin_user_id:"u1",mode:"free"},
    {id:"assigned-u1",admin_user_id:"u1",mode:"assigned"},
    {id:"free-u2",admin_user_id:"u2",mode:"free"},
  ]});
  const {res,json}=await call(db,{path:"/api/super/app-perms/u1",method:"PUT",body:{free_group_enabled:false}});
  assert.equal(res.status,200,JSON.stringify(json));
  const batch=db.batches.find(items=>
    items.some(sql=>sql.includes("INSERT INTO admin_app_perms")) &&
    items.some(sql=>sql.includes("INSERT INTO app_admin_catalog_events")));
  assert.ok(batch,"permission mutation and catalog events must share one batch");
  assert.ok(batch.some(sql=>sql.includes("COALESCE((SELECT free_group_enabled FROM admin_app_perms")));
  const events=db.writes.filter(x=>x.sql.includes("INSERT INTO app_admin_catalog_events"));
  assert.equal(events.length,2,"only groups owned by target admin should receive refresh events");
  assert.ok(events.every(x=>JSON.parse(x.args[3]).free_group_enabled===0));
  assert.ok(events.every(x=>x.args[5]==="u1"));
});

test("super APP FREE visibility no-op does not emit catalog generations",async()=>{
  const db=mockDb({role:"super_admin",appGroups:[{id:"free-u1",admin_user_id:"u1",mode:"free"}]});
  const {res}=await call(db,{path:"/api/super/app-perms/u1",method:"PUT",body:{free_group_enabled:true}});
  assert.equal(res.status,200);
  assert.equal(db.writes.some(x=>x.sql.includes("INSERT INTO app_admin_catalog_events")),false);
});

test("super APP entitlement rebind uses compare-and-swap and atomic audit",async()=>{
  const db=mockDb({role:"super_admin"});
  const {res,json}=await call(db,{path:"/api/super/app-entitlements/ent-1/rebind",method:"POST",body:{device_id:"new-device-123456"}});
  assert.equal(res.status,200);assert.equal(json.data.device_id,"new-device-123456");
  const update=db.writes.find(x=>x.sql.startsWith("UPDATE app_entitlements SET device_id"));
  assert.ok(update);assert.match(update.sql,/WHERE id = \? AND device_id = \?/);
  assert.deepEqual(update.args,["new-device-123456","ent-1","old-device-123456"]);
  assert.ok(db.writes.some(x=>x.sql.includes("FROM app_entitlements WHERE id = ? AND device_id = ?")));
  assert.ok(db.writes.some(x=>x.sql.includes("INSERT INTO admin_audit_events")));
});

test("super APP link delete batches final existence check, delete and audit",async()=>{
  const db=mockDb({role:"super_admin"});
  const {res,json}=await call(db,{path:"/api/super/app-links/link-1",method:"DELETE"});
  assert.equal(res.status,200);assert.equal(json.data.deleted,true);
  const del=db.writes.find(x=>x.sql.startsWith("DELETE FROM app_links"));
  assert.ok(del);assert.deepEqual(del.args,["link-1"]);
  assert.ok(db.writes.some(x=>x.sql.includes("INSERT INTO admin_audit_events")));
});


test("mapped card groups cannot be physically deleted before APP tombstone cleanup support",async()=>{
  const db=mockDb({
    activations:activeTrial,cardGroupMappingTable:true,
    cardGroupMappings:[{status:"removed"}],
    resource:{id:"g1",admin_user_id:"u1",name:"Card group",mode:"card",created_at:"2026-10-20 00:00:00"},
  });
  const {res,json}=await call(db,{path:"/api/user/app-groups/g1",method:"DELETE"});
  assert.equal(res.status,409);
  assert.equal(json.code,"APP_GROUP_HAS_CARD_MAPPING_HISTORY");
  assert.equal(db.batches.length,0);
  assert.ok(db.writes.every(x => !x.sql.includes("DELETE FROM app_groups") && !x.sql.includes("DELETE FROM app_group_sources") && !x.sql.includes("DELETE FROM app_group_members")));
});
test("card group mode cannot change while active card mappings exist",async()=>{
  const db=mockDb({
    activations:activeTrial,cardGroupMappingTable:true,
    cardGroupMappings:[{status:"active"}],
    resource:{id:"g1",admin_user_id:"u1",name:"Card group",mode:"card",created_at:"2026-10-20 00:00:00"},
  });
  const {res,json}=await call(db,{path:"/api/user/app-groups/g1",method:"PUT",body:{mode:"free"}});
  assert.equal(res.status,409);
  assert.equal(json.code,"APP_GROUP_HAS_ACTIVE_CARD_MAPPINGS");
  assert.equal(db.batches.length,0);
  assert.ok(db.writes.every(x => !x.sql.includes("UPDATE app_groups SET name=?")));
});

test("Protocol66 card-group route fails closed while mapping tables are absent",async()=>{
  const db=mockDb({activations:activeTrial,missingCardGroupTables:true});
  const {res,json}=await call(db,{path:"/api/user/app-cards/card-1/groups",method:"GET"});
  assert.equal(res.status,503);
  assert.equal(json.code,"CARD_GROUP_SCHEMA_NOT_READY");
  assert.deepEqual(json.missing,["app_card_group_mappings","app_card_group_admin_requests","app_card_group_mapping_history"]);
  assert.equal(db.batches.length,0);
  assert.ok(db.writes.every(x => !x.sql.includes("app_card_group_mappings") && !x.sql.includes("app_card_group_admin_requests") && !x.sql.includes("app_card_group_mapping_history")));
});
test("direct super-admin can read cross-admin CARD history with audit",async()=>{
  const db=mockDb({
    role:"super_admin",
    cardOwnerOverride:{id:"card-1",admin_user_id:"u2"},
    cardGroupHistory:[{
      event_id:"cgh_super_01",admin_user_id:"u1",card_id:"card-1",group_id:"group-1",
      action:"mapping_added",actor_user_id:"u1",request_id:"trace-super-1",
      before_json:'{"active_group_ids":[],"group_id":"group-1","mapped":false}',
      after_json:'{"active_group_ids":["group-1"],"group_id":"group-1","mapped":true}',
      created_at:"2026-11-29 06:00:00",
    }],
  });
  const {res,json}=await call(db,{path:"/api/super/app-cards/card-1/groups/history?admin_id=u1",method:"GET"});
  assert.equal(res.status,200);
  assert.equal(json.data.admin_user_id,"u1");
  assert.equal(json.data.events.length,1);
  assert.equal(json.data.events[0].groupId,"group-1");
  assert.ok(db.batches.some(batch=>batch.some(sql=>sql.includes("INSERT INTO admin_audit_events"))));
  assert.ok(db.writes.some(x=>x.sql.includes("INSERT INTO admin_audit_events") && x.args.includes("app_card_groups.history.super_read")));
  assert.equal(JSON.stringify(json).includes("redeem"),false);
});

test("super-admin CARD history supports stable cursor pagination and audits each page",async()=>{
  const event=(id)=>({
    event_id:id,admin_user_id:"u1",card_id:"card-1",group_id:"group-1",
    action:"mapping_added",actor_user_id:"u1",request_id:"trace-super-page",
    before_json:'{"active_group_ids":[],"group_id":"group-1","mapped":false}',
    after_json:'{"active_group_ids":["group-1"],"group_id":"group-1","mapped":true}',
    created_at:"2026-11-29 06:00:00",
  });
  const db=mockDb({role:"super_admin",cardGroupHistory:[event("cgh_01"),event("cgh_02")]});
  const first=await call(db,{path:"/api/super/app-cards/card-1/groups/history?admin_id=u1&limit=1",method:"GET"});
  assert.equal(first.res.status,200);
  assert.deepEqual(first.json.data.events.map(e=>e.eventId),["cgh_02"]);
  assert.equal(typeof first.json.data.next_cursor,"string");
  const second=await call(db,{path:"/api/super/app-cards/card-1/groups/history?admin_id=u1&limit=1&cursor="+encodeURIComponent(first.json.data.next_cursor),method:"GET"});
  assert.equal(second.res.status,200);
  assert.deepEqual(second.json.data.events.map(e=>e.eventId),["cgh_01"]);
  assert.equal(second.json.data.next_cursor,null);
  assert.equal(db.writes.filter(x=>x.args.includes("app_card_groups.history.super_read")).length,2);
});

test("super-admin CARD history fails closed when its audit write is unavailable",async()=>{
  const db=mockDb({role:"super_admin",failAuditWrite:true,cardGroupHistory:[{
    event_id:"cgh_super_fail",admin_user_id:"u1",card_id:"card-1",group_id:"group-1",
    action:"mapping_added",actor_user_id:"u1",request_id:"trace-super-fail",
    before_json:'{"active_group_ids":[],"group_id":"group-1","mapped":false}',
    after_json:'{"active_group_ids":["group-1"],"group_id":"group-1","mapped":true}',
    created_at:"2026-11-29 06:00:00",
  }]});
  const {res,json}=await call(db,{path:"/api/super/app-cards/card-1/groups/history?admin_id=u1",method:"GET"});
  assert.equal(res.status,503);
  assert.equal(json.code,"CARD_GROUP_HISTORY_AUDIT_UNAVAILABLE");
  assert.equal("data" in json,false);
  assert.ok(db.writes.some(x=>x.sql.includes("INSERT INTO admin_audit_events")));
});

test("cross-admin CARD history rejects non-super and impersonated sessions before schema reads",async()=>{
  const userDb=mockDb({role:"user"});
  const denied=await call(userDb,{path:"/api/super/app-cards/card-1/groups/history?admin_id=u1",method:"GET"});
  assert.equal(denied.res.status,403);
  assert.equal(userDb.reads.some(x=>x.sql.includes("sqlite_master")),false);
  const actingDb=mockDb({role:"super_admin",actingAs:"u1"});
  const acting=await call(actingDb,{path:"/api/super/app-cards/card-1/groups/history?admin_id=u1",method:"GET"});
  assert.equal(acting.res.status,403);
  assert.equal(actingDb.reads.some(x=>x.sql.includes("sqlite_master")),false);
});

test("VIP admin can read its own card-group append-only history",async()=>{
  const db=mockDb({
    activations:activeTrial,cardGroupMappingTable:true,
    cardGroupHistory:[{
      event_id:"cgh_event_01",admin_user_id:"u1",card_id:"card-1",group_id:"group-1",
      action:"mapping_added",actor_user_id:"u1",request_id:"trace-1",
      before_json:'{"active_group_ids":[],"group_id":"group-1","mapped":false}',
      after_json:'{"active_group_ids":["group-1"],"group_id":"group-1","mapped":true}',
      created_at:"2026-11-29 05:00:00",
    }],
  });
  const {res,json}=await call(db,{path:"/api/user/app-cards/card-1/groups/history",method:"GET"});
  assert.equal(res.status,200);
  assert.equal(json.events.length,1);
  assert.equal(json.events[0].groupId,"group-1");
  assert.equal(json.events[0].action,"mapping_added");
  assert.equal(json.events[0].createdAt,"2026-11-29 05:00:00");
  assert.equal(JSON.stringify(json).includes("redeem"),false);
});
test("active seven-day trial admins pass the VIP gate but schema absence remains isolated",async()=>{
  const db=mockDb({activations:activeTrial,missingCardGroupTables:true});
  const {res,json}=await call(db,{path:"/api/user/app-cards/card-1/groups",method:"PUT",body:{groupIds:[]}});
  assert.equal(res.status,503);
  assert.equal(json.code,"CARD_GROUP_SCHEMA_NOT_READY");
  assert.ok(db.writes.every(x => !x.sql.includes("app_card_group_mappings") && !x.sql.includes("app_card_group_admin_requests")));
});

test("Protocol66 card-group writes remain behind the existing active VIP gate",async()=>{
  const db=mockDb({activations:expiredFormal,missingCardGroupTables:true});
  const {res,json}=await call(db,{path:"/api/user/app-cards/card-1/groups",method:"PUT",headers:{"Idempotency-Key":"idem-key-12345678"},body:{groupIds:[]}});
  assert.equal(res.status,403);
  assert.equal(json.code,"VIP_REQUIRED");
  assert.ok(db.batches.every(batch => !batch.some(stmt => stmt.sql.includes("app_card_group_mappings") || stmt.sql.includes("app_card_group_admin_requests"))));
  assert.ok(db.writes.every(x => !x.sql.includes("app_card_group_mappings") && !x.sql.includes("app_card_group_admin_requests")));
});

async function appEntitlementToken(secret,entitlementId,deviceId) {
  const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
  const signature=await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(`${entitlementId}|${deviceId}`));
  return Buffer.from(signature).toString("base64url");
}

test("APP groups merge all active card entitlements and deduplicate free grants per admin",async()=>{
  const deviceId="device-12345678",secret="test-pepper-test-pepper-test-pepper";
  const qs=new URLSearchParams({device_id:deviceId});
  qs.append("token",await appEntitlementToken(secret,"ent-3",deviceId));
  qs.append("token",await appEntitlementToken(secret,"ent-2",deviceId));
  qs.append("token",await appEntitlementToken(secret,"ent-1",deviceId));
  const db=mockDb({
    cardGroupMappingTable:true,
    appEntitlements:[
      {id:"ent-3",admin_user_id:"admin-b",card_id:"card-3",expires_at:"2099-03-01 00:00:00",purge_at:"2099-03-02 00:00:00",status:"active"},
      {id:"ent-2",admin_user_id:"admin-a",card_id:"card-2",expires_at:"2099-02-01 00:00:00",purge_at:"2099-02-02 00:00:00",status:"active"},
      {id:"ent-1",admin_user_id:"admin-a",card_id:"card-1",expires_at:"2099-01-01 00:00:00",purge_at:"2099-01-02 00:00:00",status:"active"},
    ],
    appGroups:[
      {id:"public-a",admin_user_id:"admin-a",name:"Public A",mode:"public",enabled:1},
      {id:"free-a",admin_user_id:"admin-a",name:"Free A",mode:"free",enabled:1},
      {id:"public-b",admin_user_id:"admin-b",name:"Public B",mode:"public",enabled:1},
      {id:"card-a",admin_user_id:"admin-a",name:"Card A",mode:"card",enabled:1},
      {id:"card-b",admin_user_id:"admin-b",name:"Card B",mode:"card",enabled:1},
      {id:"free-b",admin_user_id:"admin-b",name:"Free B",mode:"free",enabled:1},
      {id:"free-old",admin_user_id:"admin-old",name:"Free old",mode:"free",enabled:1},
    ],
    appFreeGrants:[
      {admin_user_id:"admin-a"},{admin_user_id:"admin-a"},
      {admin_user_id:"admin-b"},{admin_user_id:"admin-old"},
    ],
    cardGroupMappings:[
      {id:"card-a",admin_user_id:"admin-a",card_id:"card-1",entitlement_id:"ent-1",name:"Card A",mode:"card",enabled:1},
      {id:"card-a",admin_user_id:"admin-a",card_id:"card-2",entitlement_id:"ent-2",name:"Card A",mode:"card",enabled:1},
      {id:"card-b",admin_user_id:"admin-b",card_id:"card-3",entitlement_id:"ent-3",name:"Card B",mode:"card",enabled:1},
    ],
  });
  const {res,json}=await call(db,{path:"/api/app/groups?"+qs.toString(),method:"GET",sessionPepper:secret});
  assert.equal(res.status,200);
  assert.equal(json.data.entitled,true);
  assert.equal(json.data.entitlements.length,3);
  assert.deepEqual(json.data.admin_user_ids,["admin-b","admin-a"]);
  assert.equal(json.data.card_groups_ready,true);
  const groups=json.data.groups;
  assert.ok(groups.some(g=>g.id==="public-a"&&g.admin_user_id==="admin-a"));
  assert.ok(groups.some(g=>g.id==="public-b"&&g.admin_user_id==="admin-b"));
  assert.ok(groups.some(g=>g.id==="free-old"&&g.admin_user_id==="admin-old"));
  const cardA=groups.find(g=>g.id==="card-a");
  assert.deepEqual(cardA.card_ids,["card-1","card-2"]);
  assert.deepEqual(cardA.entitlement_ids,["ent-1","ent-2"]);
  const cardB=groups.find(g=>g.id==="card-b");
  assert.deepEqual(cardB.entitlement_ids,["ent-3"]);
  assert.equal(groups.filter(g=>g.id==="free-a"&&g.admin_user_id==="admin-a").length,1);
});
test("disabled FREE switch hides a retained grant when no card entitlement exists",async()=>{
  const db=mockDb({
    appFreeGrants:[{admin_user_id:"admin-a"}],
    freeGroupDisabledAdminIds:["admin-a"],
    appGroups:[{id:"free-a",admin_user_id:"admin-a",name:"Free A",mode:"free",enabled:1}],
  });
  const {res,json}=await call(db,{path:"/api/app/groups?device_id=device-12345678",method:"GET"});
  assert.equal(res.status,200,JSON.stringify(json));
  assert.equal(json.data.entitled,false);
  assert.deepEqual(json.data.groups,[]);
  assert.deepEqual(json.data.free_admin_user_ids,["admin-a"]);
  assert.equal(db.writes.some(x=>x.sql.includes("DELETE FROM app_free_grants")),false);
});

test("disabled FREE switch hides only FREE groups while CARD groups remain available",async()=>{
  const deviceId="device-12345678",secret="test-pepper-test-pepper-test-pepper";
  const token=await appEntitlementToken(secret,"ent-card-free-disabled",deviceId);
  const db=mockDb({
    cardGroupMappingTable:true,
    appEntitlements:[{id:"ent-card-free-disabled",admin_user_id:"admin-a",card_id:"card-a",expires_at:"2099-01-01 00:00:00",status:"active"}],
    appFreeGrants:[{admin_user_id:"admin-a"}],
    freeGroupDisabledAdminIds:["admin-a"],
    appGroups:[
      {id:"free-a",admin_user_id:"admin-a",name:"Free A",mode:"free",enabled:1},
      {id:"card-a-group",admin_user_id:"admin-a",name:"Card A",mode:"card",enabled:1},
    ],
    cardGroupMappings:[
      {id:"card-a-group",admin_user_id:"admin-a",card_id:"card-a",group_id:"card-a-group",name:"Card A",mode:"card",enabled:1},
    ],
  });
  const {res,json}=await call(db,{path:"/api/app/groups?"+new URLSearchParams({device_id:deviceId,token}),method:"GET",sessionPepper:secret});
  assert.equal(res.status,200,JSON.stringify(json));
  assert.ok(json.data.groups.some(g=>g.id==="card-a-group"));
  assert.equal(json.data.groups.some(g=>g.id==="free-a"),false);
  assert.deepEqual(json.data.free_admin_user_ids,["admin-a"]);
});

test("APP card entitlement does not grant a FREE group without an explicit free grant",async()=>{
  const deviceId="device-12345678",secret="test-pepper-test-pepper-test-pepper";
  const token=await appEntitlementToken(secret,"ent-card-only",deviceId);
  const db=mockDb({
    cardGroupMappingTable:true,
    appEntitlements:[{id:"ent-card-only",admin_user_id:"admin-a",card_id:"card-a",expires_at:"2099-01-01 00:00:00",status:"active"}],
    appGroups:[
      {id:"public-a",admin_user_id:"admin-a",name:"Public A",mode:"public",enabled:1},
      {id:"free-a",admin_user_id:"admin-a",name:"Free A",mode:"free",enabled:1},
      {id:"card-a-group",admin_user_id:"admin-a",name:"Card A",mode:"card",enabled:1},
    ],
    cardGroupMappings:[
      {id:"card-a-group",admin_user_id:"admin-a",card_id:"card-a",group_id:"card-a-group",name:"Card A",mode:"card",enabled:1},
    ],
  });
  const {res,json}=await call(db,{path:"/api/app/groups?"+new URLSearchParams({device_id:deviceId,token}),method:"GET",sessionPepper:secret});
  assert.equal(res.status,200,JSON.stringify(json));
  assert.ok(json.data.groups.some(g=>g.id==="card-a-group"));
  assert.ok(json.data.groups.some(g=>g.id==="public-a"));
  assert.equal(json.data.groups.some(g=>g.id==="free-a"),false);
  const legacyQuery=db.reads.find(x=>x.sql.includes("FROM app_groups g"));
  assert.doesNotMatch(legacyQuery.sql,/g\.mode = 'free'/);
});

test("APP card mapping read rechecks current card state after entitlement token verification",async()=>{
  const deviceId="device-12345678",secret="test-pepper-test-pepper-test-pepper";
  const token=await appEntitlementToken(secret,"ent-raced-disable",deviceId);
  const db=mockDb({
    cardGroupMappingTable:true,
    forceInitialEntitlements:true,
    appEntitlements:[{id:"ent-raced-disable",admin_user_id:"admin-a",card_id:"card-disabled",expires_at:"2099-01-01 00:00:00",status:"active",entitlement_current:1,expiry_pending:0}],
    appCards:[{id:"card-disabled",admin_user_id:"admin-a",status:"inactive",manual_disabled:1,expires_at:"2099-01-01 00:00:00"}],
    appGroups:[
      {id:"public-a",admin_user_id:"admin-a",name:"Public A",mode:"public",enabled:1},
      {id:"card-disabled-group",admin_user_id:"admin-a",name:"Card Disabled",mode:"card",enabled:1},
    ],
    cardGroupMappings:[
      {id:"card-disabled-group",admin_user_id:"admin-a",card_id:"card-disabled",group_id:"card-disabled-group",name:"Card Disabled",mode:"card",enabled:1},
    ],
  });
  const {res,json}=await call(db,{path:"/api/app/groups?"+new URLSearchParams({device_id:deviceId,token,schema_version:"2"}),method:"GET",sessionPepper:secret});
  assert.equal(res.status,200,JSON.stringify(json));
  assert.equal(json.data.card_groups_ready,true,JSON.stringify(json.data));
  const visibleGroups=json.data.catalogs.flatMap(c=>c.groups);
  assert.equal(visibleGroups.some(g=>g.id==="card-disabled-group"),false);
  const mappingQuery=db.reads.find(x=>x.sql.includes("app_card_group_mappings m"));
  assert.ok(mappingQuery,JSON.stringify(db.reads.map(x=>x.sql)));
  assert.match(mappingQuery.sql,/JOIN app_cards c/);
  assert.match(mappingQuery.sql,/c\.status = 'used'/);
  assert.match(mappingQuery.sql,/manual_disabled/);
});

test("shared CARD group remains visible when one card mapping is removed but another valid card still grants it",async()=>{
  const deviceId="device-12345678",secret="test-pepper-test-pepper-test-pepper";
  const qs=new URLSearchParams({device_id:deviceId});
  qs.append("token",await appEntitlementToken(secret,"ent-shared-1",deviceId));
  qs.append("token",await appEntitlementToken(secret,"ent-shared-2",deviceId));
  const db=mockDb({
    cardGroupMappingTable:true,
    appEntitlements:[
      {id:"ent-shared-1",admin_user_id:"admin-a",card_id:"card-1",expires_at:"2099-01-01 00:00:00",purge_at:"2099-01-02 00:00:00",status:"active"},
      {id:"ent-shared-2",admin_user_id:"admin-a",card_id:"card-2",expires_at:"2099-02-01 00:00:00",purge_at:"2099-02-02 00:00:00",status:"active"},
    ],
    appGroups:[
      {id:"shared-group",admin_user_id:"admin-a",name:"Shared",mode:"card",enabled:1,sort:0,created_at:"2026-11-29 00:00:00"},
    ],
    cardGroupMappings:[
      // card-1 -> shared-group has been removed; card-2 -> shared-group remains active.
      // The mock query returns g.* columns, so id is the group ID, not mapping ID.
      {id:"shared-group",admin_user_id:"admin-a",card_id:"card-2",group_id:"shared-group",name:"Shared",mode:"card",enabled:1},
    ],
  });
  const {res,json}=await call(db,{path:"/api/app/groups?"+qs.toString(),method:"GET",sessionPepper:secret});
  assert.equal(res.status,200);
  const shared=json.data.groups.find(g=>g.id==="shared-group"&&g.admin_user_id==="admin-a");
  assert.ok(shared);
  assert.deepEqual(shared.card_ids,["card-2"]);
  assert.deepEqual(shared.entitlement_ids,["ent-shared-2"]);
  assert.equal(json.data.groups.filter(g=>g.id==="shared-group"&&g.admin_user_id==="admin-a").length,1);
});
test("APP links POST accepts v1 JSON body credentials",async()=>{
  const deviceId="device-12345678",secret="test-pepper-test-pepper-test-pepper";
  const token=await appEntitlementToken(secret,"ent-body-links",deviceId);
  const db=mockDb({
    appEntitlements:[{id:"ent-body-links",admin_user_id:"admin-body",card_id:"card-body",
      expires_at:"2099-01-01 00:00:00",status:"active"}],
    appLinks:[{id:"link-body",admin_user_id:"admin-body",title:"Body link",url:"https://body.example.test"}],
  });
  const {res,json}=await call(db,{path:"/api/app/links",method:"POST",sessionPepper:secret,
    body:{transport_version:1,device_id:deviceId,tokens:[token]}});
  assert.equal(res.status,200,JSON.stringify(json));
  assert.equal(json.data[0].id,"link-body");
});

test("APP links merge every matching active entitlement across administrators",async()=>{
  const deviceId="device-12345678",secret="test-pepper-test-pepper-test-pepper";
  const qs=new URLSearchParams({device_id:deviceId});
  qs.append("token",await appEntitlementToken(secret,"ent-link-a",deviceId));
  qs.append("token",await appEntitlementToken(secret,"ent-link-b",deviceId));
  const db=mockDb({
    appEntitlements:[
      {id:"ent-link-a",admin_user_id:"admin-a",card_id:"card-a",expires_at:"2099-01-01 00:00:00",status:"active"},
      {id:"ent-link-b",admin_user_id:"admin-b",card_id:"card-b",expires_at:"2099-02-01 00:00:00",status:"active"},
    ],
    appLinks:[
      {id:"link-a",admin_user_id:"admin-a",title:"A support",url:"https://a.example.test"},
      {id:"link-b",admin_user_id:"admin-b",title:"B support",url:"https://b.example.test"},
    ],
  });
  const {res,json}=await call(db,{path:"/api/app/links?"+qs.toString(),method:"GET",sessionPepper:secret});
  assert.equal(res.status,200);
  assert.deepEqual(json.data.map(x=>x.admin_user_id).sort(),["admin-a","admin-b"]);
  assert.deepEqual(json.data.map(x=>x.id).sort(),["link-a","link-b"]);
});

test("one APP link token cannot expose another administrator's links",async()=>{
  const deviceId="device-12345678",secret="test-pepper-test-pepper-test-pepper";
  const token=await appEntitlementToken(secret,"ent-link-a",deviceId);
  const db=mockDb({
    appEntitlements:[
      {id:"ent-link-a",admin_user_id:"admin-a",card_id:"card-a",expires_at:"2099-01-01 00:00:00",status:"active"},
      {id:"ent-link-b",admin_user_id:"admin-b",card_id:"card-b",expires_at:"2099-02-01 00:00:00",status:"active"},
    ],
    appLinks:[
      {id:"link-a",admin_user_id:"admin-a",title:"A support",url:"https://a.example.test"},
      {id:"link-b",admin_user_id:"admin-b",title:"B support",url:"https://b.example.test"},
    ],
  });
  const {res,json}=await call(db,{path:"/api/app/links?"+new URLSearchParams({device_id:deviceId,token}),method:"GET",sessionPepper:secret});
  assert.equal(res.status,200);
  assert.deepEqual(json.data.map(x=>x.id),["link-a"]);
  assert.equal(json.data.some(x=>x.admin_user_id==="admin-b"),false);
});

test("one card token cannot read another admin's card groups",async()=>{
  const deviceId="device-12345678",secret="test-pepper-test-pepper-test-pepper";
  const token=await appEntitlementToken(secret,"ent-a",deviceId);
  const db=mockDb({
    cardGroupMappingTable:true,
    appEntitlements:[
      {id:"ent-a",admin_user_id:"admin-a",card_id:"card-a",expires_at:"2099-01-01 00:00:00",status:"active"},
      {id:"ent-b",admin_user_id:"admin-b",card_id:"card-b",expires_at:"2099-01-01 00:00:00",status:"active"},
    ],
    appGroups:[
      {id:"public-a",admin_user_id:"admin-a",name:"Public A",mode:"public",enabled:1},
      {id:"public-b",admin_user_id:"admin-b",name:"Public B",mode:"public",enabled:1},
      {id:"card-group-a",admin_user_id:"admin-a",name:"Card A",mode:"card",enabled:1},
      {id:"card-group-b",admin_user_id:"admin-b",name:"Card B",mode:"card",enabled:1},
    ],
    appFreeGrants:[{admin_user_id:"admin-a"}],
    cardGroupMappings:[
      {id:"card-group-a",admin_user_id:"admin-a",card_id:"card-a",entitlement_id:"ent-a",name:"Card A",mode:"card",enabled:1},
      {id:"card-group-b",admin_user_id:"admin-b",card_id:"card-b",entitlement_id:"ent-b",name:"Card B",mode:"card",enabled:1},
    ],
  });
  const {res,json}=await call(db,{path:"/api/app/groups?"+new URLSearchParams({device_id:deviceId,token}),method:"GET",sessionPepper:secret});
  assert.equal(res.status,200);
  assert.equal(json.data.entitlements.length,1);
  assert.deepEqual(json.data.admin_user_ids,["admin-a"]);
  assert.ok(json.data.groups.some(g=>g.id==="card-group-a"));
  assert.equal(json.data.groups.some(g=>g.id==="card-group-b"),false);
  assert.equal(json.data.groups.some(g=>g.id==="public-b"),false);
});

test("APP groups V2 rejects a partial set of active entitlement tokens",async()=>{
  const deviceId="device-12345678",secret="test-pepper-test-pepper-test-pepper";
  const token=await appEntitlementToken(secret,"ent-v2-admin-a",deviceId);
  const db=mockDb({
    cardGroupMappingTable:true,
    appEntitlements:[
      {id:"ent-v2-admin-a",admin_user_id:"admin-a",card_id:"card-a",expires_at:"2099-01-01 00:00:00",status:"active"},
      {id:"ent-v2-admin-b",admin_user_id:"admin-b",card_id:"card-b",expires_at:"2099-01-01 00:00:00",status:"active"},
    ],
    appGroups:[
      {id:"public-a",admin_user_id:"admin-a",name:"Public A",mode:"public",enabled:1},
      {id:"public-b",admin_user_id:"admin-b",name:"Public B",mode:"public",enabled:1},
    ],
  });
  const qs=new URLSearchParams({device_id:deviceId,schema_version:"2",token});
  const {res,json}=await call(db,{path:"/api/app/groups?"+qs.toString(),method:"GET",sessionPepper:secret});
  assert.equal(res.status,403);
  assert.equal(json.code,"INCOMPLETE_ENTITLEMENT_SET");
  assert.equal(db.reads.some(x=>x.sql.includes("FROM app_groups g")),false);
});

test("APP groups V2 accepts all active entitlement tokens and returns each admin catalog",async()=>{
  const deviceId="device-12345678",secret="test-pepper-test-pepper-test-pepper";
  const qs=new URLSearchParams({device_id:deviceId,schema_version:"2"});
  qs.append("token",await appEntitlementToken(secret,"ent-v2-admin-a",deviceId));
  qs.append("token",await appEntitlementToken(secret,"ent-v2-admin-b",deviceId));
  const db=mockDb({
    cardGroupMappingTable:true,
    appEntitlements:[
      {id:"ent-v2-admin-a",admin_user_id:"admin-a",card_id:"card-a",expires_at:"2099-01-01 00:00:00",status:"active"},
      {id:"ent-v2-admin-b",admin_user_id:"admin-b",card_id:"card-b",expires_at:"2099-01-01 00:00:00",status:"active"},
    ],
    appGroups:[
      {id:"public-a",admin_user_id:"admin-a",name:"Public A",mode:"public",enabled:1},
      {id:"public-b",admin_user_id:"admin-b",name:"Public B",mode:"public",enabled:1},
    ],
  });
  const {res,json}=await call(db,{path:"/api/app/groups?"+qs.toString(),method:"GET",sessionPepper:secret});
  assert.equal(res.status,200,JSON.stringify(json));
  assert.equal(json.data.snapshot_complete,true);
  assert.deepEqual(json.data.catalogs.map(x=>x.admin_user_id),["admin-a","admin-b"]);
  assert.ok(json.data.catalogs.every(x=>x.groups.length===1));
});

test("APP groups snapshot accepts v1 JSON body credentials without URL secrets",async()=>{
  const deviceId="device-12345678",secret="test-pepper-test-pepper-test-pepper";
  const token=await appEntitlementToken(secret,"ent-body-snapshot",deviceId);
  const db=mockDb({
    cardGroupMappingTable:true,
    appEntitlements:[{id:"ent-body-snapshot",admin_user_id:"admin-body",card_id:"card-body",
      expires_at:"2099-01-01 00:00:00",status:"active"}],
    appGroups:[{id:"public-body",admin_user_id:"admin-body",name:"Body group",mode:"public",enabled:1}],
  });
  const {res,json}=await call(db,{path:"/api/app/groups/snapshot",method:"POST",sessionPepper:secret,
    body:{transport_version:1,schema_version:2,device_id:deviceId,tokens:[token]}});
  assert.equal(res.status,200,JSON.stringify(json));
  assert.equal(json.data.snapshot_complete,true);
  assert.equal(json.data.catalogs[0].admin_user_id,"admin-body");
  assert.equal(db.reads.some(x=>x.args?.includes(token)),false,"token must not be sent in SQL binds");
});

test("APP Groups V2 accepts the maximum JavaScript safe catalog generation",async()=>{
  const db=mockDb({
    appFreeGrants:[{admin_user_id:"admin-safe"}],
    appGroups:[{id:"free-safe",admin_user_id:"admin-safe",name:"Free",mode:"free",enabled:1}],
    catalogGenerations:[{admin_user_id:"admin-safe",current_generation:Number.MAX_SAFE_INTEGER}],
  });
  const {res,json}=await call(db,{path:"/api/app/groups/snapshot",method:"POST",
    body:{transport_version:1,schema_version:2,device_id:"device-safe-0001",tokens:[]}});
  assert.equal(res.status,200,JSON.stringify(json));
  assert.equal(json.data.catalogs[0].generation,Number.MAX_SAFE_INTEGER);
});

test("APP Groups V2 fails closed on unsafe, negative, fractional, or nonnumeric catalog generations",async()=>{
  for (const current_generation of [
    Number.MAX_SAFE_INTEGER + 1,
    -1,
    1.5,
    "7",
  ]) {
    const db=mockDb({
      appFreeGrants:[{admin_user_id:"admin-unsafe"}],
      appGroups:[{id:"free-unsafe",admin_user_id:"admin-unsafe",name:"Free",mode:"free",enabled:1}],
      catalogGenerations:[{admin_user_id:"admin-unsafe",current_generation}],
    });
    const {res,json}=await call(db,{path:"/api/app/groups/snapshot",method:"POST",
      body:{transport_version:1,schema_version:2,device_id:"device-unsafe-01",tokens:[]}});
    assert.equal(res.status,503,JSON.stringify({current_generation,json}));
    assert.equal(json.ok,false);
    assert.equal(json.code,"APP_CATALOG_GENERATION_UNSAFE");
    assert.equal(json.data,undefined);
  }
});

test("APP Groups V2 fails closed on unsafe tombstone generation",async()=>{
  const deviceId="device-tombstone-unsafe";
  const db=mockDb({
    appFreeGrants:[{device_id:deviceId,admin_user_id:"admin-tombstone"}],
    appGroups:[{id:"free-tombstone",admin_user_id:"admin-tombstone",name:"Free",mode:"free",enabled:1}],
    catalogGenerations:[{admin_user_id:"admin-tombstone",current_generation:10}],
    deviceAdminSyncRows:[{device_id:deviceId,admin_user_id:"admin-tombstone",applied_generation:10,snapshot_hash:"a".repeat(64)}],
    catalogTombstones:[{event_id:"evt-unsafe-generation",admin_user_id:"admin-tombstone",
      generation:Number.MAX_SAFE_INTEGER+1,resource_type:"node",group_id:"free-tombstone",node_id:"node-unsafe",
      created_at:1000,delete_after:87400}],
    serverTime:90000,
  });
  const {res,json}=await call(db,{path:"/api/app/groups/snapshot",method:"POST",
    body:{transport_version:1,schema_version:2,device_id:deviceId,tokens:[]}});
  assert.equal(res.status,503,JSON.stringify(json));
  assert.equal(json.code,"APP_CATALOG_GENERATION_UNSAFE");
  assert.equal(json.data,undefined);
});

test("APP FREE-only snapshot accepts an empty token list in body transport v1",async()=>{
  const deviceId="device-free-only-1";
  const db=mockDb({
    appFreeGrants:[{device_id:deviceId,admin_user_id:"admin-free-only"}],
    appGroups:[{id:"free-only",admin_user_id:"admin-free-only",name:"Free only",mode:"free",enabled:1}],
    catalogGenerations:[{admin_user_id:"admin-free-only",current_generation:3}],
  });
  const {res,json}=await call(db,{path:"/api/app/groups/snapshot",method:"POST",
    body:{transport_version:1,schema_version:2,device_id:deviceId,tokens:[]}});
  assert.equal(res.status,200,JSON.stringify(json));
  assert.equal(json.data.snapshot_complete,true);
  assert.equal(json.data.catalogs[0].admin_user_id,"admin-free-only");
});

test("APP FREE-grant-only tombstone ACK accepts an empty token list in body transport v1",async()=>{
  const deviceId="device-free-only-2";
  const db=mockDb({
    appFreeGrants:[{device_id:deviceId,admin_user_id:"admin-free-only"}],
    catalogGenerations:[{admin_user_id:"admin-free-only",current_generation:9}],
    catalogAckEvent:{event_id:"evt-free-only",admin_user_id:"admin-free-only",generation:9,event_kind:"tombstone",delete_after:1500},
    deviceAdminSyncRows:[{device_id:deviceId,admin_user_id:"admin-free-only",applied_generation:9,snapshot_hash:"a".repeat(64)}],
    serverTime:2000,
  });
  const {res,json}=await call(db,{path:"/api/app/groups/ack",method:"POST",
    body:{transport_version:1,device_id:deviceId,tokens:[],schema_version:2,
      acks:[{event_id:"evt-free-only",generation:9,result_hash:"b".repeat(64)}]}});
  assert.equal(res.status,200,JSON.stringify(json));
  assert.equal(json.data.ack_count,1);
});

test("APP links body transport still requires at least one entitlement token",async()=>{
  const db=mockDb();
  const {res,json}=await call(db,{path:"/api/app/links",method:"POST",
    body:{transport_version:1,device_id:"device12345678",tokens:[]}});
  assert.equal(res.status,400);
  assert.equal(json.code,"INVALID_ENTITLEMENT_TOKENS");
  assert.equal(db.reads.length,0);
});

test("APP body credential transport rejects URL and JSON credential mixing",async()=>{
  const db=mockDb();
  const {res,json}=await call(db,{path:"/api/app/groups/snapshot?device_id=device12345678",method:"POST",
    body:{transport_version:1,schema_version:2,device_id:"device12345678",tokens:[]}});
  assert.equal(res.status,400);
  assert.equal(json.code,"CREDENTIAL_TRANSPORT_CONFLICT");
  assert.equal(db.reads.length,0);
});

test("APP snapshot body enforces the 32 KiB request limit",async()=>{
  const db=mockDb();
  const {res,json}=await call(db,{path:"/api/app/groups/snapshot",method:"POST",
    body:{transport_version:1,schema_version:2,device_id:"device12345678",tokens:["token-a"],
      padding:"x".repeat(33*1024)}});
  assert.equal(res.status,400);
  assert.equal(db.reads.length,0);
});

test("APP body transport requires numeric version 1 and rejects string versions",async()=>{
  const db=mockDb();
  const {res,json}=await call(db,{path:"/api/app/groups/snapshot",method:"POST",
    body:{transport_version:"1",schema_version:2,device_id:"device12345678",tokens:["token-a"]}});
  assert.equal(res.status,400);
  assert.equal(json.code,"INVALID_CREDENTIAL_TRANSPORT");
  assert.equal(db.reads.length,0);
});

test("APP groups snapshot body supports FREE-only device without card tokens",async()=>{
  const db=mockDb({
    appFreeGrants:[{admin_user_id:"u1"}],
    appGroups:[{id:"free-g1",admin_user_id:"u1",name:"Free",mode:"free",enabled:1}],
    catalogGenerations:[{admin_user_id:"u1",current_generation:7}],
  });
  const {res,json}=await call(db,{path:"/api/app/groups/snapshot",method:"POST",
    body:{transport_version:1,schema_version:2,device_id:"device12345678",tokens:[]}});
  assert.equal(res.status,200,JSON.stringify(json));
  assert.equal(json.data.snapshot_complete,true);
  assert.equal(json.data.catalogs[0].admin_user_id,"u1");
  assert.equal(json.data.catalogs[0].groups[0].id,"free-g1");
});

test("APP body transport rejects whitespace in device ID and tokens without normalization",async()=>{
  for (const body of [
    {transport_version:1,schema_version:2,device_id:" device12345678",tokens:["token-a"]},
    {transport_version:1,schema_version:2,device_id:"device12345678",tokens:[" token-a"]},
    {transport_version:1,schema_version:2,device_id:"device12345678",tokens:["token-a "]},
  ]) {
    const db=mockDb();
    const {res,json}=await call(db,{path:"/api/app/groups/snapshot",method:"POST",body});
    assert.equal(res.status,400,JSON.stringify(json));
    assert.ok(["INVALID_DEVICE_ID","INVALID_ENTITLEMENT_TOKENS"].includes(json.code));
    assert.equal(db.reads.length,0);
  }
});

test("APP body transport preserves exact token strings while deduplicating exact duplicates",async()=>{
  const deviceId="device-12345678",secret="test-pepper-test-pepper-test-pepper";
  const token=await appEntitlementToken(secret,"ent-body-exact",deviceId);
  const db=mockDb({
    cardGroupMappingTable:true,
    appEntitlements:[{id:"ent-body-exact",admin_user_id:"admin-exact",card_id:"card-exact",
      expires_at:"2099-01-01 00:00:00",status:"active"}],
    appGroups:[{id:"public-exact",admin_user_id:"admin-exact",name:"Exact",mode:"public",enabled:1}],
  });
  const {res,json}=await call(db,{path:"/api/app/groups/snapshot",method:"POST",sessionPepper:secret,
    body:{transport_version:1,schema_version:2,device_id:deviceId,tokens:[token,token]}});
  assert.equal(res.status,200,JSON.stringify(json));
  assert.equal(json.data.snapshot_complete,true);
});

test("APP groups V2 returns expired entitlement scope with server purge deadline",async()=>{
  const deviceId="device-expired-123",secret="test-pepper-test-pepper-test-pepper";
  const token=await appEntitlementToken(secret,"ent-expired-a",deviceId);
  const db=mockDb({
    appEntitlements:[{
      id:"ent-expired-a",admin_user_id:"admin-expired",card_id:"card-expired",
      device_id:deviceId,status:"expired",expires_at:"2026-11-27 00:00:00",
      purge_at:"2026-11-28 00:00:00",
    }],
    catalogGenerations:[{admin_user_id:"admin-expired",current_generation:12}],
    serverTime:1795910400,
  });
  const qs=new URLSearchParams({device_id:deviceId,schema_version:"2",token});
  const {res,json}=await call(db,{path:"/api/app/groups?"+qs.toString(),method:"GET",sessionPepper:secret});
  assert.equal(res.status,200,JSON.stringify(json));
  assert.equal(json.data.snapshot_complete,true);
  assert.equal(json.data.catalogs.length,1);
  assert.equal(json.data.catalogs[0].admin_user_id,"admin-expired");
  assert.deepEqual(json.data.catalogs[0].groups,[]);
  assert.equal(json.data.expired_entitlements[0].id,"ent-expired-a");
  assert.equal(json.data.expired_entitlements[0].purge_at_epoch,1795824000);
});

test("APP groups V2 fails closed until expiry maintenance advances the catalog generation",async()=>{
  const deviceId="device-expired-123",secret="test-pepper-test-pepper-test-pepper";
  const token=await appEntitlementToken(secret,"ent-expiry-pending",deviceId);
  const db=mockDb({
    appEntitlements:[{
      id:"ent-expiry-pending",admin_user_id:"admin-expired",card_id:"card-expired",
      device_id:deviceId,status:"active",expires_at:"2026-11-27 00:00:00",
      entitlement_current:0,expiry_pending:1,
    }],
  });
  const qs=new URLSearchParams({device_id:deviceId,schema_version:"2",token});
  const {res,json}=await call(db,{path:"/api/app/groups?"+qs.toString(),method:"GET",sessionPepper:secret});
  assert.equal(res.status,503);
  assert.equal(json.code,"ENTITLEMENT_EXPIRY_PENDING");
  assert.equal(db.reads.some(x=>x.sql.includes("FROM app_groups g")),false);
});

test("expired device-bound entitlement token can ACK a previously applied tombstone",async()=>{
  const deviceId="device-expired-123",secret="test-pepper-test-pepper-test-pepper";
  const token=await appEntitlementToken(secret,"ent-expired-ack",deviceId);
  const db=mockDb({
    appEntitlements:[{id:"ent-expired-ack",admin_user_id:"admin-expired",device_id:deviceId,status:"expired"}],
    catalogGenerations:[{admin_user_id:"admin-expired",current_generation:9}],
    catalogAckEvent:{event_id:"evt-expired-ack",admin_user_id:"admin-expired",generation:9,event_kind:"tombstone",delete_after:1500},
    serverTime:2000,
  });
  const {res,json}=await call(db,{
    path:"/api/app/groups/ack?"+new URLSearchParams({device_id:deviceId,token}),method:"POST",sessionPepper:secret,
    body:{schema_version:2,applied_generations:[{admin_user_id:"admin-expired",generation:9,snapshot_hash:"a".repeat(64)}],
      acks:[{event_id:"evt-expired-ack",generation:9,result_hash:"b".repeat(64)}]},
  });
  assert.equal(res.status,200,JSON.stringify(json));
  assert.equal(json.data.ack_count,1);
});

test("APP groups V2 marks node-list truncation as an incomplete snapshot",async()=>{
  const appGroupNodes=Array.from({length:2001},(_,index)=>({
    group_id:"free-g1",id:"node-"+index,name:"Node "+index,protocol:"vless",
    server:"node.example",port:443,uri:"vless://id@node.example:443",tier:"free",
  }));
  const db=mockDb({
    appFreeGrants:[{admin_user_id:"u1"}],
    appGroups:[{id:"free-g1",admin_user_id:"u1",name:"Free",mode:"free",enabled:1}],
    catalogGenerations:[{admin_user_id:"u1",current_generation:7}],
    appGroupNodes,
  });
  const {res,json}=await call(db,{path:"/api/app/groups?device_id=device12345678&schema_version=2",method:"GET"});
  assert.equal(res.status,200,JSON.stringify(json));
  assert.equal(json.data.catalogs[0].groups[0].nodes.length,2000);
  assert.equal(json.data.catalogs[0].groups[0].nodes_complete,false);
  assert.equal(json.data.snapshot_complete,false);
});

test("APP groups retain legacy response when Protocol66 mapping table is not installed",async()=>{
  const deviceId="device-12345678",secret="test-pepper-test-pepper-test-pepper";
  const token=await appEntitlementToken(secret,"ent-1",deviceId);
  const db=mockDb({
    appEntitlements:[{id:"ent-1",admin_user_id:"admin-a",card_id:"card-1",expires_at:"2099-01-01 00:00:00",status:"active"}],
    appGroups:[{id:"public-a",admin_user_id:"admin-a",name:"Public A",mode:"public",enabled:1}],
    appFreeGrants:[{admin_user_id:"admin-a"}],
    cardGroupMappingTable:false,
  });
  const {res,json}=await call(db,{path:"/api/app/groups?"+new URLSearchParams({device_id:deviceId,token}),method:"GET",sessionPepper:secret});
  assert.equal(res.status,200);
  assert.equal(json.data.card_groups_ready,false);
  assert.equal(json.data.card_groups_error,undefined);
  assert.ok(json.data.groups.some(g=>g.id==="public-a"));
});
test("APP groups V2 marks a missing CARD mapping table incomplete while preserving legacy groups",async()=>{
  const deviceId="device-12345678",secret="test-pepper-test-pepper-test-pepper";
  const token=await appEntitlementToken(secret,"ent-v2-not-ready",deviceId);
  const db=mockDb({
    appEntitlements:[{id:"ent-v2-not-ready",admin_user_id:"admin-a",card_id:"card-v2",expires_at:"2099-01-01 00:00:00",status:"active"}],
    appGroups:[{id:"public-a",admin_user_id:"admin-a",name:"Public A",mode:"public",enabled:1}],
    cardGroupMappingTable:false,
  });
  const {res,json}=await call(db,{
    path:"/api/app/groups?"+new URLSearchParams({device_id:deviceId,token,schema_version:"2"}),
    method:"GET",sessionPepper:secret,
  });
  assert.equal(res.status,200);
  assert.equal(json.data.schema_version,2);
  assert.equal(json.data.card_groups_ready,false);
  assert.equal(json.data.card_groups_error,true);
  assert.equal(json.data.snapshot_complete,false);
  assert.ok(json.data.catalogs.some(c=>c.admin_user_id==="admin-a"&&c.groups.some(g=>g.id==="public-a")));
});
test("APP groups do not expose card groups for a manually disabled or expired card",async()=>{
  const deviceId="device-12345678",secret="test-pepper-test-pepper-test-pepper";
  const token=await appEntitlementToken(secret,"ent-disabled",deviceId);
  const db=mockDb({
    appEntitlements:[{id:"ent-disabled",admin_user_id:"admin-a",card_id:"card-disabled",expires_at:"2099-01-01 00:00:00",status:"active"}],
    appCards:[{id:"card-disabled",admin_user_id:"admin-a",status:"used",manual_disabled:1,expires_at:"2099-01-01 00:00:00"}],
  });
  const {res,json}=await call(db,{path:"/api/app/groups?"+new URLSearchParams({device_id:deviceId,token}),method:"GET",sessionPepper:secret});
  assert.equal(res.status,403);
  assert.equal(json.code,"ENTITLEMENT_EXPIRED");
});

test("APP groups reject a token that does not match any active entitlement",async()=>{
  const deviceId="device-12345678",secret="test-pepper-test-pepper-test-pepper";
  const db=mockDb({appEntitlements:[{id:"ent-1",admin_user_id:"admin-a",card_id:"card-1",expires_at:"2099-01-01 00:00:00",status:"active"}]});
  const {res,json}=await call(db,{path:"/api/app/groups?"+new URLSearchParams({device_id:deviceId,token:"invalid-token"}),method:"GET",sessionPepper:secret});
  assert.equal(res.status,403);
  assert.equal(json.code,"BAD_TOKEN");
});
test("APP groups preserve each admin free grant when no active card entitlement remains",async()=>{
  const db=mockDb({
    appFreeGrants:[{admin_user_id:"admin-a"},{admin_user_id:"admin-b"}],
    appGroups:[
      {id:"free-a",admin_user_id:"admin-a",name:"Free A",mode:"free",enabled:1},
      {id:"free-b",admin_user_id:"admin-b",name:"Free B",mode:"free",enabled:1},
    ],
  });
  const {res,json}=await call(db,{path:"/api/app/groups?"+new URLSearchParams({device_id:"device-12345678"}),method:"GET"});
  assert.equal(res.status,200);
  assert.equal(json.data.entitled,false);
  assert.deepEqual(json.data.admin_user_ids,["admin-a","admin-b"]);
  assert.deepEqual(json.data.groups.map(g=>g.id).sort(),["free-a","free-b"]);
});

test("APP redemption rate limit counts failed guesses only and uses a fixed 15-minute window",async()=>{
  const db=mockDb({cardLookupMissing:true});
  let last;
  for(let i=0;i<6;i++) last=await call(db,{path:"/api/app/redeem",method:"POST",body:{code:"ABCD12345678",device_id:"device-12345678"}});
  assert.equal(last.res.status,429);
  assert.equal(last.json.code,"REDEEM_RATE_LIMITED");
  const counterSql=db.writes.find(x=>x.sql.includes("INSERT INTO rate_limits(bucket, count, updated_at)"))?.sql || "";
  assert.ok(counterSql.includes("updated_at = CASE") && counterSql.includes("THEN CURRENT_TIMESTAMP ELSE rate_limits.updated_at END"));
  assert.ok(db.writes.some(x=>x.sql.includes("INSERT INTO rate_limits(bucket, count, updated_at)") && String(x.args[0]).startsWith("app:redeem:failed:v2:")));
  assert.equal(db.batches.some(batch=>batch.some(sql=>sql.includes("UPDATE app_cards SET status='used'"))),false);
});
test("APP successful redemption does not consume the failed-attempt budget",async()=>{
  const db=mockDb();
  const {res,json}=await call(db,{path:"/api/app/redeem",method:"POST",body:{code:"ABCD12345678",device_id:"device-12345678"}});
  assert.equal(res.status,201);assert.equal(json.ok,true);
  assert.equal(db.writes.some(x=>x.sql.includes("INSERT INTO rate_limits(bucket, count, updated_at)")),false);
});
test("APP redemption retry on the same device replays the existing live entitlement",async()=>{
  const db=mockDb({
    cardOverride:{id:"card-1",admin_user_id:"u1",days:30,status:"used",manual_disabled:0,activated_at:"2026-11-28 10:00:00",used_at:"2026-11-28 10:00:00",expires_at:"2099-01-01 00:00:00"},
    replayEntitlement:{id:"ent-existing",expires_at:"2099-01-01 00:00:00",purge_at:"2099-01-02 00:00:00",status:"active"},
  });
  const {res,json}=await call(db,{path:"/api/app/redeem",method:"POST",body:{code:"ABCD12345678",device_id:"device-12345678"}});
  assert.equal(res.status,201,JSON.stringify(json));assert.equal(json.ok,true);
  assert.ok(db.reads.some(x=>x.sql.includes("FROM app_entitlements") && x.sql.includes("card_id = ? AND device_id = ?")));
  assert.equal(json.data.entitlement.id,"ent-existing");
  assert.equal(db.writes.some(x=>x.sql.includes("INSERT INTO rate_limits(bucket, count, updated_at)")),false);
  assert.equal(db.batches.some(batch=>batch.some(sql=>sql.includes("UPDATE app_cards SET status='used'"))),false);
});
test("APP redemption fails closed when rate limit storage is unavailable",async()=>{
  const db=mockDb({rateLimitFailure:true});
  const {res,json}=await call(db,{path:"/api/app/redeem",method:"POST",body:{code:"ABCD12345678",device_id:"device-12345678"}});
  assert.equal(res.status,503);
  assert.equal(json.code,"REDEEM_THROTTLE_UNAVAILABLE");
  assert.equal(db.batches.some(batch=>batch.some(sql=>sql.includes("UPDATE app_cards SET status='used'"))),false);
});

test("super-admin APP group delete refuses physical deletion when CARD mapping history exists",async()=>{
  const db=mockDb({role:"super_admin",cardGroupMappingTable:true,cardGroupMappings:[{status:"removed"}]});
  const {res,json}=await call(db,{path:"/api/super/app-groups/g1",method:"DELETE"});
  assert.equal(res.status,409);
  assert.equal(json.code,"APP_GROUP_HAS_CARD_MAPPING_HISTORY");
  assert.equal(businessWrites(db).length,0);
  assert.equal(db.batches.length,0);
});

test("super-admin APP group delete appends a group tombstone in the same batch",async()=>{
  const db=mockDb({role:"super_admin"});
  const {res,json}=await call(db,{path:"/api/super/app-groups/g1",method:"DELETE"});
  assert.equal(res.status,200,JSON.stringify(json));
  const tombstone=db.writes.find(x=>x.sql.includes("INSERT INTO app_admin_catalog_events"));
  assert.ok(tombstone);
  assert.equal(tombstone.args[1],"tombstone");
  assert.equal(tombstone.args[2],"g1");
  assert.equal(tombstone.args[4],"tombstone");
  assert.equal(tombstone.args[5],"u1");
  assert.equal(JSON.parse(tombstone.args[3]).deleted,true);
  const batch=db.batches.find(items=>
    items.some(sql=>sql.startsWith("DELETE FROM app_groups WHERE id = ?")) &&
    items.some(sql=>sql.includes("INSERT INTO app_admin_catalog_events")));
  assert.ok(batch);
  assert.ok(batch.some(sql=>sql.startsWith("DELETE FROM app_group_sources")));
  assert.ok(batch.some(sql=>sql.startsWith("DELETE FROM app_group_members")));
});

test("VIP admin can create a CARD group for later card mapping",async()=>{
  const db=mockDb({activations:activeTrial});
  const {res,json}=await call(db,{path:"/api/user/app-groups",method:"POST",body:{name:"CARD group",mode:"card"}});
  assert.equal(res.status,201,JSON.stringify(json));
  const insert=businessWrites(db).find(x=>x.sql.startsWith("INSERT INTO app_groups"));
  assert.ok(insert);
  assert.equal(insert.args[3],"card");
  const event=db.writes.find(x=>x.sql.includes("INSERT INTO app_admin_catalog_events"));
  assert.ok(event);
  assert.equal(event.args[1],"upsert");
  assert.equal(JSON.parse(event.args[3]).mode,"card");
});

test("super-admin can create a CARD group for the target administrator",async()=>{
  const db=mockDb({role:"super_admin"});
  const {res,json}=await call(db,{path:"/api/super/app-groups",method:"POST",body:{admin_user_id:"u1",name:"CARD group",mode:"card"}});
  assert.equal(res.status,201,JSON.stringify(json));
  const insert=businessWrites(db).find(x=>x.sql.startsWith("INSERT INTO app_groups"));
  assert.ok(insert);
  assert.equal(insert.args[3],"card");
  const event=db.writes.find(x=>x.sql.includes("INSERT INTO app_admin_catalog_events"));
  assert.ok(event);
  assert.equal(event.args[1],"upsert");
  assert.equal(JSON.parse(event.args[3]).mode,"card");
});

test("CARD group can change audience mode after all active mappings are removed",async()=>{
  const db=mockDb({
    activations:activeTrial,cardGroupMappingTable:true,
    cardGroupMappings:[{status:"removed"}],
    resource:{id:"g1",admin_user_id:"u1",name:"Card group",mode:"card",created_at:"2026-10-20 00:00:00"},
  });
  const {res,json}=await call(db,{path:"/api/user/app-groups/g1",method:"PUT",body:{mode:"assigned"}});
  assert.equal(res.status,200,JSON.stringify(json));
  const update=businessWrites(db).find(x=>x.sql.startsWith("UPDATE app_groups SET name=?"));
  assert.ok(update);
  assert.equal(update.args[1],"assigned");
  const event=db.writes.find(x=>x.sql.includes("INSERT INTO app_admin_catalog_events"));
  assert.ok(event);
  assert.equal(event.args[1],"upsert");
  assert.equal(JSON.parse(event.args[3]).mode,"assigned");
});

test("super-admin FREE group creation uses target-admin uniqueness guard",async()=>{
  const db=mockDb({role:"super_admin"});
  const {res,json}=await call(db,{path:"/api/super/app-groups",method:"POST",body:{admin_user_id:"u1",name:"超管创建免费组",mode:"free"}});
  assert.equal(res.status,201,JSON.stringify(json));
  const batch=db.batches.find(items=>items.some(sql=>sql.includes("INSERT INTO app_groups")));
  assert.ok(batch);
  assert.ok(batch.some(sql=>sql.includes("mode = 'free'") && sql.includes("NOT EXISTS")));
});

test("super-admin cannot create a second FREE group for the target admin",async()=>{
  const db=mockDb({role:"super_admin",existingFreeGroupId:"free-existing"});
  const {res,json}=await call(db,{path:"/api/super/app-groups",method:"POST",body:{admin_user_id:"u1",name:"重复免费组",mode:"free"}});
  assert.equal(res.status,409);assert.equal(json.code,"FREE_GROUP_ALREADY_EXISTS");
  assert.equal(db.batches.length,0);
});

test("APP admin can create only one FREE group and uniqueness guard shares the create batch",async()=>{
  const db=mockDb({activations:activeTrial});
  const {res,json}=await call(db,{path:"/api/user/app-groups",method:"POST",body:{name:"唯一免费组",mode:"free"}});
  assert.equal(res.status,201,JSON.stringify(json));
  const batch=db.batches.find(items=>items.some(sql=>sql.includes("INSERT INTO app_groups")));
  assert.ok(batch);
  assert.ok(batch.some(sql=>sql.includes("mode = 'free'") && sql.includes("NOT EXISTS")));
});

test("APP admin cannot create a second FREE group",async()=>{
  const db=mockDb({activations:activeTrial,existingFreeGroupId:"free-existing"});
  const {res,json}=await call(db,{path:"/api/user/app-groups",method:"POST",body:{name:"重复免费组",mode:"free"}});
  assert.equal(res.status,409);assert.equal(json.code,"FREE_GROUP_ALREADY_EXISTS");
  assert.equal(db.batches.length,0);
});

test("APP admin cannot convert another group into a second FREE group",async()=>{
  const db=mockDb({
    activations:activeTrial,
    existingFreeGroupId:"free-existing",
    resource:{id:"g1",admin_user_id:"u1",name:"Assigned",mode:"assigned",enabled:1,sort:100},
  });
  const {res,json}=await call(db,{path:"/api/user/app-groups/g1",method:"PUT",body:{mode:"free"}});
  assert.equal(res.status,409);assert.equal(json.code,"FREE_GROUP_ALREADY_EXISTS");
  assert.equal(db.batches.length,0);
});

test("renaming the existing FREE group does not require a second FREE slot",async()=>{
  const db=mockDb({
    activations:activeTrial,
    resource:{id:"g1",admin_user_id:"u1",name:"Old free",mode:"free",enabled:1,sort:100},
  });
  const {res}=await call(db,{path:"/api/user/app-groups/g1",method:"PUT",body:{name:"Renamed free"}});
  assert.equal(res.status,200);
  const batch=db.batches.find(items=>items.some(sql=>sql.startsWith("UPDATE app_groups SET name=?, mode=?")));
  assert.ok(batch);
  assert.equal(batch.some(sql=>sql.includes("mode = 'free'") && sql.includes("NOT EXISTS")),false);
});

test("APP card redemption commits card, entitlement, free grant and catalog refresh in one batch",async()=>{
  const db=mockDb({appGroups:[{id:"group-1",admin_user_id:"u1",name:"Card group",mode:"card",enabled:1}]});
  const {res,json}=await call(db,{path:"/api/app/redeem",method:"POST",body:{code:"ABCD12345678",device_id:"device-12345678"}});
  assert.equal(res.status,201,JSON.stringify(json));assert.equal(json.ok,true);
  const batch=db.batches.find(items=>items.some(sql=>sql.includes("INSERT INTO app_entitlements")));
  assert.ok(batch);
  assert.ok(batch.some(sql=>sql.startsWith("UPDATE app_cards SET status='used'")));
  const freeGrant=batch.find(sql=>sql.includes("INSERT INTO app_free_grants"));
  assert.ok(freeGrant);assert.match(freeGrant,/NOT EXISTS/);
  assert.ok(batch.some(sql=>sql.includes("INSERT INTO app_card_events")));
  assert.ok(batch.some(sql=>sql.includes("INSERT INTO app_admin_catalog_events")));
  const catalogEvent=db.writes.find(write=>write.sql.includes("INSERT INTO app_admin_catalog_events"));
  assert.ok(catalogEvent);
  assert.ok(catalogEvent.args.some(value=>String(value).includes('"entitlement_created":true')));
  const update=db.writes.find(x=>x.sql.startsWith("UPDATE app_cards SET status='used'"));
  assert.match(update.sql,/admin_user_id = \? AND days = \?/);
  assert.match(update.sql,/manual_disabled=0/);
  assert.match(update.sql,/datetime\(expires_at\) > datetime\('now'\)/);
});

test("APP card soft-delete rejects a concurrent activation before writing",async()=>{
  const db=mockDb({activations:activeTrial,failCardDeleteAssertion:true});
  const {res,json}=await call(db,{path:"/api/user/app-cards/card-1",method:"DELETE",body:{}});
  assert.equal(res.status,409);assert.equal(json.code,"CARD_STATE_CHANGED");
  assert.equal(businessWrites(db).filter(x=>x.sql.startsWith("UPDATE app_cards")).length,0);
});


test("APP link creation batches quota assertion, insert and audit",async()=>{
  const db=mockDb({activations:activeTrial});
  const {res,json}=await call(db,{path:"/api/user/app-links",method:"POST",body:{title:"Support",url:"https://example.test"}});
  assert.equal(res.status,201);assert.equal(json.ok,true);
  const batch=db.batches.find(items=>items.some(sql=>sql.includes("INSERT INTO app_links")));
  assert.ok(batch);
  assert.ok(batch.some(sql=>sql.includes("COUNT(*) FROM app_links WHERE admin_user_id = ?")));
  assert.ok(batch.some(sql=>sql.includes("INSERT INTO admin_audit_events")));
});

test("APP link creation returns conflict when concurrent request consumes the last slot",async()=>{
  const db=mockDb({activations:activeTrial,failAppLinkCapacityAssertion:true});
  const {res,json}=await call(db,{path:"/api/user/app-links",method:"POST",body:{title:"Support",url:"https://example.test"}});
  assert.equal(res.status,409);assert.equal(json.code,"LINKS_LIMIT_CHANGED");
  assert.equal(businessWrites(db).filter(x=>x.sql.startsWith("INSERT INTO app_links")).length,0);
});


test("user download link creation batches quota assertion, insert and audit",async()=>{
  const db=mockDb();
  const {res,json}=await call(db,{path:"/api/user/downloads",method:"POST",body:{title:"Downloads",url:"https://example.test/file.apk"}});
  assert.equal(res.status,201);assert.equal(json.ok,true);
  const batch=db.batches.find(items=>items.some(sql=>sql.includes("INSERT INTO download_links")));
  assert.ok(batch);
  assert.ok(batch.some(sql=>sql.includes("COUNT(*) FROM download_links WHERE scope = ?")));
  assert.ok(batch.some(sql=>sql.includes("INSERT INTO admin_audit_events")));
});

test("download link creation rejects concurrent quota exhaustion",async()=>{
  const db=mockDb({failDownloadQuotaAssertion:true});
  const {res,json}=await call(db,{path:"/api/user/downloads",method:"POST",body:{title:"Downloads",url:"https://example.test/file.apk"}});
  assert.equal(res.status,409);assert.equal(json.code,"DOWNLOAD_LIMIT_CHANGED");
  assert.equal(businessWrites(db).filter(x=>x.sql.startsWith("INSERT INTO download_links")).length,0);
});

test("user download deletion keeps owner predicate in the final SQL and audit batch",async()=>{
  const db=mockDb();
  const {res,json}=await call(db,{path:"/api/user/downloads/dl-1",method:"DELETE"});
  assert.equal(res.status,200);assert.equal(json.ok,true);
  const del=db.writes.find(x=>x.sql.startsWith("DELETE FROM download_links"));
  assert.ok(del);assert.match(del.sql,/WHERE id = \? AND admin_user_id = \?/);
  assert.deepEqual(del.args,["dl-1","u1"]);
  assert.ok(db.writes.some(x=>x.sql.includes("INSERT INTO admin_audit_events")));
});

test("super download deletion batches existence assertion, delete and audit",async()=>{
  const db=mockDb({role:"super_admin"});
  const {res,json}=await call(db,{path:"/api/super/downloads/dl-1",method:"DELETE"});
  assert.equal(res.status,200);assert.equal(json.data.deleted,true);
  const del=db.writes.find(x=>x.sql.startsWith("DELETE FROM download_links"));
  assert.ok(del);assert.deepEqual(del.args,["dl-1"]);
  assert.ok(db.writes.some(x=>x.sql.includes("INSERT INTO admin_audit_events")));
});


test("super release creation batches insert and audit",async()=>{
  const db=mockDb({role:"super_admin"});
  const {res,json}=await call(db,{path:"/api/super/releases",method:"POST",body:{platform:"android",version_code:10,version_name:"1.0.0",url:"https://example.test/app.apk"}});
  assert.equal(res.status,201);assert.equal(json.ok,true);
  const batch=db.batches.find(items=>items.some(sql=>sql.includes("INSERT INTO releases")));
  assert.ok(batch);assert.ok(batch.some(sql=>sql.includes("INSERT INTO admin_audit_events")));
});

test("super release deletion batches existence assertion, delete and audit",async()=>{
  const db=mockDb({role:"super_admin"});
  const {res,json}=await call(db,{path:"/api/super/releases/rel-1",method:"DELETE"});
  assert.equal(res.status,200);assert.equal(json.ok,true);
  const batch=db.batches.find(items=>items.some(sql=>sql.startsWith("DELETE FROM releases")));
  assert.ok(batch);assert.ok(batch.some(sql=>sql.includes("SELECT CASE WHEN (EXISTS (SELECT 1 FROM releases")));
  assert.ok(batch.some(sql=>sql.includes("INSERT INTO admin_audit_events")));
});

test("super announcement creation batches insert and audit",async()=>{
  const db=mockDb({role:"super_admin"});
  const {res,json}=await call(db,{path:"/api/super/announcements",method:"POST",body:{title:"Notice",scope:"app",body:"Hello"}});
  assert.equal(res.status,201);assert.equal(json.ok,true);
  const batch=db.batches.find(items=>items.some(sql=>sql.includes("INSERT INTO announcements")));
  assert.ok(batch);assert.ok(batch.some(sql=>sql.includes("INSERT INTO admin_audit_events")));
});

test("super announcement toggle batches existence assertion, update and audit",async()=>{
  const db=mockDb({role:"super_admin"});
  const {res,json}=await call(db,{path:"/api/super/announcements/ann-1",method:"PUT",body:{active:false}});
  assert.equal(res.status,200);assert.equal(json.data.active,0);
  const batch=db.batches.find(items=>items.some(sql=>sql.startsWith("UPDATE announcements")));
  assert.ok(batch);assert.ok(batch.some(sql=>sql.includes("INSERT INTO admin_audit_events")));
});

test("super announcement deletion batches existence assertion, delete and audit",async()=>{
  const db=mockDb({role:"super_admin"});
  const {res,json}=await call(db,{path:"/api/super/announcements/ann-1",method:"DELETE"});
  assert.equal(res.status,200);assert.equal(json.ok,true);
  const batch=db.batches.find(items=>items.some(sql=>sql.startsWith("DELETE FROM announcements")));
  assert.ok(batch);assert.ok(batch.some(sql=>sql.includes("INSERT INTO admin_audit_events")));
});


test("node-group member add batches group and node ownership assertions",async()=>{
  const db=mockDb();
  const {res,json}=await call(db,{path:"/api/user/node-groups/g1/members",method:"POST",body:{node_kind:"manual",node_id:"manual123"}});
  assert.equal(res.status,201);assert.equal(json.ok,true);
  const batch=db.batches.find(items=>items.some(sql=>sql.includes("INSERT OR IGNORE INTO node_group_members")));
  assert.ok(batch);
  assert.ok(batch.some(sql=>sql.includes("FROM node_groups WHERE id = ? AND user_id = ?")));
  assert.ok(batch.some(sql=>sql.includes("FROM user_manual_nodes WHERE id = ? AND user_id = ?")));
});

test("node-group member add rejects ownership change before inserting membership",async()=>{
  const db=mockDb({failNodeOwnerAssertion:true});
  const {res,json}=await call(db,{path:"/api/user/node-groups/g1/members",method:"POST",body:{node_kind:"manual",node_id:"manual123"}});
  assert.equal(res.status,409);assert.equal(json.code,"GROUP_MEMBER_STATE_CHANGED");
  assert.equal(businessWrites(db).filter(x=>x.sql.startsWith("INSERT OR IGNORE INTO node_group_members")).length,0);
});

test("manual node metadata update rechecks node ownership in the same batch",async()=>{
  const db=mockDb();
  const {res,json}=await call(db,{path:"/api/user/nodes/manual123/metadata",method:"PUT",body:{remark:"note"}});
  assert.equal(res.status,200);assert.equal(json.ok,true);
  const batch=db.batches.find(items=>items.some(sql=>sql.includes("INSERT INTO node_user_metadata")));
  assert.ok(batch);
  assert.ok(batch.some(sql=>sql.includes("FROM user_manual_nodes WHERE id = ? AND user_id = ?")));
});

test("subscription node override update rechecks source ownership in the same batch",async()=>{
  const db=mockDb();
  const {res,json}=await call(db,{path:"/api/user/nodes/node123/overrides/name",method:"PUT",body:{value:"Changed"}});
  assert.equal(res.status,200);assert.equal(json.ok,true);
  const batch=db.batches.find(items=>items.some(sql=>sql.includes("INSERT INTO node_overrides")));
  assert.ok(batch);
  assert.ok(batch.some(sql=>sql.includes("FROM node_records n JOIN source_ownership so ON so.source_id = n.source_id")));
});

test("subscription node override returns conflict when ownership changes before batch",async()=>{
  const db=mockDb({failNodeOwnerAssertion:true});
  const {res,json}=await call(db,{path:"/api/user/nodes/node123/overrides/name",method:"PUT",body:{value:"Changed"}});
  assert.equal(res.status,409);assert.equal(json.code,"NODE_OWNERSHIP_CHANGED");
  assert.equal(businessWrites(db).filter(x=>x.sql.startsWith("INSERT INTO node_overrides")).length,0);
});


test("subscription node enabled toggle rechecks source ownership in the same batch",async()=>{
  const db=mockDb();
  const {res,json}=await call(db,{path:"/api/user/nodes/node123/enabled",method:"PATCH",body:{enabled:false}});
  assert.equal(res.status,200);assert.equal(json.ok,true);
  const batch=db.batches.find(items=>items.some(sql=>sql.includes("INSERT INTO node_overrides")));
  assert.ok(batch);
  assert.ok(batch.some(sql=>sql.includes("FROM node_records n JOIN source_ownership so ON so.source_id = n.source_id")));
});

test("subscription node enabled toggle rejects ownership change before writing",async()=>{
  const db=mockDb({failNodeOwnerAssertion:true});
  const {res,json}=await call(db,{path:"/api/user/nodes/node123/enabled",method:"PATCH",body:{enabled:false}});
  assert.equal(res.status,409);assert.equal(json.code,"NODE_OWNERSHIP_CHANGED");
  assert.equal(businessWrites(db).filter(x=>x.sql.startsWith("INSERT INTO node_overrides")).length,0);
});


test("super scope grant asserts target user in the same batch as grant and audit",async()=>{
  const db=mockDb({role:"super_admin"});
  const {res,json}=await call(db,{path:"/api/super/users/u1/scopes",method:"POST",body:{scope:"manage",reason:"support",expires_in_hours:24}});
  assert.equal(res.status,201);assert.equal(json.ok,true);
  const batch=db.batches.find(items=>items.some(sql=>sql.includes("INSERT INTO admin_user_scopes")));
  assert.ok(batch);
  assert.ok(batch.some(sql=>sql.includes("FROM app_users WHERE id = ?")));
  assert.ok(batch.some(sql=>sql.includes("INSERT INTO admin_audit_events")));
});

test("super scope revoke batches active-scope assertion, revoke and session invalidation",async()=>{
  const db=mockDb({role:"super_admin"});
  const {res,json}=await call(db,{path:"/api/super/scopes/scope-1",method:"DELETE"});
  assert.equal(res.status,200);assert.equal(json.data.revoked,true);
  const batch=db.batches.find(items=>items.some(sql=>sql.startsWith("UPDATE admin_user_scopes SET revoked_at")));
  assert.ok(batch);
  assert.ok(batch.some(sql=>sql.includes("FROM admin_user_scopes WHERE id = ? AND revoked_at IS NULL")));
  assert.ok(batch.some(sql=>sql.startsWith("UPDATE user_sessions SET revoked_at")));
  assert.ok(batch.some(sql=>sql.includes("INSERT INTO admin_audit_events")));
});

test("super conversion group rename batches final existence check, update and audit",async()=>{
  const db=mockDb({role:"super_admin"});
  const {res,json}=await call(db,{path:"/api/super/convert-groups/rename",method:"POST",body:{from:"Old",to:"New"}});
  assert.equal(res.status,200);assert.equal(json.data.links,1);
  const batch=db.batches.find(items=>items.some(sql=>sql.startsWith("UPDATE convert_links SET group_name")));
  assert.ok(batch);
  assert.ok(batch.some(sql=>sql.includes("FROM convert_links WHERE group_name = ?")));
  assert.ok(batch.some(sql=>sql.includes("INSERT INTO admin_audit_events")));
});


test("super user status/password update rechecks snapshot and batches update, session revocation and audit",async()=>{
  const db=mockDb({role:"super_admin"});
  const {res,json}=await call(db,{path:"/api/super/users/u1",method:"PUT",body:{status:"disabled",password:"new-secure-password"}});
  assert.equal(res.status,200);assert.equal(json.ok,true);
  const batch=db.batches.find(items=>items.some(sql=>sql.startsWith("UPDATE app_users SET status=")));
  assert.ok(batch);
  assert.ok(batch.some(sql=>sql.includes("FROM app_users WHERE id = ? AND role = ? AND status = ?")));
  assert.ok(batch.some(sql=>sql.startsWith("UPDATE user_sessions SET revoked_at")));
  assert.ok(batch.some(sql=>sql.includes("INSERT INTO admin_audit_events")));
  const update=batch.find(sql=>sql.startsWith("UPDATE app_users SET status="));
  assert.match(update,/WHERE id=.*AND role=.*AND status=/);
});

test("super convert-link regroup uses compare-and-swap and atomic audit",async()=>{
  const db=mockDb({role:"super_admin"});
  const {res,json}=await call(db,{path:"/api/super/convert-links/link123/group",method:"PATCH",body:{group:"New"}});
  assert.equal(res.status,200);assert.equal(json.data.group,"New");
  const batch=db.batches.find(items=>items.some(sql=>sql.startsWith("UPDATE convert_links SET group_name = ? WHERE id = ? AND group_name = ?")));
  assert.ok(batch);
  assert.ok(batch.some(sql=>sql.includes("FROM convert_links WHERE id = ? AND group_name = ?")));
  assert.ok(batch.some(sql=>sql.includes("INSERT INTO admin_audit_events")));
});

test("super convert-link revoke rechecks active state in the same batch",async()=>{
  const db=mockDb({role:"super_admin"});
  const {res,json}=await call(db,{path:"/api/super/convert-links/link123/revoke",method:"POST"});
  assert.equal(res.status,200);assert.equal(json.data.revoked,true);
  const batch=db.batches.find(items=>items.some(sql=>sql.startsWith("UPDATE convert_links SET revoked_at")));
  assert.ok(batch);
  assert.ok(batch.some(sql=>sql.includes("FROM convert_links WHERE id = ? AND revoked_at IS NULL")));
  assert.ok(batch.some(sql=>sql.includes("INSERT INTO admin_audit_events")));
});


test("super source approval rechecks prior status and batches decision with audit",async()=>{
  const db=mockDb({role:"super_admin"});
  const {res,json}=await call(db,{path:"/api/super/sources/src123/approve",method:"POST",body:{reason:"checked"}});
  assert.equal(res.status,200);assert.equal(json.data.approval_status,"approved");
  const batch=db.batches.find(items=>items.some(sql=>sql.startsWith("UPDATE source_approvals SET status")));
  assert.ok(batch);
  assert.ok(batch.some(sql=>sql.includes("FROM source_approvals WHERE source_id = ? AND status = ?")));
  assert.ok(batch.some(sql=>sql.startsWith("UPDATE source_approvals SET status") && sql.includes("AND status = ?")));
  assert.ok(batch.some(sql=>sql.includes("INSERT INTO admin_audit_events")));
});

test("super source assignment rechecks source and active target in the ownership batch",async()=>{
  const db=mockDb({role:"super_admin"});
  const {res,json}=await call(db,{path:"/api/super/sources/src123/assign",method:"POST",body:{user_id:"u1"}});
  assert.equal(res.status,200);assert.equal(json.ok,true);
  const batch=db.batches.find(items=>items.some(sql=>sql.includes("INSERT INTO source_ownership")));
  assert.ok(batch);
  assert.ok(batch.some(sql=>sql.includes("FROM subscription_sources WHERE id = ?")));
  assert.ok(batch.some(sql=>sql.includes("FROM app_users WHERE id = ? AND status = 'active'")));
  assert.ok(batch.some(sql=>sql.includes("INSERT INTO admin_audit_events")));
});


test("super source unassignment compare-and-swaps ownership and enabled state atomically",async()=>{
  const db=mockDb({role:"super_admin"});
  const {res,json}=await call(db,{path:"/api/super/sources/src123/assign",method:"DELETE"});
  assert.equal(res.status,200);assert.equal(json.data.owner,null);assert.equal(json.data.enabled,0);
  const batch=db.batches.find(items=>items.some(sql=>sql.startsWith("DELETE FROM source_ownership WHERE source_id = ? AND user_id = ?")));
  assert.ok(batch);
  assert.ok(batch.some(sql=>sql.includes("FROM subscription_sources WHERE id = ? AND enabled = ?")));
  assert.ok(batch.some(sql=>sql.includes("FROM source_ownership WHERE source_id = ? AND user_id = ?")));
  assert.ok(batch.some(sql=>sql.startsWith("UPDATE subscription_sources SET enabled = 0") && sql.includes("AND enabled = ?")));
  assert.ok(batch.some(sql=>sql.includes("INSERT INTO admin_audit_events")));
});



test("source disable appends group refresh and per-node tombstone events in the same batch",async()=>{
  const db=mockDb({
    catalogGroupsForSource:[{group_id:"g1",admin_user_id:"u1"}],
    catalogNodes:[{node_id:"node-1",fingerprint:"fp-1"}],
    sourceEnabled:1,sourceApprovalStatus:"approved",
  });
  const {res}=await call(db,{path:"/api/user/sources/src1/enabled",method:"PATCH",body:{enabled:false}});
  assert.equal(res.status,200);
  const batch=db.batches.find(items=>items.some(sql=>sql.startsWith("UPDATE subscription_sources SET enabled = ?")));
  assert.ok(batch);
  assert.ok(batch.some(sql=>sql.includes("INSERT INTO app_admin_catalog_events")));
  assert.ok(batch.some(sql=>sql.includes("WITH base AS") && sql.includes("json_each(?)")));
  assert.ok(batch.some(sql=>sql.startsWith("UPDATE subscription_sources SET enabled = ?")));
  const event=db.writes.find(x=>x.sql.includes("INSERT INTO app_admin_catalog_events"));
  assert.ok(event);assert.ok(event.args.includes("upsert"));
  assert.ok(event.args.includes(JSON.stringify({source_enabled:0,source_id:"src1"})));
  const nodeEvent=db.writes.find(x=>x.sql.includes("WITH base AS") && x.sql.includes("json_each(?)"));
  assert.ok(nodeEvent,JSON.stringify({reads:db.reads.map(x=>x.sql),writes:db.writes.map(x=>({sql:x.sql,args:x.args})),batches:db.batches}));
  const rows=JSON.parse(nodeEvent.args[1]);
  assert.equal(rows.length,1);assert.equal(rows[0].kind,"tombstone");
  assert.equal(rows[0].group_id,"g1");assert.equal(rows[0].node_id,"node-1");
});

test("source re-enable emits per-node upserts to restore visible nodes",async()=>{
  const db=mockDb({
    catalogGroupsForSource:[{group_id:"g1",admin_user_id:"u1"}],
    catalogNodes:[{node_id:"node-1",fingerprint:"fp-1"}],
    sourceEnabled:0,sourceRowEnabled:0,sourceApprovalStatus:"approved",
  });
  const {res}=await call(db,{path:"/api/user/sources/src1/enabled",method:"PATCH",body:{enabled:true}});
  assert.equal(res.status,200);
  const batch=db.batches.find(items=>items.some(sql=>sql.startsWith("UPDATE subscription_sources SET enabled = ?")));
  assert.ok(batch);
  const nodeEvent=db.writes.find(x=>x.sql.includes("WITH base AS") && x.sql.includes("json_each(?)"));
  assert.ok(nodeEvent);
  const rows=JSON.parse(nodeEvent.args[1]);
  assert.equal(rows.length,1);assert.equal(rows[0].kind,"upsert");
  assert.equal(rows[0].group_id,"g1");assert.equal(rows[0].node_id,"node-1");
});

test("source edit appends catalog refresh for all attached groups after URL and approval mutation",async()=>{
  const db=mockDb({catalogGroupsForSource:[
    {group_id:"g1",admin_user_id:"u1"},{group_id:"g2",admin_user_id:"u2"}
  ]});
  const {res}=await call(db,{path:"/api/user/sources/src1",method:"PUT",body:{name:"Source revised",url:"https://example.com/new-sub",tier:"free",priority:100,remark:"updated"}});
  assert.equal(res.status,200);
  const batch=db.batches.find(items=>items.some(sql=>sql.startsWith("UPDATE subscription_sources SET name=")));
  assert.ok(batch);
  assert.equal(batch.filter(sql=>sql.includes("INSERT INTO app_admin_catalog_events")).length,2);
  assert.ok(batch.some(sql=>sql.startsWith("INSERT INTO source_approvals")));
});

test("source approval transition appends group refresh event atomically",async()=>{
  const db=mockDb({role:"super_admin",catalogGroupsForSource:[{group_id:"g1",admin_user_id:"u1"}]});
  const {res}=await call(db,{path:"/api/super/sources/src123/approve",method:"POST",body:{reason:"checked"}});
  assert.equal(res.status,200);
  const batch=db.batches.find(items=>items.some(sql=>sql.startsWith("UPDATE source_approvals SET status")));
  assert.ok(batch);
  assert.ok(batch.some(sql=>sql.includes("INSERT INTO app_admin_catalog_events")));
});

test("source ownership reassignment emits catalog refresh for affected groups in same batch",async()=>{
  const db=mockDb({role:"super_admin",catalogGroupsForSource:[{group_id:"g1",admin_user_id:"u1"}]});
  const {res}=await call(db,{path:"/api/super/sources/src123/assign",method:"POST",body:{user_id:"u2"}});
  assert.equal(res.status,200);
  const batch=db.batches.find(items=>items.some(sql=>sql.includes("INSERT INTO source_ownership")));
  assert.ok(batch);
  assert.ok(batch.some(sql=>sql.includes("INSERT INTO app_admin_catalog_events")));
});

test("source archive/unassignment emits refresh while preserving source nodes",async()=>{
  const db=mockDb({role:"super_admin",catalogGroupsForSource:[{group_id:"g1",admin_user_id:"u1"}]});
  const {res}=await call(db,{path:"/api/super/sources/src123/assign",method:"DELETE"});
  assert.equal(res.status,200);
  const batch=db.batches.find(items=>items.some(sql=>sql.startsWith("DELETE FROM source_ownership WHERE source_id = ? AND user_id = ?")));
  assert.ok(batch);
  assert.ok(batch.some(sql=>sql.includes("INSERT INTO app_admin_catalog_events")));
  assert.equal(batch.some(sql=>sql.startsWith("DELETE FROM node_records")),false);
});

test("manual node update rechecks ownership and checks final UPDATE changes",async()=>{
  const db=mockDb();
  const {res,json}=await call(db,{path:"/api/user/nodes/manual/manual123",method:"PUT",body:{name:"Manual Updated"}});
  assert.equal(res.status,200);assert.equal(json.ok,true);
  const batch=db.batches.find(items=>items.some(sql=>sql.startsWith("UPDATE user_manual_nodes SET name=")));
  assert.ok(batch);
  assert.ok(batch.some(sql=>sql.includes("EXISTS (SELECT 1 FROM user_manual_nodes WHERE id = ? AND user_id = ?)")));
  assert.ok(batch.some(sql=>sql.startsWith("UPDATE user_manual_nodes SET name=") && sql.includes("WHERE id=? AND user_id=?")));
  assert.ok(batch.some(sql=>sql.includes("INSERT INTO admin_audit_events")));
});

test("manual node delete rechecks ownership before deleting node metadata and group members",async()=>{
  const db=mockDb();
  const {res,json}=await call(db,{path:"/api/user/nodes/manual/manual123",method:"DELETE"});
  assert.equal(res.status,200);assert.equal(json.ok,true);
  const batch=db.batches.find(items=>items.some(sql=>sql.startsWith("DELETE FROM user_manual_nodes WHERE id = ? AND user_id = ?")));
  assert.ok(batch);
  assert.ok(batch.some(sql=>sql.includes("EXISTS (SELECT 1 FROM user_manual_nodes WHERE id = ? AND user_id = ?)")));
  assert.ok(batch.some(sql=>sql.startsWith("DELETE FROM node_user_metadata")));
  assert.ok(batch.some(sql=>sql.startsWith("DELETE FROM node_group_members")));
  assert.ok(batch.some(sql=>sql.includes("INSERT INTO admin_audit_events")));
});


test("subscription node enabled toggle checks ownership and final upsert result",async()=>{
  const db=mockDb();
  const {res,json}=await call(db,{path:"/api/user/nodes/sub123/enabled",method:"PATCH",body:{enabled:false}});
  assert.equal(res.status,200);assert.equal(json.ok,true);
  const batch=db.batches.find(items=>items.some(sql=>sql.startsWith("INSERT INTO node_overrides(user_id, node_id, field_name, override_value, updated_by)")));
  assert.ok(batch);
  assert.ok(batch.some(sql=>sql.includes("JOIN source_ownership so ON so.source_id = n.source_id")));
  assert.ok(batch.some(sql=>sql.startsWith("INSERT INTO node_overrides")));
  assert.ok(batch.some(sql=>sql.includes("INSERT INTO admin_audit_events")));
});

test("manual node enabled toggle checks ownership and final UPDATE result",async()=>{
  const db=mockDb();
  const {res,json}=await call(db,{path:"/api/user/nodes/manual/manual123/enabled",method:"PATCH",body:{enabled:false}});
  assert.equal(res.status,200);assert.equal(json.ok,true);
  const batch=db.batches.find(items=>items.some(sql=>sql.startsWith("UPDATE user_manual_nodes SET enabled = ?")));
  assert.ok(batch);
  assert.ok(batch.some(sql=>sql.includes("EXISTS (SELECT 1 FROM user_manual_nodes WHERE id = ? AND user_id = ?)")));
  assert.ok(batch.some(sql=>sql.startsWith("UPDATE user_manual_nodes SET enabled = ?") && sql.includes("WHERE id = ? AND user_id = ?")));
  assert.ok(batch.some(sql=>sql.includes("INSERT INTO admin_audit_events")));
});


test("source enabled mutation checks final UPDATE result in the ownership batch",async()=>{
  const db=mockDb();
  const {res,json}=await call(db,{path:"/api/user/sources/src1/enabled",method:"PATCH",body:{enabled:false}});
  assert.equal(res.status,200);assert.equal(json.ok,true);
  const batch=db.batches.find(items=>items.some(sql=>sql.startsWith("UPDATE subscription_sources SET enabled = ?")));
  assert.ok(batch);
  assert.ok(batch.some(sql=>sql.includes("EXISTS (SELECT 1 FROM source_ownership WHERE source_id = ? AND user_id = ?)")));
  assert.ok(batch.some(sql=>sql.startsWith("UPDATE subscription_sources SET enabled = ?") && sql.includes("source_ownership so")));
  assert.ok(batch.some(sql=>sql.includes("INSERT INTO admin_audit_events")));
});

test("source edit mutation checks final UPDATE result in the ownership batch",async()=>{
  const db=mockDb();
  const {res,json}=await call(db,{path:"/api/user/sources/src1",method:"PUT",body:{name:"Source revised",url:"https://example.com/sub",tier:"free",priority:100,remark:"updated"}});
  assert.equal(res.status,200);assert.equal(json.ok,true);
  const batch=db.batches.find(items=>items.some(sql=>sql.startsWith("UPDATE subscription_sources SET name=")));
  assert.ok(batch);
  assert.ok(batch.some(sql=>sql.includes("EXISTS (SELECT 1 FROM source_ownership WHERE source_id = ? AND user_id = ?)")));
  assert.ok(batch.some(sql=>sql.startsWith("UPDATE subscription_sources SET name=") && sql.includes("source_ownership so")));
  assert.ok(batch.some(sql=>sql.includes("INSERT INTO admin_audit_events")));
});


// These tests invoke the exported module-worker fetch entry with Node's native
// Request/Response Web APIs. They are real entrypoint smoke tests, but not workerd/Cloudflare-isolate tests.
test("module Worker fetch entry serves health with the candidate version and CORS headers",async()=>{
  const request=new Request("https://worker.test/health",{method:"GET",headers:{Origin:"https://admin.test"}});
  const response=await worker.fetch(request,{ADMIN_ORIGIN:"https://admin.test"});
  const body=await response.json();
  assert.equal(response.status,200);
  assert.equal(body.ok,true);
  assert.equal(body.service,"starjump-api");
  assert.equal(body.version,"2.5.0-rc1");
  assert.equal(response.headers.get("access-control-allow-origin"),"https://admin.test");
  assert.equal(response.headers.get("cache-control"),"no-store");
});

test("module Worker fetch entry handles allowed CORS preflight without touching D1",async()=>{
  const request=new Request("https://worker.test/api/user/app-cards/card-1/groups",{
    method:"OPTIONS",
    headers:{Origin:"https://admin.test","Access-Control-Request-Method":"PUT","Access-Control-Request-Headers":"authorization,content-type"},
  });
  const response=await worker.fetch(request,{ADMIN_ORIGIN:"https://admin.test"});
  assert.equal(response.status,204);
  assert.equal(response.headers.get("access-control-allow-origin"),"https://admin.test");
  assert.match(response.headers.get("access-control-allow-methods")||"",/PUT/);
});

test("module Worker fetch entry rejects disallowed CORS preflight before D1 access",async()=>{
  const request=new Request("https://worker.test/api/user/app-cards/card-1/groups",{
    method:"OPTIONS",headers:{Origin:"https://attacker.test","Access-Control-Request-Method":"PUT"},
  });
  const response=await worker.fetch(request,{ADMIN_ORIGIN:"https://admin.test"});
  assert.equal(response.status,403);
  assert.equal(response.headers.get("access-control-allow-origin"),null);
});

test("module Worker fetch entry reports missing D1 binding through the real Response path",async()=>{
  const request=new Request("https://worker.test/api/user/app-cards/card-1/groups",{
    method:"GET",headers:{Origin:"https://admin.test"},
  });
  const response=await worker.fetch(request,{ADMIN_ORIGIN:"https://admin.test"});
  const body=await response.json();
  assert.equal(response.status,500);
  assert.equal(body.ok,false);
  assert.match(body.error,/D1 binding DB 未配置/);
  assert.equal(response.headers.get("access-control-allow-origin"),"https://admin.test");
});


test("module Worker fetch entry rejects an invalid session before user API dispatch",async()=>{
  const db=mockDb();
  const request=new Request("https://worker.test/api/user/app-groups",{
    method:"GET",headers:{Authorization:"Basic invalid",Origin:"https://admin.test"},
  });
  const response=await worker.fetch(request,{DB:db,SESSION_PEPPER:"test-pepper-test-pepper-test-pepper",ADMIN_ORIGIN:"https://admin.test"});
  const body=await response.json();
  assert.equal(response.status,401);
  assert.equal(body.ok,false);
  assert.equal(body.code,"INVALID_SESSION");
  assert.equal(response.headers.get("access-control-allow-origin"),"https://admin.test");
  assert.equal(db.reads.length,0);
  assert.equal(businessWrites(db).length,0);
});

test("module Worker fetch entry rejects a disallowed Origin before session and database access",async()=>{
  const db=mockDb();
  const request=new Request("https://worker.test/api/user/app-groups",{
    method:"GET",headers:{Authorization:"Bearer test-session",Origin:"https://attacker.test"},
  });
  const response=await worker.fetch(request,{DB:db,SESSION_PEPPER:"test-pepper-test-pepper-test-pepper",ADMIN_ORIGIN:"https://admin.test"});
  const body=await response.json();
  assert.equal(response.status,403);
  assert.equal(body.ok,false);
  assert.match(body.error,/Origin 不允许/);
  assert.equal(response.headers.get("access-control-allow-origin"),null);
  assert.equal(db.reads.length,0);
  assert.equal(businessWrites(db).length,0);
});

test("module Worker fetch entry blocks APP VIP denial before business route writes",async()=>{
  const db=mockDb();
  const request=new Request("https://worker.test/api/user/app-groups",{
    method:"POST",
    headers:{Authorization:"Bearer test-session","Content-Type":"application/json",Origin:"https://admin.test"},
    body:JSON.stringify({name:"Denied group",mode:"assigned"}),
  });
  const response=await worker.fetch(request,{DB:db,SESSION_PEPPER:"test-pepper-test-pepper-test-pepper",ADMIN_ORIGIN:"https://admin.test"});
  const body=await response.json();
  assert.equal(response.status,403);
  assert.equal(body.ok,false);
  assert.equal(body.code,"VIP_REQUIRED");
  assert.equal(response.headers.get("access-control-allow-origin"),"https://admin.test");
  assert.equal(businessWrites(db).length,0);
  assert.equal(db.writes.some(x=>x.sql.includes("INSERT INTO app_groups")),false);
});


test("module Worker fetch masks public subscription D1 failures and preserves allowed Origin CORS",async()=>{
  const db={prepare(){throw new Error("SQLITE_ERROR: PRIVATE_SCHEMA_DETAILS");}};
  const request=new Request("https://worker.test/c/ABCDEF",{
    method:"GET",headers:{Origin:"https://admin.test"},
  });
  const response=await worker.fetch(request,{DB:db,ADMIN_ORIGIN:"https://admin.test"});
  const body=await response.json();
  assert.equal(response.status,500);
  assert.equal(body.code,"INTERNAL_ERROR");
  assert.match(body.error,/订阅服务处理失败/);
  assert.equal(JSON.stringify(body).includes("PRIVATE_SCHEMA_DETAILS"),false);
  assert.equal(response.headers.get("access-control-allow-origin"),"https://admin.test");
});

test("module Worker fetch masks authenticated route D1 failures without exposing SQL details",async()=>{
  const base=mockDb();
  const db={
    prepare(sql){
      if(sql.includes("FROM app_groups")) throw new Error("SQLITE_ERROR: PRIVATE_SCHEMA_DETAILS");
      return base.prepare(sql);
    },
    batch:base.batch.bind(base),
  };
  const request=new Request("https://worker.test/api/user/app-groups",{
    method:"GET",headers:{Authorization:"Bearer test-session",Origin:"https://admin.test"},
  });
  const response=await worker.fetch(request,{DB:db,SESSION_PEPPER:"test-pepper-test-pepper-test-pepper",ADMIN_ORIGIN:"https://admin.test"});
  const body=await response.json();
  assert.equal(response.status,500);
  assert.equal(body.ok,false);
  assert.equal(JSON.stringify(body).includes("PRIVATE_SCHEMA_DETAILS"),false);
  assert.equal(response.headers.get("access-control-allow-origin"),"https://admin.test");
});

test("module Worker diagnostic mode never returns internal exception messages",async()=>{
  const base=mockDb();
  const db={
    prepare(sql){
      if(sql.includes("FROM app_groups")) throw new Error("SQLITE_ERROR: PRIVATE_SCHEMA_DETAILS");
      return base.prepare(sql);
    },
    batch:base.batch.bind(base),
  };
  const request=new Request("https://worker.test/api/user/app-groups",{
    method:"GET",headers:{Authorization:"Bearer test-session",Origin:"https://admin.test"},
  });
  const response=await worker.fetch(request,{
    DB:db,SESSION_PEPPER:"test-pepper-test-pepper-test-pepper",
    ADMIN_ORIGIN:"https://admin.test",DIAGNOSTICS:"1",
  });
  const body=await response.json();
  assert.equal(response.status,500);
  assert.equal(body.code,"INTERNAL_ERROR");
  assert.equal(JSON.stringify(body).includes("PRIVATE_SCHEMA_DETAILS"),false);
  assert.equal(body.detail,undefined);
  assert.equal(response.headers.get("access-control-allow-origin"),"https://admin.test");
});


test("module Worker migration endpoint remains fail-closed for a direct super-admin session",async()=>{
  const db=mockDb({role:"super_admin"});
  const request=new Request("https://worker.test/api/super/migrate",{
    method:"POST",headers:{Authorization:"Bearer test-session","Content-Type":"application/json",Origin:"https://admin.test"},
    body:JSON.stringify({}),
  });
  const response=await worker.fetch(request,{DB:db,SESSION_PEPPER:"test-pepper-test-pepper-test-pepper",ADMIN_ORIGIN:"https://admin.test"});
  const body=await response.json();
  assert.equal(response.status,503);
  assert.equal(body.ok,false);
  assert.equal(body.code,"MIGRATION_REVIEW_REQUIRED");
  assert.equal(businessWrites(db).length,0);
  assert.equal(db.batches.some(batch=>batch.some(sql=>sql.includes("UPDATE app_cards SET status='used'"))),false);
  assert.equal(db.reads.some(x=>/CREATE\s+TABLE|ALTER\s+TABLE|DROP\s+TABLE/i.test(x.sql)),false);
});

test("module Worker migration endpoint rejects legacy ADMIN_TOKEN before migration handler",async()=>{
  const db=mockDb({role:"super_admin"});
  const token="legacy-admin-token-that-is-longer-than-thirty-two-characters";
  const request=new Request("https://worker.test/api/super/migrate",{
    method:"POST",headers:{Authorization:"Bearer "+token,Origin:"https://admin.test"},
  });
  const response=await worker.fetch(request,{
    DB:db,ADMIN_TOKEN:token,SESSION_PEPPER:"test-pepper-test-pepper-test-pepper",ADMIN_ORIGIN:"https://admin.test",
  });
  const body=await response.json();
  assert.equal(response.status,403);
  assert.equal(body.ok,false);
  assert.equal(businessWrites(db).length,0);
  assert.equal(db.batches.some(batch=>batch.some(sql=>sql.includes("UPDATE app_cards SET status='used'"))),false);
});

test("module Worker migration endpoint rejects impersonation sessions before migration handler",async()=>{
  const db=mockDb({role:"super_admin",actingAs:"target-user"});
  const request=new Request("https://worker.test/api/super/migrate",{
    method:"POST",headers:{Authorization:"Bearer test-session",Origin:"https://admin.test"},
  });
  const response=await worker.fetch(request,{
    DB:db,SESSION_PEPPER:"test-pepper-test-pepper-test-pepper",ADMIN_ORIGIN:"https://admin.test",
  });
  const body=await response.json();
  assert.equal(response.status,403);
  assert.equal(body.ok,false);
  assert.equal(businessWrites(db).length,0);
  assert.equal(db.batches.some(batch=>batch.some(sql=>sql.includes("UPDATE app_cards SET status='used'"))),false);
});


test("CARD owner transfer route requires direct super-admin session and idempotency key",async()=>{
  const userDb=mockDb({role:"user"});
  const deniedUser=await call(userDb,{
    path:"/api/super/app-cards/card-1/transfer-owner",method:"POST",
    body:{target_admin_id:"admin-new"},role:"user",
  });
  assert.equal(deniedUser.res.status,403);

  const actingDb=mockDb({role:"super_admin",actingAs:"u1"});
  const deniedActing=await call(actingDb,{
    path:"/api/super/app-cards/card-1/transfer-owner",method:"POST",
    body:{target_admin_id:"admin-new"},role:"super_admin",
  });
  assert.equal(deniedActing.res.status,403);

  const directDb=mockDb({role:"super_admin"});
  const missingKey=await call(directDb,{
    path:"/api/super/app-cards/card-1/transfer-owner",method:"POST",
    body:{target_admin_id:"admin-new"},role:"super_admin",
  });
  assert.equal(missingKey.res.status,400);
  assert.equal(missingKey.json.code,"IDEMPOTENCY_KEY_REQUIRED");
  assert.equal(directDb.batches.length,0);
});


test("CORS preflight permits Idempotency-Key for card owner transfer",async()=>{
  const req=new Request("https://worker.test/api/super/app-cards/card-1/transfer-owner",{
    method:"OPTIONS",
    headers:{
      Origin:"https://admin.example.test",
      "Access-Control-Request-Method":"POST",
      "Access-Control-Request-Headers":"authorization,content-type,idempotency-key",
    },
  });
  const res=await worker.fetch(req,{
    DB:mockDb({role:"super_admin"}),
    SESSION_PEPPER:"test-pepper-test-pepper-test-pepper",
    ADMIN_ORIGIN:"https://admin.example.test",
  });
  assert.equal(res.status,204);
  assert.match(res.headers.get("access-control-allow-headers")||"",/Idempotency-Key/i);
});


const H1_REFERENCE_INPUT = {
  admin_user_id: "admin_26",
  generation: 7,
  groups: [{
    id: "group_a",
    admin_user_id: "admin_26",
    name: "主线路",
    mode: "public",
    locked: true,
    free: false,
    card_ids: [],
    entitlement_ids: [],
    nodes: [{
      id: "node_a",
      source_name: "源一",
      name: "东京节点",
      protocol: "vless",
      server: "example.test",
      port: 443,
      uri: "vless://node-a@example.test:443#%E4%B8%9C%E4%BA%AC%E8%8A%82%E7%82%B9",
      tier: "free",
    }],
  }],
};

const H1_REFERENCE_CANONICAL =
  '{"admin_user_id":"admin_26","domain":"starjump.app.groups.h1","generation":7,"groups":[{"admin_user_id":"admin_26","card_ids":[],"entitlement_ids":[],"free":false,"id":"group_a","locked":true,"mode":"public","name":"主线路","nodes":[{"id":"node_a","name":"东京节点","port":443,"protocol":"vless","server":"example.test","source_name":"源一","tier":"free","uri":"vless://node-a@example.test:443#%E4%B8%9C%E4%BA%AC%E8%8A%82%E7%82%B9"}]}],"version":1}';

test("H1 candidate canonicalizer emits the specified JCS root and SHA-256", async () => {
  const canonical = canonicalizeAppCatalogH1(H1_REFERENCE_INPUT);
  assert.equal(canonical, H1_REFERENCE_CANONICAL);
  const { webcrypto } = await import("node:crypto");
  const result = await hashAppCatalogH1(H1_REFERENCE_INPUT, webcrypto);
  assert.equal(result.canonicalJson, H1_REFERENCE_CANONICAL);
  assert.equal(result.sha256, "9b84b179f52e3f9f9935a64a3a798406787d5f8ba855cd82a3863c939736216f");
});

test("H1 candidate canonicalizer sorts groups, nodes, card IDs and entitlement IDs by identity", () => {
  const input = {
    admin_user_id: "admin_26",
    generation: 9,
    groups: [
      {
        id: "group_z", admin_user_id: "admin_26", name: "Z", mode: "public",
        locked: true, free: false, card_ids: [], entitlement_ids: [], nodes: [],
      },
      {
        id: "group_a", admin_user_id: "admin_26", name: "A", mode: "card",
        locked: true, free: false, card_ids: ["card_z", "card_a"],
        entitlement_ids: ["ent_z", "ent_a"],
        nodes: [
          { id: "node_z", name: "Z", protocol: "vless", server: "z.example", port: 443,
            uri: "vless://z@z.example:443#Z" },
          { id: "node_a", name: "A", protocol: "vless", server: "a.example", port: 443,
            uri: "vless://a@a.example:443#A" },
        ],
      },
    ],
  };
  const reordered = structuredClone(input);
  reordered.groups.reverse();
  reordered.groups[1].nodes.reverse();
  reordered.groups[1].card_ids.reverse();
  reordered.groups[1].entitlement_ids.reverse();
  assert.equal(canonicalizeAppCatalogH1(input), canonicalizeAppCatalogH1(reordered));
});

test("H1 candidate canonicalizer normalizes optional missing fields to null but preserves empty strings", () => {
  const missing = structuredClone(H1_REFERENCE_INPUT);
  delete missing.groups[0].nodes[0].source_name;
  const explicitNull = structuredClone(H1_REFERENCE_INPUT);
  explicitNull.groups[0].nodes[0].source_name = null;
  const empty = structuredClone(H1_REFERENCE_INPUT);
  empty.groups[0].nodes[0].source_name = "";
  assert.equal(canonicalizeAppCatalogH1(missing), canonicalizeAppCatalogH1(explicitNull));
  assert.notEqual(canonicalizeAppCatalogH1(missing), canonicalizeAppCatalogH1(empty));
});

test("H1 candidate canonicalizer preserves Unicode normalization and raw URI spelling", () => {
  const input = structuredClone(H1_REFERENCE_INPUT);
  input.groups[0].name = "é 星跃 🚀";
  input.groups[0].nodes[0].name = "é 星跃 🚀";
  input.groups[0].nodes[0].uri = "vless://node-a@example.test:443?path=%2f#e%CC%81";
  const nfc = structuredClone(input);
  nfc.groups[0].name = nfc.groups[0].name.normalize("NFC");
  nfc.groups[0].nodes[0].name = nfc.groups[0].nodes[0].name.normalize("NFC");
  assert.notEqual(canonicalizeAppCatalogH1(input), canonicalizeAppCatalogH1(nfc));
  assert.match(canonicalizeAppCatalogH1(input), /path=%2f/);
  assert.doesNotMatch(canonicalizeAppCatalogH1(input), /path=\//);
});

test("H1 candidate canonicalizer excludes unknown response fields from the whitelist", () => {
  const input = structuredClone(H1_REFERENCE_INPUT);
  const baseline = canonicalizeAppCatalogH1(input);
  input.extra_response_field = "ignored";
  input.groups[0].nodes[0].unknown = "ignored";
  assert.equal(canonicalizeAppCatalogH1(input), baseline);
});

test("H1 candidate canonicalizer rejects unsafe generations, duplicate IDs, scope and protocol mismatches", () => {
  const unsafe = structuredClone(H1_REFERENCE_INPUT);
  unsafe.generation = Number.MAX_SAFE_INTEGER + 1;
  assert.throws(() => canonicalizeAppCatalogH1(unsafe), /safe integer/);

  const duplicate = structuredClone(H1_REFERENCE_INPUT);
  duplicate.groups.push(structuredClone(duplicate.groups[0]));
  assert.throws(() => canonicalizeAppCatalogH1(duplicate), /duplicate group ID/);

  const scope = structuredClone(H1_REFERENCE_INPUT);
  scope.groups[0].admin_user_id = "admin_other";
  assert.throws(() => canonicalizeAppCatalogH1(scope), /admin scope mismatch/);

  const protocol = structuredClone(H1_REFERENCE_INPUT);
  protocol.groups[0].nodes[0].protocol = "trojan";
  assert.throws(() => canonicalizeAppCatalogH1(protocol), /does not match URI scheme/);

  const free = structuredClone(H1_REFERENCE_INPUT);
  free.groups[0].mode = "free";
  assert.throws(() => canonicalizeAppCatalogH1(free), /free flag does not match mode/);
  const multipleFree = structuredClone(H1_REFERENCE_INPUT);
  const secondFree = structuredClone(multipleFree.groups[0]);
  secondFree.id = "group_free_2";
  secondFree.mode = "free";
  secondFree.free = true;
  secondFree.nodes[0].id = "node_free_2";
  multipleFree.groups[0].mode = "free";
  multipleFree.groups[0].free = true;
  multipleFree.groups.push(secondFree);
  assert.throws(() => canonicalizeAppCatalogH1(multipleFree), /more than one FREE group/);

});

test("H1 candidate canonicalizer rejects unsupported URI, invalid port and unpaired surrogate", () => {
  const uri = structuredClone(H1_REFERENCE_INPUT);
  uri.groups[0].nodes[0].uri = "custom://opaque";
  assert.throws(() => canonicalizeAppCatalogH1(uri), /scheme is unsupported/);

  const port = structuredClone(H1_REFERENCE_INPUT);
  port.groups[0].nodes[0].port = 65536;
  assert.throws(() => canonicalizeAppCatalogH1(port), /port is invalid/);

  const surrogate = structuredClone(H1_REFERENCE_INPUT);
  surrogate.groups[0].nodes[0].source_name = String.fromCharCode(0xd800);
  assert.throws(() => canonicalizeAppCatalogH1(surrogate), /unpaired surrogate/);
});
