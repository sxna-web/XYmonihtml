package io.nekohasekai.sagernet.starjump

import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * Pins the confirmed display naming (2026-12-01): 星跃N per administrator, 星跃免费 for the free
 * group, and a `·{last two admin id chars}` suffix only when more than one administrator exists.
 */
class StarJumpGroupNamingTest {

    @Test
    fun singleAdminGroupsAreNumberedWithoutSuffix() {
        assertEquals("星跃1", StarJumpGroupNaming.displayName(false, 1, "admin_88", 1))
        assertEquals("星跃2", StarJumpGroupNaming.displayName(false, 2, "admin_88", 1))
        assertEquals("星跃免费", StarJumpGroupNaming.displayName(true, 0, "admin_88", 1))
    }

    @Test
    fun multipleAdminsGetTheLastTwoIdCharacters() {
        assertEquals("星跃1·88", StarJumpGroupNaming.displayName(false, 1, "admin_88", 2))
        assertEquals("星跃免费·99", StarJumpGroupNaming.displayName(true, 0, "vip_99", 3))
    }

    @Test
    fun shortAdminIdKeepsWhateverItHas() {
        assertEquals("星跃1·7", StarJumpGroupNaming.displayName(false, 1, "7", 2))
        assertEquals("星跃1·ab", StarJumpGroupNaming.displayName(false, 1, "ab", 2))
    }

    @Test(expected = IllegalArgumentException::class)
    fun normalGroupNeedsAPositiveIndex() {
        StarJumpGroupNaming.displayName(false, 0, "admin_88", 1)
    }

    @Test(expected = IllegalArgumentException::class)
    fun atLeastOneAdminIsRequired() {
        StarJumpGroupNaming.displayName(true, 0, "admin_88", 0)
    }
}
