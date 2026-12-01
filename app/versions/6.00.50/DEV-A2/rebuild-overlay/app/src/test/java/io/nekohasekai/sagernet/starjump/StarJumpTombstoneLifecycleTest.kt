package io.nekohasekai.sagernet.starjump

import io.nekohasekai.sagernet.database.StarJumpPendingTombstoneEntity
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Covers the H3 lifecycle on top of [FakeTombstoneStore]:
 *
 *  - booking never shortens or resets a deadline, and never books evidence for a resource
 *    the complete snapshot still returns;
 *  - a resource that comes back cancels pending evidence instead of being deleted later;
 *  - cleanup runs only at/after the persisted deadline, only for this device, and only
 *    deletes rows the mapping table still owns.
 *
 * The Room adapter's cascade behaviour is covered by the instrumentation suite.
 */
class StarJumpTombstoneLifecycleTest {

    private val deviceId = "device_123456"
    private val admin = "admin_1"
    private val hash = "a".repeat(64)

    private fun group(id: String = "g1", nodes: List<StarJumpCatalogV2.RemoteNode> = emptyList()) =
        StarJumpCatalogV2.RemoteGroup(
            id = id, adminUserId = admin, name = "Group $id", mode = "assigned",
            locked = false, free = false, cardIds = emptyList(), entitlementIds = emptyList(),
            nodes = nodes, nodesComplete = true
        )

    private fun remoteNode(id: String) = StarJumpCatalogV2.RemoteNode(
        id = id, sourceName = null, name = null, protocol = null, server = null, port = null,
        uri = "socks5://127.0.0.1:1080#node", tier = null
    )

    private fun plannedNode(id: String): StarJumpSnapshotApplyPlanner.PlannedNode {
        val parsed = StarJumpRemoteNodeParser.parseAll(listOf(remoteNode(id))).single()
        return StarJumpSnapshotApplyPlanner.PlannedNode(parsed.remote, parsed.bean)
    }

    private fun plan(
        admins: Set<String> = setOf(admin),
        generation: Long = 7L,
        groups: List<StarJumpSnapshotApplyPlanner.PlannedGroup> = emptyList(),
        retainedGroups: Set<StarJumpSnapshotApplyPlanner.GroupKey> = emptySet(),
        retainedNodes: Set<StarJumpSnapshotApplyPlanner.NodeKey> = emptySet()
    ) = StarJumpSnapshotApplyPlanner.Plan(
        deviceId = deviceId,
        adminUserIds = admins,
        generations = admins.associateWith { generation },
        groups = groups,
        retainedExistingGroups = retainedGroups,
        retainedExistingNodes = retainedNodes
    )

    private fun prepared(
        plan: StarJumpSnapshotApplyPlanner.Plan,
        tombstones: List<StarJumpCatalogV2.Tombstone> = emptyList(),
        serverTime: Long = 1_000_000L
    ): StarJumpPreparedSnapshot {
        val catalogs = plan.adminUserIds.sorted().map { adminId ->
            StarJumpCatalogV2.AdminCatalog(
                adminUserId = adminId,
                generation = plan.generations.getValue(adminId),
                groups = plan.groups.filter { it.remote.adminUserId == adminId }.map { it.remote }
            )
        }
        val snapshot = StarJumpCatalogV2(
            serverTime = serverTime,
            snapshotComplete = true,
            catalogs = catalogs,
            tombstones = tombstones,
            metadata = StarJumpCatalogV2.Metadata(
                entitled = true,
                adminUserId = catalogs.firstOrNull()?.adminUserId,
                adminUserIds = catalogs.map { it.adminUserId },
                activeAdminUserIds = catalogs.map { it.adminUserId },
                expiredAdminUserIds = emptyList(),
                freeAdminUserIds = emptyList(),
                entitlements = emptyList(),
                expiredEntitlements = emptyList(),
                cardGroupsReady = true,
                cardGroupsError = false
            )
        )
        val receipts = plan.adminUserIds.associateWith { adminId ->
            StarJumpPreparedAdminReceipt(
                adminId, plan.generations.getValue(adminId), 1, hash, "{}".toByteArray(Charsets.UTF_8)
            )
        }
        return StarJumpPreparedSnapshot(snapshot, plan, null, receipts)
    }

