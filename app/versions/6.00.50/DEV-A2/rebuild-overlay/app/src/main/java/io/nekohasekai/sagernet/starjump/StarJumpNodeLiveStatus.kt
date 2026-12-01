package io.nekohasekai.sagernet.starjump

import java.util.concurrent.ConcurrentHashMap

/**
 * In-process live status of node rows (main process only).
 *
 * The app has no per-node "connecting/testing" state in its database: the shared test gate and
 * the service state are global. The node list therefore asks this small registry, and the test
 * drivers ([io.nekohasekai.sagernet.bg.AutoNodeStartup] and ConfigurationFragment's manual
 * tests) publish the node they are working on. Nothing is persisted; a process restart clears
 * every entry by definition.
 */
internal object StarJumpNodeLiveStatus {

    enum class Phase { NONE, TESTING, CONNECTING, CONNECTED, FAILED }

    private val phases = ConcurrentHashMap<Long, Phase>()

    fun phaseOf(profileId: Long): Phase = phases[profileId] ?: Phase.NONE

    fun markTesting(profileId: Long) = mark(profileId, Phase.TESTING)

    fun markTested(profileId: Long) = mark(profileId, Phase.NONE)

    fun markConnecting(profileId: Long) = mark(profileId, Phase.CONNECTING)

    fun markConnected(profileId: Long) = mark(profileId, Phase.CONNECTED)

    fun markFailed(profileId: Long) = mark(profileId, Phase.FAILED)

    fun clear() = phases.clear()

    private fun mark(profileId: Long, phase: Phase) {
        if (profileId <= 0L) return
        if (phase == Phase.NONE) phases.remove(profileId) else phases[profileId] = phase
    }
}
