package io.nekohasekai.sagernet.starjump

import android.content.Context
import android.util.AtomicFile
import java.io.File
import java.io.FileNotFoundException
import java.io.FileOutputStream
import java.io.RandomAccessFile
import java.util.UUID

/**
 * One device identity shared by the main and :bg processes.
 *
 * The authority is an AtomicFile under noBackupFilesDir, guarded by an OS file lock.
 * The old SharedPreferences value is only a one-time migration candidate/mirror.
 * This deliberately avoids PublicDatabase because custom settings backups export and
 * reset the KeyValuePair table.
 */
internal object StarJumpDeviceIdentity {

    private const val PREFS_NAME = "starjump"
    private const val PREFS_KEY = "device_id"
    private const val LOCK_FILE = "starjump-device-id.lock"
    private const val ID_FILE = "starjump-device-id"
    private val pattern = Regex("^[A-Za-z0-9_-]{8,80}$")

    @Synchronized
    fun getOrCreate(
        context: Context,
        storageDirectory: File? = null,
        preferencesName: String = PREFS_NAME
    ): String {
        val appContext = context.applicationContext
        // Optional overrides are used only by isolated instrumentation probes.\n        // Production callers retain the original noBackupFilesDir and preference key.\n        val directory = storageDirectory ?: appContext.noBackupFilesDir
        if (!directory.exists() && !directory.mkdirs() && !directory.exists()) {
            error("DEVICE_IDENTITY_STORE_UNAVAILABLE")
        }
        val atomicFile = AtomicFile(File(directory, ID_FILE))
        val prefs = appContext.getSharedPreferences(preferencesName, Context.MODE_PRIVATE)
        val legacy = prefs.getString(PREFS_KEY, null)

        val stored = try {
            RandomAccessFile(File(directory, LOCK_FILE), "rw").use { lockHandle ->
                lockHandle.channel.lock().use {
                    val existing = readStored(atomicFile)
                    if (existing != null) {
                        require(isValid(existing)) { "DEVICE_IDENTITY_STORE_INVALID" }
                        existing
                    } else {
                        resolve(
                            legacyId = legacy,
                            generateCandidate = ::newCandidate
                        ) { candidate ->
                            writeStored(atomicFile, candidate)
                            readStored(atomicFile) ?: error("DEVICE_IDENTITY_STORE_UNAVAILABLE")
                        }
                    }
                }
            }
        } catch (e: IllegalArgumentException) {
            throw e
        } catch (e: IllegalStateException) {
            if (e.message == "DEVICE_IDENTITY_STORE_INVALID" ||
                e.message == "DEVICE_IDENTITY_STORE_UNAVAILABLE"
            ) throw e
            error("DEVICE_IDENTITY_STORE_UNAVAILABLE")
        } catch (_: Exception) {
            error("DEVICE_IDENTITY_STORE_UNAVAILABLE")
        }

        // Best-effort compatibility mirror only; the no-backup file remains authoritative.
        prefs.edit().putString(PREFS_KEY, stored).commit()
        return stored
    }

    private fun readStored(file: AtomicFile): String? {
        return try {
            file.openRead().bufferedReader(Charsets.UTF_8).use { it.readText().trim() }
        } catch (_: FileNotFoundException) {
            null
        }
    }

    private fun writeStored(file: AtomicFile, value: String) {
        var output: FileOutputStream? = null
        try {
            output = file.startWrite()
            output.write(value.toByteArray(Charsets.UTF_8))
            output.fd.sync()
            file.finishWrite(output)
            output = null
        } catch (_: Exception) {
            output?.let { file.failWrite(it) }
            error("DEVICE_IDENTITY_STORE_UNAVAILABLE")
        }
    }

    internal fun resolve(
        legacyId: String?,
        generateCandidate: () -> String,
        getOrCreate: (String) -> String
    ): String {
        val candidate = legacyId?.takeIf(::isValid) ?: generateCandidate()
        require(isValid(candidate)) { "DEVICE_IDENTITY_CANDIDATE_INVALID" }
        val stored = getOrCreate(candidate)
        require(isValid(stored)) { "DEVICE_IDENTITY_STORE_INVALID" }
        return stored
    }

    internal fun isValid(value: String): Boolean = pattern.matches(value)

    private fun newCandidate(): String =
        "d" + UUID.randomUUID().toString().replace("-", "")
}
