package io.nekohasekai.sagernet.starjump

import io.nekohasekai.sagernet.database.StarJumpAdminSyncStateEntity
import io.nekohasekai.sagernet.database.StarJumpRemoteGroupMapEntity
import io.nekohasekai.sagernet.database.StarJumpRemoteNodeMapEntity
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Covers the H2 half of the commit: every administrator in a prepared snapshot gets one
 * applied-generation receipt, replayed receipts are not rewritten, and a conflicting receipt
 * refuses the snapshot before a single mapping row is touched.
 *
 * The all-or-nothing transaction itself needs Room and is covered by
 * StarJumpRoomAtomicTransactionTest; these tests pin the decision logic on top of the seams.
 */
class StarJumpCatalogCommitTest {

    private val deviceId = "device_123456"
    private val admin = "admin_1"
    private val adminB = "admin_2"
    private val hash = "a".repeat(64)

    private class FakeMaps : StarJumpCatalogMapStore {
        val groupRows = mutableListOf<StarJumpRemoteGroupMapEntity>()
        var insertedGroups = 0
        var updatedGroups = 0

        override fun groups(deviceId: String, adminUserId: String) =
            groupRows.filter { it.deviceId == deviceId && it.adminUserId == adminUserId }

        override fun nodes(deviceId: String, adminUserId: String, remoteGroupId: String) =
            emptyList<StarJumpRemoteNodeMapEntity>()

        override fun insertGroup(row: StarJumpRemoteGroupMapEntity) {
            insertedGroups++
            groupRows += row
        }

        override fun updateGroup(row: StarJumpRemoteGroupMapEntity) {
            updatedGroups++
            val index = groupRows.indexOfFirst {
                it.deviceId == row.deviceId && it.adminUserId == row.adminUserId &&
                    it.remoteGroupId == row.remoteGroupId
            }
            if (index >= 0) groupRows[index] = row
        }

        override fun upsertNodes(rows: List<StarJumpRemoteNodeMapEntity>) = Unit
    }

    private class FakeH2Store : StarJumpH2ReceiptStore {
        val rows = mutableListOf<StarJumpAdminSyncStateEntity>()
        var persistCalls = 0

        override fun current(deviceId: String, adminUserId: String) =
            rows.firstOrNull { it.deviceId == deviceId && it.adminUserId == adminUserId }

        override fun persist(row: StarJumpAdminSyncStateEntity, allowVersionUpgrade: Boolean): StarJumpH2Write {
            persistCalls++
            val index = rows.indexOfFirst {
                it.deviceId == row.deviceId && it.adminUserId == row.adminUserId
            }
            return if (index < 0) {
                rows += row
                StarJumpH2Write.INSERTED
            } else {
                rows[index] = row
                StarJumpH2Write.UPDATED
            }
        }
    }

    private object LocalGroups : StarJumpLocalGroupStore {
        var nextId = 900L
        override fun create(
            deviceId: String,
            adminUserId: String,
            remoteGroupId: String,
            name: String,
            mode: String
        ): Long = nextId++
    }

    private object NoNodes : StarJumpLocalNodeStore {
        override fun create(localGroupId: Long, node: StarJumpSnapshotApplyPlanner.PlannedNode): Long =
            error("unexpected node create")
        override fun update(localProxyId: Long, node: StarJumpSnapshotApplyPlanner.PlannedNode) =
            error("unexpected node update")
    }

    private fun remoteGroup(id: String = "g1", adminId: String = admin) = StarJumpCatalogV2.RemoteGroup(
        id = id, adminUserId = adminId, name = "Group $id", mode = "assigned",
        locked = false, free = false, cardIds = emptyList(), entitlementIds = emptyList(),
        nodes = emptyList(), nodesComplete = true
    )

