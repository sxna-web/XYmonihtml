import re
import sqlite3
import unittest
from pathlib import Path


class RoomV10MigrationTests(unittest.TestCase):
    def test_migration_is_additive_and_mapping_scope_is_constrained(self):
        source = Path("app/src/main/java/io/nekohasekai/sagernet/database/SagerDatabase.kt").read_text()
        self.assertIn("version = 10", source)
        self.assertIn("MIGRATION_9_10", source)
        # Preserve the baseline Roomigrant schema/migration generation hook.
        self.assertIn("import dev.matrix.roomigrant.GenerateRoomMigrations", source)
        self.assertIn("@GenerateRoomMigrations", source)
        entity_source = Path("app/src/main/java/io/nekohasekai/sagernet/database/StarJumpDynamicCatalogEntity.kt").read_text()
        self.assertNotIn("OnConflictStrategy.REPLACE", entity_source)
        self.assertIn("OnConflictStrategy.ABORT", entity_source)
        self.assertIn("@Update", entity_source)
        self.assertIn("WHERE deviceId = :deviceId AND adminUserId = :adminId", entity_source)
        migration = source.split("val MIGRATION_9_10", 1)[1].split("val groupDao", 1)[0]
        statements = re.findall(r'database\.execSQL\("""(.*?)"""\)', migration, re.S)
        statements += re.findall(r'database\.execSQL\("((?:[^"\\\\]|\\\\.)*)"\)', migration)
        self.assertGreaterEqual(len(statements), 10)

        db = sqlite3.connect(":memory:")
        db.execute("PRAGMA foreign_keys=ON")
        db.executescript("""
            CREATE TABLE proxy_groups(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT);
            CREATE TABLE proxy_entities(id INTEGER PRIMARY KEY AUTOINCREMENT, groupId INTEGER);
            CREATE TABLE starjump_entitlements(entitlementKey TEXT PRIMARY KEY, tokenCiphertext TEXT NOT NULL);
            INSERT INTO proxy_groups(id,name) VALUES(1,'legacy-group');
            INSERT INTO proxy_entities(id,groupId) VALUES(10,1);
            INSERT INTO starjump_entitlements VALUES('legacy-ent','ciphertext');
        """)
        for statement in statements:
            db.execute(statement)

        indexes = {r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='index'")}
        self.assertTrue({
            "index_starjump_remote_group_map_localGroupId",
            "index_starjump_remote_node_map_localProxyId",
            "index_starjump_pending_tombstones_deviceId_adminUserId_generation",
            "index_starjump_pending_tombstones_deviceId_status_deleteAfter",
            "index_starjump_ack_outbox_deviceId_adminUserId_generation",
            "index_starjump_ack_outbox_deviceId_status_updatedAt",
        }.issubset(indexes))
        self.assertEqual(
            ["deviceId", "adminUserId"],
            [r[1] for r in sorted(db.execute("PRAGMA table_info(starjump_admin_sync_state)").fetchall(), key=lambda x: x[5]) if r[5]]
        )
        expected = {
            "starjump_remote_group_map", "starjump_remote_node_map",
            "starjump_admin_sync_state", "starjump_pending_tombstones",
            "starjump_ack_outbox",
        }
        actual = {r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        self.assertTrue(expected.issubset(actual))
        self.assertEqual("legacy-group", db.execute("SELECT name FROM proxy_groups WHERE id=1").fetchone()[0])
        self.assertEqual("ciphertext", db.execute("SELECT tokenCiphertext FROM starjump_entitlements WHERE entitlementKey='legacy-ent'").fetchone()[0])

        db.execute("""INSERT INTO starjump_remote_group_map
            (deviceId,adminUserId,remoteGroupId,localGroupId,mode,name,cardIdsJson,entitlementIdsJson,generation,updatedAt)
            VALUES('device-A','admin-A','group-A',1,'public','remote','[]','[]',4,10)""")
        db.execute("""INSERT INTO starjump_remote_node_map
            (deviceId,adminUserId,remoteGroupId,remoteNodeId,localProxyId,sourceName,updatedAt)
            VALUES('device-A','admin-A','group-A','node-A',10,'source',10)""")
        self.assertEqual([], db.execute("PRAGMA foreign_key_check").fetchall())

        # The same server tombstone event is delivered independently to each device.
        for device in ("device-A", "device-B"):
            db.execute("""INSERT INTO starjump_pending_tombstones
                (deviceId,eventId,adminUserId,generation,resourceType,remoteGroupId,createdAt,deleteAfter,status,updatedAt)
                VALUES(?, 'event-shared', 'admin-A', 5, 'group', 'group-A', 10, 20, 'pending', 10)""", (device,))
            db.execute("""INSERT INTO starjump_ack_outbox
                (deviceId,eventId,adminUserId,generation,resultHash,canonicalizationVersion,cleanupOutcomeJson,attempts,status,createdAt,updatedAt)
                VALUES(?, 'event-shared', 'admin-A', 5, ?, 1, '{}', 0, 'pending', 10, 10)""", (device, "a" * 64))
        self.assertEqual(2, db.execute("SELECT count(*) FROM starjump_pending_tombstones WHERE eventId='event-shared'").fetchone()[0])
        self.assertEqual(2, db.execute("SELECT count(*) FROM starjump_ack_outbox WHERE eventId='event-shared'").fetchone()[0])

        with self.assertRaises(sqlite3.IntegrityError):
            db.execute("""INSERT INTO starjump_remote_group_map
                (deviceId,adminUserId,remoteGroupId,localGroupId,mode,name,cardIdsJson,entitlementIdsJson,generation,updatedAt)
                VALUES('device-B','admin-B','group-B',1,'public','collision','[]','[]',1,10)""")

        db.execute("DELETE FROM proxy_groups WHERE id=1")
        self.assertEqual(0, db.execute("SELECT count(*) FROM starjump_remote_group_map").fetchone()[0])
        self.assertEqual(0, db.execute("SELECT count(*) FROM starjump_remote_node_map").fetchone()[0])
        db.close()


if __name__ == "__main__":
    unittest.main()
