"""Worker dynamic-group deterministic ordering checks.

The base-table definitions below mirror the user-supplied 2026-11-28
starjump-staging sqlite_master snapshot. Candidate CARD/event tables are
isolated test fixtures only. This suite never connects to Cloudflare D1.
"""
from pathlib import Path
import sqlite3
import unittest


ROOT = Path(__file__).resolve().parents[3]
WORKER_JS = ROOT / "backend/worker/V2.5-DEV-B1-CORE-AUTH-49/Worker.js"


BASE_SCHEMA = """
CREATE TABLE subscription_sources (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, url TEXT NOT NULL,
  tier TEXT NOT NULL DEFAULT 'free', enabled INTEGER NOT NULL DEFAULT 1,
  priority INTEGER NOT NULL DEFAULT 100, remark TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE source_approvals (
  source_id TEXT PRIMARY KEY, status TEXT NOT NULL DEFAULT 'pending',
  requested_by TEXT NOT NULL, reviewed_by TEXT, reviewed_at TEXT,
  reason TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE app_groups (
  id TEXT PRIMARY KEY, admin_user_id TEXT NOT NULL, name TEXT NOT NULL,
  mode TEXT NOT NULL DEFAULT 'assigned', sort INTEGER NOT NULL DEFAULT 100,
  enabled INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX ix_app_groups_admin ON app_groups(admin_user_id, sort);
CREATE TABLE app_group_sources (
  group_id TEXT NOT NULL, source_id TEXT NOT NULL, PRIMARY KEY(group_id, source_id)
);
CREATE TABLE app_group_members (
  group_id TEXT NOT NULL, device_id TEXT NOT NULL, PRIMARY KEY(group_id, device_id)
);
CREATE TABLE node_records (
  id TEXT PRIMARY KEY, source_id TEXT NOT NULL, source_name TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL DEFAULT '', protocol TEXT NOT NULL DEFAULT '',
  server TEXT NOT NULL DEFAULT '', port INTEGER, uri TEXT NOT NULL DEFAULT '',
  fingerprint TEXT NOT NULL, tier TEXT NOT NULL DEFAULT 'free',
  enabled INTEGER NOT NULL DEFAULT 1, last_seen TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(source_id, fingerprint)
);
CREATE INDEX idx_node_records_enabled ON node_records(enabled);
CREATE INDEX idx_node_records_protocol ON node_records(protocol);
CREATE INDEX idx_node_records_source ON node_records(source_id);
CREATE INDEX idx_node_records_tier ON node_records(tier);
CREATE TABLE app_cards (
  id TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE, admin_user_id TEXT NOT NULL,
  days INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'normal',
  inactive_reason TEXT NOT NULL DEFAULT '', inactive_at TEXT, restored_at TEXT,
  manual_disabled INTEGER NOT NULL DEFAULT 0, expires_at TEXT,
  activated_at TEXT, used_at TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE app_entitlements (
  id TEXT PRIMARY KEY, admin_user_id TEXT NOT NULL, device_id TEXT NOT NULL,
  card_id TEXT NOT NULL, starts_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at TEXT NOT NULL, purge_at TEXT, status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX ix_app_ent_admin ON app_entitlements(admin_user_id, status);
CREATE INDEX ix_app_ent_device ON app_entitlements(device_id, status);
CREATE INDEX ix_app_ent_expires ON app_entitlements(expires_at);
CREATE TABLE admin_app_perms (
  admin_user_id TEXT PRIMARY KEY, links_enabled INTEGER NOT NULL DEFAULT 1,
  max_links INTEGER NOT NULL DEFAULT 1, free_group_enabled INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE app_card_group_mappings (
  id TEXT PRIMARY KEY, card_id TEXT NOT NULL, admin_user_id TEXT NOT NULL,
  group_id TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, removed_at TEXT,
  UNIQUE(admin_user_id, card_id, group_id)
);
CREATE TABLE app_admin_catalog_state (
  admin_user_id TEXT PRIMARY KEY NOT NULL,
  current_generation INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL
);
CREATE TABLE app_admin_catalog_events (
  event_id TEXT PRIMARY KEY NOT NULL, admin_user_id TEXT NOT NULL,
  generation INTEGER NOT NULL, event_kind TEXT NOT NULL,
  resource_type TEXT NOT NULL, group_id TEXT NOT NULL, node_id TEXT,
  payload_json TEXT, content_hash TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL, delete_after INTEGER,
  UNIQUE(admin_user_id, generation),
  UNIQUE(event_id, admin_user_id, generation)
);
"""


