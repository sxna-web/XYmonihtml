package io.nekohasekai.sagernet.starjump

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.Assert.assertThrows

class StarJumpDeviceIdentityTest {

    @Test
    fun validLegacyIdIsUsedAsTheFirstDatabaseCandidate() {
        val legacy = "d1234567890abcdef"
        var candidateSeen: String? = null
        val result = StarJumpDeviceIdentity.resolve(
            legacyId = legacy,
            generateCandidate = { "dnewcandidate123456" },
            getOrCreate = { candidate -> candidateSeen = candidate; candidate }
        )
        assertEquals(legacy, candidateSeen)
        assertEquals(legacy, result)
    }

    @Test
    fun invalidLegacyIdUsesANewValidCandidate() {
        val generated = "d1234567890abcdef1234567890abcdef"
        var candidateSeen: String? = null
        val result = StarJumpDeviceIdentity.resolve(
            legacyId = "bad id",
            generateCandidate = { generated },
            getOrCreate = { candidate -> candidateSeen = candidate; candidate }
        )
        assertEquals(generated, candidateSeen)
        assertEquals(generated, result)
    }

    @Test
    fun persistedDatabaseIdentityWinsOverLegacyPreference() {
        val result = StarJumpDeviceIdentity.resolve(
            legacyId = "d_legacy123456",
            generateCandidate = { "dnewcandidate123456" },
            getOrCreate = { "d_database123456" }
        )
        assertEquals("d_database123456", result)
    }

    @Test
    fun invalidPersistedIdentityFailsClosed() {
        assertThrows(IllegalArgumentException::class.java) {
            StarJumpDeviceIdentity.resolve(
                legacyId = "d_legacy123456",
                generateCandidate = { "dnewcandidate123456" },
                getOrCreate = { "bad" }
            )
        }
    }

    @Test
    fun invalidGeneratedCandidateIsRejectedBeforePersistence() {
        var called = false
        assertThrows(IllegalArgumentException::class.java) {
            StarJumpDeviceIdentity.resolve(
                legacyId = null,
                generateCandidate = { "bad" },
                getOrCreate = { called = true; it }
            )
        }
        assertFalse(called)
    }

    @Test
    fun databaseFailureIsNotConvertedIntoAnotherIdentity() {
        var generated = false
        assertThrows(IllegalStateException::class.java) {
            StarJumpDeviceIdentity.resolve(
                legacyId = "d_legacy123456",
                generateCandidate = { generated = true; "dnewcandidate123456" },
                getOrCreate = { error("database unavailable") }
            )
        }
        assertFalse(generated)
    }
}