    private fun serverTombstone(
        eventId: String,
        resourceType: String = "group",
        groupId: String = "g1",
        nodeId: String? = null,
        generation: Long = 7L,
        adminUserId: String = admin,
        createdAt: Long = 1_000L,
        deleteAfter: Long = 2_000L
    ) = StarJumpCatalogV2.Tombstone(
        eventId = eventId, adminUserId = adminUserId, generation = generation,
        resourceType = resourceType, groupId = groupId, nodeId = nodeId,
        createdAt = createdAt, deleteAfter = deleteAfter
    )

    private fun pendingRow(
        eventId: String,
        resourceType: String = "group",
        groupId: String = "g1",
        nodeId: String? = null,
        generation: Long = 7L,
        deleteAfter: Long = 2_000L,
        status: String = StarJumpTombstoneStatus.PENDING,
        createdAt: Long = 1_000L,
        device: String = deviceId
    ) = StarJumpPendingTombstoneEntity(
        deviceId = device, eventId = eventId, adminUserId = admin,
        generation = generation, resourceType = resourceType,
        remoteGroupId = groupId, remoteNodeId = nodeId,
        createdAt = createdAt, deleteAfter = deleteAfter, status = status,
        cleanupOutcomeJson = null, resultHash = null, canonicalizationVersion = null,
        updatedAt = createdAt
    )

    // ---------------------------------------------------------------- booking

    @Test
    fun serverTombstoneIsBookedWithTheServerDeadline() {
        val store = FakeTombstoneStore()
        val report = StarJumpTombstoneBookkeeper(store).book(
            prepared(plan(), tombstones = listOf(serverTombstone("ev1", createdAt = 1_000, deleteAfter = 2_000))),
            now = 500L
        )

        assertEquals(1, report.booked.size)
        val row = store.row("ev1")!!
        assertEquals(StarJumpTombstoneStatus.PENDING, row.status)
        assertEquals(admin, row.adminUserId)
        assertEquals(7L, row.generation)
        assertEquals("group", row.resourceType)
        assertEquals("g1", row.remoteGroupId)
        assertEquals(1_000L, row.createdAt)
        assertEquals(2_000L, row.deleteAfter)
        assertNull(row.cleanupOutcomeJson)
        assertEquals(500L, row.updatedAt)
    }

    @Test
    fun droppedGroupMappingIsBookedWithA24HourWindow() {
        val store = FakeTombstoneStore()
        val report = StarJumpTombstoneBookkeeper(store).book(
            prepared(
                plan(retainedGroups = setOf(StarJumpSnapshotApplyPlanner.GroupKey(admin, "g1"))),
                serverTime = 1_000_000L
            ),
            now = 1_000_500L
        )

        val row = report.booked.single()
        assertEquals("local:$admin:group:g1", row.eventId)
        assertEquals(7L, row.generation)
        assertEquals(1_000_500L, row.createdAt)
        // Anchored at the later of server_time and the local clock, so a slow/fast clock can
        // only delay cleanup, never shorten it.
        assertEquals(1_000_500L + StarJumpTombstoneBookkeeper.CLEANUP_WINDOW_MILLIS, row.deleteAfter)
        assertEquals(1, store.rows.size)
    }

    @Test
    fun droppedNodeMappingIsBookedPerNode() {
        val store = FakeTombstoneStore()
        val report = StarJumpTombstoneBookkeeper(store).book(
            prepared(
                plan(
                    retainedNodes = setOf(
                        StarJumpSnapshotApplyPlanner.NodeKey(admin, "g1", "n1")
                    )
                )
            ),
            now = 1_000_500L
        )

        assertEquals("local:$admin:node:g1:n1", report.booked.single().eventId)
    }

    @Test
    fun aDeviceClockAheadOfTheServerNeverShortensTheWindow() {
        val store = FakeTombstoneStore()
        val now = 5_000_000L
        val report = StarJumpTombstoneBookkeeper(store).book(
            prepared(
                plan(retainedGroups = setOf(StarJumpSnapshotApplyPlanner.GroupKey(admin, "g1"))),
                serverTime = 1_000L
            ),
            now = now
        )

        assertEquals(now + StarJumpTombstoneBookkeeper.CLEANUP_WINDOW_MILLIS, report.booked.single().deleteAfter)
    }

