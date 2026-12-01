package io.nekohasekai.sagernet.starjump

import com.google.gson.Gson
import io.nekohasekai.sagernet.database.SagerDatabase
import io.nekohasekai.sagernet.database.StarJumpAdminSyncStateEntity
import io.nekohasekai.sagernet.database.StarJumpDynamicCatalogDao
import io.nekohasekai.sagernet.database.StarJumpRemoteGroupMapEntity
import io.nekohasekai.sagernet.database.StarJumpRemoteNodeMapEntity

/**
 * Persists one prepared catalog snapshot into the local map tables.
 *
 * Scope of this stage — deliberately narrow:
 *  - local groups/proxies are created through the [StarJumpLocalGroupStore] /
 *    [StarJumpLocalNodeStore] seams, so this class never touches ProxyGroup/ProxyEntity constructors;
 *  - it writes only `starjump_remote_group_map` / `starjump_remote_node_map`;
 *  - it never deletes. Remote mappings that are absent from a snapshot are retained
 *    (see [StarJumpSnapshotApplyPlanner.Plan.retainedExistingGroups]); H3 cleanup is a separate stage;
 *  - it does not write the H2 receipt (`starjump_admin_sync_state`), so ACK ordering stays explicit.
 *
 * All writes happen inside one Room transaction started by [StarJumpRoomCatalogApply].
 */
internal class StarJumpCatalogApplier(
    private val maps: StarJumpCatalogMapStore,
    private val localGroups: StarJumpLocalGroupStore,
    private val localNodes: StarJumpLocalNodeStore,
    private val clock: () -> Long = { System.currentTimeMillis() }
) {

    data class Outcome(
        val deviceId: String,
        val createdGroups: Int,
        val updatedGroups: Int,
        val unchangedGroups: Int,
        val createdNodes: Int,
        val updatedNodes: Int,
        val unchangedNodes: Int,
        val retainedGroups: Int,
        val retainedNodes: Int
    ) {
        val writes: Int get() = createdGroups + updatedGroups + createdNodes + updatedNodes
    }

    fun apply(plan: StarJumpSnapshotApplyPlanner.Plan): Outcome {
        require(plan.deviceId.isNotBlank()) { "CATALOG_APPLY_DEVICE_ID_REQUIRED" }
        val gson = Gson()
        val at = clock()
        var createdGroups = 0
        var updatedGroups = 0
        var unchangedGroups = 0
        var createdNodes = 0
        var updatedNodes = 0
        var unchangedNodes = 0

        val adminCount = plan.adminUserIds.size
        for (adminId in plan.adminUserIds.sorted()) {
            val existingGroups = maps.groups(plan.deviceId, adminId)
                .associateBy { it.remoteGroupId }
            val generation = plan.generations[adminId] ?: 0L
            // Numbering is per administrator and only counts normal groups.
            var normalIndex = 0

            for (planned in plan.groups.filter { it.remote.adminUserId == adminId }) {
                val remote = planned.remote
                val free = remote.mode == "free"
                if (!free) normalIndex++
                val displayName = StarJumpGroupNaming.displayName(
                    free = free,
                    normalIndex = normalIndex,
                    adminUserId = adminId,
                    adminCount = adminCount
                )
                val current = existingGroups[remote.id]
                val localGroupId = if (current == null) {
                    localGroups.create(plan.deviceId, adminId, remote.id, displayName, remote.mode)
                } else {
                    localGroups.decideLocalGroupId(current.localGroupId, displayName)
                }

                val row = StarJumpRemoteGroupMapEntity(
                    deviceId = plan.deviceId,
                    adminUserId = adminId,
                    remoteGroupId = remote.id,
                    localGroupId = localGroupId,
                    mode = remote.mode,
                    name = displayName,
                    cardIdsJson = gson.toJson(remote.cardIds),
                    entitlementIdsJson = gson.toJson(remote.entitlementIds),
                    generation = generation,
                    updatedAt = at
                )

                if (current == null) {
                    maps.insertGroup(row)
                    createdGroups++
                } else if (current.name != row.name ||
                    current.mode != row.mode ||
                    current.generation != row.generation ||
                    current.cardIdsJson != row.cardIdsJson ||
                    current.entitlementIdsJson != row.entitlementIdsJson
                ) {
                    maps.updateGroup(row)
                    updatedGroups++
                    localGroups.renameIfNeeded(current.localGroupId, current.name, row.name)
                } else {
                    unchangedGroups++
                }

                val existingNodes = maps.nodes(plan.deviceId, adminId, remote.id)
                    .associateBy { it.remoteNodeId }
                val upserts = mutableListOf<StarJumpRemoteNodeMapEntity>()

                for (node in planned.nodes) {
                    val remoteNode = node.remote
                    val currentNode = existingNodes[remoteNode.id]
                    if (currentNode == null) {
                        val localProxyId = localNodes.create(localGroupId, node)
                        upserts += StarJumpRemoteNodeMapEntity(
                            deviceId = plan.deviceId,
                            adminUserId = adminId,
                            remoteGroupId = remote.id,
                            remoteNodeId = remoteNode.id,
                            localProxyId = localProxyId,
                            sourceName = remoteNode.sourceName,
                            updatedAt = at
                        )
                        createdNodes++
                    } else if (currentNode.sourceName != remoteNode.sourceName) {
                        localNodes.update(currentNode.localProxyId, node)
                        upserts += currentNode.copy(sourceName = remoteNode.sourceName, updatedAt = at)
                        updatedNodes++
                    } else {
                        unchangedNodes++
                    }
                }

                if (upserts.isNotEmpty()) maps.upsertNodes(upserts)
            }
        }

        return Outcome(
            deviceId = plan.deviceId,
            createdGroups = createdGroups,
            updatedGroups = updatedGroups,
            unchangedGroups = unchangedGroups,
            createdNodes = createdNodes,
            updatedNodes = updatedNodes,
            unchangedNodes = unchangedNodes,
            retainedGroups = plan.retainedExistingGroups.size,
            retainedNodes = plan.retainedExistingNodes.size
        )
    }
}

