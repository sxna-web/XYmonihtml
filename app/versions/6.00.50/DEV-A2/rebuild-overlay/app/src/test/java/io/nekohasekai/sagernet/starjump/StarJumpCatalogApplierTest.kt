package io.nekohasekai.sagernet.starjump

import io.nekohasekai.sagernet.database.StarJumpRemoteGroupMapEntity
import io.nekohasekai.sagernet.database.StarJumpRemoteNodeMapEntity
import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * Covers the map-table delta logic only. Node materialisation needs a real AbstractBean,
 * so it stays with the Room instrumentation test; group rows are enough to pin the
 * create / update / unchanged / retain contract.
 */
class StarJumpCatalogApplierTest {

    private class FakeMaps : StarJumpCatalogMapStore {
        val groupRows = mutableListOf<StarJumpRemoteGroupMapEntity>()
        val nodeRows = mutableListOf<StarJumpRemoteNodeMapEntity>()
        var insertedGroups = 0
        var updatedGroups = 0
        var nodeBatches = 0

        override fun groups(deviceId: String, adminUserId: String) =
            groupRows.filter { it.deviceId == deviceId && it.adminUserId == adminUserId }

        override fun nodes(deviceId: String, adminUserId: String, remoteGroupId: String) =
            nodeRows.filter {
                it.deviceId == deviceId && it.adminUserId == adminUserId && it.remoteGroupId == remoteGroupId
            }

        override fun insertGroup(row: StarJumpRemoteGroupMapEntity) {
            insertedGroups++
            groupRows += row
        }

        override fun updateGroup(row: StarJumpRemoteGroupMapEntity) {
            updatedGroups++
            val index = groupRows.indexOfFirst {
                it.deviceId == row.deviceId && it.adminUserId == row.adminUserId && it.remoteGroupId == row.remoteGroupId
            }
            if (index >= 0) groupRows[index] = row
        }

        override fun upsertNodes(rows: List<StarJumpRemoteNodeMapEntity>) {
            nodeBatches++
            rows.forEach { row ->
                nodeRows.removeAll {
                    it.deviceId == row.deviceId && it.adminUserId == row.adminUserId &&
                        it.remoteGroupId == row.remoteGroupId && it.remoteNodeId == row.remoteNodeId
                }
                nodeRows += row
            }
        }
    }

    private class FakeGroups : StarJumpLocalGroupStore {
        var nextId = 100L
        val created = mutableListOf<Long>()
        val renamed = mutableListOf<Pair<Long, String>>()

        override fun create(deviceId: String, adminUserId: String, remoteGroupId: String, name: String, mode: String): Long {
            val id = nextId++
            created += id
            return id
        }

        override fun renameIfNeeded(localGroupId: Long, from: String, to: String) {
            if (from != to) renamed += localGroupId to to
        }
    }

    private object NoNodes : StarJumpLocalNodeStore {
        override fun create(localGroupId: Long, node: StarJumpSnapshotApplyPlanner.PlannedNode): Long =
            error("unexpected node create")
        override fun update(localProxyId: Long, node: StarJumpSnapshotApplyPlanner.PlannedNode) =
            error("unexpected node update")
    }

    private fun remoteGroup(id: String, name: String) = StarJumpCatalogV2.RemoteGroup(
        id = id, adminUserId = "a1", name = name, mode = "assigned", locked = false, free = false,
        cardIds = listOf("c1"), entitlementIds = listOf("e1"), nodes = emptyList(), nodesComplete = true
    )

    private fun plan(vararg groups: StarJumpSnapshotApplyPlanner.PlannedGroup, generation: Long = 7L) =
        StarJumpSnapshotApplyPlanner.Plan(
            deviceId = "dev-1",
            adminUserIds = setOf("a1"),
            generations = mapOf("a1" to generation),
            groups = groups.toList(),
            retainedExistingGroups = emptySet(),
            retainedExistingNodes = emptySet()
        )

    private fun planned(name: String, id: String = "g1") =
        StarJumpSnapshotApplyPlanner.PlannedGroup(remoteGroup(id, name), emptyList())

    private fun existingRow(remoteGroupId: String, name: String, generation: Long, localGroupId: Long = 42L) =
        StarJumpRemoteGroupMapEntity(
            deviceId = "dev-1", adminUserId = "a1", remoteGroupId = remoteGroupId, localGroupId = localGroupId,
            mode = "assigned", name = name, cardIdsJson = "[\"c1\"]", entitlementIdsJson = "[\"e1\"]",
            generation = generation, updatedAt = 1L
        )