    @Test
    fun rebookingKeepsTheFirstDeadlineAndDoesNotDuplicate() {
        val store = FakeTombstoneStore()
        val eventId = "local:$admin:group:g1"
        store.rows += pendingRow(eventId, deleteAfter = 90_000L, createdAt = 10L)

        val report = StarJumpTombstoneBookkeeper(store).book(
            prepared(
                plan(retainedGroups = setOf(StarJumpSnapshotApplyPlanner.GroupKey(admin, "g1"))),
                serverTime = 10_000_000L
            ),
            now = 10_000_000L
        )

        assertEquals(0, report.booked.size)
        assertEquals(1, store.rows.size)
        assertEquals(90_000L, store.row(eventId)!!.deleteAfter)
        assertEquals(10L, store.row(eventId)!!.createdAt)
    }

    @Test
    fun presentResourceSupersedesPendingServerEvidence() {
        val store = FakeTombstoneStore()
        store.rows += pendingRow("ev1")
        val plan = plan(groups = listOf(StarJumpSnapshotApplyPlanner.PlannedGroup(group(), emptyList())))

        val report = StarJumpTombstoneBookkeeper(store).book(prepared(plan), now = 500L)

        assertEquals(listOf("ev1"), report.superseded)
        assertEquals(StarJumpTombstoneStatus.SUPERSEDED, store.row("ev1")!!.status)
        assertEquals(
            "{\"schema\":1,\"outcome\":\"superseded\",\"resource_type\":\"group\",\"group_id\":\"g1\"}",
            store.rows.single().cleanupOutcomeJson
        )
    }

    @Test
    fun presentResourceSupersedesPendingLocalEvidence() {
        val store = FakeTombstoneStore()
        val eventId = "local:$admin:group:g1"
        store.rows += pendingRow(eventId)
        val plan = plan(groups = listOf(StarJumpSnapshotApplyPlanner.PlannedGroup(group(), emptyList())))

        val report = StarJumpTombstoneBookkeeper(store).book(prepared(plan), now = 500L)

        assertEquals(listOf(eventId), report.superseded)
        assertEquals(StarJumpTombstoneStatus.SUPERSEDED, store.rows.single().status)
    }

    @Test
    fun supersededTombstoneIsReopenedWhenTheResourceDisappearsAgain() {
        val store = FakeTombstoneStore()
        val eventId = "local:$admin:group:g1"
        store.rows += pendingRow(
            eventId,
            status = StarJumpTombstoneStatus.SUPERSEDED,
            createdAt = 100L,
            deleteAfter = 500L
        )
        val plan = plan(retainedGroups = setOf(StarJumpSnapshotApplyPlanner.GroupKey(admin, "g1")))
        val now = 1_000_000L

        val report = StarJumpTombstoneBookkeeper(store).book(prepared(plan, serverTime = now), now = now)

        assertEquals(listOf(eventId), report.reopened)
        assertEquals(0, report.booked.size)
        val row = store.row(eventId)!!
        assertEquals(StarJumpTombstoneStatus.PENDING, row.status)
        assertEquals(now, row.createdAt)
        assertEquals(now + StarJumpTombstoneBookkeeper.CLEANUP_WINDOW_MILLIS, row.deleteAfter)
        assertNull(row.cleanupOutcomeJson)
    }

    @Test
    fun cleanedTombstoneWithoutEvidenceIsReopenedForANewAbsence() {
        val store = FakeTombstoneStore()
        val eventId = "local:$admin:node:g1:n1"
        store.rows += pendingRow(
            eventId,
            resourceType = "node",
            nodeId = "n1",
            status = StarJumpTombstoneStatus.CLEANED,
            createdAt = 100L,
            deleteAfter = 500L
        )
        val plan = plan(
            retainedNodes = setOf(StarJumpSnapshotApplyPlanner.NodeKey(admin, "g1", "n1"))
        )

        val report = StarJumpTombstoneBookkeeper(store).book(prepared(plan, serverTime = 2_000L), now = 2_000L)

        assertEquals(listOf(eventId), report.reopened)
        assertEquals(StarJumpTombstoneStatus.PENDING, store.row(eventId)!!.status)
        assertEquals(2_000L + StarJumpTombstoneBookkeeper.CLEANUP_WINDOW_MILLIS, store.row(eventId)!!.deleteAfter)
    }

