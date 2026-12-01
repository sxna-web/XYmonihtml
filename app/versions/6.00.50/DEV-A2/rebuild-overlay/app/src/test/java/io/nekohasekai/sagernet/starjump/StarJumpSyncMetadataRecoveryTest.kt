package io.nekohasekai.sagernet.starjump

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Backup-restore self-heal (confirmed policy B): only a device with **no remote mapping at all**
 * plus leftover sync metadata is treated as restored/reset. Any mapping at all means the device
 * is live and nothing may be cleared.
 */
class StarJumpSyncMetadataRecoveryTest {

    @Test
    fun restoredProfileWithOnlyLeftoverMetadataIsRecovered() {
        assertTrue(
            StarJumpSyncMetadataRecovery.shouldRecover(
                groupMappings = 0, nodeMappings = 0,
                syncStates = 1, tombstones = 0, ackOutbox = 0
            )
        )
        assertTrue(
            StarJumpSyncMetadataRecovery.shouldRecover(
                groupMappings = 0, nodeMappings = 0,
                syncStates = 1, tombstones = 3, ackOutbox = 2
            )
        )
    }

    @Test
    fun aLiveDeviceIsNeverRecovered() {
        assertFalse(
            StarJumpSyncMetadataRecovery.shouldRecover(
                groupMappings = 1, nodeMappings = 0,
                syncStates = 1, tombstones = 1, ackOutbox = 0
            )
        )
        assertFalse(
            StarJumpSyncMetadataRecovery.shouldRecover(
                groupMappings = 0, nodeMappings = 2,
                syncStates = 1, tombstones = 0, ackOutbox = 0
            )
        )
    }

    @Test
    fun aCleanDeviceWithNoMetadataIsNotRecovered() {
        assertFalse(
            StarJumpSyncMetadataRecovery.shouldRecover(
                groupMappings = 0, nodeMappings = 0,
                syncStates = 0, tombstones = 0, ackOutbox = 0
            )
        )
    }

    @Test(expected = IllegalArgumentException::class)
    fun negativeCountsAreRejected() {
        StarJumpSyncMetadataRecovery.shouldRecover(0, 0, -1, 0, 0)
    }
}
