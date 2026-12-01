package io.nekohasekai.sagernet.starjump

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The broadcast only carries local group ids; this plan decides which of them were really
 * deleted and which only need a redraw. Pinned here so the main process never removes a local
 * group that was kept because it still holds user proxies.
 */
class StarJumpCatalogRefreshPlanTest {

    private val deviceId = "device_123456"
    private val admin = "admin_1"

    private fun cleaned(
        eventId: String,
        resourceType: String,
        outcome: StarJumpCleanupOutcome,
        localGroupId: Long?
    ) = StarJumpTombstoneCleanup.Cleaned(eventId, admin, resourceType, outcome, localGroupId)

    private fun report(vararg items: StarJumpTombstoneCleanup.Cleaned) =
        StarJumpTombstoneCleanup.Report(deviceId, items.toList())

    @Test
    fun noCleanupReportMeansNothingToRedraw() {
        val plan = StarJumpCatalogRefreshPlan.from(null)
        assertTrue(plan.removedGroupIds.isEmpty())
        assertTrue(plan.touchedGroupIds.isEmpty())
        assertTrue(plan.isEmpty)
    }

    @Test
    fun deletedGroupIsRemovedAndTouched() {
        val plan = StarJumpCatalogRefreshPlan.from(report(cleaned("e1", "group", StarJumpCleanupOutcome.DELETED, 42L)))
        assertEquals(listOf(42L), plan.removedGroupIds)
        assertEquals(listOf(42L), plan.touchedGroupIds)
    }

    @Test
    fun groupKeptForUserProxiesIsOnlyTouched() {
        val plan = StarJumpCatalogRefreshPlan.from(report(cleaned("e1", "group", StarJumpCleanupOutcome.UNMAPPED, 42L)))
        assertTrue(plan.removedGroupIds.isEmpty())
        assertEquals(listOf(42L), plan.touchedGroupIds)
    }

    @Test
    fun nodeCleanupRedrawsItsGroupWithoutRemovingIt() {
        val plan = StarJumpCatalogRefreshPlan.from(report(cleaned("e1", "node", StarJumpCleanupOutcome.DELETED, 42L)))
        assertTrue(plan.removedGroupIds.isEmpty())
        assertEquals(listOf(42L), plan.touchedGroupIds)
    }

    @Test
    fun retainedOutcomesStillRedrawButNeverRemove() {
        val plan = StarJumpCatalogRefreshPlan.from(
            report(
                cleaned("e1", "group", StarJumpCleanupOutcome.RETAINED_NEWER, 42L),
                cleaned("e2", "group", StarJumpCleanupOutcome.RETAINED_FOREIGN, 43L)
            )
        )
        assertTrue(plan.removedGroupIds.isEmpty())
        assertEquals(listOf(42L, 43L), plan.touchedGroupIds)
    }

    @Test
    fun duplicateIdsAreCollapsedAndSorted() {
        val plan = StarJumpCatalogRefreshPlan.from(
            report(
                cleaned("e1", "node", StarJumpCleanupOutcome.DELETED, 43L),
                cleaned("e2", "node", StarJumpCleanupOutcome.DELETED, 42L),
                cleaned("e3", "group", StarJumpCleanupOutcome.DELETED, 42L)
            )
        )
        assertEquals(listOf(42L), plan.removedGroupIds)
        assertEquals(listOf(42L, 43L), plan.touchedGroupIds)
    }

    @Test
    fun absentResourcesWithoutALocalGroupCarryNoId() {
        val plan = StarJumpCatalogRefreshPlan.from(
            report(cleaned("e1", "node", StarJumpCleanupOutcome.ALREADY_ABSENT, null))
        )
        assertTrue(plan.isEmpty)
    }
}
