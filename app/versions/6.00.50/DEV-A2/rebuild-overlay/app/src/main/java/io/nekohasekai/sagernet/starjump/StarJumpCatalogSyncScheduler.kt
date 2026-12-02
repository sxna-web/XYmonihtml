package io.nekohasekai.sagernet.starjump

import android.content.Context
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequest
import androidx.work.PeriodicWorkRequest
import androidx.work.multiprocess.RemoteWorkManager
import java.util.concurrent.TimeUnit

/**
 * Owns the catalog sync schedule.
 *
 * Mirrors the app's existing subscription updater: the worker runs in the `:bg` process, and
 * work is enqueued from the main process through [RemoteWorkManager]. Only unique work names are
 * used, so repeated calls cannot pile up duplicates.
 *
 * Every entry point is best-effort: scheduling must never crash the UI, and a missed enqueue is
 * repaired by the next app start or activation.
 */
internal object StarJumpCatalogSyncScheduler {

    /** The guide's documented background cadence. */
    const val PERIOD_MINUTES = 15L

    private const val PERIODIC_WORK = "StarJumpCatalogSyncPeriodic"
    private const val IMMEDIATE_WORK = "StarJumpCatalogSyncImmediate"

    private fun connected(): Constraints = Constraints.Builder()
        .setRequiredNetworkType(NetworkType.CONNECTED)
        .build()

    /** One unique periodic sync; UPDATE keeps an existing schedule instead of duplicating it. */
    fun ensurePeriodic(context: Context) {
        runCatching {
            val request = PeriodicWorkRequest.Builder(
                StarJumpCatalogSyncWorker::class.java, PERIOD_MINUTES, TimeUnit.MINUTES
            )
                .setConstraints(connected())
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 15, TimeUnit.MINUTES)
                .build()
            RemoteWorkManager.getInstance(context.applicationContext).enqueueUniquePeriodicWork(
                PERIODIC_WORK,
                ExistingPeriodicWorkPolicy.UPDATE,
                request
            )
        }
    }

    /**
     * Ask for one immediate sync (activation, foreground resume). KEEP coalesces bursts so a
     * screen rotation cannot enqueue a second run while the first is still queued.
     */
    fun requestImmediate(context: Context) {
        // Foreground/activation request: show the capsule's fetch stage immediately.
        runCatching { StarJumpStartupStatus.beginFetch() }
        // Watch the shared DB for the commit: the broadcast back to the main process is
        // best-effort and has silently gone missing before.
        runCatching { StarJumpSyncWatcher.watch() }
        // Run the same pipeline in-process right away. Waiting for RemoteWorkManager to wake
        // the :bg worker added several seconds before the request was even sent.
        runCatching { StarJumpCatalogSyncRunner.request(context.applicationContext) }
    }

    /**
     * WorkManager fallback for an in-process attempt that failed before committing, and for
     * callers that only have a background context.
     */
    fun enqueueImmediate(context: Context) {
        runCatching {
            val request = OneTimeWorkRequest.Builder(StarJumpCatalogSyncWorker::class.java)
                .setConstraints(connected())
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 1, TimeUnit.MINUTES)
                .build()
            RemoteWorkManager.getInstance(context.applicationContext).enqueueUniqueWork(
                IMMEDIATE_WORK,
                ExistingWorkPolicy.KEEP,
                request
            )
        }
    }
}
