package io.nekohasekai.sagernet.starjump

import io.nekohasekai.sagernet.GroupType
import io.nekohasekai.sagernet.database.ProxyGroup

/**
 * Which groups get a tab (confirmed rule, guide 3.5.3):
 *
 *  - every remote-managed group stays visible (an empty remote group is still a real remote group);
 *  - the local empty-state (ungrouped) placeholder is hidden once a remote group exists, unless it
 *    contains user-imported nodes - manual nodes must never disappear from the UI;
 *  - any other local/historical group is only shown while it holds nodes;
 *  - when the placeholder is hidden the app prefers a valid remote group as the current tab.
 *
 * Pure so the selection rule is testable without Room or Android.
 */
internal object StarJumpGroupVisibility {

    data class Candidate(
        val id: Long,
        val ungrouped: Boolean,
        val remote: Boolean,
        val proxyCount: Int,
        /** A user-created subscription: a saved configuration even when it has no nodes yet. */
        val userSubscription: Boolean = false
    )

    fun visible(groups: List<Candidate>): List<Candidate> {
        if (groups.isEmpty()) return emptyList()
        val hasRemote = groups.any { it.remote }
        val visible = groups.filter { group ->
            when {
                group.remote -> true
                // Owner rule (2026-12-02): a third-party subscription whose first refresh
                // failed must still be listed so it can be refreshed again later.
                group.userSubscription -> true
                group.ungrouped -> !hasRemote || group.proxyCount > 0
                else -> group.proxyCount > 0
            }
        }
        if (visible.isNotEmpty()) return visible
        // Never leave the pager without a page: the placeholder first, otherwise the first group.
        return listOf(groups.firstOrNull { it.ungrouped } ?: groups.first())
    }

    /**
     * Group to show when the previously selected group is no longer visible: a remote group with
     * nodes first, then any remote group, then the placeholder, then the first visible group.
     */
    fun preferred(groups: List<Candidate>, currentGroupId: Long?): Candidate? {
        val visible = visible(groups)
        if (visible.isEmpty()) return null
        visible.firstOrNull { it.id == currentGroupId }?.let { return it }
        return visible.firstOrNull { it.remote && it.proxyCount > 0 }
            ?: visible.firstOrNull { it.remote }
            ?: visible.firstOrNull { it.ungrouped }
            ?: visible.first()
    }
}

/**
 * Owner rule (2026-12-02): a user-created subscription group is a saved configuration, not an
 * empty group to hide. A failed first refresh must not make it disappear - it has to stay
 * visible so the user can refresh it again later.
 */
internal fun ProxyGroup.isUserSubscription(): Boolean =
    type == GroupType.SUBSCRIPTION && !isStarJumpManagedGroup() &&
        !subscription?.link.isNullOrBlank()
