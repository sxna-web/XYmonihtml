package io.nekohasekai.sagernet.starjump

/**
 * What the main process has to redraw after the `:bg` process committed a snapshot.
 *
 * Only group ids are carried: the main process re-reads the rows itself, so the broadcast never
 * transports node payloads, tokens or admin identities. `removed` means the local group row was
 * deleted by the 24h cleanup; a group that merely lost its remote mapping keeps its row and is
 * only "touched".
 */
internal object StarJumpCatalogRefreshPlan {

    data class Plan(
        val removedGroupIds: List<Long>,
        val touchedGroupIds: List<Long>
    ) {
        val isEmpty: Boolean get() = removedGroupIds.isEmpty() && touchedGroupIds.isEmpty()
    }

    fun from(cleanup: StarJumpTombstoneCleanup.Report?): Plan {
        if (cleanup == null) return Plan(emptyList(), emptyList())
        val removed = cleanup.cleaned
            .filter {
                it.resourceType == "group" &&
                    it.outcome == StarJumpCleanupOutcome.DELETED &&
                    it.localGroupId != null
            }
            .mapNotNull { it.localGroupId }
            .distinct()
            .sorted()
        val touched = cleanup.cleaned
            .mapNotNull { it.localGroupId }
            .distinct()
            .sorted()
        return Plan(removed, touched)
    }
}
