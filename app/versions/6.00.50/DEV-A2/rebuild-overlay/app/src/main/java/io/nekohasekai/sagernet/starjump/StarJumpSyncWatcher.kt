package io.nekohasekai.sagernet.starjump

import io.nekohasekai.sagernet.database.SagerDatabase
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/**
 * Safety net for the cross-process redraw signal.
 *
 * The `:bg` sync is supposed to broadcast when it commits, but a lost broadcast used to leave the
 * main process with an empty/stale list until the next app start. After every sync request the
 * main process watches the shared Room database for a bounded minute: the first node-count change
 * triggers the same refresh + startup test the broadcast would have triggered.
 *
 * The watcher never writes to the database; it only compares counts and stops after ~60s.
 */
internal object StarJumpSyncWatcher {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var watchJob: Job? = null

    fun watch() {
        watchJob?.cancel()
        watchJob = scope.launch {
            val before = signature()
            repeat(40) {
                delay(1500L)
                if (signature() != before) {
                    StarJumpCatalogSyncNotify.refreshNow()
                    return@launch
                }
            }
        }
    }

    /** Cheap change detector: node count across groups, combined with the group count. */
    private fun signature(): Int = runCatching {
        val groups = SagerDatabase.instance.groupDao().allGroups()
        var nodes = 0
        for (group in groups) {
            nodes += SagerDatabase.instance.proxyDao().countByGroup(group.id).toInt()
        }
        nodes * 31 + groups.size
    }.getOrDefault(0)
}
