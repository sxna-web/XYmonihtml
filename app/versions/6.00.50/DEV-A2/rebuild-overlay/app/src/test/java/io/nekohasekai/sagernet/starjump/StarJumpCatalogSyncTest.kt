package io.nekohasekai.sagernet.starjump

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Covers the one-snapshot sync contract:
 *
 *  - a rejected preparation never reaches commit or cleanup;
 *  - cleanup runs only after a successful commit (otherwise a refused/incomplete snapshot
 *    could trigger deletions);
 *  - the disposition decides retry behaviour: transient -> retry, user action -> stop,
 *    protocol refusal -> next cycle.
 *
 * The Room binding and the WorkManager shell are compile-checked by the JVM gate; their
 * behaviour is covered by the Room instrumentation/device layers, not here.
 */
class StarJumpCatalogSyncTest {

    private val deviceId = "device_123456"
    private val admin = "admin_1"
    private val hash = "a".repeat(64)

    private fun plan() = StarJumpSnapshotApplyPlanner.Plan(
        deviceId = deviceId,
        adminUserIds = setOf(admin),
        generations = mapOf(admin to 7L),
        groups = emptyList(),
        retainedExistingGroups = emptySet(),
        retainedExistingNodes = emptySet()
    )

    private fun prepared(): StarJumpPreparedSnapshot {
        val target = plan()
        val snapshot = StarJumpCatalogV2(
            serverTime = 1_000_000L,
            snapshotComplete = true,
            catalogs = listOf(StarJumpCatalogV2.AdminCatalog(admin, 7L, emptyList())),
            tombstones = emptyList(),
            metadata = StarJumpCatalogV2.Metadata(
                entitled = true, adminUserId = admin,
                adminUserIds = listOf(admin), activeAdminUserIds = listOf(admin),
                expiredAdminUserIds = emptyList(), freeAdminUserIds = emptyList(),
                entitlements = emptyList(), expiredEntitlements = emptyList(),
                cardGroupsReady = true, cardGroupsError = false
            )
        )
        val receipts = mapOf(
            admin to StarJumpPreparedAdminReceipt(admin, 7L, 1, hash, "{}".toByteArray(Charsets.UTF_8))
        )
        return StarJumpPreparedSnapshot(snapshot, target, null, receipts)
    }

    private fun commitResult() = StarJumpCatalogCommit.Result(
        apply = StarJumpCatalogApplier.Outcome(
            deviceId = deviceId,
            createdGroups = 1, updatedGroups = 0, unchangedGroups = 0,
            createdNodes = 0, updatedNodes = 0, unchangedNodes = 0,
            retainedGroups = 0, retainedNodes = 0
        ),
        h2Writes = emptyList(),
        tombstones = StarJumpTombstoneBookkeeper.Report(
            booked = emptyList(), reopened = emptyList(), superseded = emptyList(), pendingUnchanged = 0
        )
    )

    private fun cleanupResult(device: String = deviceId) = StarJumpTombstoneCleanup.Report(device, emptyList())

    // ------------------------------------------------------------- rejected

    @Test
    fun rejectedPreparationNeverTouchesCommitOrCleanup() {
        var commitCalls = 0
        var cleanupCalls = 0

        val outcome = StarJumpCatalogSyncRun.execute(
            prepared = null,
            rejection = "CATALOG_FETCH_FAILED",
            commit = { commitCalls++; commitResult() },
            cleanup = { cleanupCalls++; cleanupResult() }
        )

        assertFalse(outcome.committed)
        assertEquals("CATALOG_FETCH_FAILED", outcome.code)
        assertEquals(StarJumpSyncDisposition.RETRY, outcome.disposition)
        assertEquals(0, commitCalls)
        assertEquals(0, cleanupCalls)
        assertNull(outcome.commit)
        assertNull(outcome.cleanup)
    }

    @Test
    fun identityAndCredentialProblemsWaitForTheUser() {
        assertEquals(
            StarJumpSyncDisposition.WAIT_FOR_USER,
            dispositionOf("INVALID_DEVICE_ID")
        )
        assertEquals(
            StarJumpSyncDisposition.WAIT_FOR_USER,
            dispositionOf("ENTITLEMENT_READ_FAILED")
        )
        assertEquals(
            StarJumpSyncDisposition.WAIT_FOR_USER,
            dispositionOf("ENTITLEMENT_STORE_UNAVAILABLE")
        )
    }

