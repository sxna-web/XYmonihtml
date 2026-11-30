package io.nekohasekai.sagernet.starjump

import io.nekohasekai.sagernet.database.StarJumpRemoteGroupMapEntity
import io.nekohasekai.sagernet.database.StarJumpRemoteNodeMapEntity
import io.nekohasekai.sagernet.database.StarJumpRemoteGroupFlagsRow
import io.nekohasekai.sagernet.database.StarJumpRemoteProxyMembershipRow
import io.nekohasekai.sagernet.database.StarJumpRemoteOwnershipRows
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test

class StarJumpRemoteOwnershipStoreTest {

    private val device = "device_12345678"
    private val admin = "admin_26"

    private fun group(
        deviceId: String = device,
        adminId: String = admin,
        remoteGroupId: String = "group_1",
        localGroupId: Long = 10L
    ) = StarJumpRemoteGroupMapEntity(
        deviceId = deviceId,
        adminUserId = adminId,
        remoteGroupId = remoteGroupId,
        localGroupId = localGroupId,
        mode = "card",
        name = "主线路",
        cardIdsJson = "[]",
        entitlementIdsJson = "[]",
        generation = 7L,
        updatedAt = 100L
    )

    private fun node(
        deviceId: String = device,
        adminId: String = admin,
        remoteGroupId: String = "group_1",
        remoteNodeId: String = "node_1",
        localProxyId: Long = 20L
    ) = StarJumpRemoteNodeMapEntity(
        deviceId = deviceId,
        adminUserId = adminId,
        remoteGroupId = remoteGroupId,
        remoteNodeId = remoteNodeId,
        localProxyId = localProxyId,
        sourceName = "源一",
        updatedAt = 100L
    )

    private fun rows(
        groups: List<StarJumpRemoteGroupMapEntity> = listOf(group()),
        nodes: List<StarJumpRemoteNodeMapEntity> = listOf(node()),
        groupFlags: List<StarJumpRemoteGroupFlagsRow> = groups.map {
            StarJumpRemoteGroupFlagsRow(it.localGroupId, true, false)
        },
        proxyMemberships: List<StarJumpRemoteProxyMembershipRow> = nodes.map { n ->
            val parent = groups.firstOrNull {
                it.deviceId == n.deviceId && it.adminUserId == n.adminUserId &&
                    it.remoteGroupId == n.remoteGroupId
            }
            StarJumpRemoteProxyMembershipRow(n.localProxyId, parent?.localGroupId ?: 10L)
        }
    ) = StarJumpRemoteOwnershipRows(groups, nodes, groupFlags, proxyMemberships)

    @Test
    fun strictReadReturnsOnlyExplicitRemoteMapKeys() {
        val result = StarJumpRemoteOwnershipStore.decodeRowsStrict(device, rows())
        assertTrue(result.ok)
        val ownership = assertNotNullAndGet(result.ownership)
        assertNotNull(result.snapshot)
        assertEquals(device, result.snapshot!!.deviceId)
        assertEquals(10L, result.snapshot!!.groups.single().localGroupId)
        assertEquals(20L, result.snapshot!!.nodes.single().localProxyId)
        assertEquals(
            setOf(StarJumpSnapshotApplyPlanner.GroupKey(admin, "group_1")),
            ownership.groups
        )
        assertEquals(
            setOf(StarJumpSnapshotApplyPlanner.NodeKey(admin, "group_1", "node_1")),
            ownership.nodes
        )
    }

    @Test
    fun strictReadAllowsAnActuallyEmptyOwnershipProjection() {
        val result = StarJumpRemoteOwnershipStore.decodeRowsStrict(
            device,
            rows(groups = emptyList(), nodes = emptyList())
        )
        assertTrue(result.ok)
        val ownership = assertNotNullAndGet(result.ownership)
        assertTrue(ownership.groups.isEmpty())
        assertTrue(ownership.nodes.isEmpty())
    }

    @Test
    fun daoFailureIsNotConvertedIntoEmptyOwnership() {
        val result = StarJumpRemoteOwnershipStore.readRowsStrict(device) {
            error("database unavailable")
        }
        assertFalse(result.ok)
        assertEquals("OWNERSHIP_STORE_UNAVAILABLE", result.errorCode)
        assertEquals(null, result.ownership)
    }