    @Test
    fun newGroupIsCreatedAndMapped() {
        val maps = FakeMaps()
        val groups = FakeGroups()
        val outcome = StarJumpCatalogApplier(maps, groups, NoNodes) { 1000L }.apply(plan(planned("new")))

        assertEquals(1, outcome.createdGroups)
        assertEquals(1, maps.insertedGroups)
        assertEquals(0, maps.updatedGroups)
        assertEquals(1, groups.created.size)
        assertEquals(100L, maps.groupRows.single().localGroupId)
        assertEquals("星跃1", maps.groupRows.single().name)
        assertEquals(7L, maps.groupRows.single().generation)
        assertEquals(1000L, maps.groupRows.single().updatedAt)
    }

    @Test
    fun unchangedGroupWritesNothing() {
        val maps = FakeMaps().apply { groupRows += existingRow("g1", "星跃1", 7L) }
        val outcome = StarJumpCatalogApplier(maps, FakeGroups(), NoNodes) { 1000L }.apply(plan(planned("same")))

        assertEquals(0, outcome.writes)
        assertEquals(1, outcome.unchangedGroups)
        assertEquals(0, maps.updatedGroups)
    }

    @Test
    fun renamedGroupIsUpdatedInPlaceAndLocalGroupRenamed() {
        val maps = FakeMaps().apply { groupRows += existingRow("g1", "old", 7L) }
        val groups = FakeGroups()
        val outcome = StarJumpCatalogApplier(maps, groups, NoNodes) { 1000L }.apply(plan(planned("renamed")))

        assertEquals(1, outcome.updatedGroups)
        assertEquals(1, maps.updatedGroups)
        assertEquals(0, maps.insertedGroups)
        assertEquals(42L, maps.groupRows.single().localGroupId)
        assertEquals(listOf(42L to "星跃1"), groups.renamed)
    }

    @Test
    fun generationBumpAloneCountsAsUpdate() {
        val maps = FakeMaps().apply { groupRows += existingRow("g1", "星跃1", 3L) }
        val outcome = StarJumpCatalogApplier(maps, FakeGroups(), NoNodes) { 1000L }.apply(plan(planned("same"), generation = 9L))

        assertEquals(1, outcome.updatedGroups)
        assertEquals(9L, maps.groupRows.single().generation)
    }

    @Test
    fun groupsOfOtherAdminsAreIgnored() {
        val maps = FakeMaps()
        val foreign = StarJumpSnapshotApplyPlanner.PlannedGroup(
            remoteGroup("g9", "other").copy(adminUserId = "a2"), emptyList()
        )
        val outcome = StarJumpCatalogApplier(maps, FakeGroups(), NoNodes) { 1000L }
            .apply(plan(foreign, planned("mine")))

        assertEquals(1, outcome.createdGroups)
        assertEquals("星跃1", maps.groupRows.single().name)
    }

    @Test
    fun freeGroupUsesTheConfirmedNameAndDoesNotConsumeANumber() {
        val maps = FakeMaps()
        val normal = StarJumpSnapshotApplyPlanner.PlannedGroup(remoteGroup("g1", "普通组"), emptyList())
        val free = StarJumpSnapshotApplyPlanner.PlannedGroup(
            remoteGroup("g2", "免费组").copy(mode = "free", free = true, locked = true),
            emptyList()
        )
        val outcome = StarJumpCatalogApplier(maps, FakeGroups(), NoNodes) { 1000L }
            .apply(plan(normal, free))

        assertEquals(2, outcome.createdGroups)
        assertEquals(
            listOf("星跃1", "星跃免费"),
            maps.groupRows.map { it.name }.sortedBy { it }
        )
    }

    @Test
    fun rowsAbsentFromTheSnapshotAreKeptUntouched() {
        // A mapping that the snapshot does not mention must survive the apply unchanged:
        // H3 cleanup owns deletion, this stage only ever upserts.
        val maps = FakeMaps().apply { groupRows += existingRow("g-gone", "keep", 1L) }
        val outcome = StarJumpCatalogApplier(maps, FakeGroups(), NoNodes) { 1000L }
            .apply(plan(planned("mine")).copy(retainedExistingGroups = setOf(
                StarJumpSnapshotApplyPlanner.GroupKey("a1", "g-gone")
            )))

        assertEquals(1, outcome.createdGroups)
        assertEquals(0, outcome.updatedGroups)
        assertEquals(1, outcome.retainedGroups)
        assertEquals(1, maps.insertedGroups)
        assertEquals(0, maps.updatedGroups)
        val kept = maps.groupRows.single { it.remoteGroupId == "g-gone" }
        assertEquals("keep", kept.name)
        assertEquals(1L, kept.generation)
        assertEquals(2, maps.groupRows.size)
    }
}
