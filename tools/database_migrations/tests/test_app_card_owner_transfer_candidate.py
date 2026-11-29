"""SQLite-only candidate tests for CARD owner transfer. Never connects to D1."""
import json
import sqlite3
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
FIXTURE = ROOT / "backend/worker/V2.5-DEV-B1-APP-PROTOCOL-66/fixtures/card-group-admin-candidate-schema.sql"
MAPPING = ROOT / "tools/database_migrations/candidate_migrations/APP-CARD-GROUP-MAPPING-001.sql"
CATALOG = ROOT / "tools/database_migrations/candidate_migrations/APP-GROUP-SYNC-002.sql"
TRANSFER = ROOT / "tools/database_migrations/candidate_migrations/APP-CARD-OWNER-TRANSFER-001.sql"
PLAN = ROOT / "backend/worker/V2.5-DEV-B1-APP-PROTOCOL-66/card-owner-transfer-sql-plan.mjs"


class CardOwnerTransferCandidateTests(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(":memory:")
        self.db.execute("PRAGMA foreign_keys=ON")
        self.db.executescript(FIXTURE.read_text(encoding="utf-8"))
        self.db.executescript(MAPPING.read_text(encoding="utf-8"))
        self.db.executescript(CATALOG.read_text(encoding="utf-8"))
        self.db.executescript(TRANSFER.read_text(encoding="utf-8"))
        self.db.executescript("""
          INSERT INTO app_users(id,status,role)
            VALUES('root','active','super_admin'),('old','active','user'),('new','active','user');
          INSERT INTO user_sessions(id,user_id,acting_as_user_id,expires_at,revoked_at)
            VALUES('session1','root',NULL,'2099-01-01',NULL);
          INSERT INTO app_cards(id,admin_user_id,status,manual_disabled,expires_at)
            VALUES('card1','old','used',0,'2099-01-01'),('card2','old','used',0,'2099-01-01');
          INSERT INTO app_groups(id,admin_user_id,name,mode,enabled)
            VALUES('g1','old','Shared','card',1),('g2','old','Second','card',1);
          INSERT INTO app_card_group_mappings(id,card_id,admin_user_id,group_id,status)
            VALUES('m1','card1','old','g1','active'),('m2','card1','old','g2','active'),
                  ('m3','card2','old','g1','active');
          INSERT INTO app_entitlements(id,admin_user_id,device_id,card_id,starts_at,expires_at,purge_at,status)
            VALUES('ent1','old','device-1','card1','2026-01-01','2027-01-01','2027-01-02','active');
          INSERT INTO app_free_grants(device_id,admin_user_id)
            VALUES('device-1','old');
        """)
        self.db.commit()

    def tearDown(self):
        self.db.close()

    def build_plan(self):
        script = r"""
          import { buildCardOwnerTransferStatements } from "./backend/worker/V2.5-DEV-B1-APP-PROTOCOL-66/card-owner-transfer-sql-plan.mjs";
          const calls = [];
          const db = { prepare(sql) {
            return { sql, bind(...binds) { calls.push({sql,binds}); return this; } };
          }};
          const statements = buildCardOwnerTransferStatements(db, {
            actorId:"root", sessionId:"session1", requestId:"req-657", idempotencyKey:"key-657-01",
            payloadSha256:"a".repeat(64),
            responseJson:JSON.stringify({ok:true,cardId:"card1",oldAdminId:"old",newAdminId:"new",entitlementCount:1,revokedMappingCount:2,requestId:"req-657"}),
            cardId:"card1", oldAdminId:"old", targetAdminId:"new",
            expectedCardStatus:"used", expectedManualDisabled:0, expectedCardExpiresAt:"2099-01-01",
            entitlements:[{id:"ent1",admin_user_id:"old",device_id:"device-1",starts_at:"2026-01-01",expires_at:"2027-01-01",purge_at:"2027-01-02",status:"active"}],
            mappings:[
              {id:"m1",card_id:"card1",admin_user_id:"old",group_id:"g1",group_admin_user_id:"old",mode:"card"},
              {id:"m2",card_id:"card1",admin_user_id:"old",group_id:"g2",group_admin_user_id:"old",mode:"card"}
            ],
            historyEventIds:["h1","h2"], catalogEventIds:["e1","e2"]
          });
          process.stdout.write(JSON.stringify(calls));
        """
        result = subprocess.run(
            ["node", "--input-type=module", "-e", script],
            cwd=ROOT, text=True, capture_output=True, check=True,
        )
        return json.loads(result.stdout)

    def transfer(self, fail_audit=False):
        if fail_audit:
            self.db.executescript("""
              CREATE TRIGGER reject_transfer_audit BEFORE INSERT ON admin_audit_events
              WHEN NEW.action='app_card.owner_transfer'
              BEGIN SELECT RAISE(ABORT,'audit unavailable'); END;
            """)
        statements = self.build_plan()
        self.db.execute("BEGIN")
        try:
            final_rows = []
            for statement in statements:
                cursor = self.db.execute(statement["sql"], statement["binds"])
                final_rows = cursor.fetchall() if cursor.description else []
            self.db.commit()
            return final_rows
        except Exception:
            self.db.rollback()
            raise

    def test_used_card_moves_entitlement_owner_but_preserves_identity_device_and_expiry(self):
        before = self.db.execute(
          "SELECT id,device_id,starts_at,expires_at,purge_at,status FROM app_entitlements WHERE card_id='card1'"
        ).fetchone()
        final_rows = self.transfer()
        self.assertEqual(final_rows, [("card1","new",1)])
        after = self.db.execute(
          "SELECT id,device_id,starts_at,expires_at,purge_at,status FROM app_entitlements WHERE card_id='card1'"
        ).fetchone()
        self.assertEqual(before, after)
        self.assertEqual(self.db.execute("SELECT admin_user_id FROM app_entitlements WHERE id='ent1'").fetchone()[0],"new")
        self.assertEqual(self.db.execute("SELECT admin_user_id FROM app_cards WHERE id='card1'").fetchone()[0],"new")
        self.assertEqual(self.db.execute("SELECT device_id,admin_user_id FROM app_free_grants").fetchall(),[("device-1","old")])
        self.assertEqual(self.db.execute("SELECT COUNT(*) FROM app_free_grants WHERE admin_user_id='new'").fetchone()[0],0)

    def test_only_target_card_mappings_are_removed_and_history_keeps_old_owner(self):
        self.transfer()
        self.assertEqual(self.db.execute(
          "SELECT status FROM app_card_group_mappings WHERE id='m1'"
        ).fetchone()[0],"removed")
        self.assertEqual(self.db.execute(
          "SELECT status FROM app_card_group_mappings WHERE id='m3'"
        ).fetchone()[0],"active")
        self.assertEqual(self.db.execute(
          "SELECT DISTINCT admin_user_id FROM app_card_group_mapping_history"
        ).fetchall(),[("old",)])
        self.assertEqual(self.db.execute(
          "SELECT current_generation FROM app_admin_catalog_state WHERE admin_user_id='old'"
        ).fetchone()[0],2)
        self.assertEqual(self.db.execute(
          "SELECT COUNT(*) FROM app_admin_catalog_events WHERE admin_user_id='old' AND resource_type='group'"
        ).fetchone()[0],2)

    def test_audit_failure_rolls_back_owner_entitlement_mapping_history_catalog_and_request(self):
        with self.assertRaises(sqlite3.IntegrityError):
            self.transfer(fail_audit=True)
        self.db.rollback()
        self.assertEqual(self.db.execute("SELECT admin_user_id FROM app_cards WHERE id='card1'").fetchone()[0],"old")
        self.assertEqual(self.db.execute("SELECT admin_user_id FROM app_entitlements WHERE id='ent1'").fetchone()[0],"old")
        self.assertEqual(self.db.execute("SELECT status FROM app_card_group_mappings WHERE id='m1'").fetchone()[0],"active")
        self.assertEqual(self.db.execute("SELECT COUNT(*) FROM app_card_group_mapping_history").fetchone()[0],0)
        self.assertEqual(self.db.execute("SELECT COUNT(*) FROM app_admin_catalog_events").fetchone()[0],0)
        self.assertEqual(self.db.execute("SELECT COUNT(*) FROM app_card_owner_transfer_requests").fetchone()[0],0)

    def test_owner_transfer_migration_is_idempotent_and_request_key_is_actor_scoped(self):
        self.db.executescript(TRANSFER.read_text(encoding="utf-8"))
        self.db.execute("""
          INSERT INTO app_card_owner_transfer_requests
            (actor_user_id,idempotency_key,card_id,target_admin_id,payload_sha256,response_json)
          VALUES('root','same-key-01','card1','new',?,?)
        """, ("a"*64, '{"ok":true}'))
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute("""
              INSERT INTO app_card_owner_transfer_requests
                (actor_user_id,idempotency_key,card_id,target_admin_id,payload_sha256,response_json)
              VALUES('root','same-key-01','card2','new',?,?)
            """, ("b"*64, '{"ok":true}'))
        self.db.execute("""
          INSERT INTO app_card_owner_transfer_requests
            (actor_user_id,idempotency_key,card_id,target_admin_id,payload_sha256,response_json)
          VALUES('root2','same-key-01','card2','new',?,?)
        """, ("b"*64, '{"ok":true}'))
        self.assertEqual(self.db.execute(
          "SELECT COUNT(*) FROM app_card_owner_transfer_requests WHERE idempotency_key='same-key-01'"
        ).fetchone()[0],2)

    def test_direct_owner_update_is_blocked_while_active_mapping_remains(self):
        with self.assertRaisesRegex(sqlite3.IntegrityError,"CARD_HAS_ACTIVE_GROUP_MAPPINGS"):
            self.db.execute("UPDATE app_cards SET admin_user_id='new' WHERE id='card1'")

    def test_real_candidate_sql_plan_rejects_stale_mapping_snapshot_atomically(self):
        self.db.execute("""
          INSERT INTO app_groups(id,admin_user_id,name,mode,enabled)
          VALUES('g3','old','Late group','card',1)
        """)
        self.db.execute("""
          INSERT INTO app_card_group_mappings(id,card_id,admin_user_id,group_id,status)
          VALUES('late-map','card1','old','g3','active')
        """)
        self.db.commit()
        with self.assertRaises(sqlite3.OperationalError):
            self.transfer()
        self.assertEqual(self.db.execute("SELECT admin_user_id FROM app_cards WHERE id='card1'").fetchone()[0],"old")
        self.assertEqual(self.db.execute("SELECT status FROM app_card_group_mappings WHERE id='m1'").fetchone()[0],"active")
        self.assertEqual(self.db.execute("SELECT COUNT(*) FROM app_card_owner_transfer_requests").fetchone()[0],0)

    def test_revoked_impersonating_or_expired_super_admin_session_blocks_transfer_atomically(self):
        invalid_auth_updates = [
            "UPDATE user_sessions SET revoked_at=CURRENT_TIMESTAMP WHERE id='session1'",
            "UPDATE user_sessions SET revoked_at=NULL, acting_as_user_id='old' WHERE id='session1'",
            "UPDATE user_sessions SET acting_as_user_id=NULL, expires_at='2000-01-01' WHERE id='session1'",
            "UPDATE app_users SET role='user' WHERE id='root'",
            "UPDATE app_users SET status='disabled' WHERE id='root'",
        ]
        for update_sql in invalid_auth_updates:
            self.db.execute(update_sql)
            self.db.commit()
            with self.assertRaises(sqlite3.OperationalError):
                self.transfer()
            self.assertEqual(self.db.execute("SELECT admin_user_id FROM app_cards WHERE id='card1'").fetchone()[0],"old")
            self.assertEqual(self.db.execute("SELECT COUNT(*) FROM app_card_owner_transfer_requests").fetchone()[0],0)

    def test_candidate_sql_plan_contains_atomic_scope_and_preservation_contract(self):
        source=PLAN.read_text(encoding="utf-8")
        self.assertIn("app_card_owner_transfer_requests",source)
        self.assertIn("app_card_group_mapping_history",source)
        self.assertIn("app_admin_catalog_events",source)
        self.assertIn("UPDATE app_cards SET admin_user_id",source)
        self.assertIn("UPDATE app_entitlements SET admin_user_id",source)
        self.assertIn("expectedCardExpiresAt",source)
        self.assertIn("c.status = ?",source)
        self.assertIn("c.expires_at IS ?",source)
        self.assertIn("app_users u WHERE u.id = ? AND u.status='active'",source)
        self.assertIn("user_sessions s",source)
        self.assertIn("actor.role='super_admin'",source)
        self.assertNotIn("app_free_grants",source)

if __name__ == "__main__":
    unittest.main()
