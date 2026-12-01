package io.nekohasekai.sagernet.starjump

import android.app.Application
import android.app.Service
import android.content.Intent
import android.os.Bundle
import android.os.Handler
import android.os.HandlerThread
import android.os.Message
import android.os.Messenger
import android.os.Process
import android.os.SystemClock
import android.os.IBinder
import java.io.File

/**
 * Debug-variant-only IPC probe. It deliberately accepts an isolated storage path
 * from instrumentation; production callers never use this service.
 */
internal abstract class StarJumpDeviceIdentityProbeBaseService : Service() {
    private lateinit var worker: HandlerThread
    private lateinit var messenger: Messenger

    override fun onCreate() {
        super.onCreate()
        worker = HandlerThread("StarJumpDeviceIdentityProbe").also { it.start() }
        messenger = Messenger(Handler(worker.looper) { request ->
            handleRequest(request)
            true
        })
    }

    override fun onBind(intent: Intent?): IBinder = messenger.binder

    override fun onDestroy() {
        if (::worker.isInitialized) worker.quitSafely()
        super.onDestroy()
    }

    private fun handleRequest(request: Message) {
        val replyTo = request.replyTo ?: return
        val input = request.data
        val response = Message.obtain(null, request.what)
        try {
            val directoryPath = requireNotNull(input.getString(KEY_DIRECTORY))
            val preferencesName = requireNotNull(input.getString(KEY_PREFERENCES))
            val startAt = input.getLong(KEY_START_AT)
            while (SystemClock.elapsedRealtime() < startAt) {
                SystemClock.sleep(minOf(20L, startAt - SystemClock.elapsedRealtime()))
            }
            val identity = StarJumpDeviceIdentity.getOrCreate(
                this,
                storageDirectory = File(directoryPath),
                preferencesName = preferencesName
            )
            response.data = Bundle().apply {
                putString(KEY_IDENTITY, identity)
                putInt(KEY_PID, Process.myPid())
                putInt(KEY_UID, Process.myUid())
                putString(KEY_PROCESS, Application.getProcessName())
            }
        } catch (error: Throwable) {
            response.data = Bundle().apply {
                putString(KEY_ERROR, error.javaClass.simpleName + ":" + (error.message ?: ""))
                putInt(KEY_PID, Process.myPid())
                putInt(KEY_UID, Process.myUid())
                putString(KEY_PROCESS, Application.getProcessName())
            }
        }
        try {
            replyTo.send(response)
        } catch (_: Exception) {
            // The instrumentation caller may have timed out or disconnected.
        }
        if (input.getBoolean(KEY_EXIT_AFTER_REPLY, false)) {
            // The debug-only probe owns its process, so it can terminate itself
            // without depending on shell UID permissions to signal app processes.
            SystemClock.sleep(250L)
            Process.killProcess(Process.myPid())
        }
    }

    companion object {
        const val KEY_DIRECTORY = "directory"
        const val KEY_PREFERENCES = "preferences"
        const val KEY_START_AT = "start_at"
        const val KEY_IDENTITY = "identity"
        const val KEY_PID = "pid"
        const val KEY_UID = "uid"
        const val KEY_PROCESS = "process"
        const val KEY_ERROR = "error"
        const val KEY_EXIT_AFTER_REPLY = "exit_after_reply"
    }
}

/** Runs in the app's default/main process. */
internal class StarJumpDeviceIdentityProbeService : StarJumpDeviceIdentityProbeBaseService()

/** Runs in the isolated Android :bg process declared by the debug manifest. */
internal class StarJumpDeviceIdentityBgProbeService : StarJumpDeviceIdentityProbeBaseService()
