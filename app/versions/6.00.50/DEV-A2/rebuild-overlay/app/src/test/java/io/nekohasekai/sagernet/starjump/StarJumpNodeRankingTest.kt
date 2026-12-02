package io.nekohasekai.sagernet.starjump

import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * Pins the confirmed node list behaviour (2026-12-01): the hand-picked node stays first until
 * the user picks another, the truly lowest latency is second, untested nodes sort last, and the
 * status badge precedence is fixed.
 */
class StarJumpNodeRankingTest {

    private fun node(id: Long, ping: Int?) = StarJumpRankedNode(id, ping)

    @Test
    fun selectedNodeIsPinnedFirstAndLowestLatencyComesSecond() {
        val ordered = StarJumpNodeRanking.order(
            listOf(node(1, 300), node(2, 40), node(3, 90), node(4, 120)),
            selectedId = 1
        )
        assertEquals(listOf(1L, 2L, 3L, 4L), ordered.map { it.id })
    }

    @Test
    fun withoutASelectionTheListIsPureLatencyOrder() {
        val ordered = StarJumpNodeRanking.order(
            listOf(node(1, 300), node(2, 40), node(3, 90)),
            selectedId = null
        )
        assertEquals(listOf(2L, 3L, 1L), ordered.map { it.id })
    }

    @Test
    fun aSelectionThatNoLongerExistsFallsBackToLatencyOrder() {
        val ordered = StarJumpNodeRanking.order(
            listOf(node(1, 300), node(2, 40)),
            selectedId = 99
        )
        assertEquals(listOf(2L, 1L), ordered.map { it.id })
    }

    @Test
    fun untestedNodesSortLastAndTiesUseTheStableId() {
        val ordered = StarJumpNodeRanking.order(
            listOf(node(5, null), node(3, 50), node(2, 50), node(9, null)),
            selectedId = null
        )
        assertEquals(listOf(2L, 3L, 5L, 9L), ordered.map { it.id })
    }

    @Test
    fun selectedNodeStaysPinnedEvenWhenItsLatencyIsTheWorst() {
        val ordered = StarJumpNodeRanking.order(
            listOf(node(7, 900), node(2, 30)),
            selectedId = 7
        )
        assertEquals(listOf(7L, 2L), ordered.map { it.id })
    }

    @Test
    fun statusPrecedenceIsFailureConnectingConnectedTestingSelected() {
        assertEquals(
            StarJumpNodeStatus.FAILED,
            StarJumpNodeRanking.status(selected = true, connecting = true, testing = true, lastConnectFailed = true)
        )
        assertEquals(
            StarJumpNodeStatus.CONNECTING,
            StarJumpNodeRanking.status(selected = true, connecting = true, testing = true)
        )
        assertEquals(
            StarJumpNodeStatus.CONNECTED_TESTING,
            StarJumpNodeRanking.status(selected = true, connected = true, testing = true)
        )
        assertEquals(
            StarJumpNodeStatus.TESTING,
            StarJumpNodeRanking.status(selected = true, testing = true)
        )
        assertEquals(
            StarJumpNodeStatus.CONNECTED,
            StarJumpNodeRanking.status(selected = true, connected = true)
        )
        assertEquals(
            StarJumpNodeStatus.CONNECTED_UNUSABLE,
            StarJumpNodeRanking.status(selected = true, connected = true, unusable = true)
        )
        assertEquals(
            StarJumpNodeStatus.SELECTED,
            StarJumpNodeRanking.status(selected = true)
        )
        assertEquals(
            StarJumpNodeStatus.NONE,
            StarJumpNodeRanking.status(selected = false)
        )
    }

    @Test
    fun badgeLabelsAreTheConfirmedChineseTexts() {
        assertEquals("已选中", StarJumpNodeStatus.SELECTED.label)
        assertEquals("连接中", StarJumpNodeStatus.CONNECTING.label)
        assertEquals("测速中", StarJumpNodeStatus.TESTING.label)
        assertEquals("已连接", StarJumpNodeStatus.CONNECTED.label)
        assertEquals("已连接·测速中", StarJumpNodeStatus.CONNECTED_TESTING.label)
        assertEquals("已连接·不可用", StarJumpNodeStatus.CONNECTED_UNUSABLE.label)
        assertEquals("连接失败", StarJumpNodeStatus.FAILED.label)
        assertEquals("", StarJumpNodeStatus.NONE.label)
    }
}
