package io.nekohasekai.sagernet.bg

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.os.IBinder
import android.os.RemoteException
import io.nekohasekai.sagernet.Action
import io.nekohasekai.sagernet.Key
import io.nekohasekai.sagernet.aidl.ISagerNetService
import io.nekohasekai.sagernet.aidl.ISagerNetServiceCallback
import io.nekohasekai.sagernet.aidl.SpeedDisplayData
import io.nekohasekai.sagernet.aidl.TrafficData
import android.os.SystemClock
import io.nekohasekai.sagernet.SagerNet
import io.nekohasekai.sagernet.database.DataStore
import io.nekohasekai.sagernet.database.ProfileManager
import io.nekohasekai.sagernet.database.SagerDatabase
import io.nekohasekai.sagernet.ktx.isIpAddress
import io.nekohasekai.sagernet.ktx.runOnMainDispatcher
import io.nekohasekai.sagernet.database.GroupManager
import io.nekohasekai.sagernet.starjump.StarJumpNodeLiveStatus
import kotlinx.coroutines.DelicateCoroutinesApi
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.GlobalScope
import kotlinx.coroutines.launch
import java.net.InetSocketAddress
import java.net.Socket

class SagerConnection(
    private var connectionId: Int,
    private var listenForDeath: Boolean = false
) : ServiceConnection, IBinder.DeathRecipient {

    companion object {
        val serviceClass
            get() = when (DataStore.serviceMode) {
                Key.MODE_PROXY -> ProxyService::class
                Key.MODE_VPN -> VpnService::class
                else -> throw UnknownError()
            }.java

        const val CONNECTION_ID_SHORTCUT = 0
        const val CONNECTION_ID_TILE = 1
        const val CONNECTION_ID_MAIN_ACTIVITY_FOREGROUND = 2
        const val CONNECTION_ID_MAIN_ACTIVITY_BACKGROUND = 3
        const val CONNECTION_ID_RESTART_BG = 4

        var restartingApp = false
    }

    interface Callback {
        // smaller ISagerNetServiceCallback

        fun cbSpeedUpdate(stats: SpeedDisplayData) {}
        fun cbTrafficUpdate(data: TrafficData) {}
        fun cbSelectorUpdate(id: Long) {}

        fun stateChanged(state: BaseService.State, profileName: String?, msg: String?)

        fun missingPlugin(profileName: String, pluginName: String) {}

        fun onServiceConnected(service: ISagerNetService)

        /**
         * Different from Android framework, this method will be called even when you call `detachService`.
         */
        fun onServiceDisconnected() {}
        fun onBinderDied() {}
    }

    private var connectionActive = false
    private var callbackRegistered = false
    private var callback: Callback? = null
    private val serviceCallback = object : ISagerNetServiceCallback.Stub() {

        override fun stateChanged(state: Int, profileName: String?, msg: String?) {
            if (state < 0) return // skip private
            val s = BaseService.State.values()[state]
            DataStore.serviceState = s
            // Live badge: per-node connecting/connected/failed is only observable here.
            StarJumpConnectionState.onServiceState(s, msg)
            val callback = callback ?: return
            runOnMainDispatcher {
                callback.stateChanged(s, profileName, msg)
            }
        }

        override fun cbSpeedUpdate(stats: SpeedDisplayData) {
            val callback = callback ?: return
            runOnMainDispatcher {
                callback.cbSpeedUpdate(stats)
            }
        }

        override fun cbTrafficUpdate(stats: TrafficData) {
            val callback = callback ?: return
            runOnMainDispatcher {
                callback.cbTrafficUpdate(stats)
            }
        }

        override fun cbSelectorUpdate(id: Long) {
            val callback = callback ?: return
            runOnMainDispatcher {
                callback.cbSelectorUpdate(id)
            }
        }

        override fun missingPlugin(profileName: String, pluginName: String) {
            val callback = callback ?: return
            runOnMainDispatcher {
                callback.missingPlugin(profileName, pluginName)
            }
        }

    }

    private var binder: IBinder? = null

    var service: ISagerNetService? = null

    fun updateConnectionId(id: Int) {
        connectionId = id
        try {
            service?.registerCallback(serviceCallback, id)
        } catch (e: Exception) {
            e.printStackTrace()
        }
    }

    override fun onServiceConnected(name: ComponentName?, binder: IBinder) {
        this.binder = binder
        val service = ISagerNetService.Stub.asInterface(binder)!!
        this.service = service
        try {
            if (listenForDeath) binder.linkToDeath(this, 0)
            check(!callbackRegistered)
            service.registerCallback(serviceCallback, connectionId)
            callbackRegistered = true
        } catch (e: RemoteException) {
            e.printStackTrace()
        }
        callback?.onServiceConnected(service)
    }

    override fun onServiceDisconnected(name: ComponentName?) {
        unregisterCallback()
        callback?.onServiceDisconnected()
        service = null
        binder = null
    }

    override fun binderDied() {
        service = null
        callbackRegistered = false
        if (!restartingApp) {
            callback?.also { runOnMainDispatcher { it.onBinderDied() } }
        }
    }

    private fun unregisterCallback() {
        val service = service
        if (service != null && callbackRegistered) try {
            service.unregisterCallback(serviceCallback)
        } catch (_: RemoteException) {
        }
        callbackRegistered = false
    }

    fun connect(context: Context, callback: Callback?) {
        if (connectionActive) return
        connectionActive = true
        check(this.callback == null)
        this.callback = callback
        val intent = Intent(context, serviceClass).setAction(Action.SERVICE)
        context.bindService(intent, this, Context.BIND_AUTO_CREATE)
    }

    fun disconnect(context: Context) {
        unregisterCallback()
        if (connectionActive) try {
            context.unbindService(this)
        } catch (_: IllegalArgumentException) {
        }   // ignore
        connectionActive = false
        if (listenForDeath) try {
            binder?.unlinkToDeath(this, 0)
        } catch (_: NoSuchElementException) {
        }
        binder = null
        service = null
        callback = null
    }
}

