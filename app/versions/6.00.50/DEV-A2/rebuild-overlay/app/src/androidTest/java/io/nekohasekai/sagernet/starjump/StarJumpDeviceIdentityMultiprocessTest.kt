package io.nekohasekai.sagernet.starjump

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.Message
import android.os.Messenger
import android.os.ParcelFileDescriptor
import android.os.Process
import android.os.SystemClock
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import java.io.File
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class StarJumpDeviceIdentityMultiprocessTest {
    private val instrumentation get() = InstrumentationRegistry.getInstrumentation()
    private val context: Context get() = instrumentation.targetContext.applicationContext

    private data class ProbeResult(
        val identity: String?,
        val pid: Int,
        val uid: Int,
        val processName: String?,
        val error: String?
    )

    private class BoundProbe(
        val connection: ServiceConnection,
        val messenger: Messenger
    )

    @Test
    fun mainAndBgProcessesShareOneIdentityAcrossConcurrentCreationAndBgRestart() {
        val token = UUID.randomUUID().toString().replace("-", "")
        val directory = File(context.noBackupFilesDir, "starjump-device-identity-multiprocess-$token")
        val preferencesName = "starjump-device-identity-multiprocess-$token"
        assertTrue("Could not create isolated identity directory", directory.mkdirs())

        val pending = ConcurrentHashMap<Int, CountDownLatch>()
        val results = ConcurrentHashMap<Int, ProbeResult>()
        val replyMessenger = Messenger(Handler(Looper.getMainLooper()) { message ->
            val data = message.data
            results[message.what] = ProbeResult(
                data.getString(StarJumpDeviceIdentityProbeBaseService.KEY_IDENTITY),
                data.getInt(StarJumpDeviceIdentityProbeBaseService.KEY_PID),
                data.getInt(StarJumpDeviceIdentityProbeBaseService.KEY_UID),
                data.getString(StarJumpDeviceIdentityProbeBaseService.KEY_PROCESS),
                data.getString(StarJumpDeviceIdentityProbeBaseService.KEY_ERROR)
            )
            pending[message.what]?.countDown()
            true
        })

        var mainProbe: BoundProbe? = null
        var bgProbe: BoundProbe? = null
        var currentBgPid = -1
        try {
            mainProbe = bind(StarJumpDeviceIdentityProbeService::class.java)
            bgProbe = bind(StarJumpDeviceIdentityBgProbeService::class.java)

            val startAt = SystemClock.elapsedRealtime() + 1500L
            pending[1] = CountDownLatch(1)
            pending[2] = CountDownLatch(1)
            mainProbe.messenger.send(request(1, directory, preferencesName, startAt, replyMessenger))
            bgProbe.messenger.send(request(2, directory, preferencesName, startAt, replyMessenger))

            val main = awaitResult(1, pending, results)
            val bg = awaitResult(2, pending, results)
            currentBgPid = bg.pid

            assertEquals(null, main.error)
            assertEquals(null, bg.error)
            assertTrue(StarJumpDeviceIdentity.isValid(main.identity.orEmpty()))
            assertEquals(main.identity, bg.identity)
            assertEquals(context.applicationInfo.uid, main.uid)
            assertEquals(main.uid, bg.uid)
            assertNotEquals("Main and :bg must be separate OS processes", main.pid, bg.pid)
            assertTrue("Expected :bg process name, got ${bg.processName}", bg.processName.orEmpty().endsWith(":bg"))
            assertTrue("Expected main process name, got ${main.processName}", !main.processName.orEmpty().endsWith(":bg"))
            assertTrue(File(directory, "starjump-device-id").isFile)
            assertEquals(main.identity, File(directory, "starjump-device-id").readText(Charsets.UTF_8))

            // Remove the binding first so Android does not immediately recreate the
            // bound service while we are proving that the old OS process has exited.
            // Then kill the actual :bg PID and require a fresh PID after rebinding.
            unbind(bgProbe)
            bgProbe = null
            killAndAwaitExit(bg.pid)
            bgProbe = bind(StarJumpDeviceIdentityBgProbeService::class.java)
            pending[3] = CountDownLatch(1)
            bgProbe.messenger.send(request(
                3, directory, preferencesName,
                SystemClock.elapsedRealtime() + 250L,
                replyMessenger
            ))
            val restartedBg = awaitResult(3, pending, results)
            currentBgPid = restartedBg.pid

            assertEquals(null, restartedBg.error)
            assertNotEquals("The killed :bg process must be replaced by a new PID", bg.pid, restartedBg.pid)
            assertEquals(main.identity, restartedBg.identity)
            assertEquals(main.uid, restartedBg.uid)
            assertTrue(restartedBg.processName.orEmpty().endsWith(":bg"))
        } finally {
            unbind(bgProbe)
            bgProbe = null
            if (currentBgPid > 0) {
                try { killAndAwaitExit(currentBgPid) } catch (_: Exception) { }
            }
            unbind(mainProbe)
            directory.deleteRecursively()
            context.getSharedPreferences(preferencesName, Context.MODE_PRIVATE)
                .edit().clear().commit()
        }
    }

    private fun bind(serviceClass: Class<*>): BoundProbe {
        val connected = CountDownLatch(1)
        var messenger: Messenger? = null
        val connection = object : ServiceConnection {
            override fun onServiceConnected(name: ComponentName, binder: IBinder) {
                messenger = Messenger(binder)
                connected.countDown()
            }

            override fun onServiceDisconnected(name: ComponentName) {
                messenger = null
            }
        }
        val intent = Intent(context, serviceClass)
        assertTrue("bindService rejected ${serviceClass.simpleName}", context.bindService(intent, connection, Context.BIND_AUTO_CREATE))
        assertTrue("Timed out binding ${serviceClass.simpleName}", connected.await(20, TimeUnit.SECONDS))
        return BoundProbe(connection, requireNotNull(messenger))
    }

    private fun request(
        requestId: Int,
        directory: File,
        preferencesName: String,
        startAt: Long,
        replyTo: Messenger
    ): Message = Message.obtain(null, requestId).apply {
        data = Bundle().apply {
            putString(StarJumpDeviceIdentityProbeBaseService.KEY_DIRECTORY, directory.absolutePath)
            putString(StarJumpDeviceIdentityProbeBaseService.KEY_PREFERENCES, preferencesName)
            putLong(StarJumpDeviceIdentityProbeBaseService.KEY_START_AT, startAt)
        }
        this.replyTo = replyTo
    }

    private fun awaitResult(
        requestId: Int,
        pending: Map<Int, CountDownLatch>,
        results: Map<Int, ProbeResult>
    ): ProbeResult {
        assertTrue("Timed out waiting for probe response $requestId", pending.getValue(requestId).await(30, TimeUnit.SECONDS))
        val result = requireNotNull(results[requestId])
        assertEquals("Probe failed: ${result.error}", null, result.error)
        return result
    }

    private fun processState(pid: Int): String? {
        val stat = File("/proc/$pid/stat")
        if (!stat.isFile) return null
        val line = stat.readText(Charsets.UTF_8)
        val closingCommand = line.lastIndexOf(')')
        if (closingCommand < 0 || closingCommand + 2 >= line.length) return null
        return line.substring(closingCommand + 2).firstOrNull()?.toString()
    }

    private fun killAndAwaitExit(pid: Int) {
        val initialState = processState(pid)
        if (initialState != null && initialState != "Z" && initialState != "X") {
            val descriptor = instrumentation.uiAutomation.executeShellCommand("kill -9 $pid")
            ParcelFileDescriptor.AutoCloseInputStream(descriptor).bufferedReader().use { it.readText() }
        }
        val deadline = SystemClock.elapsedRealtime() + 15_000L
        var state = processState(pid)
        while (SystemClock.elapsedRealtime() < deadline && state != null && state != "Z" && state != "X") {
            SystemClock.sleep(100L)
            state = processState(pid)
        }
        assertTrue(
            "Old :bg PID $pid is still running (state=${state ?: "absent"})",
            state == null || state == "Z" || state == "X"
        )
    }

    private fun unbind(probe: BoundProbe?) {
        if (probe == null) return
        try { context.unbindService(probe.connection) } catch (_: IllegalArgumentException) { }
    }
}
