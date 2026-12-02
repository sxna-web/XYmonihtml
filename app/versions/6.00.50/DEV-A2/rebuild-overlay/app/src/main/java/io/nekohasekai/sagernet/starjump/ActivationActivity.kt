package io.nekohasekai.sagernet.starjump

import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.text.InputType
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import io.nekohasekai.sagernet.R

class ActivationActivity : AppCompatActivity() {

    private lateinit var prefs: android.content.SharedPreferences
    private lateinit var codeInput: EditText
    private lateinit var statusText: TextView
    private lateinit var expireText: TextView
    private lateinit var linkBox: LinearLayout

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_activation)
        prefs = getSharedPreferences("starjump", MODE_PRIVATE)

        codeInput = findViewById(R.id.cardCode)
        statusText = findViewById(R.id.statusText)
        expireText = findViewById(R.id.expireText)
        linkBox = findViewById(R.id.linkBox)

        findViewById<Button>(R.id.activateBtn).setOnClickListener { doActivate() }
        findViewById<Button>(R.id.bindBtn).setOnClickListener { askAdminCode() }
        // Owner request: after a successful activation the user wants to land on the home
        // screen without hunting for the back button.
        findViewById<Button>(R.id.homeBtn).setOnClickListener { goHome() }

        // Null-safe: the page must not crash if an older layout is still in place.
        findViewById<TextView>(R.id.buildVersion)?.text =
            "版本 " + io.nekohasekai.sagernet.BuildConfig.VERSION_NAME
        refreshState()
        checkUpdate()
    }

    private var homeScheduled = false

    private fun goHome() {
        if (isFinishing) return
        finish()
    }

    /** Give the success text a moment to be read, then return to the main page. */
    private fun goHomeSoon() {
        if (homeScheduled) return
        homeScheduled = true
        statusText.postDelayed({ goHome() }, 2200L)
    }

    private fun deviceId(): String = StarJumpDeviceIdentity.getOrCreate(this)

    private fun base(): String = prefs.getString("api_base", StarJumpApi.PREFERRED_BASE) ?: StarJumpApi.PREFERRED_BASE

    private fun refreshState() {
        val entitlements = StarJumpEntitlementStore.readAll(this)
        if (entitlements.isEmpty()) {
            statusText.text = getString(R.string.sj_not_activated)
            expireText.text = ""
            linkBox.removeAllViews()
            return
        }
        statusText.text = "已激活（${entitlements.size} 条独立授权）"
        val latestExpiry = entitlements.mapNotNull { it.record.expiresAt }.maxOrNull() ?: "-"
        expireText.text = getString(R.string.sj_expire_at, latestExpiry)
        loadLinks(entitlements.map { it.token })
    }

    private fun loadLinks(tokens: List<String>) {
        Thread {
            val list = StarJumpApi.links(base(), deviceId(), tokens)
            runOnUiThread {
                linkBox.removeAllViews()
                if (list.isEmpty()) return@runOnUiThread
                val title = TextView(this)
                title.text = getString(R.string.sj_links_title)
                title.textSize = 15f
                linkBox.addView(title)
                for (item in list) {
                    val b = Button(this)
                    b.text = item.title
                    b.setOnClickListener { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(item.url))) }
                    linkBox.addView(b)
                }
            }
        }.start()
    }

    private fun doActivate() {
        val code = codeInput.text.toString().trim().uppercase()
        if (code.isEmpty()) {
            toast(getString(R.string.sj_card_empty)); return
        }
        statusText.text = getString(R.string.sj_activating)
        Thread {
            val r = StarJumpApi.redeem(base(), code, deviceId())
            runOnUiThread {
                if (r.ok) {
                    val token = r.token.orEmpty()
                    val saved = StarJumpEntitlementStore.saveRedeemed(
                        this,
                        token,
                        r.adminUserId,
                        r.entitlementId,
                        r.cardId,
                        r.expiresAt
                    )
                    if (!saved) {
                        statusText.text = "激活成功，但本地安全保存未通过校验；旧授权数据已保留，请勿清除应用数据"
                        return@runOnUiThread
                    }
                    val entitlements = StarJumpEntitlementStore.readAll(this)
                    statusText.text = "${getString(R.string.sj_activate_ok, r.days)}（共 ${entitlements.size} 条独立授权）"
                    expireText.text = getString(R.string.sj_expire_at, r.expiresAt ?: "-")
                    loadLinks(entitlements.map { it.token })
                    // A new card is exactly when the dynamic catalog must be pulled immediately.
                    StarJumpCatalogSyncScheduler.ensurePeriodic(this)
                    StarJumpCatalogSyncScheduler.requestImmediate(this)
                    goHomeSoon()
                } else {
                    statusText.text = r.error ?: getString(R.string.sj_activate_failed)
                }
            }
        }.start()
    }

    private fun askAdminCode() {
        val input = EditText(this)
        input.hint = getString(R.string.sj_admin_code_hint)
        input.inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_CHARACTERS
        val dialog = AlertDialog.Builder(this)
            .setTitle(R.string.sj_bind_admin)
            .setView(input)
            .setPositiveButton(android.R.string.ok) { _, _ ->
                val code = input.text.toString().trim().uppercase()
                if (code.length < 4) { toast(getString(R.string.sj_admin_code_invalid)); return@setPositiveButton }
                Thread {
                    val r = StarJumpApi.resolve(base(), code)
                    runOnUiThread {
                        if (r.ok) {
                            prefs.edit().putString("admin_code", code).putString("admin_user_id", r.adminUserId).apply()
                            toast(getString(R.string.sj_bind_ok, r.adminName ?: code))
                        } else {
                            toast(r.error ?: getString(R.string.sj_admin_code_invalid))
                        }
                    }
                }.start()
            }
            .setNeutralButton("领取免费分组") { _, _ ->
                val code = input.text.toString().trim().uppercase()
                if (code.length < 4) {
                    toast(getString(R.string.sj_admin_code_invalid))
                    return@setNeutralButton
                }
                claimFreeGrant(code)
            }
            .setNegativeButton(android.R.string.cancel, null)
            .create()
        // The app theme maps button colours to white, which made every dialog action
        // invisible on the white dialog. Pin the colours explicitly.
        dialog.setOnShowListener {
            val accent = 0xFFE85A8A.toInt()
            dialog.getButton(AlertDialog.BUTTON_POSITIVE)?.setTextColor(accent)
            dialog.getButton(AlertDialog.BUTTON_NEUTRAL)?.setTextColor(accent)
            dialog.getButton(AlertDialog.BUTTON_NEGATIVE)?.setTextColor(0xFF666666.toInt())
        }
        dialog.show()
    }

    /**
     * Claim the FREE grant for the administrator behind [code]. Idempotent on the Worker; on
     * success the dynamic catalog is refreshed immediately (guide 3.5.2).
     */
    private fun claimFreeGrant(code: String) {
        Thread {
            val r = StarJumpApi.freeGrant(base(), code, deviceId())
            runOnUiThread {
                val message = when {
                    r.ok && r.alreadyGranted -> "已领取过该管理员的免费分组，无需重复领取"
                    r.ok -> "免费分组领取成功" + (r.adminName?.let { "：$it" } ?: "")
                    else -> r.error ?: "领取失败"
                }
                // Show the result on the page as well: a toast can be missed and is
                // not readable by accessibility tools.
                val shown = if (r.ok && !r.alreadyGranted) {
                    "$message，正在同步节点…\n约 10 秒后到「分组」页查看；如未出现请下拉刷新或重开 App。"
                } else {
                    message
                }
                statusText.text = shown
                toast(message)
                if (r.ok) {
                    StarJumpCatalogSyncScheduler.ensurePeriodic(this)
                    StarJumpCatalogSyncScheduler.requestImmediate(this)
                    goHomeSoon()
                }
            }
        }.start()
    }

    private fun checkUpdate() {
        Thread {
            val info = StarJumpApi.version(base(), 60047)
            runOnUiThread {
                if (info == null || !info.optBoolean("update")) return@runOnUiThread
                val force = info.optBoolean("force")
                val builder = AlertDialog.Builder(this)
                    .setTitle(getString(R.string.sj_update_title))
                    .setMessage(info.optString("notes"))
                    .setPositiveButton(R.string.sj_update_now) { _, _ ->
                        startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(info.optString("url"))))
                    }
                    .setCancelable(!force)
                if (!force) builder.setNegativeButton(android.R.string.cancel, null)
                builder.show()
            }
        }.start()
    }

    private fun toast(msg: String) = Toast.makeText(this, msg, Toast.LENGTH_SHORT).show()
}
