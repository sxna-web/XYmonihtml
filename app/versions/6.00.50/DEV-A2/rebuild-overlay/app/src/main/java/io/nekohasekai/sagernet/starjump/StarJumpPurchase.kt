package io.nekohasekai.sagernet.starjump

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.widget.Toast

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

    /** Public fallback confirmed by the owner: the backend's shared Baidu purchase link. */
    const val PUBLIC_FALLBACK = "https://www.baidu.com/"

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
