package io.nekohasekai.sagernet.starjump

import io.nekohasekai.sagernet.database.StarJumpAdminSyncStateEntity

/**
 * How one H2 receipt lands in `starjump_admin_sync_state`.
 *
 * REPLAYED means the row already carried exactly this generation, snapshot hash and
 * canonicalization version, so nothing is rewritten.
 */
internal enum class StarJumpH2Write {
    INSERTED,
    UPDATED,
    REPLAYED
}

/**
 * Narrow seam over `starjump_admin_sync_state`, so the H2 writer is testable without Room.
 *
 * Implementations must keep [persist] atomic with respect to [current]: the receipt may only
 * move forward in generation, and a same-generation replay must match hash and version exactly.
 */
internal interface StarJumpH2ReceiptStore {
    fun current(deviceId: String, adminUserId: String): StarJumpAdminSyncStateEntity?

    /**
     * Persists one receipt inside the caller's transaction. [allowVersionUpgrade] is set only
     * for a same-generation canonicalization-version change while the H1 profile is unfrozen;
     * every other conflict must still fail closed.
     */
    fun persist(row: StarJumpAdminSyncStateEntity, allowVersionUpgrade: Boolean): StarJumpH2Write
}

/**
 * Persists the H2 applied-generation evidence that a later ACK sender reads as
 * `applied_generations[]` (admin id, generation, snapshot hash).
 *
 * The evidence comes from the [StarJumpCatalogPreflight] H1 receipts, never from a hash
 * computed here. The caller must run [classify] and [persist] inside the same transaction as
 * the snapshot apply, so a conflict leaves last-known-good untouched instead of half-committing
 * a newer generation.
 */
