package io.nekohasekai.sagernet.widget

import android.content.Context
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.text.TextUtils
import android.util.AttributeSet
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.widget.LinearLayout
import android.widget.TextView
import io.nekohasekai.sagernet.starjump.StarJumpStartupPhase
import io.nekohasekai.sagernet.starjump.StarJumpStartupState
import io.nekohasekai.sagernet.starjump.StarJumpStartupStatus

/**
 * Owner-specified startup capsule (report 2026-12-02): one long rounded pill under the toolbar
 * that walks fetch -> test n/m -> auto connect, prints a check for finished steps, hides after the
 * last step or a manual connection, and keeps a red failure line with a tap-to-retry entry.
 *
 * The capsule owns no state: it renders [StarJumpStartupStatus] snapshots and leaves the view as
 * soon as it is detached, so ViewPager2 page recycling cannot leak a listener.
 */
class StarJumpStartupCapsule @JvmOverloads constructor(
    context: Context, attrs: AttributeSet? = null
) : LinearLayout(context, attrs) {

    private companion object {
        val COLOR_WAITING = 0xFF757575.toInt()
        val COLOR_WAITING_BG = 0xFFF5F5F5.toInt()
        val COLOR_RUNNING = 0xFFEF6C00.toInt()
        val COLOR_RUNNING_BG = 0xFFFFF3E0.toInt()
        val COLOR_DONE = 0xFF2E7D32.toInt()
        val COLOR_DONE_BG = 0xFFE8F5E9.toInt()
        val COLOR_FAILED = 0xFFC62828.toInt()
        val COLOR_FAILED_BG = 0xFFFFEBEE.toInt()
        val COLOR_SEPARATOR = 0xFFBDBDBD.toInt()
        val COLOR_OUTLINE = 0xFFEEEEEE.toInt()
    }

    private val fetchView = makeStepView()
    private val testView = makeStepView()
    private val connectView = makeStepView()
    private val failureView = TextView(context)

    private var showing = false

    private val listener: (StarJumpStartupState) -> Unit = { state ->
        post { render(state) }
    }

    init {
        orientation = VERTICAL
        gravity = Gravity.CENTER_VERTICAL
        visibility = View.GONE
        alpha = 0f
        setPadding(dp(12), dp(8), dp(12), dp(8))
        elevation = dp(2).toFloat()
        background = GradientDrawable().apply {
            cornerRadius = dp(22).toFloat()
            setColor(Color.WHITE)
            setStroke(dp(1), COLOR_OUTLINE)
        }

        val row = LinearLayout(context).apply {
            orientation = HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        row.addView(fetchView)
        row.addView(makeSeparator())
        row.addView(testView)
        row.addView(makeSeparator())
        row.addView(connectView)
        addView(row)

        failureView.apply {
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
            setTextColor(COLOR_FAILED)
            maxLines = 1
            ellipsize = TextUtils.TruncateAt.END
            setPadding(0, dp(6), 0, 0)
            visibility = View.GONE
        }
        addView(failureView)

        // Retry is the only interaction: tapping the failure line must not be a dead end.
        setOnClickListener {
            if (StarJumpStartupStatus.snapshot().failure != null) {
                StarJumpStartupStatus.retry(context)
            }
        }
    }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        StarJumpStartupStatus.addListener(listener)
    }

    override fun onDetachedFromWindow() {
        StarJumpStartupStatus.removeListener(listener)
        super.onDetachedFromWindow()
    }

    private fun render(state: StarJumpStartupState) {
        if (!state.visible) {
            hide()
            return
        }
        show()
        bind(fetchView, fetchLabel(state), state.fetch)
        bind(testView, testLabel(state), state.test)
        bind(connectView, connectLabel(state), state.connect)

        val failure = state.failure
        if (failure != null) {
            failureView.visibility = View.VISIBLE
            failureView.text = "⚠ $failure · 点此重试"
        } else {
            failureView.visibility = View.GONE
        }
        isClickable = failure != null
        isFocusable = failure != null
    }

    private fun show() {
        if (showing) return
        showing = true
        animate().cancel()
        alpha = 0f
        visibility = View.VISIBLE
        animate().alpha(1f).setDuration(150L).start()
    }

    private fun hide() {
        if (!showing) return
        showing = false
        animate().cancel()
        animate().alpha(0f).setDuration(200L).withEndAction {
            visibility = View.GONE
        }.start()
    }

    private fun fetchLabel(state: StarJumpStartupState): String = when (state.fetch) {
        StarJumpStartupPhase.WAITING -> "获取节点"
        StarJumpStartupPhase.RUNNING -> "正在获取"
        StarJumpStartupPhase.DONE -> "获取完成"
        StarJumpStartupPhase.FAILED -> "获取失败"
    }

    private fun testLabel(state: StarJumpStartupState): String = when (state.test) {
        StarJumpStartupPhase.WAITING -> "测速"
        StarJumpStartupPhase.RUNNING ->
            if (state.total > 0) "测速 ${state.tested}/${state.total}" else "测速中"

        StarJumpStartupPhase.DONE ->
            if (state.total > 0) "测速 ${state.total}/${state.total}" else "测速完成"

        StarJumpStartupPhase.FAILED -> "测速失败"
    }

    private fun connectLabel(state: StarJumpStartupState): String = when (state.connect) {
        StarJumpStartupPhase.WAITING -> "连接"
        StarJumpStartupPhase.RUNNING -> "正在连接"
        StarJumpStartupPhase.DONE -> "已连接"
        StarJumpStartupPhase.FAILED -> "连接失败"
    }

    private fun bind(view: TextView, label: String, phase: StarJumpStartupPhase) {
        val foreground: Int
        val background: Int
        val prefix: String
        when (phase) {
            StarJumpStartupPhase.WAITING -> {
                foreground = COLOR_WAITING
                background = COLOR_WAITING_BG
                prefix = "○"
            }

            StarJumpStartupPhase.RUNNING -> {
                foreground = COLOR_RUNNING
                background = COLOR_RUNNING_BG
                prefix = "●"
            }

            StarJumpStartupPhase.DONE -> {
                foreground = COLOR_DONE
                background = COLOR_DONE_BG
                prefix = "✓"
            }

            StarJumpStartupPhase.FAILED -> {
                foreground = COLOR_FAILED
                background = COLOR_FAILED_BG
                prefix = "!"
            }
        }
        view.text = "$prefix $label"
        view.setTextColor(foreground)
        view.background = GradientDrawable().apply {
            cornerRadius = dp(11).toFloat()
            setColor(background)
        }
    }

    private fun makeStepView(): TextView = TextView(context).apply {
        setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
        maxLines = 1
        ellipsize = TextUtils.TruncateAt.END
        gravity = Gravity.CENTER
        setPadding(dp(8), dp(4), dp(8), dp(4))
    }

    private fun makeSeparator(): TextView = TextView(context).apply {
        text = "›"
        setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
        setTextColor(COLOR_SEPARATOR)
        setPadding(dp(4), 0, dp(4), 0)
        gravity = Gravity.CENTER
    }

    private fun dp(value: Int): Int = TypedValue.applyDimension(
        TypedValue.COMPLEX_UNIT_DIP, value.toFloat(), resources.displayMetrics
    ).toInt()
}
