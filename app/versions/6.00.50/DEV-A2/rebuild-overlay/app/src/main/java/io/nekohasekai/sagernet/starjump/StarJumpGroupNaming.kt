package io.nekohasekai.sagernet.starjump

/**
 * Display names for dynamic groups, confirmed by the product owner on 2026-12-01.
 *
 *  - a normal group is `星跃{index}` where the index restarts at 1 for every administrator
 *    and only counts normal groups (a free group never consumes an index);
 *  - the free group is always `星跃免费`;
 *  - with more than one administrator the name gets a `·{last two chars of the VIP admin id}`
 *    suffix so two admins' groups stay distinguishable; a single-admin device stays clean.
 *
 * Identity is never derived from these names; they only feed the local `ProxyGroup.name`.
 */
internal object StarJumpGroupNaming {

    const val FREE_GROUP = "星跃免费"

    private const val NORMAL_PREFIX = "星跃"
    private const val ADMIN_SEPARATOR = "·"

    fun displayName(
        free: Boolean,
        normalIndex: Int,
        adminUserId: String,
        adminCount: Int
    ): String {
        require(free || normalIndex >= 1) { "GROUP_NAME_INDEX_INVALID" }
        require(adminCount >= 1) { "GROUP_NAME_ADMIN_COUNT_INVALID" }
        val base = if (free) FREE_GROUP else NORMAL_PREFIX + normalIndex
        if (adminCount <= 1) return base
        return base + ADMIN_SEPARATOR + adminSuffix(adminUserId)
    }

    /** Only the last two characters of the VIP administrator id may reach the UI. */
    fun adminSuffix(adminUserId: String): String = adminUserId.takeLast(2)
}