internal class StarJumpH2ReceiptWriter(
    private val store: StarJumpH2ReceiptStore,
    /**
     * While the bilateral H1 profile is unfrozen, a same-generation canonicalization-version
     * change is accepted as a protocol upgrade instead of blocking that generation forever.
     * Freeze the profile and turn this off before any ACK sender ships.
     */
    private val preFreezeVersionUpgrade: Boolean = true,
    private val clock: () -> Long = { System.currentTimeMillis() }
) {

    /** One validated receipt plus what the write is expected to do to the existing row. */
    data class Targeting(
        val adminUserId: String,
        val receipt: StarJumpPreparedAdminReceipt,
        val expected: StarJumpH2Write,
        val allowVersionUpgrade: Boolean
    )

    data class Write(
        val adminUserId: String,
        val generation: Long,
        val snapshotHash: String,
        val canonicalizationVersion: Int,
        val result: StarJumpH2Write
    )

    /**
     * Validate the receipt set and decide, for every administrator, whether the row is new,
     * stale or an exact replay. Reads only; throws before any write when the snapshot must be
     * refused (generation rollback or same-generation hash conflict).
     */
    fun classify(prepared: StarJumpPreparedSnapshot): List<Targeting> {
        val plan = prepared.plan
        val receipts = prepared.h1Receipts
        val admins = plan.adminUserIds.sorted()

        // Validate the whole receipt set before writing any row, so a malformed snapshot
        // cannot commit a subset of administrators.
        require(receipts.keys == admins.toSet()) { "H2_RECEIPT_SCOPE_MISMATCH" }
        for (adminId in admins) {
            val receipt = receipts.getValue(adminId)
            require(receipt.adminUserId == adminId) { "H2_RECEIPT_ADMIN_MISMATCH" }
            require(receipt.generation == plan.generations[adminId]) {
                "H2_RECEIPT_GENERATION_MISMATCH"
            }
            require(Regex("^[a-f0-9]{64}$").matches(receipt.snapshotHash)) {
                "H2_RECEIPT_HASH_INVALID"
            }
            require(receipt.canonicalizationVersion > 0) { "H2_RECEIPT_VERSION_REQUIRED" }
        }

        return admins.map { adminId ->
            val receipt = receipts.getValue(adminId)
            val current = store.current(plan.deviceId, adminId)
            val expected = classify(current, receipt)
            val versionUpgrade = expected == StarJumpH2Write.UPDATED &&
                current != null &&
                current.appliedGeneration == receipt.generation
            Targeting(adminId, receipt, expected, versionUpgrade)
        }
    }

    fun persist(prepared: StarJumpPreparedSnapshot, targeting: List<Targeting>): List<Write> {
        val deviceId = prepared.plan.deviceId
        val at = clock()
        val writes = ArrayList<Write>(targeting.size)
        for (item in targeting) {
            val receipt = item.receipt
            if (item.expected == StarJumpH2Write.REPLAYED) {
                writes += Write(
                    item.adminUserId, receipt.generation, receipt.snapshotHash,
                    receipt.canonicalizationVersion, StarJumpH2Write.REPLAYED
                )
                continue
            }
            val row = StarJumpAdminSyncStateEntity(
                deviceId = deviceId,
                adminUserId = item.adminUserId,
                appliedGeneration = receipt.generation,
                snapshotHash = receipt.snapshotHash,
                canonicalizationVersion = receipt.canonicalizationVersion,
                appliedAt = at,
                updatedAt = at
            )
            val stored = store.persist(row, item.allowVersionUpgrade)
            check(stored == item.expected) { "H2_RECEIPT_WRITE_MISMATCH" }
            writes += Write(
                item.adminUserId, receipt.generation, receipt.snapshotHash,
                receipt.canonicalizationVersion, stored
            )
        }
        return writes
    }

    fun write(prepared: StarJumpPreparedSnapshot): List<Write> =
        persist(prepared, classify(prepared))

    /**
     * Mirrors the atomic guard in `StarJumpDynamicCatalogDao.persistAppliedGenerationReceipt`.
     * The adapter re-checks it inside the write; this pass makes the refusal explicit and
     * testable without Room.
     */
    private fun classify(
        current: StarJumpAdminSyncStateEntity?,
        receipt: StarJumpPreparedAdminReceipt
    ): StarJumpH2Write {
        if (current == null) return StarJumpH2Write.INSERTED
        check(receipt.generation >= current.appliedGeneration) { "H2_GENERATION_ROLLBACK" }
        if (receipt.generation == current.appliedGeneration) {
            if (current.snapshotHash == receipt.snapshotHash &&
                current.canonicalizationVersion == receipt.canonicalizationVersion
            ) {
                return StarJumpH2Write.REPLAYED
            }
            val versionAdvanced = current.canonicalizationVersion != null &&
                current.canonicalizationVersion != receipt.canonicalizationVersion
            check(versionAdvanced && preFreezeVersionUpgrade) { "H2_RECEIPT_HASH_CONFLICT" }
            return StarJumpH2Write.UPDATED
        }
        return StarJumpH2Write.UPDATED
    }
}

/**
 * One atomic snapshot commit.
 *
 * Order: classify the H2 receipts (may refuse the snapshot), write mappings and local rows,
 * persist the receipts, then book the 24h tombstone evidence. The Room adapter runs the whole
 * [commit] in a single transaction, so a receipt refusal leaves last-known-good untouched
 * because nothing was written yet, and a late failure rolls the mapping writes back. Nothing
 * here sends an ACK; the sender reads the committed receipts later.
 */
internal class StarJumpCatalogCommit(
    private val applier: StarJumpCatalogApplier,
    private val receipts: StarJumpH2ReceiptWriter,
    private val tombstones: StarJumpTombstoneBookkeeper,
    private val clock: () -> Long = { System.currentTimeMillis() }
) {

    data class Result(
        val apply: StarJumpCatalogApplier.Outcome,
        val h2Writes: List<StarJumpH2ReceiptWriter.Write>,
        val tombstones: StarJumpTombstoneBookkeeper.Report
    )

    fun commit(prepared: StarJumpPreparedSnapshot): Result {
        val plan = prepared.plan
        require(plan.deviceId.isNotBlank()) { "CATALOG_COMMIT_DEVICE_ID_REQUIRED" }
        val targeting = receipts.classify(prepared)
        val applied = applier.apply(plan)
        val writes = receipts.persist(prepared, targeting)
        val booking = tombstones.book(prepared, clock())
        return Result(applied, writes, booking)
    }
}
