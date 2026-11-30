package io.nekohasekai.sagernet.starjump

/**
 * Builds an immutable, in-memory plan for a complete remote snapshot.
 *
 * This class deliberately has no Room/Android dependency and performs no writes,
 * hashing, ACK submission, or tombstone cleanup. Existing ownership must be supplied
 * from explicit remote-map rows; local/manual rows are never inferred or modified.
 */
internal object StarJumpSnapshotApplyPlanner {

    data class GroupKey(val adminUserId: String, val remoteGroupId: String)
    data class NodeKey(val adminUserId: String, val remoteGroupId: String, val remoteNodeId: String)

    data class ExistingRemoteOwnership(
        val groups: Set<GroupKey>,
        val nodes: Set<NodeKey>
    )

    data class Scope(
        val deviceId: String,
        val adminUserIds: Set<String>
    )

    data class PlannedNode(
        val remote: StarJumpCatalogV2.RemoteNode,
        val bean: io.nekohasekai.sagernet.fmt.AbstractBean
    )

    data class PlannedGroup(
        val remote: StarJumpCatalogV2.RemoteGroup,
        val nodes: List<PlannedNode>
    )

    data class Plan(
        val deviceId: String,
        val adminUserIds: Set<String>,
        val generations: Map<String, Long>,
        val groups: List<PlannedGroup>,
        /** Existing remote mappings absent from this snapshot are retained, never deleted here. */
        val retainedExistingGroups: Set<GroupKey>,
        val retainedExistingNodes: Set<NodeKey>
    )

    internal fun protocolMatches(protocol: String, uri: String): Boolean {
        val scheme = uri.substringBefore("://").lowercase()
        return when (protocol.lowercase()) {
            "socks" -> scheme in setOf("socks", "socks4", "socks4a", "socks5")
            "socks4", "socks4a", "socks5" -> scheme == protocol.lowercase()
            "http", "https" -> scheme == protocol.lowercase()
            "vmess", "vless", "trojan", "trojan-go", "ss", "hysteria", "tuic", "anytls", "sn" ->
                scheme == protocol.lowercase()
            "hysteria2" -> scheme == "hysteria2" || scheme == "hy2"
            "naive" -> scheme.startsWith("naive+")
            else -> false
        }
    }

    private fun normalizedHost(value: String): String {
        val host = if (value.startsWith("[") && value.endsWith("]")) {
            value.substring(1, value.length - 1)
        } else {
            value
        }
        return host.lowercase()
    }

    fun build(
        snapshot: StarJumpCatalogV2,
        scope: Scope,
        existing: ExistingRemoteOwnership
    ): Plan {
        require(Regex("^[A-Za-z0-9_-]{8,80}$").matches(scope.deviceId)) {
            "STARJUMP_APPLY_INVALID_DEVICE_SCOPE"
        }
        require(scope.adminUserIds.isNotEmpty() &&
            scope.adminUserIds.all { Regex("^[A-Za-z0-9_-]{1,80}$").matches(it) }) {
            "STARJUMP_APPLY_INVALID_ADMIN_SCOPE"
        }
        require(snapshot.snapshotComplete && !snapshot.metadata.cardGroupsError &&
            snapshot.catalogs.all { catalog -> catalog.groups.all { it.nodesComplete } }) {
            "STARJUMP_APPLY_INCOMPLETE_SNAPSHOT"
        }

        val catalogsByAdmin = snapshot.catalogs.associateBy { it.adminUserId }
        require(catalogsByAdmin.size == snapshot.catalogs.size &&
            catalogsByAdmin.keys == scope.adminUserIds) {
            "STARJUMP_APPLY_ADMIN_SCOPE_MISMATCH"
        }
        require((snapshot.metadata.adminUserId == null || snapshot.metadata.adminUserId in scope.adminUserIds) &&
            snapshot.metadata.adminUserIds.toSet().all { it in scope.adminUserIds } &&
            snapshot.metadata.activeAdminUserIds.toSet().all { it in scope.adminUserIds } &&
            snapshot.metadata.expiredAdminUserIds.toSet().all { it in scope.adminUserIds } &&
            snapshot.metadata.freeAdminUserIds.toSet().all { it in scope.adminUserIds }) {
            "STARJUMP_APPLY_METADATA_SCOPE_MISMATCH"
        }

        val plannedGroups = ArrayList<PlannedGroup>()
        val incomingGroupKeys = HashSet<GroupKey>()
        val incomingNodeKeys = HashSet<NodeKey>()

        for (catalog in snapshot.catalogs) {
            val groupIds = HashSet<String>()
            for (group in catalog.groups) {
                require(group.adminUserId == catalog.adminUserId && groupIds.add(group.id)) {
                    "STARJUMP_APPLY_GROUP_IDENTITY_INVALID"
                }
                require(group.name.isNotBlank()) { "STARJUMP_APPLY_GROUP_METADATA_INVALID" }
                val groupKey = GroupKey(catalog.adminUserId, group.id)
                require(incomingGroupKeys.add(groupKey)) { "STARJUMP_APPLY_DUPLICATE_GROUP" }

                // Parse each group independently: node IDs are scoped by their parent group.
                val parsed = StarJumpRemoteNodeParser.parseAll(group.nodes)
                require(parsed.size == group.nodes.size) { "STARJUMP_APPLY_NODE_COUNT_MISMATCH" }
                val plannedNodes = parsed.map { item ->
                    val key = NodeKey(catalog.adminUserId, group.id, item.remote.id)
                    require(incomingNodeKeys.add(key)) { "STARJUMP_APPLY_DUPLICATE_NODE" }
                    require(
                        (item.remote.name == null || item.remote.name.isNotBlank()) &&
                        (item.remote.protocol == null || item.remote.protocol.isNotBlank()) &&
                        (item.remote.server == null || item.remote.server.isNotBlank()) &&
                        (item.remote.port == null || item.remote.port in 1..65535)
                    ) { "STARJUMP_APPLY_NODE_METADATA_INVALID" }
                    require(
                        (item.remote.protocol == null ||
                            protocolMatches(item.remote.protocol, item.remote.uri)) &&
                        (item.remote.server == null ||
                            normalizedHost(item.remote.server) == normalizedHost(item.bean.serverAddress)) &&
                        (item.remote.port == null || item.remote.port == item.bean.serverPort)
                    ) { "STARJUMP_APPLY_NODE_URI_METADATA_MISMATCH" }
                    PlannedNode(item.remote, item.bean)
                }
                plannedGroups += PlannedGroup(group, plannedNodes)
            }
        }

        // Keep absent remote mappings untouched in this phase. No delete/cleanup operation
        // is represented in Plan; H3 cleanup remains separately blocked.
        val retainedGroups = existing.groups.filterTo(LinkedHashSet()) {
            it.adminUserId in scope.adminUserIds && it !in incomingGroupKeys
        }
        val retainedNodes = existing.nodes.filterTo(LinkedHashSet()) {
            it.adminUserId in scope.adminUserIds && it !in incomingNodeKeys
        }

        return Plan(
            deviceId = scope.deviceId,
            adminUserIds = scope.adminUserIds.toSet(),
            generations = snapshot.catalogs.associate { it.adminUserId to it.generation },
            groups = plannedGroups.toList(),
            retainedExistingGroups = retainedGroups,
            retainedExistingNodes = retainedNodes
        )
    }
}
