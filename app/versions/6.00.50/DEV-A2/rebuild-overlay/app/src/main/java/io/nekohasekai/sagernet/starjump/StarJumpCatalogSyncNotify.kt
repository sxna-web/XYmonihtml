package io.nekohasekai.sagernet.starjump

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import androidx.core.content.ContextCompat
import io.nekohasekai.sagernet.bg.AutoNodeStartup
import io.nekohasekai.sagernet.database.DataStore
import io.nekohasekai.sagernet.database.GroupManager
import io.nekohasekai.sagernet.database.SagerDatabase
import kotlinx.coroutines.DelicateCoroutinesApi
import kotlinx.coroutines.GlobalScope
import kotlinx.coroutines.launch

/**
 * Cross-process refresh signal required by the guide (3.5.4): a `:bg` sync commits into Room,
 * then the main process is told to redraw groups/nodes/selection.
 *
 * The broadcast is app-internal and not exported; it carries only local group ids, never
 * tokens, admin ids or node payloads. The main process re-reads Room and notifies the app's
 * normal [GroupManager] listeners, i.e. the same calls the app itself uses after a subscription
 * update, so no UI class has to be patched.
 *
 * Every step is best-effort: without a running main process there is nothing to redraw, and a
 * failed send/register must never fail the sync.
 */
internal object StarJumpCatalogSyncNotify {

    private const val ACTION = "io.nekohasekai.sagernet.starjump.action.CATALOG_SYNCED"
    private const val EXTRA_REMOVED = "removed_group_ids"
    private const val EXTRA_TOUCHED = "touched_group_ids"

    private var receiver: BroadcastReceiver? = null

    /** `:bg` side: publish what changed after a committed snapshot. */
    fun publish(context: Context, outcome: StarJumpCatalogSyncRun.Outcome) {
        if (!outcome.committed) return
        val plan = StarJumpCatalogRefreshPlan.from(outcome.cleanup)
        runCatching {
            val intent = Intent(ACTION)
                .setPackage(context.packageName)
                .putExtra(EXTRA_REMOVED, plan.removedGroupIds.toLongArray())
                .putExtra(EXTRA_TOUCHED, plan.touchedGroupIds.toLongArray())
            context.sendBroadcast(intent)
        }
    }

    /** Main process: register the receiver once, from the app's existing startup hook. */
    fun installReceiver(context: Context) {
        if (receiver != null) return
        val pending = object : BroadcastReceiver() {
            override fun onReceive(context: Context, intent: Intent) {
                if (intent.action != ACTION) return
                // A committed snapshot ends the capsule's fetch stage before the re-test starts.
                StarJumpStartupStatus.fetchFinished()
                val removed = intent.getLongArrayExtra(EXTRA_REMOVED)?.toList().orEmpty()
                val touched = intent.getLongArrayExtra(EXTRA_TOUCHED)?.toList().orEmpty()
                refresh(removed, touched)
            }
        }
        runCatching {
            ContextCompat.registerReceiver(
                context.applicationContext,
                pending,
                IntentFilter(ACTION),
                ContextCompat.RECEIVER_NOT_EXPORTED
            )
            receiver = pending
        }
    }

    /**
     * Fallback used when the `:bg` broadcast never reaches the main process: reload every group
     * and run the startup test exactly like the receiver would.
     */
    fun refreshNow() = refresh(emptyList(), emptyList())

    @OptIn(DelicateCoroutinesApi::class)
    private fun refresh(removedGroupIds: List<Long>, touchedGroupIds: List<Long>) {
        GlobalScope.launch {
            runCatching {
                if (removedGroupIds.isNotEmpty()) {
                    for (groupId in removedGroupIds) {
                        GroupManager.iterator { groupRemoved(groupId) }
                    }
                }
                // Re-add/update every group so a newly created or renamed remote group appears
                // even when the adapter never saw the id before (its listener reloads on miss).
                for (group in SagerDatabase.instance.groupDao().allGroups()) {
                    GroupManager.postUpdate(group)
                }
                // Node-only changes (24h cleanup of a removed node) redraw inside the group.
                for (groupId in touchedGroupIds) {
                    GroupManager.postReload(groupId)
                }
                // A committed snapshot that only adds or renames nodes produces no cleanup entry,
                // so relying on `touched` left the visible list stale until the next app start.
                // Always redraw the group the user is looking at.
                val currentGroupId = DataStore.currentGroupId()
                if (currentGroupId > 0L) {
                    GroupManager.postReload(currentGroupId)
                }
                // Owner rule (2026-12-02): freshly applied nodes must be measured immediately,
                // not only on the next app start.
                runCatching { AutoNodeStartup.refreshAndTestSelectedGroup() }
            }
        }
    }
}
