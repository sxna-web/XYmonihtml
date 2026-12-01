package io.nekohasekai.sagernet.starjump

import io.nekohasekai.sagernet.database.SagerDatabase

/**
 * Room binding of [StarJumpCatalogSyncRun]: commit one prepared snapshot, then run the 24h
 * cleanup. Each stage keeps its own Room transaction (see StarJumpRoomCatalogApply), so a
 * cleanup failure after a successful commit can be retried without re-applying anything.
 *
 * This is the only production entry point that writes a catalog; it deliberately has no
 * network ACK sending and no UI/receiver side effects.
 */
internal object StarJumpRoomCatalogSync {

    fun run(
        db: SagerDatabase,
        prepared: StarJumpPreparedSnapshot,
        clock: () -> Long = { System.currentTimeMillis() }
    ): StarJumpCatalogSyncRun.Outcome {
        // A restored/reset profile leaves sync metadata without mappings; clear it before the
        // snapshot is compared against a stale generation. Never touches proxies or groups.
        recoverRestoredProfile(db, prepared.plan.deviceId)
        val apply = StarJumpRoomCatalogApply(db)
        val local = StarJumpLocalRoomStores(db)
        return StarJumpCatalogSyncRun.execute(
            prepared = prepared,
            rejection = null,
            commit = { preparedSnapshot -> apply.commit(preparedSnapshot, local, local, clock) },
            cleanup = { deviceId -> apply.cleanupTombstones(deviceId, clock) }
        )
    }

    /**
     * Policy B self-heal. Returns true when leftover metadata was cleared. The counts are
     * re-read inside the transaction so a concurrent apply cannot lose its fresh state.
     */
    fun recoverRestoredProfile(db: SagerDatabase, deviceId: String): Boolean {
        val dao = db.starJumpDynamicCatalogDao()
        fun shouldRecover() = StarJumpSyncMetadataRecovery.shouldRecover(
            groupMappings = dao.groupMapCount(deviceId),
            nodeMappings = dao.nodeMapCount(deviceId),
            syncStates = dao.syncStateCount(deviceId),
            tombstones = dao.tombstoneCount(deviceId),
            ackOutbox = dao.ackOutboxCount(deviceId)
        )
        if (!shouldRecover()) return false
        var recovered = false
        db.runInTransaction(Runnable {
            if (!shouldRecover()) return@Runnable
            dao.deleteTombstones(deviceId)
            dao.deleteAckOutbox(deviceId)
            dao.deleteSyncStates(deviceId)
            recovered = true
        })
        return recovered
    }
}
