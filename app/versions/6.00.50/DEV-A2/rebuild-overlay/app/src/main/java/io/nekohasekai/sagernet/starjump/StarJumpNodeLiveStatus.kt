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

    fun markTesting(profileId: Long) {
        if (profileId <= 0L) return
        phases[profileId] = Phase.TESTING
    }

    /** Clears only a testing mark, so a finished test cannot erase a connection state. */
    fun markTested(profileId: Long) {
        if (phases[profileId] == Phase.TESTING) phases.remove(profileId)
    }

    /**
     * Sets a connection phase for [profileId] and drops any other node's connection phase: only
     * one node can be connecting/connected/failed at a time. Testing marks are preserved.
     */
    fun setConnectionPhase(profileId: Long, phase: Phase) {
        if (profileId <= 0L) return
        phases.keys.removeIf { it != profileId && phases[it] != Phase.TESTING }
        if (phase == Phase.NONE) phases.remove(profileId) else phases[profileId] = phase
    }

    fun markConnecting(profileId: Long) = setConnectionPhase(profileId, Phase.CONNECTING)

    fun markConnected(profileId: Long) = setConnectionPhase(profileId, Phase.CONNECTED)

    fun markFailed(profileId: Long) = setConnectionPhase(profileId, Phase.FAILED)

    /** Normal disconnect: the node stops being "connected" but testing marks are untouched. */
    fun clearConnectionPhase(profileId: Long) = setConnectionPhase(profileId, Phase.NONE)

    fun clear() = phases.clear()
}
