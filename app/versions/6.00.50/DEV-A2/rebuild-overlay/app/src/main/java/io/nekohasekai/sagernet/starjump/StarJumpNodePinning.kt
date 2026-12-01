package io.nekohasekai.sagernet.starjump

/**
 * Pins the manually selected item to the front without touching the order of the rest.
 *
 * Confirmed rule (2026-12-01): the hand-picked node stays first until the user picks another,
 * so the truly lowest latency naturally lands second. Pure and generic so the UI can apply it
 * to its own row type and the JVM tests can pin the rule.
 */
internal object StarJumpNodePinning {

    fun <T> pinSelected(items: List<T>, selectedId: Long?, idOf: (T) -> Long): List<T> {
        if (selectedId == null || selectedId == 0L) return items
        val index = items.indexOfFirst { idOf(it) == selectedId }
        if (index <= 0) return items
        val pinned = ArrayList<T>(items.size)
        pinned.add(items[index])
        items.forEachIndexed { i, item -> if (i != index) pinned.add(item) }
        return pinned
    }
}