    private fun plan(
        admins: Set<String> = setOf(admin),
        generations: Map<String, Long> = admins.associateWith { 7L },
        groups: List<StarJumpSnapshotApplyPlanner.PlannedGroup> =
            listOf(StarJumpSnapshotApplyPlanner.PlannedGroup(remoteGroup(), emptyList()))
    ) = StarJumpSnapshotApplyPlanner.Plan(
        deviceId = deviceId,
        adminUserIds = admins,
        generations = generations,
        groups = groups,
        retainedExistingGroups = emptySet(),
        retainedExistingNodes = emptySet()
    )

    private fun snapshotOf(plan: StarJumpSnapshotApplyPlanner.Plan): StarJumpCatalogV2 {
        val catalogs = plan.adminUserIds.sorted().map { adminId ->
            StarJumpCatalogV2.AdminCatalog(
                adminUserId = adminId,
                generation = plan.generations.getValue(adminId),
                groups = plan.groups.filter { it.remote.adminUserId == adminId }.map { it.remote }
            )
        }
        return StarJumpCatalogV2(
            serverTime = 1_000_000L,
            snapshotComplete = true,
            catalogs = catalogs,
            tombstones = emptyList(),
            metadata = StarJumpCatalogV2.Metadata(
                entitled = true, adminUserId = catalogs.firstOrNull()?.adminUserId,
                adminUserIds = catalogs.map { it.adminUserId },
                activeAdminUserIds = catalogs.map { it.adminUserId },
                expiredAdminUserIds = emptyList(), freeAdminUserIds = emptyList(),
                entitlements = emptyList(), expiredEntitlements = emptyList(),
                cardGroupsReady = true, cardGroupsError = false
            )
        )
    }

    private fun prepared(
        plan: StarJumpSnapshotApplyPlanner.Plan = plan(),
        receipts: Map<String, StarJumpPreparedAdminReceipt>? = null,
        receiptHash: String = hash
    ): StarJumpPreparedSnapshot {
        val resolved = receipts ?: plan.adminUserIds.associateWith { adminId ->
            StarJumpPreparedAdminReceipt(
                adminUserId = adminId,
                generation = plan.generations.getValue(adminId),
                canonicalizationVersion = 1,
                snapshotHash = receiptHash,
                canonicalBytes = "{}".toByteArray(Charsets.UTF_8)
            )
        }
        return StarJumpPreparedSnapshot(snapshotOf(plan), plan, null, resolved)
    }

    private fun commit(maps: FakeMaps, store: FakeH2Store, at: Long = 5_000L) =
        StarJumpCatalogCommit(
            StarJumpCatalogApplier(maps, LocalGroups, NoNodes) { at },
            StarJumpH2ReceiptWriter(store) { at },
            StarJumpTombstoneBookkeeper(FakeTombstoneStore()),
            { at }
        )

    private fun receiptRow(
        adminId: String,
        generation: Long,
        snapshotHash: String = hash,
        appliedAt: Long = 100L
    ) = StarJumpAdminSyncStateEntity(
        deviceId = deviceId,
        adminUserId = adminId,
        appliedGeneration = generation,
        snapshotHash = snapshotHash,
        canonicalizationVersion = 1,
        appliedAt = appliedAt,
        updatedAt = appliedAt
    )

    @Test
    fun receiptIsWrittenForEveryAdministratorInTheSnapshot() {
        val store = FakeH2Store()
        val result = commit(FakeMaps(), store).commit(
            prepared(plan(admins = setOf(admin, adminB), generations = mapOf(admin to 7L, adminB to 3L)))
        )

        assertEquals(2, result.h2Writes.size)
        assertTrue(result.h2Writes.all { it.result == StarJumpH2Write.INSERTED })
        assertEquals(2, store.rows.size)
        val row = store.rows.single { it.adminUserId == admin }
        assertEquals(7L, row.appliedGeneration)
        assertEquals(hash, row.snapshotHash)
        assertEquals(1, row.canonicalizationVersion)
        assertEquals(5_000L, row.appliedAt)
        assertEquals(5_000L, row.updatedAt)
        assertEquals(3L, store.rows.single { it.adminUserId == adminB }.appliedGeneration)
    }