    @Test
    fun tombstoneCarryingImmutableH3EvidenceIsNeverReopened() {
        val store = FakeTombstoneStore()
        val eventId = "local:$admin:group:g1"
        store.rows += pendingRow(
            eventId,
            status = StarJumpTombstoneStatus.CLEANED,
            createdAt = 100L,
            deleteAfter = 500L
        ).copy(resultHash = "b".repeat(64), canonicalizationVersion = 1)
        val plan = plan(retainedGroups = setOf(StarJumpSnapshotApplyPlanner.GroupKey(admin, "g1")))

        val failure = assertThrows(IllegalStateException::class.java) {
            StarJumpTombstoneBookkeeper(store).book(prepared(plan, serverTime = 2_000L), now = 2_000L)
        }

        assertEquals("H3_TOMBSTONE_REOPEN_REFUSED", failure.message)
        assertEquals(StarJumpTombstoneStatus.CLEANED, store.row(eventId)!!.status)
    }

    @Test
    fun cleanedTombstoneStaysClosedWhileTheResourceIsPresent() {
        val store = FakeTombstoneStore()
        val eventId = "local:$admin:group:g1"
        store.rows += pendingRow(
            eventId,
            status = StarJumpTombstoneStatus.CLEANED,
            createdAt = 100L,
            deleteAfter = 500L
        )
        val plan = plan(groups = listOf(StarJumpSnapshotApplyPlanner.PlannedGroup(group(), emptyList())))

        val report = StarJumpTombstoneBookkeeper(store).book(prepared(plan, serverTime = 2_000L), now = 2_000L)

        assertEquals(0, report.reopened.size)
        assertEquals(StarJumpTombstoneStatus.CLEANED, store.row(eventId)!!.status)
    }

    @Test
    fun tombstoneForAResourceTheSnapshotStillReturnsIsNotBooked() {
        val store = FakeTombstoneStore()
        val plan = plan(groups = listOf(StarJumpSnapshotApplyPlanner.PlannedGroup(group(), emptyList())))

        val report = StarJumpTombstoneBookkeeper(store).book(
            prepared(plan, tombstones = listOf(serverTombstone("ev2"))),
            now = 500L
        )

        assertEquals(0, report.booked.size)
        assertTrue(store.rows.isEmpty())
    }

    @Test
    fun pendingEvidenceOfAnotherDeviceIsLeftAlone() {
        val store = FakeTombstoneStore()
        val otherDevice = "device_other_1"
        store.rows += pendingRow("ev1", device = otherDevice)
        val plan = plan(groups = listOf(StarJumpSnapshotApplyPlanner.PlannedGroup(group(), emptyList())))

        StarJumpTombstoneBookkeeper(store).book(prepared(plan), now = 500L)

        assertEquals(StarJumpTombstoneStatus.PENDING, store.rows.single().status)
    }

    @Test
    fun tombstoneForAnAdminOutsideTheScopeFailsClosed() {
        val failure = assertThrows(IllegalArgumentException::class.java) {
            StarJumpTombstoneBookkeeper(FakeTombstoneStore()).book(
                prepared(plan(), tombstones = listOf(serverTombstone("ev1", adminUserId = "admin_2"))),
                now = 500L
            )
        }
        assertEquals("H3_TOMBSTONE_SCOPE_INVALID", failure.message)
    }

    @Test
    fun tombstoneGenerationBeyondTheCatalogFailsClosed() {
        val failure = assertThrows(IllegalArgumentException::class.java) {
            StarJumpTombstoneBookkeeper(FakeTombstoneStore()).book(
                prepared(plan(), tombstones = listOf(serverTombstone("ev1", generation = 9L))),
                now = 500L
            )
        }
        assertEquals("H3_TOMBSTONE_GENERATION_INVALID", failure.message)
    }

    // ---------------------------------------------------------------- cleanup

    @Test
    fun tombstoneBeforeItsDeadlineIsNotCleaned() {
        val store = FakeTombstoneStore()
        store.rows += pendingRow("ev1", deleteAfter = 2_000L)

        val report = StarJumpTombstoneCleanup(store) { 1_999L }.run(deviceId)

        assertTrue(report.cleaned.isEmpty())
        assertEquals(StarJumpTombstoneStatus.PENDING, store.rows.single().status)
    }