/** Narrow view over the two map tables, so the applier is testable without Room. */
internal interface StarJumpCatalogMapStore {
    fun groups(deviceId: String, adminUserId: String): List<StarJumpRemoteGroupMapEntity>
    fun nodes(deviceId: String, adminUserId: String, remoteGroupId: String): List<StarJumpRemoteNodeMapEntity>
    fun insertGroup(row: StarJumpRemoteGroupMapEntity)
    fun updateGroup(row: StarJumpRemoteGroupMapEntity)
    fun upsertNodes(rows: List<StarJumpRemoteNodeMapEntity>)
}

/** Creates/renames the local ProxyGroup that backs a remote group. Returns the local row id. */
internal interface StarJumpLocalGroupStore {
    fun create(deviceId: String, adminUserId: String, remoteGroupId: String, name: String, mode: String): Long

    /** Called for an already mapped group; returns the existing local id and may rename it. */
    fun decideLocalGroupId(localGroupId: Long, remoteName: String): Long = localGroupId

    fun renameIfNeeded(localGroupId: Long, from: String, to: String) = Unit
}

/** Creates/updates the local ProxyEntity that backs a remote node. Returns the local row id. */
internal interface StarJumpLocalNodeStore {
    fun create(localGroupId: Long, node: StarJumpSnapshotApplyPlanner.PlannedNode): Long
    fun update(localProxyId: Long, node: StarJumpSnapshotApplyPlanner.PlannedNode)
}

