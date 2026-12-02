package io.nekohasekai.sagernet.starjump

import android.content.Context
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters
import io.nekohasekai.sagernet.ktx.Logs

/**
 * One background catalog sync: prepare a complete snapshot, commit it (apply + H2 receipt +
 * tombstone booking), then run the 24h cleanup.
 *
 * Runs in the `:bg` process (the app's default WorkManager process). The actual pipeline lives in
 * [StarJumpCatalogSyncRunner] so a foreground/activation request can run it in-process instead of
 * waiting for this worker to be scheduled.
 *
 * This worker never sends an ACK, never deletes outside the mapping-owned scope, and never
 * touches UI state; see [StarJumpCatalogSyncRun] for the stage contract.
 */
class StarJumpCatalogSyncWorker(
    appContext: Context,
    params: WorkerParameters
) : CoroutineWorker(appContext, params) {

    override suspend fun doWork(): Result {
        val outcome = try {
            StarJumpCatalogSyncRunner.runOnce(applicationContext)
        } catch (e: Exception) {
            Logs.w("Background catalog sync failed", e)
            StarJumpCatalogSyncRun.Outcome(
                committed = false,
                code = "CATALOG_SYNC_FAILED",
                disposition = StarJumpSyncDisposition.RETRY,
                commit = null,
                cleanup = null
            )
        }

        // Tell the main process what to redraw. Best-effort; the commit is already durable.
        StarJumpCatalogSyncNotify.publish(applicationContext, outcome)

        return when (outcome.disposition) {
            StarJumpSyncDisposition.COMMITTED -> Result.success()
            StarJumpSyncDisposition.RETRY ->
                if (runAttemptCount < MAX_RETRY_ATTEMPTS) Result.retry() else Result.success()
            // Waiting for the user or the next cycle: a success result avoids a hot retry loop;
            // the periodic work still picks the sync up later.
            StarJumpSyncDisposition.WAIT_FOR_USER,
            StarJumpSyncDisposition.NEXT_CYCLE -> Result.success()
        }
    }

    private companion object {
        const val MAX_RETRY_ATTEMPTS = 3
    }
}
