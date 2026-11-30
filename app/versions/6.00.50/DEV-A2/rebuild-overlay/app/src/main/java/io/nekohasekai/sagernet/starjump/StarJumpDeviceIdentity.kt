package io.nekohasekai.sagernet.starjump

import android.content.Context
import androidx.room.withTransaction
import io.nekohasekai.sagernet.database.preference.KeyValuePair
import io.nekohasekai.sagernet.database.preference.PublicDatabase
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.runBlocking
import java.util.UUID

/**
 * One device identity shared by the main and :bg processes.
 *
 * PublicDatabase is the authority. The old SharedPreferences value is only a
 * migration candidate/mirror; a database failure never falls back to a new ID.
 */
internal object StarJumpDeviceIdentity {

    private const val PREFS_NAME = "starjump"
    private const val PREFS_KEY = "device_id"
    private const val DATABASE_KEY = "starjump.device_id"
    private val pattern = Regex("^[A-Za-z0-9_-]{8,80}$")

    fun getOrCreate(context: Context): String {
        val prefs = context.applicationContext.getSharedPreferences(
            PREFS_NAME,
            Context.MODE_PRIVATE
        )
        val legacy = prefs.getString(PREFS_KEY, null)
        val stored = resolve(
            legacyId = legacy,
            generateCandidate = ::newCandidate
        ) { candidate ->
            try {
                runBlocking(Dispatchers.IO) {
                    PublicDatabase.instance.withTransaction {
                        val dao = PublicDatabase.kvPairDao
                        val current = dao[DATABASE_KEY]
                        if (current != null) {
                            current.string ?: error("DEVICE_IDENTITY_STORE_INVALID")
                        } else {
                            dao.put(KeyValuePair(DATABASE_KEY).put(candidate))
                            dao[DATABASE_KEY]?.string ?: error("DEVICE_IDENTITY_STORE_UNAVAILABLE")
                        }
                    }
                }
            } catch (e: IllegalStateException) {
                throw e
            } catch (_: Exception) {
                error("DEVICE_IDENTITY_STORE_UNAVAILABLE")
            }
        }

        // Best-effort compatibility mirror only; the Room value remains authoritative.
        prefs.edit().putString(PREFS_KEY, stored).commit()
        return stored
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
