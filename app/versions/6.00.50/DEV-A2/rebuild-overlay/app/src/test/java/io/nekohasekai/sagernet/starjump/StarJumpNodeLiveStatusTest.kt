package io.nekohasekai.sagernet.starjump

import org.junit.Assert.assertEquals
import org.junit.Test

/** The live registry only tracks what the test/connection drivers publish; everything else is NONE. */
class StarJumpNodeLiveStatusTest {

    @Test
    fun phasesRoundTripAndClear() {
        try {
            assertEquals(StarJumpNodeLiveStatus.Phase.NONE, StarJumpNodeLiveStatus.phaseOf(7L))
            StarJumpNodeLiveStatus.markTesting(7L)
            assertEquals(StarJumpNodeLiveStatus.Phase.TESTING, StarJumpNodeLiveStatus.phaseOf(7L))
            StarJumpNodeLiveStatus.markTested(7L)
            assertEquals(StarJumpNodeLiveStatus.Phase.NONE, StarJumpNodeLiveStatus.phaseOf(7L))
            StarJumpNodeLiveStatus.markConnecting(7L)
            assertEquals(StarJumpNodeLiveStatus.Phase.CONNECTING, StarJumpNodeLiveStatus.phaseOf(7L))
            StarJumpNodeLiveStatus.markConnected(7L)
            assertEquals(StarJumpNodeLiveStatus.Phase.CONNECTED, StarJumpNodeLiveStatus.phaseOf(7L))
            StarJumpNodeLiveStatus.markFailed(7L)
            assertEquals(StarJumpNodeLiveStatus.Phase.FAILED, StarJumpNodeLiveStatus.phaseOf(7L))
            StarJumpNodeLiveStatus.clear()
            assertEquals(StarJumpNodeLiveStatus.Phase.NONE, StarJumpNodeLiveStatus.phaseOf(7L))
        } finally {
            StarJumpNodeLiveStatus.clear()
        }
    }

    @Test
    fun onlyOneNodeCarriesAConnectionPhaseButTestingSurvives() {
        try {
            StarJumpNodeLiveStatus.markTesting(2L)
            StarJumpNodeLiveStatus.markConnected(1L)
            StarJumpNodeLiveStatus.markConnecting(3L)
            assertEquals(StarJumpNodeLiveStatus.Phase.NONE, StarJumpNodeLiveStatus.phaseOf(1L))
            assertEquals(StarJumpNodeLiveStatus.Phase.CONNECTING, StarJumpNodeLiveStatus.phaseOf(3L))
            assertEquals(StarJumpNodeLiveStatus.Phase.TESTING, StarJumpNodeLiveStatus.phaseOf(2L))
        } finally {
            StarJumpNodeLiveStatus.clear()
        }
    }

    @Test
    fun aFinishedTestDoesNotEraseTheConnectedPhase() {
        try {
            StarJumpNodeLiveStatus.markConnected(5L)
            StarJumpNodeLiveStatus.markTested(5L)
            assertEquals(StarJumpNodeLiveStatus.Phase.CONNECTED, StarJumpNodeLiveStatus.phaseOf(5L))
        } finally {
            StarJumpNodeLiveStatus.clear()
        }
    }

    @Test
    fun invalidIdsAreIgnored() {
        StarJumpNodeLiveStatus.clear()
        StarJumpNodeLiveStatus.markTesting(0L)
        StarJumpNodeLiveStatus.markTesting(-5L)
        assertEquals(StarJumpNodeLiveStatus.Phase.NONE, StarJumpNodeLiveStatus.phaseOf(0L))
    }
}