class WorkerDynamicGroupOrderingTests(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(":memory:")
        self.db.row_factory = sqlite3.Row
        self.db.executescript(BASE_SCHEMA)
        self.worker_source = WORKER_JS.read_text(encoding="utf-8")

    def tearDown(self):
        self.db.close()

    def test_staging_primary_keys_and_group_source_cardinality(self):
        for table, expected in (
            ("node_records", ["id"]),
            ("app_groups", ["id"]),
            ("app_entitlements", ["id"]),
            ("app_group_sources", ["group_id", "source_id"]),
        ):
            info = list(self.db.execute(f"PRAGMA table_info({table})"))
            actual = [row["name"] for row in sorted(
                (row for row in info if row["pk"]), key=lambda row: row["pk"]
            )]
            self.assertEqual(actual, expected, table)

        self.db.execute(
            "INSERT INTO app_group_sources(group_id, source_id) VALUES('G', 'S')"
        )
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute(
                "INSERT INTO app_group_sources(group_id, source_id) VALUES('G', 'S')"
            )

    def test_node_name_tie_break_and_2001_sentinel(self):
        self.assertIn(
            "ORDER BY n.name ASC, n.id ASC LIMIT 2001", self.worker_source
        )
        self.db.executemany(
            "INSERT INTO subscription_sources(id,name,url,enabled) VALUES(?,?,?,1)",
            [("S2", "Source 2", "x"), ("S1", "Source 1", "x")],
        )
        self.db.execute(
            "INSERT INTO app_groups(id,admin_user_id,name,mode,sort,created_at) "
            "VALUES('G','A','Group','public',1,'2026-01-01')"
        )
        self.db.executemany(
            "INSERT INTO app_group_sources(group_id,source_id) VALUES('G',?)",
            [("S2",), ("S1",)],
        )
        self.db.executemany(
            "INSERT INTO node_records(id,source_id,name,fingerprint) VALUES(?,?,?,?)",
            [("N2", "S2", "Same name", "F2"), ("N1", "S1", "Same name", "F1")],
        )
        self.db.executemany(
            "INSERT INTO node_records(id,source_id,name,fingerprint) VALUES(?,?,?,?)",
            [
                (f"NX{i:04d}", "S1", f"Z Node {i:04d}", f"FX{i:04d}")
                for i in range(2000)
            ],
        )
        sql = """
          SELECT s.name AS source_name, n.id, n.name
            FROM app_group_sources gs
            JOIN subscription_sources s ON s.id = gs.source_id
            JOIN node_records n ON n.source_id = s.id
           WHERE gs.group_id = ? AND s.enabled = 1 AND n.enabled = 1
             AND NOT EXISTS (
               SELECT 1 FROM source_approvals a
                WHERE a.source_id = s.id AND a.status <> 'approved'
             )
           ORDER BY n.name ASC, n.id ASC LIMIT 2001
        """
        rows = list(self.db.execute(sql, ("G",)))
        self.assertEqual([row["id"] for row in rows[:2]], ["N1", "N2"])
        self.assertEqual(len(rows), 2001)
        visible = rows[:2000]
        self.assertEqual(len(visible), 2000)
        self.assertFalse(len(rows) <= 2000)

    def test_public_assigned_group_ties_are_broken_by_group_id(self):
        self.assertIn(
            "g.sort ASC, g.created_at ASC, g.id ASC", self.worker_source
        )
        self.db.executemany(
            "INSERT INTO app_groups(id,admin_user_id,name,mode,sort,created_at) "
            "VALUES(?,?,?,?,?,?)",
            [
                ("G-Z", "A", "Z", "public", 4, "2026-01-01"),
                ("G-A", "A", "A", "public", 4, "2026-01-01"),
            ],
        )
        sql = """
          SELECT g.* FROM app_groups g
           WHERE g.admin_user_id IN (?) AND g.enabled = 1
             AND (g.mode = 'public' OR
               (g.mode = 'assigned' AND EXISTS (
                 SELECT 1 FROM app_group_members m
                  WHERE m.group_id = g.id AND m.device_id = ?
               )))
           ORDER BY g.admin_user_id,
             CASE g.mode WHEN 'public' THEN 0 WHEN 'assigned' THEN 1 ELSE 2 END,
             g.sort ASC, g.created_at ASC, g.id ASC
        """
        result = [row["id"] for row in self.db.execute(sql, ("A", "D"))]
        self.assertEqual(result, ["G-A", "G-Z"])

    def test_card_join_preserves_card_priority_and_all_entitlements(self):
        expected_order = (
            "ORDER BY g.admin_user_id, g.sort ASC, g.created_at ASC, "
            "m.card_id ASC, g.id ASC, e.id ASC"
        )
        self.assertEqual(self.worker_source.count(expected_order), 2)
        self.db.executemany(
            "INSERT INTO app_cards(id,code,admin_user_id,days,status) "
            "VALUES(?,?,?,30,'used')",
            [("CARD-A", "CA", "A"), ("CARD-B", "CB", "A")],
        )
        self.db.executemany(
            "INSERT INTO app_groups(id,admin_user_id,name,mode,sort,created_at) "
            "VALUES(?,?,?,?,?,?)",
            [
                ("G-CZ", "A", "Z", "card", 2, "2026-01-01"),
                ("G-CA", "A", "A", "card", 2, "2026-01-01"),
            ],
        )
        self.db.executemany(
            "INSERT INTO app_card_group_mappings(id,card_id,admin_user_id,group_id) "
            "VALUES(?,?,?,?)",
            [
                ("M1", "CARD-A", "A", "G-CZ"),
                ("M2", "CARD-B", "A", "G-CA"),
                ("M3", "CARD-B", "A", "G-CZ"),
            ],
        )
        self.db.executemany(
            "INSERT INTO app_entitlements(id,admin_user_id,device_id,card_id,expires_at,status) "
            "VALUES(?,?,?, ?,datetime('now','+2 day'),'active')",
            [
                ("E-B2", "A", "DEVICE01", "CARD-B"),
                ("E-A1", "A", "DEVICE01", "CARD-A"),
                ("E-B1", "A", "DEVICE01", "CARD-B"),
            ],
        )
        sql = """
          SELECT g.*, m.card_id, e.id AS entitlement_id
            FROM app_card_group_mappings m
            JOIN app_entitlements e
              ON e.card_id = m.card_id AND e.admin_user_id = m.admin_user_id
             AND e.device_id = ? AND e.status = 'active'
             AND datetime(e.expires_at) > datetime('now')
            JOIN app_cards c
              ON c.id = m.card_id AND c.admin_user_id = m.admin_user_id
             AND c.status = 'used' AND COALESCE(c.manual_disabled, 0) = 0
             AND (c.expires_at IS NULL OR datetime(c.expires_at) > datetime('now'))
            JOIN app_groups g
              ON g.id = m.group_id AND g.admin_user_id = m.admin_user_id
             AND g.mode = 'card' AND g.enabled = 1
           WHERE m.status = 'active'
           ORDER BY g.admin_user_id, g.sort ASC, g.created_at ASC,
                    m.card_id ASC, g.id ASC, e.id ASC
        """
        rows = [
            (row["card_id"], row["id"], row["entitlement_id"])
            for row in self.db.execute(sql, ("DEVICE01",))
        ]
        self.assertEqual(
            rows,
            [
                ("CARD-A", "G-CZ", "E-A1"),
                ("CARD-B", "G-CA", "E-B1"),
                ("CARD-B", "G-CA", "E-B2"),
                ("CARD-B", "G-CZ", "E-B1"),
                ("CARD-B", "G-CZ", "E-B2"),
            ],
        )

    def test_free_group_queries_add_id_after_existing_sort_keys(self):
        self.assertGreaterEqual(
            self.worker_source.count("ORDER BY sort, created_at, id"), 3
        )
        self.assertIn(
            "ORDER BY admin_user_id, sort ASC, created_at ASC, id ASC",
            self.worker_source,
        )
        self.assertIn(
            "ORDER BY sort ASC, created_at ASC, id ASC",
            self.worker_source,
        )
        self.assertIn(
            "ORDER BY admin_user_id, sort ASC, id ASC LIMIT 500",
            self.worker_source,
        )
        self.db.executemany(
            "INSERT INTO app_groups(id,admin_user_id,name,mode,sort,created_at) "
            "VALUES(?,?,?,?,?,?)",
            [
                ("FREE-Z", "A", "Z", "free", 8, "2026-01-01"),
                ("FREE-A", "A", "A", "free", 8, "2026-01-01"),
            ],
        )
        rows = [
            row["id"] for row in self.db.execute(
                "SELECT id FROM app_groups WHERE admin_user_id=? AND mode='free' "
                "AND enabled=1 ORDER BY sort, created_at, id",
                ("A",),
            )
        ]
        self.assertEqual(rows, ["FREE-A", "FREE-Z"])

    def test_tombstone_admin_generation_is_already_unique(self):
        self.db.execute(
            "INSERT INTO app_admin_catalog_state VALUES('A', 0, 0)"
        )
        insert_event = (
            "INSERT INTO app_admin_catalog_events("
            "event_id,admin_user_id,generation,event_kind,resource_type,group_id,created_at,delete_after"
            ") VALUES(?, ?, ?, 'tombstone', 'group', 'G', 1, 86401)"
        )
        self.db.execute(insert_event, ("EV1", "A", 1))
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute(insert_event, ("EV2", "A", 1))


if __name__ == "__main__":
    unittest.main()
