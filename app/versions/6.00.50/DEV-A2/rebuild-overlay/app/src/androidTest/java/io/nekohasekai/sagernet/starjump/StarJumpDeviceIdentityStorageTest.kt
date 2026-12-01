package io.nekohasekai.sagernet.starjump

import android.content.Context
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import java.io.File
import java.util.UUID
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class StarJumpDeviceIdentityStorageTest {

    private val context by lazy {
        InstrumentationRegistry.getInstrumentation().targetContext.applicationContext
    }

    @Test
    fun isolatedDirectoryPersistsOneIdentityAcrossCalls() {
        withIsolatedStore { directory, preferencesName ->
            val first = StarJumpDeviceIdentity.getOrCreate(
                context,
                storageDirectory = directory,
                preferencesName = preferencesName
            )
            val second = StarJumpDeviceIdentity.getOrCreate(
                context,
                storageDirectory = directory,
                preferencesName = preferencesName
            )
            assertTrue(StarJumpDeviceIdentity.isValid(first))
            assertEquals(first, second)
            assertTrue(File(directory, "starjump-device-id").isFile)
        }
    }

    @Test
    fun isolatedLegacyPreferenceIsMigratedIntoTheFileStore() {
        withIsolatedStore { directory, preferencesName ->
            val legacy = "dlegacy" + UUID.randomUUID().toString().replace("-", "")
            context.getSharedPreferences(preferencesName, Context.MODE_PRIVATE)
                .edit().putString("device_id", legacy).commit()
            val actual = StarJumpDeviceIdentity.getOrCreate(
                context,
                storageDirectory = directory,
                preferencesName = preferencesName
            )
            assertEquals(legacy, actual)
            assertEquals(legacy, File(directory, "starjump-device-id").readText(Charsets.UTF_8))
        }
    }

    @Test
    fun invalidIsolatedPersistedIdentityFailsClosed() {
        withIsolatedStore { directory, preferencesName ->
            File(directory, "starjump-device-id").writeText("invalid", Charsets.UTF_8)
            var rejected = false
            try {
                StarJumpDeviceIdentity.getOrCreate(
                    context,
                    storageDirectory = directory,
                    preferencesName = preferencesName
                )
            } catch (expected: IllegalArgumentException) {
                rejected = expected.message == "DEVICE_IDENTITY_STORE_INVALID"
            }
            assertTrue("Invalid persisted identity must fail closed", rejected)
        }
    }

    private inline fun withIsolatedStore(block: (File, String) -> Unit) {
        val token = UUID.randomUUID().toString().replace("-", "")
        val directory = File(context.noBackupFilesDir, "starjump-device-identity-test-" + token)
        val preferencesName = "starjump-device-identity-test-" + token
        try {
            assertTrue(directory.mkdirs())
            block(directory, preferencesName)
        } finally {
            directory.deleteRecursively()
            context.getSharedPreferences(preferencesName, Context.MODE_PRIVATE)
                .edit().clear().commit()
        }
    }
}
