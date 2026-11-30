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

    fun prepare(
        snapshot: StarJumpCatalogV2,
        deviceId: String,
        existing: StarJumpSnapshotApplyPlanner.ExistingRemoteOwnership
    ): StarJumpPreparedSnapshot {
        require(snapshot.applicable) { "STARJUMP_PREFLIGHT_INCOMPLETE_SNAPSHOT" }
        require(snapshot.catalogs.isNotEmpty()) { "STARJUMP_PREFLIGHT_EMPTY_ADMIN_SCOPE" }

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
        return StarJumpPreparedSnapshot(snapshot, plan, receipts)
    }
}
