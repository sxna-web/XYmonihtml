package io.nekohasekai.sagernet.starjump

import io.nekohasekai.sagernet.database.ProxyEntity
import io.nekohasekai.sagernet.database.ProxyGroup
import io.nekohasekai.sagernet.database.SagerDatabase

/**
 * Room-backed implementations of the two seams used by [StarJumpCatalogApplier].
 *
 * Scope: only creates/renames the local rows that a remote mapping points at.
 * It never deletes anything - a group or node that leaves the snapshot keeps its
 * local row until H3 cleanup decides otherwise.
 *
 * The mapping rows themselves are written by [StarJumpRoomCatalogApply] inside the
 * same transaction this class participates in.
 *
 * Open question kept out of code: whether a remote group should be
 * [io.nekohasekai.sagernet.database.GroupType.SUBSCRIPTION] or BASIC. The default
 * (BASIC) is used for now so the group is not treated as a managed subscription.
 */
internal class StarJumpLocalRoomStores(
    private val db: SagerDatabase
) : StarJumpLocalGroupStore, StarJumpLocalNodeStore {

    private val groupDao get() = db.groupDao()
    private val proxyDao get() = db.proxyDao()

    override fun create(
        deviceId: String,
        adminUserId: String,
        remoteGroupId: String,
        name: String,
        mode: String
    ): Long {
        val group = ProxyGroup().apply {
            this.name = name
            this.userOrder = groupDao.nextOrder() ?: 0L
            // The ownership read (StarJumpRemoteOwnershipStore) and H3 cleanup both trust this
            // marker, never the display name, so a mapped group must carry it from creation.
            starJumpRemote = true
            starJumpBuiltIn = false
        }
        return groupDao.createGroup(group)
    }

    override fun decideLocalGroupId(localGroupId: Long, remoteName: String): Long {
        val current = groupDao.getById(localGroupId)
        if (current != null) {
            var changed = false
            if (current.name.isNullOrEmpty()) {
                current.name = remoteName
                changed = true
            }
            // Heal a mapped group that lost the remote marker (for example data created before
            // the marker was written). A reserved built-in group is never adopted.
            if (!current.starJumpRemote && !current.starJumpBuiltIn) {
                current.starJumpRemote = true
                changed = true
            }
            if (changed) groupDao.updateGroup(current)
        }
        return localGroupId
    }

    override fun renameIfNeeded(localGroupId: Long, from: String, to: String) {
        if (from == to) return
        val group = groupDao.getById(localGroupId) ?: return
        group.name = to
        groupDao.updateGroup(group)
    }

    override fun create(localGroupId: Long, node: StarJumpSnapshotApplyPlanner.PlannedNode): Long {
        val entity = ProxyEntity().apply {
            this.groupId = localGroupId
            this.userOrder = proxyDao.nextOrder(localGroupId) ?: 0L
        }
        entity.putBean(node.bean)
        return proxyDao.addProxy(entity)
    }

    override fun update(localProxyId: Long, node: StarJumpSnapshotApplyPlanner.PlannedNode) {
        val existing = proxyDao.getById(localProxyId) ?: return
        existing.putBean(node.bean)
        proxyDao.updateProxy(existing)
    }
}
