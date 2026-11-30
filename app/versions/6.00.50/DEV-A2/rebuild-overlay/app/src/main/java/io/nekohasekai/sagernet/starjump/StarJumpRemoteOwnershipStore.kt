package io.nekohasekai.sagernet.starjump

import io.nekohasekai.sagernet.database.SagerDatabase
import io.nekohasekai.sagernet.database.StarJumpRemoteOwnershipRows

/**
 * Read-only projection of Room's explicit remote ownership maps.
 *
 * This store never infers ownership from names, URIs, group flags, or local row IDs.
 * A failed/inconsistent read is not equivalent to an empty ownership set.
 */
internal object StarJumpRemoteOwnershipStore {

    data class OwnershipSnapshot(
        val deviceId: String,
        val groups: List<io.nekohasekai.sagernet.database.StarJumpRemoteGroupMapEntity>,
        val nodes: List<io.nekohasekai.sagernet.database.StarJumpRemoteNodeMapEntity>,
        val groupFlags: List<io.nekohasekai.sagernet.database.StarJumpRemoteGroupFlagsRow>,
        val proxyMemberships: List<io.nekohasekai.sagernet.database.StarJumpRemoteProxyMembershipRow>
    )

    data class StrictReadResult(
        val ok: Boolean,
        val ownership: StarJumpSnapshotApplyPlanner.ExistingRemoteOwnership?,
        val snapshot: OwnershipSnapshot?,
        val errorCode: String?
    )

    private val idPattern = Regex("^[A-Za-z0-9_-]{1,80}$")
    private val devicePattern = Regex("^[A-Za-z0-9_-]{8,80}$")

    fun readAllStrict(deviceId: String): StrictReadResult {
        if (!devicePattern.matches(deviceId)) {
            return StrictReadResult(false, null, null, "INVALID_DEVICE_ID")
        }
        return readRowsStrict(deviceId) {
            SagerDatabase.instance.starJumpDynamicCatalogDao()
                .ownershipRowsForDevice(deviceId)
        }
    }

    /** Injectable DAO boundary for deterministic failure and corruption tests. */
    internal fun readRowsStrict(
        deviceId: String,
        loadRows: () -> StarJumpRemoteOwnershipRows
    ): StrictReadResult {
        if (!devicePattern.matches(deviceId)) {
            return StrictReadResult(false, null, null, "INVALID_DEVICE_ID")
        }
        val rows = try {
            loadRows()
        } catch (_: Exception) {
            return StrictReadResult(false, null, null, "OWNERSHIP_STORE_UNAVAILABLE")
        }
        return decodeRowsStrict(deviceId, rows)
    }

    internal fun decodeRowsStrict(
        deviceId: String,
        rows: StarJumpRemoteOwnershipRows
    ): StrictReadResult {
        if (!devicePattern.matches(deviceId)) {
            return StrictReadResult(false, null, null, "INVALID_DEVICE_ID")
        }

        val groupKeys = LinkedHashSet<StarJumpSnapshotApplyPlanner.GroupKey>()
        val localGroupIds = HashSet<Long>()
        val localGroupByKey = HashMap<StarJumpSnapshotApplyPlanner.GroupKey, Long>()
        for (row in rows.groups) {
            val key = StarJumpSnapshotApplyPlanner.GroupKey(row.adminUserId, row.remoteGroupId)
            if (row.deviceId != deviceId ||
                !idPattern.matches(row.adminUserId) ||
                !idPattern.matches(row.remoteGroupId) ||
                row.localGroupId <= 0L ||
                row.generation < 0L ||
                !groupKeys.add(key) ||
                !localGroupIds.add(row.localGroupId)
            ) {
                return StrictReadResult(false, null, null, "OWNERSHIP_GROUP_MAP_INVALID")
            }
            localGroupByKey[key] = row.localGroupId
        }

        val flagsById = rows.groupFlags.associateBy { it.id }
        if (flagsById.size != rows.groupFlags.size ||
            flagsById.keys != localGroupIds ||
            rows.groupFlags.any { !it.starJumpRemote || it.starJumpBuiltIn }
        ) {
            return StrictReadResult(false, null, null, "OWNERSHIP_GROUP_LOCAL_ROW_INVALID")
        }

        val nodeKeys = LinkedHashSet<StarJumpSnapshotApplyPlanner.NodeKey>()
        val localProxyIds = HashSet<Long>()
        for (row in rows.nodes) {
            val parentKey = StarJumpSnapshotApplyPlanner.GroupKey(row.adminUserId, row.remoteGroupId)
            val nodeKey = StarJumpSnapshotApplyPlanner.NodeKey(
                row.adminUserId, row.remoteGroupId, row.remoteNodeId
            )
            if (row.deviceId != deviceId ||
                !idPattern.matches(row.adminUserId) ||
                !idPattern.matches(row.remoteGroupId) ||
                !idPattern.matches(row.remoteNodeId) ||
                row.localProxyId <= 0L ||
                parentKey !in groupKeys ||
                !nodeKeys.add(nodeKey) ||
                !localProxyIds.add(row.localProxyId)
            ) {
                return StrictReadResult(false, null, null, "OWNERSHIP_NODE_MAP_INVALID")
            }
        }

        val membershipById = rows.proxyMemberships.associateBy { it.id }
        if (membershipById.size != rows.proxyMemberships.size ||
            membershipById.keys != localProxyIds
        ) {
            return StrictReadResult(false, null, null, "OWNERSHIP_PROXY_LOCAL_ROW_INVALID")
        }
        for (row in rows.nodes) {
            val expectedGroupId = localGroupByKey[
                StarJumpSnapshotApplyPlanner.GroupKey(row.adminUserId, row.remoteGroupId)
            ] ?: return StrictReadResult(false, null, null, "OWNERSHIP_NODE_PARENT_MISSING")
            if (membershipById[row.localProxyId]?.groupId != expectedGroupId) {
                return StrictReadResult(false, null, null, "OWNERSHIP_NODE_LOCAL_GROUP_MISMATCH")
            }
        }

        return StrictReadResult(
            ok = true,
            ownership = StarJumpSnapshotApplyPlanner.ExistingRemoteOwnership(
                groups = groupKeys,
                nodes = nodeKeys
            ),
            snapshot = OwnershipSnapshot(
                deviceId = deviceId,
                groups = rows.groups.toList(),
                nodes = rows.nodes.toList(),
                groupFlags = rows.groupFlags.toList(),
                proxyMemberships = rows.proxyMemberships.toList()
            ),
            errorCode = null
        )
    }
}