    @Test
    fun receiptCarriesThePreflightHashAndVersionUnchanged() {
        val store = FakeH2Store()
        val target = prepared()
        val result = commit(FakeMaps(), store).commit(target)

        val receipt = target.h1Receipts.getValue(admin)
        val write = result.h2Writes.single()
        assertEquals(receipt.snapshotHash, write.snapshotHash)
        assertEquals(receipt.canonicalizationVersion, write.canonicalizationVersion)
        assertEquals(receipt.generation, write.generation)
        assertEquals(receipt.snapshotHash, store.rows.single().snapshotHash)
    }

    @Test
    fun newGenerationUpdatesTheReceiptAndReportsTheApply() {
        // Generation 5 -> 7: the receipt moves forward and the mapping row is written once.
        val store = FakeH2Store().apply { rows += receiptRow(admin, generation = 5L, snapshotHash = "b".repeat(64)) }
        val maps = FakeMaps()
        val result = commit(maps, store).commit(prepared())

        assertEquals(StarJumpH2Write.UPDATED, result.h2Writes.single().result)
        assertEquals(7L, store.rows.single().appliedGeneration)
        assertEquals(hash, store.rows.single().snapshotHash)
        assertEquals(1, result.apply.createdGroups)
        assertEquals(1, maps.insertedGroups)
    }

    @Test
    fun sameGenerationReplayKeepsTheOriginalReceiptUntouched() {
        val store = FakeH2Store().apply { rows += receiptRow(admin, generation = 7L, appliedAt = 100L) }
        val result = commit(FakeMaps(), store).commit(prepared())

        assertEquals(StarJumpH2Write.REPLAYED, result.h2Writes.single().result)
        assertEquals(0, store.persistCalls)
        assertEquals(100L, store.rows.single().appliedAt)
        assertEquals(7L, store.rows.single().appliedGeneration)
    }

    @Test
    fun sameGenerationWithADifferentHashRefusesTheSnapshotBeforeAnyWrite() {
        val store = FakeH2Store().apply { rows += receiptRow(admin, generation = 7L, snapshotHash = "b".repeat(64)) }
        val maps = FakeMaps()

        val failure = assertThrows(IllegalStateException::class.java) {
            commit(maps, store).commit(prepared())
        }

        assertEquals("H2_RECEIPT_HASH_CONFLICT", failure.message)
        assertEquals(0, maps.insertedGroups)
        assertEquals(0, maps.groupRows.size)
        assertEquals(0, store.persistCalls)
        assertEquals(1, store.rows.size)
    }

    @Test
    fun canonicalizationVersionUpgradeIsAcceptedBeforeFreeze() {
        // Same generation, new canonicalization version, different hash: accepted while unfrozen
        // so an H1 profile change cannot block that generation forever.
        val store = FakeH2Store().apply {
            rows += receiptRow(admin, generation = 7L, snapshotHash = "b".repeat(64))
        }
        val upgraded = mapOf(
            admin to StarJumpPreparedAdminReceipt(admin, 7L, 2, hash, "{}".toByteArray(Charsets.UTF_8))
        )

        val result = commit(FakeMaps(), store).commit(prepared(receipts = upgraded))

        assertEquals(StarJumpH2Write.UPDATED, result.h2Writes.single().result)
        assertEquals(2, store.rows.single().canonicalizationVersion)
        assertEquals(hash, store.rows.single().snapshotHash)
        assertEquals(7L, store.rows.single().appliedGeneration)
    }

