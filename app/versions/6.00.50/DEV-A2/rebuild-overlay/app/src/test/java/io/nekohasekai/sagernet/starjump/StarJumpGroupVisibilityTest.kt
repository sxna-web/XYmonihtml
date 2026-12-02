package io.nekohasekai.sagernet.starjump

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/**
 * Confirmed empty-placeholder rules (guide 3.5.3): the local empty group is hidden once a remote
 * group exists, unless it still holds user-imported nodes; a valid remote group is preferred.
 */
class StarJumpGroupVisibilityTest {

    private fun group(
        id: Long,
        ungrouped: Boolean = false,
        remote: Boolean = false,
        proxies: Int = 0,
        userSubscription: Boolean = false
    ) = StarJumpGroupVisibility.Candidate(id, ungrouped, remote, proxies, userSubscription)

    @Test
    fun placeholderAloneIsVisible() {
        val groups = listOf(group(1, ungrouped = true))
        assertEquals(listOf(1L), StarJumpGroupVisibility.visible(groups).map { it.id })
    }

    @Test
    fun placeholderIsHiddenOnceARemoteGroupExists() {
        val groups = listOf(group(1, ungrouped = true), group(2, remote = true))
        assertEquals(listOf(2L), StarJumpGroupVisibility.visible(groups).map { it.id })
    }

    @Test
    fun placeholderWithManualNodesIsKeptNextToRemoteGroups() {
        val groups = listOf(group(1, ungrouped = true, proxies = 2), group(2, remote = true))
        assertEquals(listOf(1L, 2L), StarJumpGroupVisibility.visible(groups).map { it.id })
    }

    @Test
    fun emptyRemoteGroupStaysVisible() {
        val groups = listOf(group(1, ungrouped = true), group(2, remote = true))
        val visible = StarJumpGroupVisibility.visible(groups)
        assertEquals(2L, visible.single().id)
        assertEquals(true, visible.single().remote)
    }

    @Test
    fun emptyLocalGroupsAreHiddenButNonEmptyOnesStay() {
        val groups = listOf(
            group(1, ungrouped = true),
            group(2, proxies = 0),
            group(3, proxies = 1)
        )
        assertEquals(listOf(1L, 3L), StarJumpGroupVisibility.visible(groups).map { it.id })
    }

    @Test
    fun failedUserSubscriptionStaysVisibleWithZeroNodes() {
        val groups = listOf(
            group(1, ungrouped = true),
            group(2, proxies = 0, userSubscription = true)
        )
        assertEquals(listOf(1L, 2L), StarJumpGroupVisibility.visible(groups).map { it.id })
    }

    @Test
    fun userSubscriptionIsPreferredWhenItIsTheCurrentGroup() {
        val groups = listOf(
            group(1, ungrouped = true),
            group(2, remote = true, proxies = 3),
            group(3, proxies = 0, userSubscription = true)
        )
        assertEquals(3L, StarJumpGroupVisibility.preferred(groups, 3L)!!.id)
    }

    @Test
    fun neverReturnsAnEmptyPage() {
        val groups = listOf(group(1), group(2))
        assertEquals(listOf(1L), StarJumpGroupVisibility.visible(groups).map { it.id })
    }

    @Test
    fun preferredPrefersTheCurrentGroupWhenStillVisible() {
        val groups = listOf(group(1, ungrouped = true), group(2, remote = true), group(3, remote = true, proxies = 4))
        assertEquals(3L, StarJumpGroupVisibility.preferred(groups, 3L)!!.id)
    }

    @Test
    fun preferredFallsBackToARemoteGroupWithNodes() {
        val groups = listOf(group(1, ungrouped = true, proxies = 1), group(2, remote = true), group(3, remote = true, proxies = 2))
        assertEquals(3L, StarJumpGroupVisibility.preferred(groups, 99L)!!.id)
    }

    @Test
    fun preferredFallsBackToThePlaceholderWhenNoRemoteExists() {
        val groups = listOf(group(1, remote = true), group(2, ungrouped = true))
        assertEquals(2L, StarJumpGroupVisibility.preferred(listOf(group(1, proxies = 1), group(2, ungrouped = true)), 99L)!!.id)
    }

    @Test
    fun preferredOfAnEmptyListIsNull() {
        assertNull(StarJumpGroupVisibility.preferred(emptyList(), 1L))
    }
}