    @Test
    fun dueNodeTombstoneDeletesOnlyItsOwnMappedProxy() {
        val store = FakeTombstoneStore()
        store.addGroupMap(deviceId, admin, "g1", localGroupId = 42L, generation = 7L)
        store.addNodeMap(deviceId, admin, "g1", "n1", localProxyId = 501L)
        store.addNodeMap(deviceId, admin, "g1", "n2", localProxyId = 502L)
        store.addLocalGroup(42L, starJumpRemote = true)
        store.proxies[501L] = 42L
        store.proxies[502L] = 42L
        store.rows += pendingRow("ev1", resourceType = "node", nodeId = "n1", deleteAfter = 1_000L)

        val report = StarJumpTombstoneCleanup(store) { 1_000L }.run(deviceId)

        assertEquals(1, report.deleted)
        assertEquals(listOf(501L), store.deletedProxies)
        assertNull(store.nodeMap(deviceId, admin, "g1", "n1"))
        assertEquals(502L, store.nodeMap(deviceId, admin, "g1", "n2")!!.localProxyId)
        assertEquals(StarJumpTombstoneStatus.CLEANED, store.row("ev1")!!.status)
        assertEquals(
            "{\"schema\":1,\"outcome\":\"deleted\",\"resource_type\":\"node\",\"group_id\":\"g1\",\"node_id\":\"n1\"}",
            store.rows.single().cleanupOutcomeJson
        )
    }

    @Test
    fun nodeWhoseProxyWasMovedByTheUserIsRetained() {
        val store = FakeTombstoneStore()
        store.addGroupMap(deviceId, admin, "g1", localGroupId = 42L, generation = 7L)
        store.addNodeMap(deviceId, admin, "g1", "n1", localProxyId = 501L)
        store.addLocalGroup(42L, starJumpRemote = true)
        store.proxies[501L] = 99L // user moved the proxy into another group
        store.rows += pendingRow("ev1", resourceType = "node", nodeId = "n1", deleteAfter = 1_000L)

        val report = StarJumpTombstoneCleanup(store) { 1_000L }.run(deviceId)

        assertEquals(StarJumpCleanupOutcome.RETAINED_FOREIGN, report.cleaned.single().outcome)
        assertTrue(store.deletedProxies.isEmpty())
        assertEquals(501L, store.nodeMap(deviceId, admin, "g1", "n1")!!.localProxyId)
    }

    @Test
    fun nodeInsideAForeignGroupIsRetained() {
        val store = FakeTombstoneStore()
        store.addGroupMap(deviceId, admin, "g1", localGroupId = 42L, generation = 7L)
        store.addNodeMap(deviceId, admin, "g1", "n1", localProxyId = 501L)
        store.addLocalGroup(42L, starJumpRemote = false)
        store.proxies[501L] = 42L
        store.rows += pendingRow("ev1", resourceType = "node", nodeId = "n1", deleteAfter = 1_000L)

        val report = StarJumpTombstoneCleanup(store) { 1_000L }.run(deviceId)

        assertEquals(StarJumpCleanupOutcome.RETAINED_FOREIGN, report.cleaned.single().outcome)
        assertTrue(store.deletedProxies.isEmpty())
    }

    @Test
    fun dueGroupTombstoneDeletesAnExclusivelyMappedGroup() {
        val store = FakeTombstoneStore()
        store.addGroupMap(deviceId, admin, "g1", localGroupId = 42L, generation = 7L)
        store.addNodeMap(deviceId, admin, "g1", "n1", localProxyId = 501L)
        store.addLocalGroup(42L, starJumpRemote = true)
        store.proxies[501L] = 42L
        store.rows += pendingRow("ev1", deleteAfter = 1_000L)

        val report = StarJumpTombstoneCleanup(store) { 1_000L }.run(deviceId)

        assertEquals(1, report.deleted)
        assertEquals(listOf(501L), store.deletedProxies)
        assertEquals(listOf(42L), store.deletedGroups)
        assertNull(store.groupMap(deviceId, admin, "g1"))
        assertNull(store.localGroupFlags(42L))
        assertEquals(
            "{\"schema\":1,\"outcome\":\"deleted\",\"resource_type\":\"group\",\"group_id\":\"g1\"}",
            store.rows.single().cleanupOutcomeJson
        )
    }