    @Test
    fun canonicalizationVersionUpgradeIsRefusedAfterFreeze() {
        val store = FakeH2Store().apply {
            rows += receiptRow(admin, generation = 7L, snapshotHash = "b".repeat(64))
        }
        val upgraded = mapOf(
            admin to StarJumpPreparedAdminReceipt(admin, 7L, 2, hash, "{}".toByteArray(Charsets.UTF_8))
        )

        val failure = assertThrows(IllegalStateException::class.java) {
            StarJumpH2ReceiptWriter(store, preFreezeVersionUpgrade = false) { 5_000L }
                .write(prepared(receipts = upgraded))
        }

        assertEquals("H2_RECEIPT_HASH_CONFLICT", failure.message)
        assertEquals(0, store.persistCalls)
        assertEquals(1, store.rows.single().canonicalizationVersion)
    }

    @Test
    fun generationRollbackRefusesTheSnapshot() {
        val store = FakeH2Store().apply { rows += receiptRow(admin, generation = 9L) }
        val maps = FakeMaps()

        val failure = assertThrows(IllegalStateException::class.java) {
            commit(maps, store).commit(prepared())
        }

        assertEquals("H2_GENERATION_ROLLBACK", failure.message)
        assertEquals(0, maps.insertedGroups)
        assertEquals(9L, store.rows.single().appliedGeneration)
    }

    @Test
    fun oneConflictingAdminLeavesNoOtherReceiptBehind() {
        // admin is new, adminB conflicts at the same generation: no receipt may be written.
        val store = FakeH2Store().apply {
            rows += receiptRow(adminB, generation = 3L, snapshotHash = "b".repeat(64))
        }
        val target = prepared(plan(admins = setOf(admin, adminB), generations = mapOf(admin to 7L, adminB to 3L)))

        val failure = assertThrows(IllegalStateException::class.java) {
            commit(FakeMaps(), store).commit(target)
        }

        assertEquals("H2_RECEIPT_HASH_CONFLICT", failure.message)
        assertEquals(0, store.persistCalls)
        assertEquals(listOf(adminB), store.rows.map { it.adminUserId })
    }

    @Test
    fun missingReceiptForOneAdminRefusesTheSnapshot() {
        val target = plan(admins = setOf(admin, adminB), generations = mapOf(admin to 7L, adminB to 3L))
        val onlyOne = mapOf(
            admin to StarJumpPreparedAdminReceipt(admin, 7L, 1, hash, "{}".toByteArray(Charsets.UTF_8))
        )

        val failure = assertThrows(IllegalArgumentException::class.java) {
            commit(FakeMaps(), FakeH2Store()).commit(prepared(target, receipts = onlyOne))
        }

        assertEquals("H2_RECEIPT_SCOPE_MISMATCH", failure.message)
    }

    @Test
    fun receiptGenerationMustMatchThePlanGeneration() {
        val stale = mapOf(
            admin to StarJumpPreparedAdminReceipt(admin, 6L, 1, hash, "{}".toByteArray(Charsets.UTF_8))
        )

        val failure = assertThrows(IllegalArgumentException::class.java) {
            commit(FakeMaps(), FakeH2Store()).commit(prepared(receipts = stale))
        }

        assertEquals("H2_RECEIPT_GENERATION_MISMATCH", failure.message)
    }

    @Test
    fun malformedSnapshotHashIsRejected() {
        val bad = mapOf(
            admin to StarJumpPreparedAdminReceipt(admin, 7L, 1, "XYZ", "{}".toByteArray(Charsets.UTF_8))
        )

        val failure = assertThrows(IllegalArgumentException::class.java) {
            commit(FakeMaps(), FakeH2Store()).commit(prepared(receipts = bad))
        }

        assertEquals("H2_RECEIPT_HASH_INVALID", failure.message)
    }

    @Test
    fun missingCanonicalizationVersionIsRejected() {
        val bad = mapOf(
            admin to StarJumpPreparedAdminReceipt(admin, 7L, 0, hash, "{}".toByteArray(Charsets.UTF_8))
        )

        val failure = assertThrows(IllegalArgumentException::class.java) {
            commit(FakeMaps(), FakeH2Store()).commit(prepared(receipts = bad))
        }

        assertEquals("H2_RECEIPT_VERSION_REQUIRED", failure.message)
    }
}
