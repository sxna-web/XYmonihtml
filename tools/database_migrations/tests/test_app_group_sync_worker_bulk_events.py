"""Execute the exact Worker bulk node-event INSERT against isolated SQLite only."""
from pathlib import Path
import json
import re
import sqlite3
import unittest

ROOT = Path(__file__).resolve().parents[1]
REPO = ROOT.parents[1]
DDL = ROOT / "migrations" / "APP-GROUP-SYNC-002.sql"
WORKER = REPO / "backend" / "worker" / "V2.5-DEV-B1-CORE-AUTH-49" / "Worker.js"


class WorkerBulkCatalogEventSqlTests(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(":memory:")
        self.db.execute("PRAGMA foreign_keys = ON")
        self.db.executescript(DDL.read_text(encoding="utf-8"))
        self.db.execute(
            """INSERT INTO app_admin_catalog_state
               (admin_user_id,current_generation,updated_at) VALUES('admin-a',0,1000)"""
        )
        source = WORKER.read_text(encoding="utf-8")
        marker = "db.prepare(`WITH base AS ("
        start = source.find(marker)
        if start < 0:
            self.fail("Could not find Worker appCatalogBulkNodeEventStatements SQL")
        sql_start = start + len("db.prepare(`")
        sql_end = source.find("ORDER BY items.ord`)", sql_start)
        if sql_end < 0:
            self.fail("Could not find end of Worker bulk catalog event SQL")
        self.sql = source[sql_start:sql_end + len("ORDER BY items.ord")]


    def tearDown(self):
        self.db.close()

    def test_worker_bulk_insert_advances_generation_sequentially_and_sets_deadline(self):
        events = [
            {"event_id": "evt-upsert-1", "kind": "upsert", "group_id": "group-a",
             "node_id": "node-a", "payload_json": json.dumps({"source_id": "src-a"})},
            {"event_id": "evt-delete-1", "kind": "tombstone", "group_id": "group-a",
             "node_id": "node-b", "payload_json": json.dumps({"reason": "missing"})},
            {"event_id": "evt-upsert-2", "kind": "upsert", "group_id": "group-b",
             "node_id": "node-c", "payload_json": json.dumps({"source_id": "src-b"})},
        ]
        self.db.execute(self.sql, ("admin-a", json.dumps(events), "admin-a"))
        rows = self.db.execute(
            """SELECT event_id,generation,event_kind,resource_type,group_id,node_id,
                      created_at,delete_after
                 FROM app_admin_catalog_events ORDER BY generation"""
        ).fetchall()
        self.assertEqual([row[0] for row in rows],
                         ["evt-upsert-1", "evt-delete-1", "evt-upsert-2"])
        self.assertEqual([row[1] for row in rows], [1, 2, 3])
        self.assertEqual([row[2] for row in rows], ["upsert", "tombstone", "upsert"])
        self.assertTrue(all(row[3] == "node" for row in rows))
        self.assertEqual(rows[1][7], rows[1][6] + 86400)
        self.assertIsNone(rows[0][7])
        self.assertIsNone(rows[2][7])
        self.assertEqual(
            self.db.execute(
                "SELECT current_generation FROM app_admin_catalog_state WHERE admin_user_id='admin-a'"
            ).fetchone()[0],
            3,
        )

    def test_worker_bulk_insert_keeps_admin_generations_isolated(self):
        self.db.execute(
            """INSERT INTO app_admin_catalog_state
               (admin_user_id,current_generation,updated_at) VALUES('admin-b',0,1000)"""
        )
        events = [
            {"event_id": "evt-b-1", "kind": "upsert", "group_id": "group-b",
             "node_id": "node-b", "payload_json": "{}"},
            {"event_id": "evt-b-2", "kind": "tombstone", "group_id": "group-b",
             "node_id": "node-c", "payload_json": "{}"},
        ]
        self.db.execute(self.sql, ("admin-b", json.dumps(events), "admin-b"))
        self.assertEqual(
            self.db.execute(
                "SELECT current_generation FROM app_admin_catalog_state WHERE admin_user_id='admin-a'"
            ).fetchone()[0],
            0,
        )
        self.assertEqual(
            self.db.execute(
                "SELECT current_generation FROM app_admin_catalog_state WHERE admin_user_id='admin-b'"
            ).fetchone()[0],
            2,
        )


if __name__ == "__main__":
    unittest.main()