/** Room adapter: one transaction per stage — apply, apply+H2+tombstone commit, or H3 cleanup. */
internal class StarJumpRoomCatalogApply(
    private val db: SagerDatabase,
    private val dao: StarJumpDynamicCatalogDao = db.starJumpDynamicCatalogDao()
) {
    private val maps = object : StarJumpCatalogMapStore {
        override fun groups(deviceId: String, adminUserId: String) = dao.groupsForAdmin(deviceId, adminUserId)
        override fun nodes(deviceId: String, adminUserId: String, remoteGroupId: String) =
            dao.nodesForGroup(deviceId, adminUserId, remoteGroupId)
        override fun insertGroup(row: StarJumpRemoteGroupMapEntity) = dao.insertGroupMap(row)
        override fun updateGroup(row: StarJumpRemoteGroupMapEntity) = dao.updateGroupMap(row)
        override fun upsertNodes(rows: List<StarJumpRemoteNodeMapEntity>) {
            if (rows.isEmpty()) return
            val first = rows.first()
            val existingIds = dao.nodesForGroup(first.deviceId, first.adminUserId, first.remoteGroupId)
                .mapTo(mutableSetOf()) { it.remoteNodeId }
            val (inserts, updates) = rows.partition { it.remoteNodeId !in existingIds }
            if (inserts.isNotEmpty()) dao.insertNodeMaps(inserts)
            if (updates.isNotEmpty()) dao.updateNodeMaps(updates)
        }
    }

    private val receipts = object : StarJumpH2ReceiptStore {
        override fun current(deviceId: String, adminUserId: String) = dao.syncState(deviceId, adminUserId)

        override fun persist(row: StarJumpAdminSyncStateEntity, allowVersionUpgrade: Boolean): StarJumpH2Write {
            val current = dao.syncState(row.deviceId, row.adminUserId)
            if (allowVersionUpgrade && current != null) {
                // Explicit pre-freeze canonicalization upgrade: same generation, new version.
                // The strict guard stays in place for every other path.
                dao.updateAdminSyncState(row)
                return StarJumpH2Write.UPDATED
            }
            // Re-validates monotonic generation and same-generation hash equality inside the
            // caller's transaction, and throws before writing anything on a conflict.
            dao.persistAppliedGenerationReceipt(row)
            return if (current == null) StarJumpH2Write.INSERTED else StarJumpH2Write.UPDATED
        }
    }

    private val tombstones = StarJumpRoomTombstoneStore(db, dao)

    fun apply(
        plan: StarJumpSnapshotApplyPlanner.Plan,
        localGroups: StarJumpLocalGroupStore,
        localNodes: StarJumpLocalNodeStore,
        clock: () -> Long = { System.currentTimeMillis() }
    ): StarJumpCatalogApplier.Outcome {
        val applier = StarJumpCatalogApplier(maps, localGroups, localNodes, clock)
        var outcome: StarJumpCatalogApplier.Outcome? = null
        db.runInTransaction(Runnable { outcome = applier.apply(plan) })
        return outcome ?: error("CATALOG_APPLY_NO_OUTCOME")
    }

    /**
     * Apply the snapshot, commit its H2 applied-generation receipts and book the 24h tombstone
     * evidence in one transaction. The receipts are the durable half of the H2 ACK; no network
     * call happens here and nothing is deleted.
     */
    fun commit(
        prepared: StarJumpPreparedSnapshot,
        localGroups: StarJumpLocalGroupStore,
        localNodes: StarJumpLocalNodeStore,
        clock: () -> Long = { System.currentTimeMillis() }
    ): StarJumpCatalogCommit.Result {
        val commit = StarJumpCatalogCommit(
            StarJumpCatalogApplier(maps, localGroups, localNodes, clock),
            StarJumpH2ReceiptWriter(receipts, clock = clock),
            StarJumpTombstoneBookkeeper(tombstones),
            clock
        )
        var result: StarJumpCatalogCommit.Result? = null
        db.runInTransaction(Runnable { result = commit.commit(prepared) })
        return result ?: error("CATALOG_COMMIT_NO_OUTCOME")
    }

    /**
     * Run the 24h tombstone cleanup for one device in its own transaction.
     *
     * The caller is expected to invoke this after a successful sync and/or from the delayed
     * work that owns the schedule; this stage only guarantees the deadline and scope rules.
     */
    fun cleanupTombstones(
        deviceId: String,
        clock: () -> Long = { System.currentTimeMillis() }
    ): StarJumpTombstoneCleanup.Report {
        val cleanup = StarJumpTombstoneCleanup(tombstones, clock)
        var report: StarJumpTombstoneCleanup.Report? = null
        db.runInTransaction(Runnable { report = cleanup.run(deviceId) })
        return report ?: error("H3_CLEANUP_NO_OUTCOME")
    }
}
