package io.nekohasekai.sagernet.starjump

/** One node row as the list sees it: stable local id plus the last measured latency in ms. */
internal data class StarJumpRankedNode(val id: Long, val pingMillis: Int?)

/** Status badges required by the confirmed anti-mistake design (2026-12-01). */
internal enum class StarJumpNodeStatus(val label: String) {
    SELECTED("已选中"),
    CONNECTING("连接中"),
    TESTING("测速中"),
    CONNECTED_TESTING("已连接·测速中"),
    FAILED("连接失败"),
    NONE("")
}

/**
 * Sorting and status rules for the node list, confirmed by the product owner on 2026-12-01.
 *
 *  - the manually selected node is pinned first until the user picks another one;
 *  - every other node keeps the real latency order, so the truly lowest latency is second;
 *  - a node that was never tested sorts last, ties fall back to the stable id;
 *  - status precedence: failed > connecting > connected+testing > testing > selected > none.
 *
 * Pure data only: the UI overlay applies it and renders the badge (colored dot + label).
 */
internal object StarJumpNodeRanking {

    fun order(nodes: List<StarJumpRankedNode>, selectedId: Long?): List<StarJumpRankedNode> {
        val byLatency = nodes.sortedWith(
            compareBy<StarJumpRankedNode> { it.pingMillis == null }
                .thenBy { it.pingMillis ?: Int.MAX_VALUE }
                .thenBy { it.id }
        )
        val selected = byLatency.firstOrNull { it.id == selectedId } ?: return byLatency
        return ArrayList<StarJumpRankedNode>(byLatency.size).apply {
            add(selected)
            byLatency.forEach { if (it.id != selectedId) add(it) }
        }
    }

    fun status(
        selected: Boolean,
        connecting: Boolean = false,
        testing: Boolean = false,
        connected: Boolean = false,
        lastConnectFailed: Boolean = false
    ): StarJumpNodeStatus = when {
        lastConnectFailed -> StarJumpNodeStatus.FAILED
        connecting -> StarJumpNodeStatus.CONNECTING
        connected && testing -> StarJumpNodeStatus.CONNECTED_TESTING
        testing -> StarJumpNodeStatus.TESTING
        selected -> StarJumpNodeStatus.SELECTED
        else -> StarJumpNodeStatus.NONE
    }
}
