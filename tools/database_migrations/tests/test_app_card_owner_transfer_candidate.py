"""SQLite-only candidate tests for CARD owner transfer. Never connects to D1."""
import json
import sqlite3
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
FIXTURE = ROOT / "backend/worker/V2.5-DEV-B1-APP-PROTOCOL-66/fixtures/card-group-admin-candidate-schema.sql"
CATALOG = ROOT / "tools/database_migrations/migrations/APP-GROUP-SYNC-002.sql"
TRANSFER = ROOT / "tools/database_migrations/migrations/APP-CARD-OWNER-TRANSFER-001.sql"
PLAN = ROOT / "backend/worker/V2.5-DEV-B1-APP-PROTOCOL-66/card-owner-transfer-sql-plan.mjs"


class CardOwnerTransferCandidateTests(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(":memory:")
        self.db.execute("PRAGMA foreign_keys=ON")
        self.db.executescript(FIXTURE.read_text(encoding="utf-8"))
        self.db.executescript(CATALOG.read_text(encoding="utf-8"))
        self.db.executescript(TRANSFER.read_text(encoding="utf-8"))
        self.db.executescript("""
          INSERT INTO app_users(id,status) VALUES('root','active'),('old','active'),('new','active');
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

    def transfer(self, fail_audit=False):
        if fail_audit:
            self.db.executescript("""
              CREATE TRIGGER reject_transfer_audit BEFORE INSERT ON admin_audit_events
              WHEN NEW.action='app_card.owner_transfer'
              BEGIN SELECT RAISE(ABORT,'audit unavailable'); END;
            """)
        card_id, old, new, actor, request = "card1", "old", "new", "root", "req-657"
        mappings = self.db.execute("""
          SELECT m.id,m.group_id FROM app_card_group_mappings m
          JOIN app_groups g ON g.id=m.group_id
          WHERE m.card_id=? AND m.admin_user_id=? AND m.status='active'
            AND g.admin_user_id=? AND g.mode='card'
          ORDER BY m.group_id,m.id
        """, (card_id,old,old)).fetchall()
        ents = self.db.execute("""
          SELECT id,admin_user_id,device_id,starts_at,expires_at,purge_at,status
          FROM app_entitlements WHERE card_id=? ORDER BY id
        """, (card_id,)).fetchall()
        self.db.execute("BEGIN")
        self.db.execute("""
          INSERT INTO app_card_owner_transfer_requests
            (actor_user_id,idempotency_key,card_id,target_admin_id,payload_sha256,response_json)
          VALUES(?,?,?,?,?,?)
        """, (actor,"key-657",card_id,new,"a"*64,json.dumps({"ok":True,"cardId":card_id})))
        self.db.execute("""
          UPDATE app_card_group_mappings SET status='removed',removed_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP
          WHERE card_id=? AND admin_user_id=? AND status='active'
        """, (card_id,old))
        before_ids = [row[1] for row in mappings]
        for index, (_, group_id) in enumerate(mappings):
            self.db.execute("""
              INSERT INTO app_card_group_mapping_history
                (event_id,admin_user_id,card_id,group_id,action,actor_user_id,request_id,before_json,after_json)
              VALUES(?,?,?,?, 'mapping_removed', ?, ?, ?, ?)
            """, (f"h{index}",old,card_id,group_id,actor,request,
              json.dumps({"active_group_ids":before_ids,"group_id":group_id,"mapped":True}),
              json.dumps({"active_group_ids":[],"group_id":group_id,"mapped":False})))
        if mappings:
            self.db.execute("""
              INSERT INTO app_admin_catalog_state(admin_user_id,current_generation,updated_at)
              VALUES(?,0,unixepoch()) ON CONFLICT(admin_user_id) DO NOTHING
            """, (old,))
            for index, (_, group_id) in enumerate(mappings):
                generation = self.db.execute(
                  "SELECT current_generation+1 FROM app_admin_catalog_state WHERE admin_user_id=?", (old,)
                ).fetchone()[0]
                self.db.execute("""
                  INSERT INTO app_admin_catalog_events
                    (event_id,admin_user_id,generation,event_kind,resource_type,group_id,node_id,
                     payload_json,content_hash,created_at,delete_after)
                  VALUES(?,?,?,'upsert','group',?,NULL,?,'',unixepoch(),NULL)
                """, (f"e{index}",old,generation,group_id,
                  json.dumps({"reason":"card_owner_transferred","card_id":card_id,"mapped":False,"new_admin_user_id":new})))
        self.db.execute("UPDATE app_cards SET admin_user_id=? WHERE id=? AND admin_user_id=?", (new,card_id,old))
        self.db.execute("UPDATE app_entitlements SET admin_user_id=? WHERE card_id=? AND admin_user_id=?", (new,card_id,old))
        self.db.execute("""
          INSERT INTO admin_audit_events
            (actor_user_id,effective_user_id,action,target_type,target_id,request_id,
             before_json,after_json,result,reason,detail)
          VALUES(?,?,'app_card.owner_transfer','app_card',?,?,? ,?,'ok','','transfer')
        """, (actor,old,card_id,request,json.dumps({"owner":old}),json.dumps({"owner":new})))
        self.db.commit()
        return mappings, ents

    def test_used_card_moves_entitlement_owner_but_preserves_identity_device_and_expiry(self):
        before = self.db.execute(
          "SELECT id,device_id,starts_at,expires_at,purge_at,status FROM app_entitlements WHERE card_id='card1'"
        ).fetchone()
        self.transfer()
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
        self.assertNotIn("app_free_grants",source)

if __name__ == "__main__":
    unittest.main()