    @Test
    fun invalidDeviceIsRejectedBeforeDaoRead() {
        var called = false
        val result = StarJumpRemoteOwnershipStore.readRowsStrict("bad") {
            called = true
            rows()
        }
        assertFalse(result.ok)
        assertEquals("INVALID_DEVICE_ID", result.errorCode)
        assertFalse(called)
    }

    @Test
    fun rowsFromAnotherDeviceAreRejected() {
        val result = StarJumpRemoteOwnershipStore.decodeRowsStrict(
            device,
            rows(groups = listOf(group(deviceId = "device_other")))
        )
        assertFalse(result.ok)
        assertEquals("OWNERSHIP_GROUP_MAP_INVALID", result.errorCode)
    }

    @Test
    fun orphanNodeMappingIsRejectedInsteadOfClaimed() {
        val result = StarJumpRemoteOwnershipStore.decodeRowsStrict(
            device,
            rows(groups = emptyList(), nodes = listOf(node()))
        )
        assertFalse(result.ok)
        assertEquals("OWNERSHIP_NODE_MAP_INVALID", result.errorCode)
    }

    @Test
    fun invalidOrDuplicateLocalOwnershipIdsAreRejected() {
        val duplicateLocalGroupIds = rows(
            groups = listOf(
                group(remoteGroupId = "group_1", localGroupId = 10L),
                group(remoteGroupId = "group_2", localGroupId = 10L)
            ),
            nodes = emptyList()
        )
        val groupResult = StarJumpRemoteOwnershipStore.decodeRowsStrict(device, duplicateLocalGroupIds)
        assertFalse(groupResult.ok)
        assertEquals("OWNERSHIP_GROUP_MAP_INVALID", groupResult.errorCode)

        val duplicateLocalProxyIds = rows(
            nodes = listOf(
                node(remoteNodeId = "node_1", localProxyId = 20L),
                node(remoteNodeId = "node_2", localProxyId = 20L)
            )
        )
        val nodeResult = StarJumpRemoteOwnershipStore.decodeRowsStrict(device, duplicateLocalProxyIds)
        assertFalse(nodeResult.ok)
        assertEquals("OWNERSHIP_NODE_MAP_INVALID", nodeResult.errorCode)
    }

    private fun assertNotNullAndGet(
        value: StarJumpSnapshotApplyPlanner.ExistingRemoteOwnership?
    ): StarJumpSnapshotApplyPlanner.ExistingRemoteOwnership {
        assertNotNull(value)
        return value!!
    }
    @Test
    fun strictReadRejectsGroupRowsWithoutRemoteMarkerOrWithBuiltInMarker() {
        val missingRemoteMarker = rows(
            groupFlags = listOf(StarJumpRemoteGroupFlagsRow(10L, false, false))
        )
        val first = StarJumpRemoteOwnershipStore.decodeRowsStrict(device, missingRemoteMarker)
        assertFalse(first.ok)
        assertEquals("OWNERSHIP_GROUP_LOCAL_ROW_INVALID", first.errorCode)

        val builtIn = rows(
            groupFlags = listOf(StarJumpRemoteGroupFlagsRow(10L, true, true))
        )
        val second = StarJumpRemoteOwnershipStore.decodeRowsStrict(device, builtIn)
        assertFalse(second.ok)
        assertEquals("OWNERSHIP_GROUP_LOCAL_ROW_INVALID", second.errorCode)
    }

    @Test
    fun strictReadRejectsMissingLocalGroupProjection() {
        val result = StarJumpRemoteOwnershipStore.decodeRowsStrict(
            device,
            rows(groupFlags = emptyList())
        )
        assertFalse(result.ok)
        assertEquals("OWNERSHIP_GROUP_LOCAL_ROW_INVALID", result.errorCode)
    }

    @Test
    fun strictReadRejectsProxyMappedToDifferentLocalGroup() {
        val result = StarJumpRemoteOwnershipStore.decodeRowsStrict(
            device,
            rows(proxyMemberships = listOf(StarJumpRemoteProxyMembershipRow(20L, 999L)))
        )
        assertFalse(result.ok)
        assertEquals("OWNERSHIP_NODE_LOCAL_GROUP_MISMATCH", result.errorCode)
    }

    @Test
    fun strictReadRejectsMissingLocalProxyProjection() {
        val result = StarJumpRemoteOwnershipStore.decodeRowsStrict(
            device,
            rows(proxyMemberships = emptyList())
        )
        assertFalse(result.ok)
        assertEquals("OWNERSHIP_PROXY_LOCAL_ROW_INVALID", result.errorCode)
    }

}
