package io.nekohasekai.sagernet.starjump

import android.app.Activity
import android.app.Application
import android.content.Context
import android.os.Bundle
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Foreground sync trigger required by the guide: the app schedules one periodic sync and asks
 * for a sync when it comes back to the foreground.
 *
 * Installed once from [StarJumpGate.check] (the app already calls it on every main-screen
 * start), so no Activity/Application source outside the StarJump package has to change.
 * Requests are throttled, and scheduling errors are swallowed: a missed trigger is repaired by
 * the periodic work or the next foreground entry.
 */
internal object StarJumpForegroundCatalogSync {

    private const val PREFS_NAME = "starjump"
    private const val LAST_REQUEST_KEY = "catalog_sync_at"
    private const val MIN_INTERVAL_MILLIS = 10L * 60L * 1000L

    private val installed = AtomicBoolean(false)

    fun install(activity: Activity) {
        val application = activity.application ?: return
        val context = activity.applicationContext
        StarJumpCatalogSyncScheduler.ensurePeriodic(context)
        StarJumpCatalogSyncNotify.installReceiver(context)
        if (!installed.compareAndSet(false, true)) return
        runCatching {
            application.registerActivityLifecycleCallbacks(
                object : Application.ActivityLifecycleCallbacks {
                    override fun onActivityCreated(activity: Activity, savedInstanceState: Bundle?) = Unit
                    override fun onActivityStarted(activity: Activity) = Unit
                    override fun onActivityResumed(activity: Activity) {
                        requestIfDue(activity.applicationContext)
                    }
                    override fun onActivityPaused(activity: Activity) = Unit
                    override fun onActivityStopped(activity: Activity) = Unit
                    override fun onActivitySaveInstanceState(activity: Activity, outState: Bundle) = Unit
                    override fun onActivityDestroyed(activity: Activity) = Unit
                }
            )
        }
    }

    private fun requestIfDue(context: Context) {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val now = System.currentTimeMillis()
        val last = prefs.getLong(LAST_REQUEST_KEY, 0L)
        if (last > 0L && now - last < MIN_INTERVAL_MILLIS) return
        prefs.edit().putLong(LAST_REQUEST_KEY, now).apply()
        StarJumpCatalogSyncScheduler.requestImmediate(context)
    }
}
