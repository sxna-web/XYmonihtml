"""Execute the exact Worker bulk node-event INSERT against isolated SQLite only."""
from pathlib import Path
import json
import re
import sqlite3
import unittest

ROOT = Path(__file__).resolve().parents[1]
REPO = ROOT.parents[1]
DDL = ROOT / "candidate_migrations" / "APP-GROUP-SYNC-002.sql"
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

    def test_worker_staged_node_query_emits_only_visible_content_changes(self):
        source = WORKER.read_text(encoding="utf-8")
        marker = "`SELECT s.seq, COALESCE(n.id, json_extract(s.payload, '$.id')) AS node_id,"
        start = source.find(marker)
        if start < 0:
            self.fail("Could not find Worker staged-node event selection query")
        sql_start = start + 1
        sql_end = source.find("ORDER BY s.seq`", sql_start)
        if sql_end < 0:
            self.fail("Could not find end of Worker staged-node event selection query")
        sql = source[sql_start:sql_end + len("ORDER BY s.seq")]
        self.db.executescript("""
            CREATE TABLE node_records(
              id TEXT, source_id TEXT, fingerprint TEXT, source_name TEXT, name TEXT,
              protocol TEXT, server TEXT, port INTEGER, uri TEXT, tier TEXT, enabled INTEGER
            );
            CREATE TABLE sync_task_stage(task_id TEXT, seq INTEGER, payload TEXT);
        """)
        self.db.execute(
            """INSERT INTO node_records VALUES
               ('node-same','src-a','fp-same','Source','Same','vless','same.example',443,
                'vless://same','free',1),
               ('node-change','src-a','fp-change','Source','Old','vless','change.example',443,
                'vless://change','free',1)"""
        )
        staged = [
            {"id":"ignored-new-id","fp":"fp-same","sn":"Source","n":"Same","p":"vless",
             "h":"same.example","o":443,"u":"vless://same","t":"free"},
            {"id":"ignored-change-id","fp":"fp-change","sn":"Source","n":"New","p":"vless",
             "h":"change.example","o":443,"u":"vless://change","t":"free"},
            {"id":"node-new","fp":"fp-new","sn":"Source","n":"New node","p":"vless",
             "h":"new.example","o":443,"u":"vless://new","t":"free"},
        ]
        self.db.executemany(
            "INSERT INTO sync_task_stage(task_id,seq,payload) VALUES('task-a',?,?)",
            [(i + 1, json.dumps(item)) for i,item in enumerate(staged)],
        )
        rows = self.db.execute(sql, ("src-a","task-a")).fetchall()
        self.assertEqual([row[1] for row in rows], ["node-change","node-new"])
        self.assertNotIn("node-same", [row[1] for row in rows])

    def test_worker_tombstone_query_suppresses_restored_resources(self):
        source = WORKER.read_text(encoding="utf-8")
        marker = "`SELECT e.event_id, e.admin_user_id, e.generation, e.resource_type,"
        start = source.find(marker)
        if start < 0:
            self.fail("Could not find Worker V2 tombstone query")
        sql_start = start + 1
        sql_end = source.find(").bind(deviceId, ...ids).all();", sql_start)
        if sql_end < 0:
            self.fail("Could not find end of Worker V2 tombstone query")
        sql = source[sql_start:sql_end].rstrip().rstrip("`,")
        sql = sql.replace('${ids.map(() => "?").join(",")}', "?")
        def add_event(event_id, generation, kind, node_id, created, delete_after):
            self.db.execute(
                """INSERT INTO app_admin_catalog_events
                   (event_id,admin_user_id,generation,event_kind,resource_type,group_id,node_id,
                    payload_json,content_hash,created_at,delete_after)
                   VALUES(?,?,?,?,?,?,?,?,?,?,?)""",
                (event_id,"admin-a",generation,kind,"node","group-a",node_id,
                 "{}", "", created, delete_after),
            )
        add_event("node-delete-1",1,"tombstone","node-a",1000,87400)
        add_event("node-restore-1",2,"upsert","node-a",2000,None)
        add_event("node-delete-2",3,"tombstone","node-b",3000,89400)
        self.db.execute(
            """INSERT INTO app_device_admin_sync_state
               (device_id,admin_user_id,applied_generation,last_seen_at)
               VALUES('device-1','admin-a',3,90000)"""
        )
        rows = self.db.execute(sql, ("device-1", "admin-a")).fetchall()
        self.assertEqual([row[0] for row in rows], ["node-delete-2"])
        self.assertIn("newer.generation > e.generation", sql)

    def test_worker_entitlement_maintenance_uses_card_and_entitlement_expiry(self):
        source = WORKER.read_text(encoding="utf-8")
        marker = "const expiryPredicate = `"
        start = source.find(marker)
        if start < 0:
            self.fail("Could not find Worker entitlement expiry predicate")
        predicate_start = start + len(marker)
        predicate_end = source.find("`;", predicate_start)
        if predicate_end < 0:
            self.fail("Could not find end of Worker entitlement expiry predicate")
        predicate = source[predicate_start:predicate_end]
        self.db.executescript(
            """CREATE TABLE app_cards(
                 id TEXT PRIMARY KEY, admin_user_id TEXT, status TEXT,
                 manual_disabled INTEGER, expires_at TEXT
               );
               CREATE TABLE app_entitlements(
                 id TEXT PRIMARY KEY, admin_user_id TEXT, card_id TEXT,
                 expires_at TEXT, status TEXT
               );"""
        )
        self.db.executemany(
            "INSERT INTO app_cards VALUES(?,?,?,?,?)",
            [
                ("card-expired","admin-a","used",0,"2000-01-01 00:00:00"),
                ("card-disabled","admin-a","used",1,"2099-01-01 00:00:00"),
                ("card-valid","admin-a","used",0,"2099-01-01 00:00:00"),
                ("card-ent-expired","admin-a","used",0,"2099-01-01 00:00:00"),
            ],
        )
        self.db.executemany(
            "INSERT INTO app_entitlements VALUES(?,?,?,?,?)",
            [
                ("ent-card-expired","admin-a","card-expired","2099-01-01 00:00:00","active"),
                ("ent-card-disabled","admin-a","card-disabled","2099-01-01 00:00:00","active"),
                ("ent-valid","admin-a","card-valid","2099-01-01 00:00:00","active"),
                ("ent-expired","admin-a","card-ent-expired","2000-01-01 00:00:00","active"),
            ],
        )
        self.db.execute(
            "UPDATE app_entitlements AS e SET status='expired' WHERE " + predicate
        )
        rows = dict(self.db.execute("SELECT id,status FROM app_entitlements").fetchall())
        self.assertEqual(rows["ent-card-expired"], "expired")
        self.assertEqual(rows["ent-card-disabled"], "expired")
        self.assertEqual(rows["ent-expired"], "expired")
        self.assertEqual(rows["ent-valid"], "active")

    def test_worker_free_grant_insert_is_idempotent_without_unique_index(self):
        source = WORKER.read_text(encoding="utf-8")
        marker = "`INSERT INTO app_free_grants(device_id, admin_user_id)"
        start = source.find(marker)
        if start < 0:
            self.fail("Could not find Worker permanent FREE grant INSERT")
        sql_start = start + 1
        sql_end = source.find("`).bind(deviceId, card.admin_user_id, deviceId, card.admin_user_id)", sql_start)
        if sql_end < 0:
            self.fail("Could not find end of Worker FREE grant INSERT")
        sql = source[sql_start:sql_end]
        self.db.execute(
            "CREATE TABLE app_free_grants(device_id TEXT NOT NULL, admin_user_id TEXT NOT NULL)"
        )
        self.db.execute(sql, ("device-a","admin-a","device-a","admin-a"))
        self.db.execute(sql, ("device-a","admin-a","device-a","admin-a"))
        self.db.execute(sql, ("device-b","admin-a","device-b","admin-a"))
        rows = self.db.execute(
            "SELECT device_id,admin_user_id FROM app_free_grants ORDER BY device_id"
        ).fetchall()
        self.assertEqual(rows, [("device-a","admin-a"),("device-b","admin-a")])
        self.assertIn("NOT EXISTS", sql)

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


    def test_worker_missing_source_sync_tombstone_query_is_group_and_admin_scoped_and_restore_aware(self):
        source = WORKER.read_text(encoding="utf-8")
        marker = "`SELECT n.id AS node_id, n.fingerprint\n           FROM node_records n\n          WHERE n.source_id = ?\n            AND n.fingerprint NOT IN ("
        start = source.find(marker)
        if start < 0:
            self.fail("Could not find Worker missing-source tombstone selection query")
        sql_start = start + 1
        sql_end_marker = ").bind(sourceId, taskId, group.admin_user_id, group.group_id).all();"
        sql_end = source.find(sql_end_marker, sql_start)
        if sql_end < 0:
            self.fail("Could not find end of Worker missing-source tombstone selection query")
        sql = source[sql_start:sql_end].rstrip().rstrip("`,")

        self.db.executescript("""
            CREATE TABLE node_records(
              id TEXT PRIMARY KEY, source_id TEXT, fingerprint TEXT
            );
            CREATE TABLE sync_task_stage(
              task_id TEXT, seq INTEGER, payload TEXT
            );
        """)
        self.db.executemany(
            "INSERT INTO node_records(id,source_id,fingerprint) VALUES(?,?,?)",
            [
                ("node-restore", "src-a", "fp-restore"),
                ("node-already-deleted", "src-a", "fp-deleted"),
                ("node-still-present", "src-a", "fp-present"),
                ("node-other-group", "src-a", "fp-other"),
            ],
        )
        self.db.execute(
            "INSERT INTO sync_task_stage(task_id,seq,payload) VALUES(?,?,?)",
            ("task-a", 1, json.dumps({"fp": "fp-present"})),
        )

        def add_event(event_id, admin, generation, group, node, kind):
            self.db.execute(
                """INSERT INTO app_admin_catalog_events
                   (event_id,admin_user_id,generation,event_kind,resource_type,group_id,node_id,
                    payload_json,content_hash,created_at,delete_after)
                   VALUES(?,?,?,?,'node',?,?, '{}','',?,?)""",
                (event_id, admin, generation, kind, group, node, 1000 + generation,
                 1000 + generation + 86400 if kind == "tombstone" else None),
            )

        # node-restore had a tombstone, but a newer upsert restored it.
        add_event("evt-1", "admin-a", 1, "group-a", "node-restore", "upsert")
        add_event("evt-2", "admin-a", 2, "group-a", "node-restore", "tombstone")
        add_event("evt-3", "admin-a", 3, "group-a", "node-restore", "upsert")
        # Latest tombstone suppresses duplicate tombstone creation for this group.
        add_event("evt-4", "admin-a", 4, "group-a", "node-already-deleted", "tombstone")
        # A tombstone in another group must not suppress this group's event.
        add_event("evt-5", "admin-a", 5, "group-b", "node-other-group", "tombstone")
        self.db.execute(
            "INSERT INTO app_admin_catalog_state(admin_user_id,current_generation,updated_at) VALUES(?,?,?)",
            ("admin-b", 0, 1000),
        )
        add_event("evt-b1", "admin-b", 1, "group-a", "node-restore", "tombstone")

        group_a = self.db.execute(
            sql, ("src-a", "task-a", "admin-a", "group-a")
        ).fetchall()
        self.assertCountEqual(
            [row[0] for row in group_a],
            ["node-restore", "node-other-group"],
        )
        group_b = self.db.execute(
            sql, ("src-a", "task-a", "admin-a", "group-b")
        ).fetchall()
        self.assertCountEqual(
            [row[0] for row in group_b],
            ["node-restore", "node-already-deleted"],
        )
        # The other administrator's event must not alter admin-a's visibility history.
        self.assertIn("e.admin_user_id = ?", sql)
        self.assertIn("e.group_id = ?", sql)
        self.assertIn("MAX(e2.generation)", sql)


if __name__ == "__main__":
    unittest.main()
