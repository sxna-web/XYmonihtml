package io.nekohasekai.sagernet.starjump

import io.nekohasekai.sagernet.database.SagerDatabase
import io.nekohasekai.sagernet.database.StarJumpDynamicCatalogDao
import io.nekohasekai.sagernet.database.StarJumpPendingTombstoneEntity
import io.nekohasekai.sagernet.database.StarJumpRemoteGroupFlagsRow
import io.nekohasekai.sagernet.database.StarJumpRemoteGroupMapEntity
import io.nekohasekai.sagernet.database.StarJumpRemoteNodeMapEntity

/**
 * Room adapter for the tombstone lifecycle.
 *
 * Deletion order mirrors the schema's foreign keys: a mapped proxy is deleted first (its node
 * map row cascades), and an exclusively owned group row is deleted last (its group map row and
 * any remaining node map rows cascade). A group that still holds user proxies is never deleted;
 * it is only unmarked and its mapping row is dropped explicitly.
 */
internal class StarJumpRoomTombstoneStore(
    private val db: SagerDatabase,
    private val dao: StarJumpDynamicCatalogDao = db.starJumpDynamicCatalogDao()
) : StarJumpTombstoneStore {

    private val groupDao get() = db.groupDao()
    private val proxyDao get() = db.proxyDao()

    override fun tombstonesForDevice(deviceId: String) = dao.tombstonesForDevice(deviceId)

    override fun insertPending(rows: List<StarJumpPendingTombstoneEntity>) {
        if (rows.isEmpty()) return
        dao.insertPendingTombstonesIgnore(rows)
    }

    override fun markStatus(
        deviceId: String,
        adminUserId: String,
        eventId: String,
        status: String,
        outcomeJson: String?,
        updatedAt: Long
    ) = dao.markTombstoneStatus(deviceId, adminUserId, eventId, status, outcomeJson, updatedAt)

    override fun reopenAsPending(
        deviceId: String,
        adminUserId: String,
        eventId: String,
        generation: Long,
        createdAt: Long,
        deleteAfter: Long,
        updatedAt: Long
    ) = dao.reopenTombstone(
        deviceId, adminUserId, eventId, generation, createdAt, deleteAfter, updatedAt
    )

    override fun due(deviceId: String, now: Long) = dao.dueTombstones(deviceId, now)

    override fun groupMap(deviceId: String, adminUserId: String, remoteGroupId: String) =
        dao.groupMap(deviceId, adminUserId, remoteGroupId)

    override fun nodeMap(
        deviceId: String,
        adminUserId: String,
        remoteGroupId: String,
        remoteNodeId: String
    ) = dao.nodeMap(deviceId, adminUserId, remoteGroupId, remoteNodeId)

    override fun mappedProxyIds(deviceId: String, adminUserId: String, remoteGroupId: String) =
        dao.nodesForGroup(deviceId, adminUserId, remoteGroupId).map { it.localProxyId }

    override fun proxyGroupId(localProxyId: Long): Long? = dao.localProxyGroupId(localProxyId)

    override fun localGroupFlags(localGroupId: Long): StarJumpRemoteGroupFlagsRow? =
        dao.remoteGroupFlagsForIds(listOf(localGroupId)).firstOrNull()

    override fun countProxiesInGroup(localGroupId: Long): Int =
        proxyDao.countByGroup(localGroupId).toInt()

    override fun deleteProxy(localProxyId: Long): Int = proxyDao.deleteById(localProxyId)

    override fun deleteNodeMap(
        deviceId: String,
        adminUserId: String,
        remoteGroupId: String,
        remoteNodeId: String
    ) = dao.deleteNodeMap(deviceId, adminUserId, remoteGroupId, remoteNodeId)

    override fun deleteGroupMap(deviceId: String, adminUserId: String, remoteGroupId: String) =
        dao.deleteGroupMap(deviceId, adminUserId, remoteGroupId)

    override fun deleteLocalGroup(localGroupId: Long): Int = groupDao.deleteById(localGroupId)

    override fun clearRemoteGroupFlag(localGroupId: Long) {
        val group = groupDao.getById(localGroupId) ?: return
        if (!group.starJumpRemote) return
        group.starJumpRemote = false
        groupDao.updateGroup(group)
    }
}
