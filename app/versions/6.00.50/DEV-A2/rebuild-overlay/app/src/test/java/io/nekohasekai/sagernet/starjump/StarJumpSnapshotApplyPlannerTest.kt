package io.nekohasekai.sagernet.starjump

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class StarJumpSnapshotApplyPlannerTest {

    private val admin = "admin_01"
    private val device = "device_0001"

    private fun node(id: String, uri: String = "socks5://127.0.0.1:1080#$id") =
        StarJumpCatalogV2.RemoteNode(id, null, id, "socks", "127.0.0.1", 1080, uri, null)

    private fun workerNode(protocol: String, server: String, port: Int, uri: String) =
        StarJumpCatalogV2.RemoteNode(
            "node_01", null, "node_01", protocol, server, port, uri, null
        )

    private fun snapshot(
        groups: List<StarJumpCatalogV2.RemoteGroup> = listOf(group()),
        adminId: String = admin,
        complete: Boolean = true
    ): StarJumpCatalogV2 {
        val catalog = StarJumpCatalogV2.AdminCatalog(adminId, 7, groups)
        val metadata = StarJumpCatalogV2.Metadata(
            entitled = true,
            adminUserId = adminId,
            adminUserIds = listOf(adminId),
            activeAdminUserIds = listOf(adminId),
            expiredAdminUserIds = emptyList(),
            freeAdminUserIds = emptyList(),
            entitlements = emptyList(),
            expiredEntitlements = emptyList(),
            cardGroupsReady = true,
            cardGroupsError = false
        )
        return StarJumpCatalogV2(100, complete, listOf(catalog), emptyList(), metadata)
    }

    private fun group(
        id: String = "group_01",
        nodes: List<StarJumpCatalogV2.RemoteNode> = listOf(node("node_01"))
    ) = StarJumpCatalogV2.RemoteGroup(
        id, admin, "Group", "assigned", true, false,
        emptyList(), listOf("ent_01"), nodes, true
    )

    private fun build(
        data: StarJumpCatalogV2,
        admins: Set<String> = setOf(admin),
        existing: StarJumpSnapshotApplyPlanner.ExistingRemoteOwnership =
            StarJumpSnapshotApplyPlanner.ExistingRemoteOwnership(emptySet(), emptySet())
    ) = StarJumpSnapshotApplyPlanner.build(
        data, StarJumpSnapshotApplyPlanner.Scope(device, admins), existing
    )

    @Test
    fun recognizesWorkerCoreProtocolSchemeVectorsWithoutNativeParserExecution() {
        val vectors = listOf(
            "vless" to "vless://00000000-0000-0000-0000-000000000001@node.example:443",
            "vmess" to "vmess://eyJhZGQiOiJub2RlLmV4YW1wbGUiLCJwb3J0IjoiNDQzIn0=",
            "trojan" to "trojan://password@node.example:443",
            "ss" to "ss://YWVzLTEyOC1nY206cGFzc3dvcmQ=@node.example:8388"
        )
        vectors.forEach { (protocol, uri) ->
            assertTrue(StarJumpSnapshotApplyPlanner.protocolMatches(protocol, uri))
        }
    }

    @Test
    fun rejectsCrossProtocolCoreSchemeVectors() {
        val protocols = listOf("vless", "vmess", "trojan", "ss")
        val schemes = listOf("vless", "vmess", "trojan", "ss")
        protocols.forEach { protocol ->
            schemes.filter { it != protocol }.forEach { scheme ->
                assertTrue(
                    "Expected $protocol to reject $scheme://",
                    !StarJumpSnapshotApplyPlanner.protocolMatches(protocol, "$scheme://opaque")
                )
            }
        }
    }

    @Test
    fun buildsCompleteInMemoryPlanAndOneBeanPerNode() {
        val plan = build(snapshot())
        assertEquals(7L, plan.generations[admin])
        assertEquals(1, plan.groups.size)
        assertEquals(1, plan.groups.single().nodes.size)
        assertEquals("node_01", plan.groups.single().nodes.single().remote.id)
    }

    @Test(expected = IllegalArgumentException::class)
    fun rejectsCatalogOutsideExplicitAdminScope() {
        build(snapshot(adminId = "admin_02"))
    }

    @Test(expected = IllegalArgumentException::class)
    fun rejectsIncompleteSnapshotAsWhole() {
        build(snapshot(complete = false))
    }

    @Test(expected = IllegalArgumentException::class)
    fun rejectsAnyInvalidNodeBeforeProducingPlan() {
        build(snapshot(groups = listOf(group(nodes = listOf(
            node("node_01"),
            node("node_02", "unsupported://opaque")
        )))))
    }

    @Test(expected = IllegalArgumentException::class)
    fun rejectsServerMetadataThatDisagreesWithParsedUri() {
        val inconsistent = node("node_01", "socks5://192.0.2.10:1080#node_01")
        build(snapshot(groups = listOf(group(nodes = listOf(inconsistent)))))
    }

    @Test(expected = IllegalArgumentException::class)
    fun rejectsProtocolMetadataThatDisagreesWithUriScheme() {
        val inconsistent = node("node_01", "trojan://password@127.0.0.1:1080#node_01")
        build(snapshot(groups = listOf(group(nodes = listOf(inconsistent)))))
    }

    @Test(expected = IllegalArgumentException::class)
    fun rejectsHttpAndHttpsProtocolMetadataCrossMismatch() {
        val inconsistent = node("node_01", "https://127.0.0.1:1080#node_01")
            .copy(protocol = "http")
        build(snapshot(groups = listOf(group(nodes = listOf(inconsistent)))))
    }

    @Test(expected = IllegalArgumentException::class)
    fun rejectsSpecificSocksProtocolAliasMismatch() {
        val inconsistent = StarJumpCatalogV2.RemoteNode(
            "node_01", null, "node_01", "socks5", "127.0.0.1", 1080,
            "socks4://127.0.0.1:1080#node_01", null
        )
        build(snapshot(groups = listOf(group(nodes = listOf(inconsistent)))))
    }

    @Test(expected = IllegalArgumentException::class)
    fun rejectsPortMetadataThatDisagreesWithParsedUri() {
        val inconsistent = node("node_01", "socks5://127.0.0.1:1081#node_01")
        build(snapshot(groups = listOf(group(nodes = listOf(inconsistent)))))
    }

    @Test(expected = IllegalArgumentException::class)
    fun rejectsDuplicateNodeIdentityWithinGroup() {
        build(snapshot(groups = listOf(group(nodes = listOf(
            node("node_01"),
            node("node_01", "socks5://127.0.0.1:1081#duplicate")
        )))))
    }

    @Test
    fun retainsAbsentRemoteMappingsAndDoesNotCreateDeleteOperations() {
        val oldGroup = StarJumpSnapshotApplyPlanner.GroupKey(admin, "old_group")
        val oldNode = StarJumpSnapshotApplyPlanner.NodeKey(admin, "old_group", "old_node")
        val foreignGroup = StarJumpSnapshotApplyPlanner.GroupKey("other_admin", "keep")
        val plan = build(
            snapshot(),
            existing = StarJumpSnapshotApplyPlanner.ExistingRemoteOwnership(
                setOf(oldGroup, foreignGroup), setOf(oldNode)
            )
        )
        assertTrue(oldGroup in plan.retainedExistingGroups)
        assertTrue(oldNode in plan.retainedExistingNodes)
        assertEquals(setOf(oldGroup), plan.retainedExistingGroups)
        assertEquals(setOf(oldNode), plan.retainedExistingNodes)
    }
}
