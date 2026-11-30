package io.nekohasekai.sagernet.starjump

/**
 * Immutable result of all in-memory validation required before any Room write.
 *
 * The snapshot, planner result and H1 receipts are produced together so callers
 * cannot accidentally hash one catalog and apply a different plan.
 */
internal class StarJumpPreparedSnapshot internal constructor(
    val snapshot: StarJumpCatalogV2,
    val plan: StarJumpSnapshotApplyPlanner.Plan,
    val ownershipSnapshot: StarJumpRemoteOwnershipStore.OwnershipSnapshot?,
    receipts: Map<String, StarJumpPreparedAdminReceipt>
) {
    val h1Receipts: Map<String, StarJumpPreparedAdminReceipt> = receipts.toMap()
}

internal class StarJumpPreparedAdminReceipt(
    val adminUserId: String,
    val generation: Long,
    val canonicalizationVersion: Int,
    val snapshotHash: String,
    canonicalBytes: ByteArray
) {
    private val bytes = canonicalBytes.copyOf()

    fun canonicalBytes(): ByteArray = bytes.copyOf()
}

/**
 * Side-effect-free preflight. It does not read Room, write Room, submit ACKs,
 * create tombstone cleanup jobs, or delete any local data.
 *
 * The caller must build ExistingRemoteOwnership only from explicit remote map rows.
 */
internal object StarJumpCatalogPreflight {

    /**
     * Worker49 builds catalog keys from active entitlement admins, expired entitlement
     * admins and FREE-grant admins. Its admin_user_ids field is the active-admin list.
     * Require those independent response views to close over exactly the returned catalogs.
     */
    private fun validateMetadataScope(snapshot: StarJumpCatalogV2, credentialAdminIds: Set<String>) {
        val catalogIds = snapshot.catalogs.map { it.adminUserId }
        val catalogSet = catalogIds.toSet()
        require(catalogIds.size == catalogSet.size) {
            "STARJUMP_PREFLIGHT_DUPLICATE_CATALOG_ADMIN"
        }

        val metadata = snapshot.metadata
        val active = metadata.activeAdminUserIds
        val expired = metadata.expiredAdminUserIds
        val free = metadata.freeAdminUserIds
        require(credentialAdminIds.all { Regex("^[A-Za-z0-9_-]{1,80}$").matches(it) }) {
            "STARJUMP_PREFLIGHT_CREDENTIAL_ADMIN_IDS_INVALID"
        }
        require((active + expired).all { it in credentialAdminIds }) {
            "STARJUMP_PREFLIGHT_ENTITLEMENT_ADMIN_NOT_BACKED_BY_LOCAL_CREDENTIAL"
        }

        fun validateList(label: String, ids: List<String>) {
            require(ids.size == ids.toSet().size &&
                ids.all { Regex("^[A-Za-z0-9_-]{1,80}$").matches(it) }) {
                "STARJUMP_PREFLIGHT_METADATA_IDS_INVALID_" + label
            }
        }
        validateList("ADMIN", metadata.adminUserIds)
        validateList("ACTIVE", active)
        validateList("EXPIRED", expired)
        validateList("FREE", free)

        require(metadata.adminUserIds.toSet() == active.toSet()) {
            "STARJUMP_PREFLIGHT_ACTIVE_ADMIN_METADATA_MISMATCH"
        }
        require((active + expired + free).toSet() == catalogSet) {
            "STARJUMP_PREFLIGHT_CATALOG_METADATA_SCOPE_MISMATCH"
        }
        require(if (active.isEmpty()) metadata.adminUserId == null
            else metadata.adminUserId != null && metadata.adminUserId in active) {
            "STARJUMP_PREFLIGHT_PRIMARY_ADMIN_METADATA_MISMATCH"
        }

        val activeEntitlements = metadata.entitlements
        val expiredEntitlements = metadata.expiredEntitlements
        require(activeEntitlements.all { it.adminUserId in active }) {
            "STARJUMP_PREFLIGHT_ACTIVE_ENTITLEMENT_SCOPE_MISMATCH"
        }
        require(expiredEntitlements.all { it.adminUserId in expired }) {
            "STARJUMP_PREFLIGHT_EXPIRED_ENTITLEMENT_SCOPE_MISMATCH"
        }
        val entitlementIds = activeEntitlements.map { it.id } + expiredEntitlements.map { it.id }
        require(entitlementIds.size == entitlementIds.toSet().size) {
            "STARJUMP_PREFLIGHT_DUPLICATE_ENTITLEMENT_ID"
        }
        require(activeEntitlements.map { it.adminUserId }.toSet() == active.toSet() &&
            expiredEntitlements.map { it.adminUserId }.toSet() == expired.toSet()) {
            "STARJUMP_PREFLIGHT_ENTITLEMENT_ADMIN_METADATA_MISMATCH"
        }
    }

