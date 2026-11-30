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

    data class StrictReadResult(
        val ok: Boolean,
        val ownership: StarJumpSnapshotApplyPlanner.ExistingRemoteOwnership?,
        val errorCode: String?
    )

    private val idPattern = Regex("^[A-Za-z0-9_-]{1,80}$")
    private val devicePattern = Regex("^[A-Za-z0-9_-]{8,80}$")

    fun readAllStrict(deviceId: String): StrictReadResult {
        if (!devicePattern.matches(deviceId)) {
            return StrictReadResult(false, null, "INVALID_DEVICE_ID")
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
            return StrictReadResult(false, null, "INVALID_DEVICE_ID")
        }
        val rows = try {
            loadRows()
        } catch (_: Exception) {
            return StrictReadResult(false, null, "OWNERSHIP_STORE_UNAVAILABLE")
        }
        return decodeRowsStrict(deviceId, rows)
    }

    internal fun decodeRowsStrict(
        deviceId: String,
        rows: StarJumpRemoteOwnershipRows
    ): StrictReadResult {
        if (!devicePattern.matches(deviceId)) {
            return StrictReadResult(false, null, "INVALID_DEVICE_ID")
        }

        val groupKeys = LinkedHashSet<StarJumpSnapshotApplyPlanner.GroupKey>()
        val localGroupIds = HashSet<Long>()
        for (row in rows.groups) {
            if (row.deviceId != deviceId ||
                !idPattern.matches(row.adminUserId) ||
                !idPattern.matches(row.remoteGroupId) ||
                row.localGroupId <= 0L ||
                row.generation < 0L ||
                !groupKeys.add(
                    StarJumpSnapshotApplyPlanner.GroupKey(row.adminUserId, row.remoteGroupId)
                ) ||
                !localGroupIds.add(row.localGroupId)
            ) {
                return StrictReadResult(false, null, "OWNERSHIP_GROUP_MAP_INVALID")
            }
        }

        val nodeKeys = LinkedHashSet<StarJumpSnapshotApplyPlanner.NodeKey>()
        val localProxyIds = HashSet<Long>()
        val knownGroups = groupKeys
        for (row in rows.nodes) {
            val parent = StarJumpSnapshotApplyPlanner.GroupKey(row.adminUserId, row.remoteGroupId)
            if (row.deviceId != deviceId ||
                !idPattern.matches(row.adminUserId) ||
                !idPattern.matches(row.remoteGroupId) ||
                !idPattern.matches(row.remoteNodeId) ||
                row.localProxyId <= 0L ||
                parent !in knownGroups ||
                !nodeKeys.add(
                    StarJumpSnapshotApplyPlanner.NodeKey(
                        row.adminUserId, row.remoteGroupId, row.remoteNodeId
                    )
                ) ||
                !localProxyIds.add(row.localProxyId)
            ) {
                return StrictReadResult(false, null, "OWNERSHIP_NODE_MAP_INVALID")
            }
        }

        return StrictReadResult(
            ok = true,
            ownership = StarJumpSnapshotApplyPlanner.ExistingRemoteOwnership(
                groups = groupKeys,
                nodes = nodeKeys
            ),
            errorCode = null
        )
    }
}
