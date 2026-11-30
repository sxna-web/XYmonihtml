"""Candidate DDL guarantees for immutable H2/H3 receipt identities; SQLite only."""
from pathlib import Path
import sqlite3
import unittest

ROOT = Path(__file__).resolve().parents[1]
DDL = ROOT / "candidate_migrations" / "APP-GROUP-SYNC-002.sql"


class H2H3ConflictGuardTests(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(":memory:")
        self.db.execute("PRAGMA foreign_keys = ON")
        self.db.executescript(DDL.read_text(encoding="utf-8"))
        self.db.execute("INSERT INTO app_admin_catalog_state VALUES('admin-a', 0, 1000)")
        self.db.execute("INSERT INTO app_admin_catalog_events "
                        "(event_id,admin_user_id,generation,event_kind,resource_type,group_id,"
                        "node_id,payload_json,content_hash,created_at,delete_after) "
                        "VALUES('event-1','admin-a',1,'tombstone','group','g-1',NULL,NULL,'',1000,87400)")
        self.db.execute("INSERT INTO app_admin_catalog_events "
                        "(event_id,admin_user_id,generation,event_kind,resource_type,group_id,"
                        "node_id,payload_json,content_hash,created_at,delete_after) "
                        "VALUES('event-2','admin-a',2,'tombstone','group','g-2',NULL,NULL,'',1000,87400)")
        self.db.execute("INSERT INTO app_device_admin_sync_state "
                        "(device_id,admin_user_id,applied_generation,snapshot_hash,last_seen_at) "
                        "VALUES('device-0001','admin-a',1,?,1000)", ("a" * 64,))
        self.db.execute("UPDATE app_device_admin_sync_state SET applied_generation=2 "
                        "WHERE device_id='device-0001' AND admin_user_id='admin-a'")
        self.db.commit()

    def tearDown(self):
        self.db.close()

    def test_h2_exact_same_generation_replay_is_allowed(self):
        self.db.execute("UPDATE app_device_admin_sync_state SET snapshot_hash=? "
                        "WHERE device_id='device-0001' AND admin_user_id='admin-a'", ("a" * 64,))
        self.db.commit()

    def test_h2_same_generation_different_hash_is_rejected(self):
        with self.assertRaisesRegex(sqlite3.IntegrityError, "H2_RECEIPT_HASH_CONFLICT"):
            self.db.execute("UPDATE app_device_admin_sync_state SET snapshot_hash=? "
                            "WHERE device_id='device-0001' AND admin_user_id='admin-a'", ("b" * 64,))
        row = self.db.execute("SELECT applied_generation,snapshot_hash FROM app_device_admin_sync_state "
                              "WHERE device_id='device-0001' AND admin_user_id='admin-a'").fetchone()
        self.assertEqual(row, (2, "a" * 64))

    def test_h3_exact_ack_replay_is_idempotent(self):
        self.db.execute("INSERT INTO app_device_catalog_event_acks "
                        "(device_id,event_id,admin_user_id,generation,acked_at,result_hash) "
                        "VALUES('device-0001','event-1','admin-a',1,87400,?)", ("c" * 64,))
        self.db.execute("INSERT OR IGNORE INTO app_device_catalog_event_acks "
                        "(device_id,event_id,admin_user_id,generation,acked_at,result_hash) "
                        "VALUES('device-0001','event-1','admin-a',1,87401,?)", ("c" * 64,))
        self.assertEqual(self.db.execute("SELECT COUNT(*) FROM app_device_catalog_event_acks").fetchone()[0], 1)

    def test_h3_same_event_different_hash_is_rejected(self):
        self.db.execute("INSERT INTO app_device_catalog_event_acks "
                        "(device_id,event_id,admin_user_id,generation,acked_at,result_hash) "
                        "VALUES('device-0001','event-1','admin-a',1,87400,?)", ("c" * 64,))
        with self.assertRaisesRegex(sqlite3.IntegrityError, "H3_ACK_RESULT_HASH_CONFLICT"):
            self.db.execute("INSERT OR IGNORE INTO app_device_catalog_event_acks "
                            "(device_id,event_id,admin_user_id,generation,acked_at,result_hash) "
                            "VALUES('device-0001','event-1','admin-a',1,87401,?)", ("d" * 64,))
        row = self.db.execute("SELECT result_hash FROM app_device_catalog_event_acks "
                              "WHERE device_id='device-0001' AND event_id='event-1'").fetchone()
        self.assertEqual(row, ("c" * 64,))

    def test_h3_same_event_wrong_generation_is_rejected(self):
        self.db.execute("INSERT INTO app_device_catalog_event_acks "
                        "(device_id,event_id,admin_user_id,generation,acked_at,result_hash) "
                        "VALUES('device-0001','event-1','admin-a',1,87400,?)", ("c" * 64,))
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute("INSERT OR IGNORE INTO app_device_catalog_event_acks "
                            "(device_id,event_id,admin_user_id,generation,acked_at,result_hash) "
                            "VALUES('device-0001','event-1','admin-a',2,87401,?)", ("c" * 64,))


if __name__ == "__main__":
    unittest.main()
