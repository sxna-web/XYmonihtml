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
        val apply = StarJumpRoomCatalogApply(db)
        val local = StarJumpLocalRoomStores(db)
        return StarJumpCatalogSyncRun.execute(
            prepared = prepared,
            rejection = null,
            commit = { preparedSnapshot -> apply.commit(preparedSnapshot, local, local, clock) },
            cleanup = { deviceId -> apply.cleanupTombstones(deviceId, clock) }
        )
    }
}
