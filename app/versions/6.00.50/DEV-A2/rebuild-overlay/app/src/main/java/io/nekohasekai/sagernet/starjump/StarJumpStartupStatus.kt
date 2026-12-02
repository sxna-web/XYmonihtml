package io.nekohasekai.sagernet.starjump

import android.content.Context
import io.nekohasekai.sagernet.bg.AutoNodeStartup
import io.nekohasekai.sagernet.bg.BaseService
import io.nekohasekai.sagernet.database.DataStore
import io.nekohasekai.sagernet.ktx.Logs
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.atomic.AtomicBoolean
import kotlinx.coroutines.DelicateCoroutinesApi
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.GlobalScope
import kotlinx.coroutines.launch

/** One stage of the owner-specified startup chain: fetch -> test -> auto connect. */
enum class StarJumpStartupPhase { WAITING, RUNNING, DONE, FAILED }

/**
 * Immutable snapshot rendered by [io.nekohasekai.sagernet.widget.StarJumpStartupCapsule].
 *
 * The capsule is the owner's replacement for the bottom snackbar (report 2026-12-02): the user
 * must see "fetching nodes / testing n of m / auto connecting" right under the toolbar. It is a
 * main-process-only, in-memory object: nothing is persisted and no token/URL is kept here.
 */
data class StarJumpStartupState(
    val visible: Boolean = false,
    val fetch: StarJumpStartupPhase = StarJumpStartupPhase.WAITING,
    val test: StarJumpStartupPhase = StarJumpStartupPhase.WAITING,
    val connect: StarJumpStartupPhase = StarJumpStartupPhase.WAITING,
    val tested: Int = 0,
    val total: Int = 0,
    val failure: String? = null,
)

/**
 * Single source of truth for the startup capsule.
 *
 * Writers: the sync request (fetch), [AutoNodeStartup] (test), and the service state callback
 * (connect). Readers: the capsule views, which may be attached/detached as ViewPager2 pages are
 * recreated - so this object never holds a view and listeners are plain function references that
 * the view removes on detach.
 *
 * Every mutation is guarded against the already-connected case: once the user is connected the
 * capsule must never appear again, and a manual connect dismisses any visible capsule immediately
 * (owner rule 2026-12-02).
 */
object StarJumpStartupStatus {

    private val listeners = CopyOnWriteArrayList<(StarJumpStartupState) -> Unit>()
    private val retrying = AtomicBoolean(false)

    @Volatile
    private var current = StarJumpStartupState()

    /** Current snapshot; also delivered to a listener added after a change. */
    fun snapshot(): StarJumpStartupState = current

    fun addListener(listener: (StarJumpStartupState) -> Unit) {
        listeners.addIfAbsent(listener)
        listener(current)
    }

    fun removeListener(listener: (StarJumpStartupState) -> Unit) {
        listeners.remove(listener)
    }

    private fun mutate(block: (StarJumpStartupState) -> StarJumpStartupState) {
        val next = synchronized(this) {
            val value = block(current)
            current = value
            value
        }
        for (listener in listeners) {
            runCatching { listener(next) }
        }
    }

    private fun connected(): Boolean = DataStore.serviceState.started

    /** A sync was requested from the foreground/activation flow. */
    fun beginFetch() {
        if (connected()) return
        // Never rewind an active chain: the resume trigger fires after the startup test has
        // already begun, and resetting it would drop the test progress the user is watching.
        val running = current
        if (running.visible && (running.test != StarJumpStartupPhase.WAITING ||
                running.connect != StarJumpStartupPhase.WAITING)
        ) {
            return
        }
        mutate {
            it.copy(
                visible = true,
                fetch = StarJumpStartupPhase.RUNNING,
                test = StarJumpStartupPhase.WAITING,
                connect = StarJumpStartupPhase.WAITING,
                tested = 0,
                total = 0,
                failure = null,
            )
        }
    }

