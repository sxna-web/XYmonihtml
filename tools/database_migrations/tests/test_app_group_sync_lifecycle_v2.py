"""SQLite-only invariants for A+B lifecycle schema v2. Never targets Cloudflare D1."""
from pathlib import Path
import sqlite3
import unittest

ROOT = Path(__file__).resolve().parents[1]
DDL = ROOT / "candidate_migrations" / "APP-GROUP-SYNC-002.sql"


class DynamicGroupsLifecycleV2Tests(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(":memory:")
        self.db.execute("PRAGMA foreign_keys = ON")
        self.db.executescript(DDL.read_text(encoding="utf-8"))

    def tearDown(self):
        self.db.close()

    def catalog(self, admin, generation=0):
        self.db.execute(
            "INSERT INTO app_admin_catalog_state(admin_user_id,current_generation,updated_at) VALUES(?,?,?)",
            (admin, generation, 1000),
        )

    def event(self, *, event_id, admin="admin-a", generation=1, kind="upsert",
              resource="group", group="g-1", node=None, created=1000, delete_after=None):
        self.db.execute(
            """INSERT INTO app_admin_catalog_events
               (event_id,admin_user_id,generation,event_kind,resource_type,group_id,node_id,
                payload_json,content_hash,created_at,delete_after)
               VALUES(?,?,?,?,?,?,?,?,?,?,?)""",
            (event_id, admin, generation, kind, resource, group, node,
             "{}", "a" * 64, created, delete_after),
        )

    def test_admin_catalog_generation_is_global_per_admin(self):
        self.catalog("admin-a")
        self.catalog("admin-b")
        self.event(event_id="a-1", admin="admin-a", generation=1)
        self.event(event_id="b-1", admin="admin-b", generation=1)
        self.event(event_id="a-2", admin="admin-a", generation=2, group="g-2")
        self.db.commit()
        self.assertEqual(self.db.execute(
            "SELECT COUNT(*) FROM app_admin_catalog_events WHERE admin_user_id='admin-a'"
        ).fetchone()[0], 2)
        self.assertEqual(self.db.execute(
            "SELECT COUNT(*) FROM app_admin_catalog_events WHERE admin_user_id='admin-b'"
        ).fetchone()[0], 1)
        self.assertEqual(self.db.execute(
            "SELECT current_generation FROM app_admin_catalog_state WHERE admin_user_id='admin-a'"
        ).fetchone()[0], 2)

    def test_generation_must_be_unique_and_monotonic_per_admin(self):
        self.catalog("admin-a")
        self.event(event_id="e-1", generation=1)
        with self.assertRaises(sqlite3.IntegrityError):
            self.event(event_id="e-duplicate", generation=1, group="g-2")
        with self.assertRaises(sqlite3.IntegrityError):
            self.event(event_id="e-zero", generation=0)
        with self.assertRaises(sqlite3.IntegrityError):
            self.event(event_id="e-gap", generation=3)
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute("UPDATE app_admin_catalog_state SET current_generation=9 WHERE admin_user_id='admin-a'")

    def test_device_progress_is_independent_for_same_admin(self):
        self.catalog("admin-a")
        self.event(event_id="g-1", generation=1)
        self.event(event_id="g-2", generation=2)
        self.db.executemany(
            """INSERT INTO app_device_admin_sync_state
               (device_id,admin_user_id,applied_generation,last_seen_at)
               VALUES(?,?,?,?)""",
            [("device-1", "admin-a", 2, 100), ("device-2", "admin-a", 0, 100)],
        )
        self.db.commit()
        rows = self.db.execute(
            "SELECT device_id,applied_generation FROM app_device_admin_sync_state ORDER BY device_id"
        ).fetchall()
        self.assertEqual(rows, [("device-1", 2), ("device-2", 0)])
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute("UPDATE app_device_admin_sync_state SET applied_generation=1 WHERE device_id='device-1'")

    def test_tombstone_requires_exact_server_deadline_of_24_hours(self):
        self.catalog("admin-a")
        self.event(event_id="t-1", kind="tombstone", created=1000, delete_after=87400)
        with self.assertRaises(sqlite3.IntegrityError):
            self.event(event_id="t-bad", generation=2, kind="tombstone",
                       created=1000, delete_after=87401)
        with self.assertRaises(sqlite3.IntegrityError):
            self.event(event_id="t-missing", generation=2, kind="tombstone",
                       created=1000, delete_after=None)
        with self.assertRaises(sqlite3.IntegrityError):
            self.event(event_id="upsert-bad", generation=2, kind="upsert",
                       created=1000, delete_after=87400)

    def test_same_resource_can_have_multiple_historical_tombstones(self):
        self.catalog("admin-a")
        self.event(event_id="t-1", generation=1, kind="tombstone",
                   created=1000, delete_after=87400)
        self.event(event_id="restore", generation=2, kind="upsert", created=2000)
        self.event(event_id="t-2", generation=3, kind="tombstone",
                   created=3000, delete_after=89400)
        self.db.commit()
        self.assertEqual(self.db.execute(
            "SELECT COUNT(*) FROM app_admin_catalog_events WHERE group_id='g-1'"
        ).fetchone()[0], 3)
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute("UPDATE app_admin_catalog_events SET content_hash='x'")
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute("DELETE FROM app_admin_catalog_events")

    def test_ack_is_scoped_to_exact_event_admin_and_generation(self):
        self.catalog("admin-a")
        self.event(event_id="t-1", generation=1, kind="tombstone",
                   created=1000, delete_after=87400)
        self.db.execute(
            """INSERT INTO app_device_admin_sync_state
               (device_id,admin_user_id,applied_generation,last_seen_at)
               VALUES(?,?,?,?)""",
            ("device-1", "admin-a", 1, 87400),
        )
        self.db.execute(
            """INSERT INTO app_device_catalog_event_acks
               (device_id,event_id,admin_user_id,generation,acked_at,result_hash)
               VALUES(?,?,?,?,?,?)""",
            ("device-1", "t-1", "admin-a", 1, 87400, "b" * 64),
        )
        self.catalog("admin-b")
        self.db.execute(
            """INSERT INTO app_device_admin_sync_state
               (device_id,admin_user_id,applied_generation,last_seen_at)
               VALUES(?,?,?,?)""",
            ("device-2", "admin-b", 0, 87400),
        )
        self.db.execute(
            """INSERT INTO app_device_admin_sync_state
               (device_id,admin_user_id,applied_generation,last_seen_at)
               VALUES(?,?,?,?)""",
            ("device-3", "admin-a", 1, 87400),
        )
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute(
                """INSERT INTO app_device_catalog_event_acks
                   (device_id,event_id,admin_user_id,generation,acked_at)
                   VALUES(?,?,?,?,?)""",
                ("device-2", "t-1", "admin-b", 1, 87400),
            )
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute(
                """INSERT INTO app_device_catalog_event_acks
                   (device_id,event_id,admin_user_id,generation,acked_at)
                   VALUES(?,?,?,?,?)""",
                ("device-3", "t-1", "admin-a", 2, 87400),
            )
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute("UPDATE app_device_catalog_event_acks SET acked_at=1")
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute("DELETE FROM app_device_catalog_event_acks")

    def test_ack_replay_has_a_stable_idempotency_key(self):
        self.catalog("admin-a")
        self.event(event_id="t-1", generation=1, kind="tombstone",
                   created=1000, delete_after=87400)
        self.db.execute(
            """INSERT INTO app_device_admin_sync_state
               (device_id,admin_user_id,applied_generation,last_seen_at)
               VALUES(?,?,?,?)""",
            ("device-1", "admin-a", 1, 87400),
        )
        row = ("device-1", "t-1", "admin-a", 1, 87400, "b" * 64)
        self.db.execute(
            """INSERT INTO app_device_catalog_event_acks
               (device_id,event_id,admin_user_id,generation,acked_at,result_hash)
               VALUES(?,?,?,?,?,?)""", row)
        self.db.execute(
            """INSERT INTO app_device_catalog_event_acks
               (device_id,event_id,admin_user_id,generation,acked_at,result_hash)
               VALUES(?,?,?,?,?,?)
               ON CONFLICT(device_id,event_id) DO NOTHING""", row)
        self.assertEqual(self.db.execute(
            "SELECT COUNT(*) FROM app_device_catalog_event_acks"
        ).fetchone()[0], 1)
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute(
                """INSERT INTO app_device_catalog_event_acks
                   (device_id,event_id,admin_user_id,generation,acked_at)
                   VALUES(?,?,?,?,?)""",
                ("device-2", "t-1", "admin-a", 1, 87399),
            )
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute(
                """INSERT INTO app_device_catalog_event_acks
                   (device_id,event_id,admin_user_id,generation,acked_at)
                   VALUES(?,?,?,?,?)""",
                ("device-3", "t-1", "admin-a", 1, 87400),
            )

    def test_tables_and_indexes_exist(self):
        names = {r[0] for r in self.db.execute(
            "SELECT name FROM sqlite_master WHERE type IN ('table','index')"
        )}
        self.assertTrue({
            "app_admin_catalog_state", "app_admin_catalog_events",
            "app_device_admin_sync_state", "app_device_catalog_event_acks",
            "ix_app_catalog_events_admin_generation",
            "ix_app_catalog_events_admin_tombstone",
            "ix_app_device_sync_admin_seen", "ix_app_device_event_acks_event",
        } <= names)
        triggers = {r[0] for r in self.db.execute(
            "SELECT name FROM sqlite_master WHERE type='trigger'"
        )}
        self.assertTrue({
            "trg_app_catalog_event_generation_guard",
            "trg_app_catalog_event_advance_generation",
            "trg_app_catalog_events_no_update",
            "trg_app_catalog_events_no_delete",
            "trg_app_device_event_ack_validate",
            "trg_app_device_event_acks_no_update",
            "trg_app_device_event_acks_no_delete",
            "trg_app_device_sync_generation_guard_insert",
            "trg_app_device_sync_generation_guard_update",
            "trg_app_catalog_state_generation_guard",
            "trg_app_catalog_state_no_delete",
            "trg_app_device_sync_no_generation_rollback",
        } <= triggers)


if __name__ == "__main__":
    unittest.main()