    @Test
    fun groupThatGainedAUserProxyIsKeptButUnmarked() {
        val store = FakeTombstoneStore()
        store.addGroupMap(deviceId, admin, "g1", localGroupId = 42L, generation = 7L)
        store.addNodeMap(deviceId, admin, "g1", "n1", localProxyId = 501L)
        store.addLocalGroup(42L, starJumpRemote = true)
        store.proxies[501L] = 42L
        store.proxies[999L] = 42L // user-owned proxy that must survive
        store.rows += pendingRow("ev1", deleteAfter = 1_000L)

        val report = StarJumpTombstoneCleanup(store) { 1_000L }.run(deviceId)

        assertEquals(StarJumpCleanupOutcome.UNMAPPED, report.cleaned.single().outcome)
        assertEquals(42L, report.cleaned.single().localGroupId)
        assertEquals(listOf(501L), store.deletedProxies)
        assertTrue(store.deletedGroups.isEmpty())
        assertEquals(false, store.localGroupFlags(42L)!!.starJumpRemote)
        assertNull(store.groupMap(deviceId, admin, "g1"))
        assertEquals(42L, store.proxies[999L])
    }

    @Test
    fun groupMappingNewerThanTheTombstoneIsRetained() {
        val store = FakeTombstoneStore()
        store.addGroupMap(deviceId, admin, "g1", localGroupId = 42L, generation = 9L)
        store.addLocalGroup(42L, starJumpRemote = true)
        store.rows += pendingRow("ev1", generation = 7L, deleteAfter = 1_000L)

        val report = StarJumpTombstoneCleanup(store) { 1_000L }.run(deviceId)

        assertEquals(StarJumpCleanupOutcome.RETAINED_NEWER, report.cleaned.single().outcome)
        assertEquals(0, report.deleted)
        assertTrue(store.deletedProxies.isEmpty())
        assertTrue(store.deletedGroups.isEmpty())
        assertEquals(42L, store.groupMap(deviceId, admin, "g1")!!.localGroupId)
        assertEquals(StarJumpTombstoneStatus.CLEANED, store.rows.single().status)
    }

    @Test
    fun nodeTombstoneWithoutAMappingIsAlreadyAbsent() {
        val store = FakeTombstoneStore()
        store.rows += pendingRow("ev1", resourceType = "node", nodeId = "n9", deleteAfter = 1_000L)

        val report = StarJumpTombstoneCleanup(store) { 1_000L }.run(deviceId)

        assertEquals(StarJumpCleanupOutcome.ALREADY_ABSENT, report.cleaned.single().outcome)
        assertTrue(store.deletedProxies.isEmpty())
        assertEquals(
            "{\"schema\":1,\"outcome\":\"already_absent\",\"resource_type\":\"node\",\"group_id\":\"g1\",\"node_id\":\"n9\"}",
            store.rows.single().cleanupOutcomeJson
        )
    }

    @Test
    fun groupWithoutTheRemoteFlagIsNeverDeleted() {
        val store = FakeTombstoneStore()
        store.addGroupMap(deviceId, admin, "g1", localGroupId = 42L, generation = 7L)
        store.addLocalGroup(42L, starJumpRemote = false)
        store.proxies[501L] = 42L
        store.rows += pendingRow("ev1", deleteAfter = 1_000L)

        val report = StarJumpTombstoneCleanup(store) { 1_000L }.run(deviceId)

        assertEquals(StarJumpCleanupOutcome.RETAINED_FOREIGN, report.cleaned.single().outcome)
        assertTrue(store.deletedGroups.isEmpty())
        assertTrue(store.deletedProxies.isEmpty())
        assertEquals(42L, store.groupMap(deviceId, admin, "g1")!!.localGroupId)
    }

    @Test
    fun aSecondCleanupRunFindsNothingDue() {
        val store = FakeTombstoneStore()
        store.rows += pendingRow("ev1", deleteAfter = 1_000L)

        StarJumpTombstoneCleanup(store) { 1_000L }.run(deviceId)
        val second = StarJumpTombstoneCleanup(store) { 1_000L }.run(deviceId)

        assertTrue(second.cleaned.isEmpty())
    }
}