    /** The background worker committed a snapshot (broadcast) or startup testing is about to run. */
    fun fetchFinished() {
        if (connected()) return
        mutate {
            if (!it.visible || it.fetch != StarJumpStartupPhase.RUNNING) it
            else it.copy(fetch = StarJumpStartupPhase.DONE)
        }
    }

    fun fetchFailed(message: String) {
        if (connected()) return
        mutate {
            it.copy(
                visible = true,
                fetch = StarJumpStartupPhase.FAILED,
                failure = message.take(80),
            )
        }
    }

    fun testStarted(total: Int) {
        if (connected()) return
        mutate {
            it.copy(
                visible = true,
                // Testing only uses committed nodes, so the fetch stage is over by definition.
                fetch = if (it.fetch == StarJumpStartupPhase.FAILED) it.fetch else StarJumpStartupPhase.DONE,
                test = StarJumpStartupPhase.RUNNING,
                tested = 0,
                total = total,
                failure = null,
            )
        }
    }

    fun testProgress(tested: Int) {
        mutate {
            if (!it.visible || it.test != StarJumpStartupPhase.RUNNING) it
            else it.copy(tested = tested.coerceIn(0, it.total))
        }
    }

    /**
     * Testing finished. An empty group is a normal state (fresh install/claim), so it just hides
     * the capsule; no usable node is a real failure with a retry entry.
     */
    fun testFinished(total: Int, usable: Int) {
        if (connected()) {
            finish()
            return
        }
        if (total <= 0) {
            finish()
            return
        }
        mutate {
            it.copy(
                visible = true,
                fetch = StarJumpStartupPhase.DONE,
                test = StarJumpStartupPhase.DONE,
                tested = total,
                total = total,
                failure = if (usable <= 0) "没有可用节点，点此重试" else null,
            )
        }
    }

    fun connectStarted() {
        if (connected()) {
            finish()
            return
        }
        mutate {
            it.copy(visible = true, connect = StarJumpStartupPhase.RUNNING, failure = null)
        }
    }

    fun connectFailed(message: String?) {
        mutate {
            it.copy(
                visible = true,
                connect = StarJumpStartupPhase.FAILED,
                failure = (message ?: "连接失败").take(80),
            )
        }
    }

    /** Connected, or the user manually connected/disconnected: the whole chain is over. */
    fun finish() {
        mutate { if (!it.visible) it else it.copy(visible = false) }
    }

    /** Called from the service callback thread; the capsule posts to the main thread itself. */
    fun onServiceState(state: BaseService.State, message: String?) {
        when (state) {
            BaseService.State.Connecting -> {
                if (current.visible && current.connect != StarJumpStartupPhase.DONE) {
                    mutate { it.copy(connect = StarJumpStartupPhase.RUNNING) }
                }
            }

            BaseService.State.Connected -> finish()

            BaseService.State.Stopped, BaseService.State.Stopping -> {
                val showing = current
                if (showing.visible && showing.connect == StarJumpStartupPhase.RUNNING) {
                    if (message != null) connectFailed(message) else finish()
                }
            }

            else -> Unit
        }
    }

    /**
     * Owner rule: a failed step keeps the capsule and offers a retry entry. Retry re-requests the
     * catalog sync and re-runs the startup test/auto-connect, serialized by the app's test gate.
     */
    @OptIn(DelicateCoroutinesApi::class)
    fun retry(context: Context) {
        if (!retrying.compareAndSet(false, true)) return
        val app = context.applicationContext
        beginFetch()
        runCatching { StarJumpCatalogSyncScheduler.requestImmediate(app) }
        GlobalScope.launch(Dispatchers.Main.immediate) {
            try {
                AutoNodeStartup.refreshAndTestSelectedGroup()
            } catch (e: Exception) {
                Logs.w("Startup capsule retry failed", e)
                fetchFailed("重试失败，请检查网络")
            } finally {
                retrying.set(false)
            }
        }
    }
}
