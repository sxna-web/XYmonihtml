package io.nekohasekai.sagernet.starjump

import io.nekohasekai.sagernet.database.StarJumpPendingTombstoneEntity
import io.nekohasekai.sagernet.database.StarJumpRemoteGroupFlagsRow
import io.nekohasekai.sagernet.database.StarJumpRemoteGroupMapEntity
import io.nekohasekai.sagernet.database.StarJumpRemoteNodeMapEntity

/**
 * In-memory tombstone store that mirrors the Room schema's cascade behaviour.
 *
 * Deleting a mapped proxy removes its node map row (FK cascade); deleting an owned group row
 * removes the group map row and every node map row below it (FK cascade). The production
 * adapter is exercised by the Room instrumentation suite, not here.
 */
internal class FakeTombstoneStore : StarJumpTombstoneStore {

    val rows = mutableListOf<StarJumpPendingTombstoneEntity>()
    val groupMaps = mutableMapOf<String, StarJumpRemoteGroupMapEntity>()
    val nodeMaps = mutableMapOf<String, StarJumpRemoteNodeMapEntity>()
    val proxies = mutableMapOf<Long, Long>()
    val groupFlags = mutableMapOf<Long, StarJumpRemoteGroupFlagsRow>()
    val deletedProxies = mutableListOf<Long>()
    val deletedGroups = mutableListOf<Long>()

    private fun groupKey(deviceId: String, adminUserId: String, remoteGroupId: String) =
        "$deviceId|$adminUserId|$remoteGroupId"

    private fun nodeKey(
        deviceId: String,
        adminUserId: String,
        remoteGroupId: String,
        remoteNodeId: String
    ) = "$deviceId|$adminUserId|$remoteGroupId|$remoteNodeId"

    fun addGroupMap(deviceId: String, adminUserId: String, remoteGroupId: String, localGroupId: Long, generation: Long) {
        groupMaps[groupKey(deviceId, adminUserId, remoteGroupId)] = StarJumpRemoteGroupMapEntity(
            deviceId = deviceId,
            adminUserId = adminUserId,
            remoteGroupId = remoteGroupId,
            localGroupId = localGroupId,
            mode = "assigned",
            name = remoteGroupId,
            cardIdsJson = "[]",
            entitlementIdsJson = "[]",
            generation = generation,
            updatedAt = 100L
        )
    }

    fun addNodeMap(
        deviceId: String,
        adminUserId: String,
        remoteGroupId: String,
        remoteNodeId: String,
        localProxyId: Long
    ) {
        nodeMaps[nodeKey(deviceId, adminUserId, remoteGroupId, remoteNodeId)] = StarJumpRemoteNodeMapEntity(
            deviceId = deviceId,
            adminUserId = adminUserId,
            remoteGroupId = remoteGroupId,
            remoteNodeId = remoteNodeId,
            localProxyId = localProxyId,
            sourceName = "source",
            updatedAt = 100L
        )
    }

    fun addLocalGroup(localGroupId: Long, starJumpRemote: Boolean, starJumpBuiltIn: Boolean = false) {
        groupFlags[localGroupId] = StarJumpRemoteGroupFlagsRow(localGroupId, starJumpRemote, starJumpBuiltIn)
    }

    /** Any row with this event id, whatever its status. */
    fun row(eventId: String): StarJumpPendingTombstoneEntity? = rows.firstOrNull { it.eventId == eventId }

    override fun tombstonesForDevice(deviceId: String) =
        rows.filter { it.deviceId == deviceId }

    override fun insertPending(rows: List<StarJumpPendingTombstoneEntity>) {
        for (row in rows) {
            val duplicate = this.rows.any { it.deviceId == row.deviceId && it.eventId == row.eventId }
            if (!duplicate) this.rows += row
        }
    }

    override fun markStatus(
        deviceId: String,
        adminUserId: String,
        eventId: String,
        status: String,
        outcomeJson: String?,
        updatedAt: Long
    ): Int {
        val index = rows.indexOfFirst {
            it.deviceId == deviceId && it.adminUserId == adminUserId && it.eventId == eventId
        }
        if (index < 0) return 0
        rows[index] = rows[index].copy(
            status = status,
            cleanupOutcomeJson = outcomeJson,
            updatedAt = updatedAt
        )
        return 1
    }

