package io.nekohasekai.sagernet.starjump

import android.content.Context
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters
import io.nekohasekai.sagernet.database.SagerDatabase
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/**
 * One background catalog sync: prepare a complete snapshot, commit it (apply + H2 receipt +
 * tombstone booking), then run the 24h cleanup.
 *
 * Runs in the `:bg` process (the app's default WorkManager process). It never sends an ACK,
 * never deletes outside the mapping-owned scope, and never touches UI state; see
 * [StarJumpCatalogSyncRun] for the stage contract and [StarJumpCatalogSyncScheduler] for
 * when it runs.
 */
class StarJumpCatalogSyncWorker(
    appContext: Context,
    params: WorkerParameters
) : CoroutineWorker(appContext, params) {

    override suspend fun doWork(): Result {
        val context = applicationContext
        val prefs = context.getSharedPreferences("starjump", Context.MODE_PRIVATE)
        val base = prefs.getString("api_base", StarJumpApi.PREFERRED_BASE) ?: StarJumpApi.PREFERRED_BASE
        val deviceId = try {
            StarJumpDeviceIdentity.getOrCreate(context)
        } catch (_: Exception) {
            // The identity store is unavailable: fail closed and wait for the next cycle instead
            // of writing anything under a guessed device id.
            return Result.success()
        }

        val outcome = withContext(Dispatchers.IO) {
            when (val preparation = StarJumpCatalogSyncCoordinator.prepare(context, base, deviceId)) {
                is StarJumpCatalogSyncCoordinator.PreparationResult.Ready ->
                    StarJumpRoomCatalogSync.run(SagerDatabase.instance, preparation.prepared)

                is StarJumpCatalogSyncCoordinator.PreparationResult.Rejected ->
                    StarJumpCatalogSyncRun.execute(
                        prepared = null,
                        rejection = preparation.errorCode,
                        commit = { error("unreachable") },
                        cleanup = { error("unreachable") }
                    )
            }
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
