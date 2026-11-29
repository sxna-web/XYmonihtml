"""SQLite-only invariants for candidate CARD owner transfer. Never connects to Cloudflare D1."""
from pathlib import Path
import sqlite3
import unittest

ROOT = Path(__file__).resolve().parents[3]
FIXTURE = ROOT / "backend" / "worker" / "V2.5-DEV-B1-APP-PROTOCOL-66" / "fixtures" / "card-group-admin-candidate-schema.sql"
LIFECYCLE = ROOT / "tools" / "database_migrations" / "migrations" / "APP-GROUP-SYNC-002.sql"
TRANSFER = ROOT / "tools" / "database_migrations" / "migrations" / "APP-CARD-OWNER-TRANSFER-001.sql"


def build_db():
    db = sqlite3.connect(":memory:")
    db.executescript(FIXTURE.read_text(encoding="utf-8"))
    db.executescript(LIFECYCLE.read_text(encoding="utf-8"))
    db.executescript(TRANSFER.read_text(encoding="utf-8"))
    db.executescript("""
      CREATE TABLE app_users(id TEXT PRIMARY KEY, role TEXT NOT NULL, status TEXT NOT NULL);
      INSERT INTO app_users VALUES('old','user','active'),('new','user','active'),('super','super_admin','active');
      INSERT INTO admin_vip_activations VALUES
        ('vip-old','old','formal','2026-01-01 00:00:00','2027-01-01 00:00:00'),
        ('vip-new','new','formal','2026-01-01 00:00:00','2027-01-01 00:00:00');
      INSERT INTO app_cards(id,admin_user_id,status) VALUES('card1','old','used'),('card2','old','used');
      INSERT INTO app_groups(id,admin_user_id,name,mode) VALUES
        ('g1','old','Group 1','card'),('g2','old','Group 2','card');
      INSERT INTO app_card_group_mappings(id,card_id,admin_user_id,group_id,status)
        VALUES('m1','card1','old','g1','active'),('m2','card1','old','g2','active'),('m3','card2','old','g1','active');
      INSERT INTO app_admin_catalog_state(admin_user_id,current_generation,updated_at)
        VALUES('old',0,unixepoch());
    """)
    db.commit()
    return db


