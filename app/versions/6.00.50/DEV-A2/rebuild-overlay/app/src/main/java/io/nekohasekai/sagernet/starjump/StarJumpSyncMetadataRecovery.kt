package io.nekohasekai.sagernet.starjump

/**
 * Backup-restore self-heal (confirmed policy B, 2026-12-01).
 *
 * Restoring an older profile resets `proxy_groups`/`proxy_entities`, which cascades the remote
 * mapping rows away, but the independent sync state / tombstone / ACK rows survive. A device in
 * that shape would compare a fresh snapshot against a stale applied generation (or stale H2
 * hash) and could refuse every sync.
 *
 * The recovery rule is deliberately narrow: **no remote mapping at all, but at least one piece of
 * sync metadata**. Only then is the metadata treated as leftover from a restore/reset and
 * cleared by the sync entry point. Local proxies, groups, rules and manual nodes are never
 * touched here.
 */
internal object StarJumpSyncMetadataRecovery {

    fun shouldRecover(
        groupMappings: Int,
        nodeMappings: Int,
        syncStates: Int,
        tombstones: Int,
        ackOutbox: Int
    ): Boolean {
        require(groupMappings >= 0 && nodeMappings >= 0 && syncStates >= 0 &&
            tombstones >= 0 && ackOutbox >= 0) { "RECOVERY_COUNT_INVALID" }
        val metadata = syncStates + tombstones + ackOutbox
        return groupMappings == 0 && nodeMappings == 0 && metadata > 0
    }
}
