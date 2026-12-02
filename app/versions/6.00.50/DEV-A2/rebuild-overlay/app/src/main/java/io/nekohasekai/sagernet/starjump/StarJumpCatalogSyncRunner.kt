package io.nekohasekai.sagernet.starjump

import android.content.Context
import io.nekohasekai.sagernet.database.SagerDatabase
import io.nekohasekai.sagernet.ktx.Logs
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.util.concurrent.atomic.AtomicBoolean

/**
 * One catalog sync, runnable from the main process or from the `:bg` worker.
 *
 * Foreground resumption and activation used to wait for RemoteWorkManager to wake the worker
 * process, which added several seconds before the first byte of the request. The exact same
 * pipeline now also runs in-process behind [request]; the periodic worker stays as the
 * background safety net and keeps using [runOnce].
 */
internal object StarJumpCatalogSyncRunner {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val running = AtomicBoolean(false)

    /** Fire-and-forget in-process sync; a concurrent request is coalesced. */
    fun request(context: Context) {
        if (!running.compareAndSet(false, true)) return
        val app = context.applicationContext
        scope.launch {
            var outcome: StarJumpCatalogSyncRun.Outcome? = null
            try {
                outcome = runOnce(app)
                StarJumpCatalogSyncNotify.publish(app, outcome)
            } catch (e: Exception) {
                Logs.w("Foreground catalog sync failed", e)
            } finally {
                running.set(false)
            }
            val failed = outcome == null || outcome.disposition == StarJumpSyncDisposition.RETRY
            if (failed) {
                // Let WorkManager pick the retry up with its own backoff.
                runCatching { StarJumpCatalogSyncScheduler.enqueueImmediate(app) }
            }
        }
    }

    /** The single sync pipeline. Never throws by design except for unexpected local errors. */
    suspend fun runOnce(context: Context): StarJumpCatalogSyncRun.Outcome = withContext(Dispatchers.IO) {
        val prefs = context.getSharedPreferences("starjump", Context.MODE_PRIVATE)
        val base = prefs.getString("api_base", StarJumpApi.PREFERRED_BASE) ?: StarJumpApi.PREFERRED_BASE
        val deviceId = try {
            StarJumpDeviceIdentity.getOrCreate(context)
        } catch (e: Exception) {
            Logs.w("Device identity unavailable; catalog sync skipped", e)
            return@withContext StarJumpCatalogSyncRun.Outcome(
                committed = false,
                code = "INVALID_DEVICE_ID",
                disposition = StarJumpSyncDisposition.WAIT_FOR_USER,
                commit = null,
                cleanup = null
            )
        }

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
}
