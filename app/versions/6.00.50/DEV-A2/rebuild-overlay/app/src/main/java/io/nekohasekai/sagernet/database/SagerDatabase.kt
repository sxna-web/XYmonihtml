package io.nekohasekai.sagernet.database

import androidx.room.AutoMigration
import androidx.room.Database
import androidx.room.Room
import androidx.room.RoomDatabase
import androidx.room.TypeConverters
import androidx.room.migration.Migration
import androidx.sqlite.db.SupportSQLiteDatabase
import dev.matrix.roomigrant.GenerateRoomMigrations
import io.nekohasekai.sagernet.Key
import io.nekohasekai.sagernet.SagerNet
import io.nekohasekai.sagernet.fmt.KryoConverters
import io.nekohasekai.sagernet.fmt.gson.GsonConverters
import kotlinx.coroutines.DelicateCoroutinesApi
import kotlinx.coroutines.GlobalScope
import kotlinx.coroutines.launch

@Database(
    entities = [
        ProxyGroup::class, ProxyEntity::class, RuleEntity::class, StarJumpEntitlementEntity::class,
        StarJumpRemoteGroupMapEntity::class, StarJumpRemoteNodeMapEntity::class,
        StarJumpAdminSyncStateEntity::class, StarJumpPendingTombstoneEntity::class,
        StarJumpAckOutboxEntity::class
    ],
    version = 11,
    autoMigrations = [
        AutoMigration(from = 3, to = 4),
        AutoMigration(from = 4, to = 5),
        AutoMigration(from = 5, to = 6)
    ]
)
@TypeConverters(value = [KryoConverters::class, GsonConverters::class])
@GenerateRoomMigrations
abstract class SagerDatabase : RoomDatabase() {

