package io.nekohasekai.sagernet.starjump

import io.nekohasekai.sagernet.starjump.StarJumpNodeSelection.Candidate
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/**
 * Pins the owner rule from 2026-12-02: an unusable selected node is replaced by a usable node in
 * the same region, and only when that region has none by the lowest-latency usable node.
 */
class StarJumpNodeSelectionTest {

    private fun node(id: Long, name: String, ping: Int, status: Int = 1) =
        Candidate(id = id, groupId = 1L, name = name, status = status, ping = ping)

    @Test
    fun aUsableSelectionIsNeverReplaced() {
        val selected = node(1, "HK-01", 80)
        assertNull(
            StarJumpNodeSelection.choose(
                selected,
                listOf(selected, node(2, "HK-02", 20))
            )
        )
    }

    @Test
    fun sameRegionWinsOverALowerLatencyElsewhere() {
        val selected = node(1, "HK-01", -1, status = 3)
        val chosen = StarJumpNodeSelection.choose(
            selected,
            listOf(
                selected,
                node(2, "HK-02", 120),
                node(3, "JP-01", 40),
            )
        )
        assertEquals(2L, chosen?.id)
    }

    @Test
    fun withoutASameRegionNodeTheLowestLatencyWins() {
        val selected = node(1, "HK-01", -1, status = 3)
        val chosen = StarJumpNodeSelection.choose(
            selected,
            listOf(
                selected,
                node(2, "JP-01", 90),
                node(3, "SG-01", 40),
            )
        )
        assertEquals(3L, chosen?.id)
    }

    @Test
    fun failedAndUnverifiedNodesAreNotCandidates() {
        val selected = node(1, "HK-01", -1, status = 3)
        assertNull(
            StarJumpNodeSelection.choose(
                selected,
                listOf(
                    selected,
                    node(2, "HK-02", -1, status = 2),
                    node(3, "HK-03", -1, status = 3),
                    node(4, "HK-04", -1, status = 0),
                )
            )
        )
    }

    @Test
    fun theSelectedNodeItselfIsNotAReplacement() {
        val selected = node(1, "HK-01", -1, status = 3)
        assertNull(StarJumpNodeSelection.choose(selected, listOf(selected)))
    }

    @Test
    fun shortCodesOnlyMatchWholeWords() {
        assertNull(StarJumpNodeSelection.regionOfName("status-01"))
        assertEquals("美国", StarJumpNodeSelection.regionOfName("US-01"))
        assertEquals("俄罗斯", StarJumpNodeSelection.regionOfName("Russia-01"))
        assertEquals("香港", StarJumpNodeSelection.regionOfName("香港 02"))
        assertEquals("日本", StarJumpNodeSelection.regionOfName("Tokyo 01"))
    }
}