    override fun reopenAsPending(
        deviceId: String,
        adminUserId: String,
        eventId: String,
        generation: Long,
        createdAt: Long,
        deleteAfter: Long,
        updatedAt: Long
    ): Int {
        val index = rows.indexOfFirst {
            it.deviceId == deviceId && it.adminUserId == adminUserId && it.eventId == eventId
        }
        if (index < 0) return 0
        val row = rows[index]
        if (row.resultHash != null) return 0
        rows[index] = row.copy(
            generation = generation,
            createdAt = createdAt,
            deleteAfter = deleteAfter,
            status = StarJumpTombstoneStatus.PENDING,
            cleanupOutcomeJson = null,
            updatedAt = updatedAt
        )
        return 1
    }

    override fun due(deviceId: String, now: Long) = rows.filter {
        it.deviceId == deviceId &&
            it.status == StarJumpTombstoneStatus.PENDING &&
            it.deleteAfter <= now
    }

    override fun groupMap(deviceId: String, adminUserId: String, remoteGroupId: String) =
        groupMaps[groupKey(deviceId, adminUserId, remoteGroupId)]

    override fun nodeMap(
        deviceId: String,
        adminUserId: String,
        remoteGroupId: String,
        remoteNodeId: String
    ) = nodeMaps[nodeKey(deviceId, adminUserId, remoteGroupId, remoteNodeId)]

    override fun mappedProxyIds(deviceId: String, adminUserId: String, remoteGroupId: String) =
        nodeMaps.values
            .filter {
                it.deviceId == deviceId && it.adminUserId == adminUserId &&
                    it.remoteGroupId == remoteGroupId
            }
            .map { it.localProxyId }

    override fun proxyGroupId(localProxyId: Long): Long? = proxies[localProxyId]

    override fun localGroupFlags(localGroupId: Long) = groupFlags[localGroupId]

    override fun countProxiesInGroup(localGroupId: Long) = proxies.count { it.value == localGroupId }

    override fun deleteProxy(localProxyId: Long): Int {
        proxies.remove(localProxyId) ?: return 0
        deletedProxies += localProxyId
        nodeMaps.values.removeAll { it.localProxyId == localProxyId }
        return 1
    }

    override fun deleteNodeMap(
        deviceId: String,
        adminUserId: String,
        remoteGroupId: String,
        remoteNodeId: String
    ): Int = if (nodeMaps.remove(nodeKey(deviceId, adminUserId, remoteGroupId, remoteNodeId)) != null) 1 else 0

    override fun deleteGroupMap(deviceId: String, adminUserId: String, remoteGroupId: String): Int {
        val key = groupKey(deviceId, adminUserId, remoteGroupId)
        val existed = groupMaps.remove(key) != null
        nodeMaps.values.removeAll {
            it.deviceId == deviceId && it.adminUserId == adminUserId &&
                it.remoteGroupId == remoteGroupId
        }
        return if (existed) 1 else 0
    }

    override fun deleteLocalGroup(localGroupId: Long): Int {
        if (groupFlags.remove(localGroupId) == null) return 0
        deletedGroups += localGroupId
        val ownedGroups = groupMaps.values.filter { it.localGroupId == localGroupId }
        for (group in ownedGroups) {
            groupMaps.remove(groupKey(group.deviceId, group.adminUserId, group.remoteGroupId))
            nodeMaps.values.removeAll {
                it.deviceId == group.deviceId && it.adminUserId == group.adminUserId &&
                    it.remoteGroupId == group.remoteGroupId
            }
        }
        proxies.entries.removeAll { it.value == localGroupId }
        return 1
    }

    override fun clearRemoteGroupFlag(localGroupId: Long) {
        val flags = groupFlags[localGroupId] ?: return
        if (!flags.starJumpRemote) return
        groupFlags[localGroupId] = flags.copy(starJumpRemote = false)
    }
}
