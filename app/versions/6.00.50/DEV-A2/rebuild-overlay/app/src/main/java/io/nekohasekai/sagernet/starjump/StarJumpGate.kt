package io.nekohasekai.sagernet.starjump

import android.app.Activity
import android.content.Intent
import android.view.View
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.drawerlayout.widget.DrawerLayout
import com.google.android.material.navigation.NavigationView
import com.google.android.material.snackbar.Snackbar
import io.nekohasekai.sagernet.Key
import io.nekohasekai.sagernet.R
import io.nekohasekai.sagernet.SagerNet
import io.nekohasekai.sagernet.database.DataStore
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * 启动检查：未激活 / 即将到期 / 已过期；同时安装动态目录的后台同步计划。
 * 不做全屏弹窗，只弹一次引导 + 底部提示条（不打断使用）。
 */
object StarJumpGate {

    fun check(activity: Activity, root: View) {
        // FakeDNS returns a fake IP (198.18.x) to the app's own HTTP client. Across a VPN
        // restart the system resolver keeps that fake IP while the fresh core no longer has
        // its record, so the tunnel closes the app's connection ("connection closed").
        // This client does not need fake DNS; use real answers for its requests.
        runCatching {
            if (DataStore.enableFakeDns) DataStore.enableFakeDns = false
        }
        // Fresh installs have no persisted speed interval (the 1000 default only exists in the
        // settings XML), so the traffic loop ran with 0 = disabled and every up/down rate stayed
        // at zero. Restore the documented default once; a user choice is never overwritten.
        runCatching {
            if (DataStore.configurationStore.getString(Key.SPEED_INTERVAL) == null) {
                DataStore.speedInterval = 1000
                // The traffic loop reads this once when the service starts and exits when it is
                // zero, so an already-running tunnel must be reloaded to pick the default up.
                if (DataStore.serviceState.started) {
                    SagerNet.reloadService()
                }
            }
        }
        // Card/tutorial entries in the drawer are actions, not pages. NavigationView used to
        // leave them checked, so a second tap only closed the drawer instead of opening them.
        runCatching { StarJumpPurchase.applyPrefill(activity) }
        runCatching { StarJumpPurchase.refresh(activity) }
        runCatching { uncheckDrawerActions(activity) }
        // Owner request (2026-12-02): the drawer top is a card area with "my cards", a settings
        // gear and an always-available purchase entry.
        runCatching { wireDrawerHeader(activity) }
        // Schedule the dynamic-catalog sync (unique periodic work + foreground trigger). This is
        // the app's existing startup hook, so no other Activity/Application source changes.
        StarJumpForegroundCatalogSync.install(activity)
        val prefs = activity.getSharedPreferences("starjump", Activity.MODE_PRIVATE)
        val entitlements = StarJumpEntitlementStore.readAll(activity)
        if (entitlements.isEmpty()) {
            val guided = prefs.getBoolean("guided", false)
            if (!guided) {
                prefs.edit().putBoolean("guided", true).apply()
                activity.startActivity(Intent(activity, ActivationActivity::class.java))
            } else {
                Snackbar.make(root, "尚未激活卡密", Snackbar.LENGTH_INDEFINITE)
                    .setAction("去激活") {
                        activity.startActivity(Intent(activity, ActivationActivity::class.java))
                    }
                    .show()
            }
            return
        }

        val remaining = entitlements.mapNotNull { it.record.expiresAt?.let(::daysLeft) }
        if (remaining.isEmpty()) return
        val active = remaining.filter { it >= 0 }
        if (active.isEmpty()) {
            Snackbar.make(root, "所有已保存的卡密授权均已过期，节点停止更新", Snackbar.LENGTH_INDEFINITE)
                .setAction("续费") {
                    activity.startActivity(Intent(activity, ActivationActivity::class.java))
                }
                .show()
        } else {
            val soonest = active.minOrNull() ?: return
            if (soonest <= 3) {
                Snackbar.make(root, "有授权还有 $soonest 天到期；其他管理员的有效授权不受影响", Snackbar.LENGTH_LONG)
                    .setAction("查看") {
                        activity.startActivity(Intent(activity, ActivationActivity::class.java))
                    }
                    .show()
            }
        }
    }

    private fun uncheckDrawerActions(activity: Activity) {
        val navigation = activity.findViewById<NavigationView>(R.id.nav_view)
            ?: activity.findViewById(R.id.nav_view_black) ?: return
        for (id in intArrayOf(R.id.nav_card, R.id.nav_tutorial)) {
            navigation.menu.findItem(id)?.apply {
                isCheckable = false
                // Also clear a persisted checked state, otherwise the old state still makes the
                // first tap a no-op after a restored Activity.
                isChecked = false
            }
        }
    }

    private fun wireDrawerHeader(activity: Activity) {
        for (navId in intArrayOf(R.id.nav_view, R.id.nav_view_black)) {
            val navigation = activity.findViewById<NavigationView>(navId) ?: continue
            if (navigation.headerCount == 0) continue
            val header = navigation.getHeaderView(0) ?: continue
            val drawer = activity.findViewById<DrawerLayout>(R.id.drawer_layout)

            // The drawer starts under the status bar; add the real top inset once so the
            // card is not clipped (owner report 2026-12-02).
            val baseTop = header.paddingTop
            ViewCompat.setOnApplyWindowInsetsListener(header) { view, insets ->
                val top = insets.getInsets(WindowInsetsCompat.Type.statusBars()).top
                view.setPadding(view.paddingLeft, baseTop + top, view.paddingRight, view.paddingBottom)
                insets
            }
            header.findViewById<View>(R.id.navHeaderCardsRow)?.setOnClickListener {
                drawer?.closeDrawers()
                activity.startActivity(Intent(activity, ActivationActivity::class.java))
            }
            header.findViewById<View>(R.id.navHeaderPurchase)?.setOnClickListener {
                drawer?.closeDrawers()
                StarJumpPurchase.open(activity)
            }
        }
    }

    private fun daysLeft(text: String): Int? {
        return try {
            val fmt = SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.US)
            val end: Date = fmt.parse(text) ?: return null
            ((end.time - System.currentTimeMillis()) / 86400000L).toInt()
        } catch (e: Exception) {
            null
        }
    }
}