    fun prepare(
        snapshot: StarJumpCatalogV2,
        deviceId: String,
        existing: StarJumpSnapshotApplyPlanner.ExistingRemoteOwnership,
        credentialAdminIds: Set<String>,
        ownershipSnapshot: StarJumpRemoteOwnershipStore.OwnershipSnapshot? = null
    ): StarJumpPreparedSnapshot {
        require(snapshot.applicable) { "STARJUMP_PREFLIGHT_INCOMPLETE_SNAPSHOT" }
        require(snapshot.catalogs.isNotEmpty()) { "STARJUMP_PREFLIGHT_EMPTY_ADMIN_SCOPE" }
        validateMetadataScope(snapshot, credentialAdminIds)
        ownershipSnapshot?.let { ownership ->
            require(ownership.deviceId == deviceId) {
                "STARJUMP_PREFLIGHT_OWNERSHIP_DEVICE_MISMATCH"
            }
            val rowGroupKeys = ownership.groups.map {
                StarJumpSnapshotApplyPlanner.GroupKey(it.adminUserId, it.remoteGroupId)
            }.toSet()
            val rowNodeKeys = ownership.nodes.map {
                StarJumpSnapshotApplyPlanner.NodeKey(it.adminUserId, it.remoteGroupId, it.remoteNodeId)
            }.toSet()
            require(rowGroupKeys == existing.groups && rowNodeKeys == existing.nodes) {
                "STARJUMP_PREFLIGHT_OWNERSHIP_KEYS_MISMATCH"
            }
        }

        val adminIds = snapshot.catalogs.map { it.adminUserId }.toSet()
        val plan = StarJumpSnapshotApplyPlanner.build(
            snapshot = snapshot,
            scope = StarJumpSnapshotApplyPlanner.Scope(deviceId, adminIds),
            existing = existing
        )

        val receipts = LinkedHashMap<String, StarJumpPreparedAdminReceipt>()
        for (adminId in plan.adminUserIds.sorted()) {
            val generation = plan.generations[adminId]
                ?: error("STARJUMP_PREFLIGHT_GENERATION_MISSING")
            val plannedGroups = plan.groups
                .asSequence()
                .filter { it.remote.adminUserId == adminId }
                .map { it.remote }
                .toList()
            val catalog = StarJumpCatalogV2.AdminCatalog(
                adminUserId = adminId,
                generation = generation,
                groups = plannedGroups
            )
            val bytes = StarJumpH1Canonicalizer.canonicalBytes(catalog)
            val hash = StarJumpH1Canonicalizer.sha256Hex(bytes)
            check(Regex("^[a-f0-9]{64}$").matches(hash)) {
                "STARJUMP_PREFLIGHT_H1_HASH_INVALID"
            }
            receipts[adminId] = StarJumpPreparedAdminReceipt(
                adminUserId = adminId,
                generation = generation,
                canonicalizationVersion = 1,
                snapshotHash = hash,
                canonicalBytes = bytes
            )
        }

        check(receipts.keys == plan.adminUserIds) {
            "STARJUMP_PREFLIGHT_H1_ADMIN_SCOPE_MISMATCH"
        }
        return StarJumpPreparedSnapshot(snapshot, plan, ownershipSnapshot, receipts)
    }
}