    @Test
    fun localStoreOutageRetries() {
        assertEquals(StarJumpSyncDisposition.RETRY, dispositionOf("OWNERSHIP_STORE_UNAVAILABLE"))
    }

    @Test
    fun protocolRefusalsWaitForTheNextCycle() {
        assertEquals(
            StarJumpSyncDisposition.NEXT_CYCLE,
            dispositionOf("STARJUMP_PREFLIGHT_INCOMPLETE_SNAPSHOT")
        )
        assertEquals(
            StarJumpSyncDisposition.NEXT_CYCLE,
            dispositionOf("OWNERSHIP_NODE_LOCAL_GROUP_MISMATCH")
        )
        assertEquals(StarJumpSyncDisposition.NEXT_CYCLE, dispositionOf("UNEXPECTED_CODE"))
    }

    @Test
    fun unknownRejectionFallsBackToThePrepareCode() {
        val outcome = StarJumpCatalogSyncRun.execute(null, "not a stable code", { error("no") }, { error("no") })
        assertEquals("CATALOG_PREPARE_REJECTED", outcome.code)
        assertEquals(StarJumpSyncDisposition.NEXT_CYCLE, outcome.disposition)
    }

    // ------------------------------------------------------------- committed

    @Test
    fun successfulRunCommitsThenCleansUpForTheSameDevice() {
        val cleaned = ArrayList<String>()
        val outcome = StarJumpCatalogSyncRun.execute(
            prepared = prepared(),
            rejection = null,
            commit = { commitResult() },
            cleanup = { device ->
                cleaned += device
                cleanupResult(device)
            }
        )

        assertTrue(outcome.committed)
        assertNull(outcome.code)
        assertEquals(StarJumpSyncDisposition.COMMITTED, outcome.disposition)
        assertEquals(1, outcome.commit!!.apply.createdGroups)
        assertEquals(listOf(deviceId), cleaned)
        assertEquals(deviceId, outcome.cleanup!!.deviceId)
    }

    @Test
    fun commitRefusalIsClassifiedAndCleanupIsSkipped() {
        var cleanupCalls = 0
        val outcome = StarJumpCatalogSyncRun.execute(
            prepared = prepared(),
            rejection = null,
            commit = { error("H2_GENERATION_ROLLBACK") },
            cleanup = { cleanupCalls++; cleanupResult() }
        )

        assertFalse(outcome.committed)
        assertEquals("H2_GENERATION_ROLLBACK", outcome.code)
        assertEquals(StarJumpSyncDisposition.NEXT_CYCLE, outcome.disposition)
        assertEquals(0, cleanupCalls)
        assertNull(outcome.commit)
    }

    @Test
    fun transientCommitFailureIsRetriedAndCleanupIsSkipped() {
        var cleanupCalls = 0
        val outcome = StarJumpCatalogSyncRun.execute(
            prepared = prepared(),
            rejection = null,
            commit = { throw IllegalStateException("disk I/O error") },
            cleanup = { cleanupCalls++; cleanupResult() }
        )

        assertFalse(outcome.committed)
        assertEquals("CATALOG_COMMIT_FAILED", outcome.code)
        assertEquals(StarJumpSyncDisposition.RETRY, outcome.disposition)
        assertEquals(0, cleanupCalls)
    }

    @Test
    fun cleanupFailureKeepsTheCommitAndRetries() {
        val outcome = StarJumpCatalogSyncRun.execute(
            prepared = prepared(),
            rejection = null,
            commit = { commitResult() },
            cleanup = { error("H3_CLEANUP_FAILED") }
        )

        assertTrue(outcome.committed)
        assertEquals("H3_CLEANUP_FAILED", outcome.code)
        assertEquals(StarJumpSyncDisposition.RETRY, outcome.disposition)
        assertEquals(1, outcome.commit!!.apply.createdGroups)
        assertNull(outcome.cleanup)
    }

    @Test
    fun h3RefusalAfterCommitIsAFailedCleanup() {
        val outcome = StarJumpCatalogSyncRun.execute(
            prepared = prepared(),
            rejection = null,
            commit = { commitResult() },
            cleanup = { error("H3_TOMBSTONE_REOPEN_REFUSED") }
        )

        assertTrue(outcome.committed)
        assertEquals("H3_TOMBSTONE_REOPEN_REFUSED", outcome.code)
        assertEquals(StarJumpSyncDisposition.RETRY, outcome.disposition)
    }

    private fun dispositionOf(code: String): StarJumpSyncDisposition =
        StarJumpCatalogSyncRun.execute(null, code, { error("no") }, { error("no") }).disposition
}
