package io.nekohasekai.sagernet.starjump

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.widget.Toast
import kotlinx.coroutines.DelicateCoroutinesApi
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.GlobalScope
import kotlinx.coroutines.launch

/**
 * Purchase entry (owner request 2026-12-02).
 *
 * The real link belongs to the VIP administrator who owns the card and is configured in the
 * admin backend. Until that endpoint exists on the app Worker, the documented public fallback
 * (the super-admin-changeable Baidu link) is used, so the entry is never a dead button.
 *
 * A future backend response can be cached under [KEY] in the `starjump` preferences; the
 * lookup already prefers that cached value, so no app change will be needed for the switch.
 */
internal object StarJumpPurchase {

    private const val PREFS = "starjump"
    private const val KEY = "purchase_url"
    private const val ASSET = "starjump_prefill.properties"
    private const val APPLIED = "prefill_applied"

    /** Public fallback confirmed by the owner: the backend's shared Baidu purchase link. */
    const val PUBLIC_FALLBACK = "https://www.baidu.com/"

    /**
     * Per-admin builds: the owner can bake `purchase_url=...` into
     * `assets/starjump_prefill.properties` before building, so an APK shared by one VIP
     * administrator already shows that administrator's purchase entry - before any binding
     * or activation. Applied once, never overriding a later user/backend value.
     */
    fun applyPrefill(context: Context) {
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        if (prefs.getBoolean(APPLIED, false)) return
        val baked = runCatching {
            context.assets.open(ASSET).use { input ->
                java.util.Properties().apply { load(input) }.getProperty("purchase_url")
            }
        }.getOrNull()?.trim()
        prefs.edit().apply {
            if (!baked.isNullOrBlank()) putString(KEY, baked)
            putBoolean(APPLIED, true)
        }.apply()
    }

    /**
     * Resolve the administrator-specific purchase entry from the Worker using the device's own
     * entitlement token. Best-effort: a missing endpoint, expired token or offline device leaves
     * the cached/public link untouched. Never asks the user for an admin code.
     */
    @OptIn(DelicateCoroutinesApi::class)
    fun refresh(context: Context) {
        val app = context.applicationContext
        GlobalScope.launch(Dispatchers.IO) {
            val tokens = runCatching { StarJumpEntitlementStore.readAll(app) }
                .getOrNull().orEmpty().map { it.token }
            if (tokens.isEmpty()) return@launch
            val deviceId = runCatching { StarJumpDeviceIdentity.getOrCreate(app) }.getOrNull()
                ?: return@launch
            val prefs = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            val base = prefs.getString("api_base", StarJumpApi.PREFERRED_BASE)
                ?: StarJumpApi.PREFERRED_BASE
            val resolved = StarJumpApi.purchaseUrl(base, deviceId, tokens) ?: return@launch
            prefs.edit().putString(KEY, resolved).apply()
        }
    }

    fun url(context: Context): String {
        val cached = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .getString(KEY, null)
        return cached?.trim()?.takeIf {
            it.startsWith("http://") || it.startsWith("https://")
        } ?: PUBLIC_FALLBACK
    }

    fun open(context: Context) {
        val intent = Intent(Intent.ACTION_VIEW, Uri.parse(url(context)))
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        runCatching { context.startActivity(intent) }.onFailure {
            Toast.makeText(context, "没有可用的浏览器", Toast.LENGTH_SHORT).show()
        }
    }
}
