package io.nekohasekai.sagernet.bg

import io.nekohasekai.sagernet.SagerNet
import io.nekohasekai.sagernet.database.DataStore
import io.nekohasekai.sagernet.database.GroupManager
import io.nekohasekai.sagernet.database.ProfileManager
import io.nekohasekai.sagernet.database.SagerDatabase
import io.nekohasekai.sagernet.bg.proto.UrlTest
import io.nekohasekai.sagernet.ktx.Logs
import io.nekohasekai.sagernet.ktx.runOnMainDispatcher
import io.nekohasekai.sagernet.starjump.StarJumpNodeLiveStatus
import io.nekohasekai.sagernet.starjump.StarJumpNodeSelection
import io.nekohasekai.sagernet.starjump.StarJumpStartupStatus
import android.widget.Toast
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import kotlinx.coroutines.withContext
import kotlinx.coroutines.delay
import java.util.concurrent.atomic.AtomicInteger

/** Keeps the local empty-state group available, then tests saved nodes once per app process start. */
object AutoNodeStartup {
    suspend fun refreshAndTestSelectedGroup() {
        // A manual test may already own the shared gate when MainActivity starts.
        // Wait briefly rather than silently dropping the one-shot startup task.
        var gateAcquired = false
        var gateAttempts = 0
        while (!gateAcquired && gateAttempts < 60) {
            gateAcquired = DataStore.tryStartRunningTest()
            if (!gateAcquired) delay(500)
            gateAttempts++
        }
        if (!gateAcquired) {
            GroupManager.userInterface?.onStartupRefreshProgress(
                "其他测速任务仍在进行，请稍后手动刷新", true
            )
            return
        }
        try {
            // The fetch phase (if any) has already been handed to this test run: testing only
            // ever sees committed nodes, so the capsule can move on to stage 2.
            StarJumpStartupStatus.fetchFinished()
            withContext(Dispatchers.IO) {
                // Ensure the local empty-state bucket exists. This is not one of the
                // retired fixed slots and has no URL, token, admin or card binding.
                val group = DataStore.currentGroup()
                val groupId = group.id

                // Apply delay sorting to groups that predate this default exactly once.
                if (!DataStore.delaySortDefaultsApplied) {
                    val existingGroups = SagerDatabase.groupDao.allGroups()
                    for (existingGroup in existingGroups) {
                        if (existingGroup.order != io.nekohasekai.sagernet.GroupOrder.BY_DELAY) {
                            existingGroup.order = io.nekohasekai.sagernet.GroupOrder.BY_DELAY
                            SagerDatabase.groupDao.updateGroup(existingGroup)
                        }
                    }
                    DataStore.delaySortDefaultsApplied = true
                    existingGroups.forEach { GroupManager.postReload(it.id) }
                }
                // Remember the user's choice. If it changes while testing, never override it.
                val selectedAtStart = DataStore.selectedProxy

                // Do not test a different group if the user changed groups during refresh.
                if (DataStore.currentGroupId() != groupId) {
                    GroupManager.userInterface?.onStartupRefreshProgress(
                        "订阅获取已完成，当前分组已变化", true
                    )
                    return@withContext
                }
                val profiles = SagerDatabase.proxyDao.getByGroup(groupId)
                if (profiles.isEmpty()) {
                    // An empty group is a normal state (fresh install / just claimed); the big
                    // startup banner for it looked like an error screen (owner report 2026-12-02).
                    Logs.d("startup test skipped: current group has no nodes")
                    StarJumpStartupStatus.testFinished(0, 0)
                    return@withContext
                }
                StarJumpStartupStatus.testStarted(profiles.size)
                val finishedTests = AtomicInteger(0)

                // Live badge support: a node being tested is visible in the list as 测速中.
                StarJumpNodeLiveStatus.clear()
                val concurrency = DataStore.connectionTestConcurrent.coerceIn(1, 10)
                val semaphore = Semaphore(concurrency)
                coroutineScope {
                    profiles.map { profile ->
                        async(Dispatchers.IO) {
                            semaphore.withPermit {
                                profile.status = 0
                                profile.error = null
                                StarJumpNodeLiveStatus.markTesting(profile.id)
                                try {
                                    // Persist the "testing" state so the visible row rebinds and
                                    // can show 测速中 before the result arrives.
                                    ProfileManager.updateProfile(profile)
                                } catch (e: Exception) {
                                    Logs.w("Unable to publish the testing state", e)
                                }
                                try {
                                    // Uses the same per-node sing-box URL test as manual real-connection testing.
                                    profile.ping = UrlTest().doTest(profile)
                                    // Libcore.urlTest returns -1 when the real URL request fails
                                    // without throwing; do not mark that result as usable.
                                    profile.status = if (profile.ping >= 0) 1 else 3
                                    if (profile.ping < 0) {
                                        profile.error = "URL 连通性测试失败"
                                    }
                                } catch (e: kotlinx.coroutines.CancellationException) {
                                    throw e
                                } catch (e: Exception) {
                                    profile.ping = -1
                                    profile.status = 3
                                    profile.error = e.message?.take(240)
                                    Logs.w("Automatic node connectivity test failed", e)
                                }
                                StarJumpNodeLiveStatus.markTested(profile.id)
                                try {
                                    ProfileManager.updateProfile(profile)
                                } catch (e: Exception) {
                                    Logs.w("Unable to save automatic node test result", e)
                                }
                                StarJumpStartupStatus.testProgress(finishedTests.incrementAndGet())
                            }
                        }
                    }.awaitAll()
                }
                GroupManager.postReload(groupId)

                // Respect an explicit manual choice. Otherwise, select the first node
                // after URL testing has established delay order on every app launch.
                val selectedNow = DataStore.selectedProxy
                val hasValidManualSelection = DataStore.selectedProxyManuallyChosen &&
                    profiles.any { it.id == selectedNow && it.groupId == groupId }
                if (!hasValidManualSelection) {
                    // Never select an unverified/failed profile as the automatic default.
                    // If every test failed, preserve the existing selection so the UI does
                    // not imply that a dead node is the best available choice.
                    val firstUsableNode = profiles
                        .asSequence()
                        .filter { it.groupId == groupId && StarJumpNodeSelection.isUsable(it) }
                        .minByOrNull { it.ping }
                    if (firstUsableNode != null) {
                        DataStore.selectedProxy = firstUsableNode.id
                        DataStore.selectedProxyManuallyChosen = false
                        Logs.i("No valid manual node choice; selected the fastest confirmed usable node")
                    } else {
                        Logs.w("No usable node was confirmed; keeping the existing node selection")
                    }
                }

                // Owner rule (2026-12-02): a node that failed the URL test must never stay
                // selected. Prefer another usable node in the same region; when the whole
                // region is down, fall back to the lowest measured latency. A selection the
                // user makes during testing always wins.
                val selectedAfterTest = DataStore.selectedProxy
                if (selectedAfterTest == selectedAtStart) {
                    val selectedProfile = profiles.firstOrNull { it.id == selectedAfterTest }
                    if (selectedProfile != null && !StarJumpNodeSelection.isUsable(selectedProfile)) {
                        val replacement = StarJumpNodeSelection.pickReplacement(selectedProfile, profiles)
                        if (replacement != null) {
                            DataStore.selectedProxy = replacement.id
                            DataStore.selectedProxyManuallyChosen = false
                            Logs.w(
                                "Selected node failed the URL test; switching to " +
                                    "id=${replacement.id} region=" +
                                    (StarJumpNodeSelection.regionOf(replacement) ?: "other") +
                                    " ping=${replacement.ping}"
                            )
                            GroupManager.postReload(groupId)
                            if (DataStore.serviceState.started) {
                                SagerNet.reloadService()
                            }
                            val sameRegion = StarJumpNodeSelection.regionOf(replacement) != null &&
                                StarJumpNodeSelection.regionOf(replacement) ==
                                StarJumpNodeSelection.regionOf(selectedProfile)
                            val notice = if (sameRegion) {
                                "当前节点不可用，已切换到同地区可用节点"
                            } else {
                                "当前节点不可用，已切换到延迟最低的可用节点"
                            }
                            runOnMainDispatcher {
                                Toast.makeText(SagerNet.application, notice, Toast.LENGTH_SHORT).show()
                            }
                        }
                    }
                }
                val usableCount = profiles.count { it.status == 1 && it.ping >= 0 }
                GroupManager.userInterface?.onStartupRefreshProgress(
                    "节点测速完成：${usableCount}/${profiles.size} 个可用", true
                )
                StarJumpStartupStatus.testFinished(profiles.size, usableCount)

                // Owner rule (2026-12-02): after testing, an unconnected device connects to the
                // best confirmed usable node by itself - no restart and no manual tap.
                if (usableCount > 0 && !DataStore.serviceState.started && DataStore.selectedProxy > 0L) {
                    StarJumpStartupStatus.connectStarted()
                    try {
                        SagerNet.startService()
                    } catch (e: Exception) {
                        Logs.w("Automatic connect after the startup test failed", e)
                        StarJumpStartupStatus.connectFailed("自动连接启动失败")
                    }
                }
            }
        } finally {
            DataStore.finishRunningTest()
        }
    }
}
