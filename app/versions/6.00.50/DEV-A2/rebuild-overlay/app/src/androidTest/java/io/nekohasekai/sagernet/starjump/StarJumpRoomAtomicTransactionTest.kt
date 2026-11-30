package io.nekohasekai.sagernet.starjump

import androidx.room.Room
import androidx.room.withTransaction
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import io.nekohasekai.sagernet.database.ProxyGroup
import io.nekohasekai.sagernet.database.SagerDatabase
import io.nekohasekai.sagernet.database.StarJumpAckOutboxEntity
import io.nekohasekai.sagernet.database.StarJumpAdminSyncStateEntity
import io.nekohasekai.sagernet.database.StarJumpPendingTombstoneEntity
import io.nekohasekai.sagernet.database.StarJumpRemoteGroupMapEntity
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class StarJumpRoomAtomicTransactionTest {

    private lateinit var database: SagerDatabase

    private val deviceId = "device_123456"
    private val adminId = "admin_123"

    @Before
    fun createInMemoryRoomDatabase() {
        database = Room.inMemoryDatabaseBuilder(
            InstrumentationRegistry.getInstrumentation().targetContext,
            SagerDatabase::class.java
        ).allowMainThreadQueries().build()
    }

    @After
    fun closeRoomDatabase() {
        if (::database.isInitialized) database.close()
    }

    @Test
    fun failedApplyRollsBackOwnershipMapAndH2ReceiptTogether() {
        val localGroupId = database.groupDao().createGroup(
            ProxyGroup(name = "远端分组", starJumpRemote = true)
        )
        val dao = database.starJumpDynamicCatalogDao()

        val failure = assertThrows(InjectedApplyFailure::class.java) {
            runBlocking {
                database.withTransaction {
                    dao.insertGroupMap(
                        StarJumpRemoteGroupMapEntity(
                            deviceId = deviceId,
                            adminUserId = adminId,
                            remoteGroupId = "remote_group_1",
                            localGroupId = localGroupId,
                            mode = "public",
                            name = "远端分组",
                            cardIdsJson = "[]",
                            entitlementIdsJson = "[]",
                            generation = 7L,
                            updatedAt = 100L
                        )
                    )
                    dao.insertAdminSyncState(
                        StarJumpAdminSyncStateEntity(
                            deviceId = deviceId,
                            adminUserId = adminId,
                            appliedGeneration = 7L,
                            snapshotHash = "a".repeat(64),
                            canonicalizationVersion = 1,
                            appliedAt = 100L,
                            updatedAt = 100L
                        )
                    )
                    throw InjectedApplyFailure()
                }
            }
        }

        assertEquals("injected apply failure", failure.message)
        assertTrue(dao.remoteGroupMapsForDevice(deviceId).isEmpty())
        assertNull(dao.syncState(deviceId, adminId))
        assertNotNull(database.groupDao().getById(localGroupId))
    }

    @Test
    fun ownershipSnapshotReadsExplicitRemoteMarkerWithLocalGroupRow() {
        val localGroupId = database.groupDao().createGroup(
            ProxyGroup(name = "远端分组", starJumpRemote = true, starJumpBuiltIn = false)
        )
        val dao = database.starJumpDynamicCatalogDao()
        dao.insertGroupMap(
            StarJumpRemoteGroupMapEntity(
                deviceId = deviceId,
                adminUserId = adminId,
                remoteGroupId = "remote_group_1",
                localGroupId = localGroupId,
                mode = "public",
                name = "远端分组",
                cardIdsJson = "[]",
                entitlementIdsJson = "[]",
                generation = 7L,
                updatedAt = 100L
            )
        )

        val snapshot = dao.ownershipRowsForDevice(deviceId)

        assertEquals(1, snapshot.groups.size)
        assertEquals(localGroupId, snapshot.groups.single().localGroupId)
        assertEquals(localGroupId, snapshot.groupFlags.single().id)
        assertTrue(snapshot.groupFlags.single().starJumpRemote)
        assertFalse(snapshot.groupFlags.single().starJumpBuiltIn)
    }

    @Test
    fun deletingProfileGroupCascadesMapsButLeavesIndependentSyncAndOutboxRows() {
        val localGroupId = database.groupDao().createGroup(
            ProxyGroup(name = "远端分组", starJumpRemote = true)
        )
        val dao = database.starJumpDynamicCatalogDao()
        dao.insertGroupMap(
            StarJumpRemoteGroupMapEntity(
                deviceId = deviceId,
                adminUserId = adminId,
                remoteGroupId = "remote_group_1",
                localGroupId = localGroupId,
                mode = "public",
                name = "远端分组",
                cardIdsJson = "[]",
                entitlementIdsJson = "[]",
                generation = 7L,
                updatedAt = 100L
            )
        )
        dao.insertAdminSyncState(
            StarJumpAdminSyncStateEntity(
                deviceId = deviceId,
                adminUserId = adminId,
                appliedGeneration = 7L,
                snapshotHash = "a".repeat(64),
                canonicalizationVersion = 1,
                appliedAt = 100L,
                updatedAt = 100L
            )
        )
        dao.insertPendingTombstones(
            listOf(
                StarJumpPendingTombstoneEntity(
                    deviceId = deviceId,
                    eventId = "event_1",
                    adminUserId = adminId,
                    generation = 8L,
                    resourceType = "group",
                    remoteGroupId = "remote_group_1",
                    remoteNodeId = null,
                    createdAt = 100L,
                    deleteAfter = 200L,
                    status = "pending",
                    cleanupOutcomeJson = null,
                    resultHash = null,
                    canonicalizationVersion = null,
                    updatedAt = 100L
                )
            )
        )
        dao.insertAckOutbox(
            listOf(
                StarJumpAckOutboxEntity(
                    deviceId = deviceId,
                    eventId = "event_1",
                    adminUserId = adminId,
                    generation = 8L,
                    resultHash = "b".repeat(64),
                    canonicalizationVersion = 1,
                    cleanupOutcomeJson = "{}",
                    attempts = 0,
                    lastAttemptAt = null,
                    status = "pending",
                    createdAt = 100L,
                    updatedAt = 100L,
                    canonicalAckBytes = null
                )
            )
        )

        // This mirrors the legacy profile import's group-table reset effect.
        database.groupDao().deleteById(localGroupId)

        assertTrue(dao.remoteGroupMapsForDevice(deviceId).isEmpty())
        assertNull(database.groupDao().getById(localGroupId))
        // These protocol rows have no FK to proxy_groups and therefore survive the cascade.
        assertNotNull(dao.syncState(deviceId, adminId))
        assertEquals(1, dao.pendingTombstones(deviceId, adminId).size)
        assertNotNull(dao.ackOutboxItem(deviceId, adminId, "event_1"))
    }

    private class InjectedApplyFailure : IllegalStateException("injected apply failure")
}
