"""SQLite-only invariants for the candidate dynamic APP group lifecycle schema.

Never connects to Cloudflare D1 and never executes against a real database.
"""
from pathlib import Path
import sqlite3
import unittest

ROOT = Path(__file__).resolve().parents[1]
DDL = ROOT / "migrations" / "APP-GROUP-SYNC-001.sql"


class AppGroupSyncLifecycleSchemaTests(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(":memory:")
        self.db.executescript(DDL.read_text(encoding="utf-8"))

    def tearDown(self):
        self.db.close()

    def add_state(self, device="device-12345678", admin="admin-a", generation=1, acked=0):
        self.db.execute(
            """INSERT INTO app_group_sync_state
               (device_id,admin_user_id,generation,acked_generation,snapshot_hash,last_synced_at)
               VALUES(?,?,?,?,?,?)""",
            (device, admin, generation, acked, "a" * 64, 100),
        )

    def add_item(self, *, device="device-12345678", admin="admin-a",
                 key="g:group-1", kind="group", group="group-1", node=None,
                 state="active", tombstone=None, delete_after=None, acked=None):
        self.db.execute(
            """INSERT INTO app_group_sync_items
               (device_id,admin_user_id,resource_key,resource_type,group_id,node_id,
                content_hash,generation,state,tombstone_id,created_at,delete_after,acknowledged_at)
               VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)""",
            (device, admin, key, kind, group, node, "b" * 64, 1,
             state, tombstone, 100, delete_after, acked),
        )

    def test_tables_and_indexes_exist(self):
        tables = {r[0] for r in self.db.execute(
            "SELECT name FROM sqlite_master WHERE type='table'"
        )}
        self.assertTrue({"app_group_sync_state", "app_group_sync_items"} <= tables)
        indexes = {r[0] for r in self.db.execute(
            "SELECT name FROM sqlite_master WHERE type='index'"
        )}
        self.assertTrue({
            "ux_app_group_sync_items_tombstone",
            "ix_app_group_sync_items_pending",
            "ix_app_group_sync_items_group",
            "ix_app_group_sync_state_admin",
        } <= indexes)

    def test_same_device_can_hold_independent_admin_scopes(self):
        self.add_state(admin="admin-a")
        self.add_state(admin="admin-b")
        self.db.commit()
        self.assertEqual(self.db.execute(
            "SELECT COUNT(*) FROM app_group_sync_state WHERE device_id='device-12345678'"
        ).fetchone()[0], 2)

    def test_resource_identity_is_scoped_by_device_admin_and_server_ids(self):
        self.add_item()
        self.add_item(admin="admin-b")
        self.add_item(device="device-abcdefgh")
        self.db.commit()
        self.assertEqual(self.db.execute(
            "SELECT COUNT(*) FROM app_group_sync_items"
        ).fetchone()[0], 3)

    def test_tombstone_requires_exact_resource_and_delete_after(self):
        with self.assertRaises(sqlite3.IntegrityError):
            self.add_item(state="pending_delete", tombstone="t-1", delete_after=None)
        with self.assertRaises(sqlite3.IntegrityError):
            self.add_item(state="active", tombstone="t-2", delete_after=86400)
        self.add_item(
            key="n:group-1:node-1", kind="node", node="node-1",
            state="pending_delete", tombstone="t-3", delete_after=86500,
        )
        self.db.commit()
        row = self.db.execute(
            "SELECT resource_type,group_id,node_id,state,delete_after FROM app_group_sync_items"
        ).fetchone()
        self.assertEqual(row, ("node", "group-1", "node-1", "pending_delete", 86500))

    def test_ack_is_persisted_and_idempotent_state_is_representable(self):
        self.add_state(admin="admin-a")
        self.add_item(
            state="acknowledged", tombstone="t-ack", delete_after=86500, acked=86501,
        )
        self.db.commit()
        row = self.db.execute(
            "SELECT state,acknowledged_at FROM app_group_sync_items WHERE tombstone_id='t-ack'"
        ).fetchone()
        self.assertEqual(row, ("acknowledged", 86501))
        self.db.execute(
            "UPDATE app_group_sync_state SET acked_generation=1 WHERE device_id='device-12345678' AND admin_user_id='admin-a'"
        )
        self.add_state(admin="admin-b")
        self.db.commit()
        self.assertEqual(self.db.execute(
            "SELECT acked_generation FROM app_group_sync_state WHERE admin_user_id='admin-a'"
        ).fetchone()[0], 1)

    def test_duplicate_tombstone_id_is_rejected_across_scopes(self):
        self.add_item(state="pending_delete", tombstone="same-tombstone", delete_after=86500)
        with self.assertRaises(sqlite3.IntegrityError):
            self.add_item(
                admin="admin-b", state="pending_delete",
                tombstone="same-tombstone", delete_after=86500,
            )


if __name__ == "__main__":
    unittest.main()
