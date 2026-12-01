package io.nekohasekai.sagernet.starjump

import org.junit.Assert.assertEquals
import org.junit.Test

/** The hand-picked node stays first; every other entry keeps its existing order. */
class StarJumpNodePinningTest {

    private data class Row(val id: Long, val name: String)

    private fun ids(rows: List<Row>) = rows.map { it.id }

    @Test
    fun selectedRowMovesToTheFront() {
        val rows = listOf(Row(1, "a"), Row(2, "b"), Row(3, "c"))
        assertEquals(listOf(3L, 1L, 2L), ids(StarJumpNodePinning.pinSelected(rows, 3L) { it.id }))
    }

    @Test
    fun alreadyFirstStaysUnchanged() {
        val rows = listOf(Row(3, "c"), Row(1, "a"))
        assertEquals(listOf(3L, 1L), ids(StarJumpNodePinning.pinSelected(rows, 3L) { it.id }))
    }

    @Test
    fun missingOrZeroSelectionLeavesTheOrderAlone() {
        val rows = listOf(Row(1, "a"), Row(2, "b"))
        assertEquals(listOf(1L, 2L), ids(StarJumpNodePinning.pinSelected(rows, 99L) { it.id }))
        assertEquals(listOf(1L, 2L), ids(StarJumpNodePinning.pinSelected(rows, 0L) { it.id }))
        assertEquals(listOf(1L, 2L), ids(StarJumpNodePinning.pinSelected(rows, null) { it.id }))
    }

    @Test
    fun emptyInputIsFine() {
        assertEquals(emptyList<Row>(), StarJumpNodePinning.pinSelected(emptyList<Row>(), 1L) { it.id })
    }
}
