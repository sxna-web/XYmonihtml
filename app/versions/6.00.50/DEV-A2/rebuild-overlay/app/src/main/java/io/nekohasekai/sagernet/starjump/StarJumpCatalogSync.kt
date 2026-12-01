package io.nekohasekai.sagernet.starjump

/**
 * What the caller (WorkManager, activation screen, foreground resume) should do next.
 *
 * The guide forbids fast retries for authorization/client problems and forbids treating a
 * refused snapshot as "applied": a refusal must keep last-known-good and wait for a safe retry.
 */
internal enum class StarJumpSyncDisposition {
    /** Snapshot committed (and, normally, cleanup ran). Nothing to retry. */
    COMMITTED,

    /** Transient network/server/local-store problem: retry with backoff. */
    RETRY,

    /** The user has to act (re-activate, fix credentials); no point retrying now. */
    WAIT_FOR_USER,

    /** Protocol/scope/refusal condition: do not hammer, try again on the next periodic cycle. */
    NEXT_CYCLE
}

/**
 * Maps the stable codes produced by the coordinator/preflight/commit/cleanup to a disposition.
 *
 * Only explicit transient codes retry quickly. Everything unknown waits for the next periodic
 * cycle, so an unexpected refusal can never turn into a hot retry loop.
 */
internal object StarJumpCatalogSyncPolicy {

    private val stableCode = Regex("^[A-Z0-9_]{3,100}$")

    /** Extracts a stable code from an exception message, never the free-form text. */
    fun codeOf(message: String?): String? =
        message?.takeIf { stableCode.matches(it) }

    fun classifyRejection(code: String): StarJumpSyncDisposition = when {
        code == "INVALID_DEVICE_ID" -> StarJumpSyncDisposition.WAIT_FOR_USER
        code.startsWith("ENTITLEMENT_") -> StarJumpSyncDisposition.WAIT_FOR_USER
        code == "CATALOG_FETCH_FAILED" -> StarJumpSyncDisposition.RETRY
        code == "CATALOG_PREFLIGHT_FAILED" -> StarJumpSyncDisposition.RETRY
        code == "OWNERSHIP_STORE_UNAVAILABLE" -> StarJumpSyncDisposition.RETRY
        else -> StarJumpSyncDisposition.NEXT_CYCLE
    }

    fun classifyCommitFailure(code: String): StarJumpSyncDisposition = when {
        // No stable code from the commit: assume a transient local/Room failure.
        code == "CATALOG_COMMIT_FAILED" -> StarJumpSyncDisposition.RETRY
        // H1/H2/H3/planner refusals are protocol decisions: fail closed, wait for the next cycle.
        else -> StarJumpSyncDisposition.NEXT_CYCLE
    }
}

/**
 * Runs exactly one prepared snapshot: commit (apply + H2 receipt + tombstone booking), then the
 * 24h cleanup. Both stages are injected so the order and refusal behaviour are testable without
 * Room; the Room adapter lives in `StarJumpRoomCatalogSync`.
 *
 * Deliberate contract:
 *  - a rejected preparation never reaches commit or cleanup;
 *  - cleanup only runs after a successful commit (an incomplete/refused snapshot must not
 *    trigger deletion);
 *  - nothing here sends an ACK. The H2 receipt is persisted; a later, protocol-frozen sender
 *    may read it.
 */
internal object StarJumpCatalogSyncRun {

    data class Outcome(
        val committed: Boolean,
        val code: String?,
        val disposition: StarJumpSyncDisposition,
        val commit: StarJumpCatalogCommit.Result?,
        val cleanup: StarJumpTombstoneCleanup.Report?
    )

    fun execute(
        prepared: StarJumpPreparedSnapshot?,
        rejection: String?,
        commit: (StarJumpPreparedSnapshot) -> StarJumpCatalogCommit.Result,
        cleanup: (String) -> StarJumpTombstoneCleanup.Report
    ): Outcome {
        if (prepared == null) {
            val code = rejection?.takeIf { StarJumpCatalogSyncPolicy.codeOf(it) != null }
                ?: "CATALOG_PREPARE_REJECTED"
            return Outcome(
                committed = false,
                code = code,
                disposition = StarJumpCatalogSyncPolicy.classifyRejection(code),
                commit = null,
                cleanup = null
            )
        }

        val committed = try {
            commit(prepared)
        } catch (e: Exception) {
            val code = StarJumpCatalogSyncPolicy.codeOf(e.message) ?: "CATALOG_COMMIT_FAILED"
            return Outcome(
                committed = false,
                code = code,
                disposition = StarJumpCatalogSyncPolicy.classifyCommitFailure(code),
                commit = null,
                cleanup = null
            )
        }

        val cleanupReport = try {
            cleanup(prepared.plan.deviceId)
        } catch (e: Exception) {
            // The snapshot is already committed; only the cleanup pass is retried.
            val code = StarJumpCatalogSyncPolicy.codeOf(e.message) ?: "H3_CLEANUP_FAILED"
            return Outcome(
                committed = true,
                code = code,
                disposition = StarJumpSyncDisposition.RETRY,
                commit = committed,
                cleanup = null
            )
        }

        return Outcome(
            committed = true,
            code = null,
            disposition = StarJumpSyncDisposition.COMMITTED,
            commit = committed,
            cleanup = cleanupReport
        )
    }
}