class CardOwnerTransferCandidateTests(unittest.TestCase):
    def setUp(self):
        self.db = build_db()

    def tearDown(self):
        self.db.close()

    def test_successful_transfer_preserves_old_history_and_refreshes_old_owner_catalog(self):
        db = self.db
        db.execute("BEGIN")
        db.execute("""UPDATE app_card_group_mappings
          SET status='removed',removed_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP
          WHERE admin_user_id='old' AND card_id='card1' AND status='active'""")
        for event, group in [('h1','g1'),('h2','g2')]:
            before = '{"active_group_ids":["g1","g2"],"group_id":"%s","mapped":true}' % group
            after = '{"active_group_ids":[],"group_id":"%s","mapped":false}' % group
            db.execute("""INSERT INTO app_card_group_mapping_history
              (event_id,admin_user_id,card_id,group_id,action,actor_user_id,request_id,before_json,after_json)
              VALUES(?, 'old','card1',?,'mapping_removed','super','req-transfer',?,?)""",
              (event, group, before, after))
        for event, group in [('e1','g1'),('e2','g2')]:
            db.execute("""INSERT INTO app_admin_catalog_events
              (event_id,admin_user_id,generation,event_kind,resource_type,group_id,node_id,payload_json,content_hash,created_at,delete_after)
              SELECT ?,admin_user_id,current_generation+1,'upsert','group',?,NULL,
                '{"reason":"card_owner_transferred","card_id":"card1","mapped":false,"new_admin_user_id":"new"}','',
                unixepoch(),NULL
              FROM app_admin_catalog_state WHERE admin_user_id='old'""", (event,group))
        db.execute("""UPDATE app_cards SET admin_user_id='new'
          WHERE id='card1' AND admin_user_id='old'
          AND NOT EXISTS (SELECT 1 FROM app_card_group_mappings m
            WHERE m.card_id=app_cards.id AND m.status='active')""")
        db.execute("""INSERT INTO app_card_owner_transfer_requests
          (actor_user_id,from_admin_user_id,idempotency_key,card_id,to_admin_user_id,payload_sha256,response_json)
          VALUES('super','old','transfer-key-1234','card1','new',?, '{}')""", ('a'*64,))
        db.commit()

        self.assertEqual(db.execute("SELECT admin_user_id FROM app_cards WHERE id='card1'").fetchone()[0], 'new')
        self.assertEqual(db.execute("SELECT COUNT(*) FROM app_card_group_mappings WHERE admin_user_id='old' AND card_id='card1' AND status='active'").fetchone()[0], 0)
        self.assertEqual(db.execute("SELECT COUNT(*) FROM app_card_group_mappings WHERE admin_user_id='old' AND card_id='card2' AND group_id='g1' AND status='active'").fetchone()[0], 1)
        self.assertEqual(db.execute("SELECT COUNT(*) FROM app_card_group_mapping_history WHERE admin_user_id='old' AND card_id='card1' AND action='mapping_removed'").fetchone()[0], 2)
        events = db.execute("SELECT generation,event_kind,delete_after FROM app_admin_catalog_events WHERE admin_user_id='old' ORDER BY generation").fetchall()
        self.assertEqual(events, [(1,'upsert',None),(2,'upsert',None)])
        self.assertEqual(db.execute("SELECT current_generation FROM app_admin_catalog_state WHERE admin_user_id='old'").fetchone()[0], 2)
        self.assertEqual(db.execute("SELECT COUNT(*) FROM app_card_group_mappings WHERE admin_user_id='new' AND card_id='card1'").fetchone()[0], 0)

    def test_direct_owner_change_with_active_mapping_is_blocked(self):
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute("UPDATE app_cards SET admin_user_id='new' WHERE id='card1'")
        self.assertEqual(self.db.execute("SELECT admin_user_id FROM app_cards WHERE id='card1'").fetchone()[0], 'old')

    def test_history_must_be_written_before_card_owner_changes(self):
        self.db.execute("""UPDATE app_card_group_mappings SET status='removed',
          removed_at=CURRENT_TIMESTAMP WHERE card_id='card1'""")
        self.db.execute("UPDATE app_cards SET admin_user_id='new' WHERE id='card1'")
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute("""INSERT INTO app_card_group_mapping_history
              (event_id,admin_user_id,card_id,group_id,action,actor_user_id,request_id,before_json,after_json)
              VALUES('late','old','card1','g1','mapping_removed','super','req','{}','{}')""")
        self.assertEqual(self.db.execute("SELECT admin_user_id FROM app_cards WHERE id='card1'").fetchone()[0], 'new')

    def test_transfer_request_ledger_is_scoped_and_append_only(self):
        self.db.execute("""INSERT INTO app_card_owner_transfer_requests
          (actor_user_id,from_admin_user_id,idempotency_key,card_id,to_admin_user_id,payload_sha256,response_json)
          VALUES('super','old','transfer-key-1234','card1','new',?, '{}')""", ('b'*64,))
        self.db.execute("""INSERT INTO app_card_owner_transfer_requests
          (actor_user_id,from_admin_user_id,idempotency_key,card_id,to_admin_user_id,payload_sha256,response_json)
          VALUES('other-super','old','transfer-key-1234','card1','new',?, '{}')""", ('d'*64,))
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute("""INSERT INTO app_card_owner_transfer_requests
              (actor_user_id,from_admin_user_id,idempotency_key,card_id,to_admin_user_id,payload_sha256,response_json)
              VALUES('super','old','transfer-key-1234','card1','new',?, '{}')""", ('c'*64,))
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute("DELETE FROM app_card_owner_transfer_requests WHERE actor_user_id='super'")
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute("UPDATE app_card_owner_transfer_requests SET response_json='{}' WHERE actor_user_id='super'")

    def test_transaction_rolls_back_request_mappings_history_catalog_owner_and_audit_together(self):
        db = self.db
        db.execute("BEGIN")
        db.execute("""INSERT INTO app_card_owner_transfer_requests
          (actor_user_id,from_admin_user_id,idempotency_key,card_id,to_admin_user_id,payload_sha256,response_json)
          VALUES('super','old','rollback-key-1234','card1','new',?, '{}')""", ('d'*64,))
        db.execute("""UPDATE app_card_group_mappings SET status='removed',
          removed_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP
          WHERE admin_user_id='old' AND card_id='card1' AND status='active'""")
        for event, group in [('h1','g1'),('h2','g2')]:
            db.execute("""INSERT INTO app_card_group_mapping_history
              (event_id,admin_user_id,card_id,group_id,action,actor_user_id,request_id,before_json,after_json)
              VALUES(?, 'old','card1',?,'mapping_removed','super','req-rollback','{}','{}')""",
              (event, group))
        for event, group in [('e1','g1'),('e2','g2')]:
            db.execute("""INSERT INTO app_admin_catalog_events
              (event_id,admin_user_id,generation,event_kind,resource_type,group_id,node_id,payload_json,content_hash,created_at,delete_after)
              SELECT ?,admin_user_id,current_generation+1,'upsert','group',?,NULL,
                '{"reason":"card_owner_transferred","card_id":"card1","mapped":false,"new_admin_user_id":"new"}','',
                unixepoch(),NULL
              FROM app_admin_catalog_state WHERE admin_user_id='old'""", (event, group))
        db.execute("""UPDATE app_cards SET admin_user_id='new'
          WHERE id='card1' AND admin_user_id='old'
          AND NOT EXISTS (SELECT 1 FROM app_card_group_mappings m
            WHERE m.card_id=app_cards.id AND m.status='active')""")
        with self.assertRaises(sqlite3.IntegrityError):
            db.execute("""INSERT INTO admin_audit_events
              (actor_user_id,effective_user_id,action,target_type,target_id,request_id,
               before_json,after_json,result,reason,detail)
              VALUES(NULL,'super','super.app_card.owner_transfer','app_card','card1',
                'req-rollback','{}','{}','ok','','')""")
        db.rollback()
        self.assertEqual(db.execute("SELECT COUNT(*) FROM app_card_group_mappings WHERE card_id='card1' AND status='active'").fetchone()[0],2)
        self.assertEqual(db.execute("SELECT COUNT(*) FROM app_card_group_mapping_history WHERE card_id='card1'").fetchone()[0],0)
        self.assertEqual(db.execute("SELECT COUNT(*) FROM app_admin_catalog_events WHERE admin_user_id='old'").fetchone()[0],0)
        self.assertEqual(db.execute("SELECT COUNT(*) FROM app_card_owner_transfer_requests WHERE actor_user_id='super'").fetchone()[0],0)
        self.assertEqual(db.execute("SELECT COUNT(*) FROM admin_audit_events WHERE action='super.app_card.owner_transfer'").fetchone()[0],0)
        self.assertEqual(db.execute("SELECT admin_user_id FROM app_cards WHERE id='card1'").fetchone()[0],'old')


if __name__ == "__main__":
    unittest.main()