    companion object {
        @OptIn(DelicateCoroutinesApi::class)
        @Suppress("EXPERIMENTAL_API_USAGE")
        val instance by lazy {
            SagerNet.application.getDatabasePath(Key.DB_PROFILE).parentFile?.mkdirs()
            Room.databaseBuilder(SagerNet.application, SagerDatabase::class.java, Key.DB_PROFILE)
                .addMigrations(MIGRATION_6_7, MIGRATION_7_8, MIGRATION_8_9, MIGRATION_9_10, MIGRATION_10_11)
                .setJournalMode(JournalMode.TRUNCATE)
                .allowMainThreadQueries()
                .enableMultiInstanceInvalidation()
                .setQueryExecutor { GlobalScope.launch { it.run() } }
                .build()
        }

        val MIGRATION_6_7 = object : Migration(6, 7) {
            override fun migrate(database: SupportSQLiteDatabase) {
                database.execSQL("ALTER TABLE proxy_groups ADD COLUMN starJumpBuiltIn INTEGER NOT NULL DEFAULT 0")
            }
        }

        val MIGRATION_7_8 = object : Migration(7, 8) {
            override fun migrate(database: SupportSQLiteDatabase) {
                database.execSQL("CREATE TABLE IF NOT EXISTS starjump_entitlements (entitlementKey TEXT NOT NULL, entitlementId TEXT, adminUserId TEXT NOT NULL, cardId TEXT, expiresAt TEXT, status TEXT NOT NULL, tokenCiphertext TEXT NOT NULL, lastVerifiedAt INTEGER, createdAt INTEGER NOT NULL, updatedAt INTEGER NOT NULL, PRIMARY KEY(entitlementKey))")
                database.execSQL("CREATE INDEX IF NOT EXISTS index_starjump_entitlements_adminUserId ON starjump_entitlements(adminUserId)")
                database.execSQL("CREATE INDEX IF NOT EXISTS index_starjump_entitlements_cardId ON starjump_entitlements(cardId)")
                database.execSQL("CREATE INDEX IF NOT EXISTS index_starjump_entitlements_status ON starjump_entitlements(status)")
            }
        }

        val MIGRATION_8_9 = object : Migration(8, 9) {
            override fun migrate(database: SupportSQLiteDatabase) {
                database.execSQL("ALTER TABLE proxy_groups ADD COLUMN starJumpRemote INTEGER NOT NULL DEFAULT 0")
            }
        }

        val MIGRATION_9_10 = object : Migration(9, 10) {
            override fun migrate(database: SupportSQLiteDatabase) {
                // Additive-only: historical groups, nodes, rules and entitlements are never rewritten.
                database.execSQL("""CREATE TABLE IF NOT EXISTS starjump_remote_group_map (
                    deviceId TEXT NOT NULL,
                    adminUserId TEXT NOT NULL,
                    remoteGroupId TEXT NOT NULL,
                    localGroupId INTEGER NOT NULL,
                    mode TEXT NOT NULL,
                    name TEXT NOT NULL,
                    cardIdsJson TEXT NOT NULL,
                    entitlementIdsJson TEXT NOT NULL,
                    generation INTEGER NOT NULL,
                    updatedAt INTEGER NOT NULL,
                    PRIMARY KEY(deviceId, adminUserId, remoteGroupId),
                    FOREIGN KEY(localGroupId) REFERENCES proxy_groups(id) ON UPDATE NO ACTION ON DELETE CASCADE
                )""")
                database.execSQL("CREATE UNIQUE INDEX IF NOT EXISTS index_starjump_remote_group_map_localGroupId ON starjump_remote_group_map(localGroupId)")

                database.execSQL("""CREATE TABLE IF NOT EXISTS starjump_remote_node_map (
                    deviceId TEXT NOT NULL,
                    adminUserId TEXT NOT NULL,
                    remoteGroupId TEXT NOT NULL,
                    remoteNodeId TEXT NOT NULL,
                    localProxyId INTEGER NOT NULL,
                    sourceName TEXT,
                    updatedAt INTEGER NOT NULL,
                    PRIMARY KEY(deviceId, adminUserId, remoteGroupId, remoteNodeId),
                    FOREIGN KEY(deviceId, adminUserId, remoteGroupId) REFERENCES starjump_remote_group_map(deviceId, adminUserId, remoteGroupId) ON UPDATE NO ACTION ON DELETE CASCADE,
                    FOREIGN KEY(localProxyId) REFERENCES proxy_entities(id) ON UPDATE NO ACTION ON DELETE CASCADE
                )""")
                database.execSQL("CREATE UNIQUE INDEX IF NOT EXISTS index_starjump_remote_node_map_localProxyId ON starjump_remote_node_map(localProxyId)")

                database.execSQL("""CREATE TABLE IF NOT EXISTS starjump_admin_sync_state (
                    deviceId TEXT NOT NULL,
                    adminUserId TEXT NOT NULL,
                    appliedGeneration INTEGER NOT NULL,
                    snapshotHash TEXT,
                    canonicalizationVersion INTEGER,
                    appliedAt INTEGER NOT NULL,
                    updatedAt INTEGER NOT NULL,
                    PRIMARY KEY(deviceId, adminUserId)
                )""")

                database.execSQL("""CREATE TABLE IF NOT EXISTS starjump_pending_tombstones (
                    deviceId TEXT NOT NULL,
                    eventId TEXT NOT NULL,
                    adminUserId TEXT NOT NULL,
                    generation INTEGER NOT NULL,
                    resourceType TEXT NOT NULL,
                    remoteGroupId TEXT NOT NULL,
                    remoteNodeId TEXT,
                    createdAt INTEGER NOT NULL,
                    deleteAfter INTEGER NOT NULL,
                    status TEXT NOT NULL,
                    cleanupOutcomeJson TEXT,
                    resultHash TEXT,
                    canonicalizationVersion INTEGER,
                    updatedAt INTEGER NOT NULL,
                    PRIMARY KEY(deviceId, eventId)
                )""")
                database.execSQL("CREATE INDEX IF NOT EXISTS index_starjump_pending_tombstones_deviceId_adminUserId_generation ON starjump_pending_tombstones(deviceId, adminUserId, generation)")
                database.execSQL("CREATE INDEX IF NOT EXISTS index_starjump_pending_tombstones_deviceId_status_deleteAfter ON starjump_pending_tombstones(deviceId, status, deleteAfter)")

                database.execSQL("""CREATE TABLE IF NOT EXISTS starjump_ack_outbox (
                    deviceId TEXT NOT NULL,
                    eventId TEXT NOT NULL,
                    adminUserId TEXT NOT NULL,
                    generation INTEGER NOT NULL,
                    resultHash TEXT NOT NULL,
                    canonicalizationVersion INTEGER NOT NULL,
                    cleanupOutcomeJson TEXT NOT NULL,
                    attempts INTEGER NOT NULL,
                    lastAttemptAt INTEGER,
                    status TEXT NOT NULL,
                    createdAt INTEGER NOT NULL,
                    updatedAt INTEGER NOT NULL,
                    PRIMARY KEY(deviceId, eventId)
                )""")
                database.execSQL("CREATE INDEX IF NOT EXISTS index_starjump_ack_outbox_deviceId_adminUserId_generation ON starjump_ack_outbox(deviceId, adminUserId, generation)")
                database.execSQL("CREATE INDEX IF NOT EXISTS index_starjump_ack_outbox_deviceId_status_updatedAt ON starjump_ack_outbox(deviceId, status, updatedAt)")
            }
        }

        val MIGRATION_10_11 = object : Migration(10, 11) {
            override fun migrate(database: SupportSQLiteDatabase) {
                // Preserve pending ACK rows; null means legacy evidence must not be sent
                // until a later protocol implementation has frozen and persisted exact bytes.
                database.execSQL("ALTER TABLE starjump_ack_outbox ADD COLUMN canonicalAckBytes BLOB")
            }
        }

        val groupDao get() = instance.groupDao()
        val proxyDao get() = instance.proxyDao()
        val rulesDao get() = instance.rulesDao()
    }

    abstract fun groupDao(): ProxyGroup.Dao
    abstract fun starJumpEntitlementDao(): StarJumpEntitlementDao
    abstract fun starJumpDynamicCatalogDao(): StarJumpDynamicCatalogDao
    abstract fun proxyDao(): ProxyEntity.Dao
    abstract fun rulesDao(): RuleEntity.Dao
}