/**
 * Translates a service state change into the per-node live badge and asks the visible list to
 * redraw. Kept in this file because the service state is only observable from the connection.
 */
internal object StarJumpConnectionState {

    fun onServiceState(state: BaseService.State, msg: String?) {
        val profileId = DataStore.currentProfile
        if (profileId <= 0L) return
        when (state) {
            BaseService.State.Connecting -> StarJumpNodeLiveStatus.markConnecting(profileId)
            BaseService.State.Connected -> {
                StarJumpNodeLiveStatus.markConnected(profileId)
                autoTestConnected(profileId)
            }
            BaseService.State.Stopped ->
                if (msg != null) StarJumpNodeLiveStatus.markFailed(profileId)
                else StarJumpNodeLiveStatus.clearConnectionPhase(profileId)
            else -> return
        }
        refreshNodeBadges()
    }

    /**
     * After the service reports Connected, measure the node that is actually serving traffic and
     * publish the latency on its badge. A connection without a test looks "done" while the user
     * still has no idea whether the node works (owner decision, 2026-12-02).
     */
    @OptIn(DelicateCoroutinesApi::class)
    private fun autoTestConnected(profileId: Long) {
        StarJumpNodeLiveStatus.markTesting(profileId)
        GlobalScope.launch(Dispatchers.IO) {
            runCatching { measureTcpLatency(profileId) }
            StarJumpNodeLiveStatus.markTested(profileId)
            refreshNodeBadges()
        }
    }

    private suspend fun measureTcpLatency(profileId: Long): Int? = kotlinx.coroutines.withContext(Dispatchers.IO) {
        val profile = SagerDatabase.proxyDao.getById(profileId) ?: return@withContext null
        val bean = runCatching { profile.requireBean() }.getOrNull() ?: return@withContext null
        var address = bean.serverAddress
        if (!address.isIpAddress()) {
            address = runCatching {
                SagerNet.underlyingNetwork?.getAllByName(address)?.firstOrNull()?.hostAddress
            }.getOrNull() ?: return@withContext null
        }
        val start = SystemClock.elapsedRealtime()
        val ok = runCatching {
            val socket = SagerNet.underlyingNetwork?.socketFactory?.createSocket() ?: Socket()
            socket.use { s ->
                s.soTimeout = 3000
                s.connect(InetSocketAddress(address, bean.serverPort), 3000)
            }
            true
        }.getOrDefault(false)
        val elapsed = (SystemClock.elapsedRealtime() - start).toInt()
        if (!ok) return@withContext null
        runCatching {
            profile.ping = elapsed
            profile.status = 1
            ProfileManager.updateProfile(profile)
        }
        elapsed
    }

    @OptIn(DelicateCoroutinesApi::class)
    private fun refreshNodeBadges() {
        val groupId = DataStore.currentGroupId()
        if (groupId <= 0L) return
        runCatching {
            GlobalScope.launch {
                runCatching { GroupManager.postReload(groupId) }
            }
        }
    }
}
