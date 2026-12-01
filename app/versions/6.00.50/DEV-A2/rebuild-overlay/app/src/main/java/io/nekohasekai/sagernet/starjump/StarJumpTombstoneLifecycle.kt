package io.nekohasekai.sagernet.starjump

import io.nekohasekai.sagernet.database.StarJumpPendingTombstoneEntity
import io.nekohasekai.sagernet.database.StarJumpRemoteGroupFlagsRow
import io.nekohasekai.sagernet.database.StarJumpRemoteGroupMapEntity
import io.nekohasekai.sagernet.database.StarJumpRemoteNodeMapEntity

/** Tombstone states that this stage owns. */
internal object StarJumpTombstoneStatus {
    const val PENDING = "pending"

    /** The resource came back in a later complete snapshot; nothing may be deleted. */
    const val SUPERSEDED = "superseded"

    /** The 24h deadline passed and the cleanup ran; the outcome is durable. */
    const val CLEANED = "cleaned"
}

/** Stable, human-readable results written into `cleanupOutcomeJson`. */
internal enum class StarJumpCleanupOutcome(val code: String) {
    DELETED("deleted"),

    /** The remote mapping was dropped but the local group was kept because it holds user proxies. */
    UNMAPPED("unmapped"),
    ALREADY_ABSENT("already_absent"),
    RETAINED_NEWER("retained_newer"),
    RETAINED_FOREIGN("retained_foreign")
}

/**
 * Narrow seam over the tombstone table plus the ownership rows a cleanup may touch.
 *
 * Implementations must guarantee that deleting an owned local row cascades its mapping row
 * (Room enforces this with foreign keys); the engine never deletes a mapping alone.
 */
internal interface StarJumpTombstoneStore {
    /** Every tombstone row this device knows, whatever its status. */
    fun tombstonesForDevice(deviceId: String): List<StarJumpPendingTombstoneEntity>
    fun insertPending(rows: List<StarJumpPendingTombstoneEntity>)

    fun markStatus(
        deviceId: String,
        adminUserId: String,
        eventId: String,
        status: String,
        outcomeJson: String?,
        updatedAt: Long
    ): Int

    /**
     * Puts an already-known event back into `pending` with a fresh window. Returns 0 when the
     * row carries immutable H3 evidence (`resultHash` set), which must never be rewritten.
     */
    fun reopenAsPending(
        deviceId: String,
        adminUserId: String,
        eventId: String,
        generation: Long,
        createdAt: Long,
        deleteAfter: Long,
        updatedAt: Long
    ): Int

    fun due(deviceId: String, now: Long): List<StarJumpPendingTombstoneEntity>
    fun groupMap(deviceId: String, adminUserId: String, remoteGroupId: String): StarJumpRemoteGroupMapEntity?
    fun nodeMap(
        deviceId: String,
        adminUserId: String,
        remoteGroupId: String,
        remoteNodeId: String
    ): StarJumpRemoteNodeMapEntity?

    fun mappedProxyIds(deviceId: String, adminUserId: String, remoteGroupId: String): List<Long>

    /** Local group a proxy currently belongs to; null when the proxy row is gone. */
    fun proxyGroupId(localProxyId: Long): Long?
    fun localGroupFlags(localGroupId: Long): StarJumpRemoteGroupFlagsRow?
    fun countProxiesInGroup(localGroupId: Long): Int
    fun deleteProxy(localProxyId: Long): Int
    fun deleteNodeMap(
        deviceId: String,
        adminUserId: String,
        remoteGroupId: String,
        remoteNodeId: String
    ): Int

    fun deleteGroupMap(deviceId: String, adminUserId: String, remoteGroupId: String): Int
    fun deleteLocalGroup(localGroupId: Long): Int
    fun clearRemoteGroupFlag(localGroupId: Long)
}

/**
 * Deterministic evidence stored in `cleanupOutcomeJson`.
 *
 * Deliberately free of timestamps, attempt counters and map order, so re-running the same
 * cleanup over the same outcome serialises identically. The H3 `resultHash` is NOT derived
 * here: the bilateral canonicalization contract is still unfrozen, so the hash columns stay
 * null and a later stage may hash these bytes once the contract is fixed.
 */
internal object StarJumpTombstoneEvidence {
    const val SCHEMA = 1

    fun cleanup(
        tombstone: StarJumpPendingTombstoneEntity,
        outcome: StarJumpCleanupOutcome
    ): String = build(tombstone, outcome.code)

    fun superseded(tombstone: StarJumpPendingTombstoneEntity): String =
        build(tombstone, StarJumpTombstoneStatus.SUPERSEDED)

    private fun build(tombstone: StarJumpPendingTombstoneEntity, outcome: String): String {
        val json = StringBuilder("{")
        json.append("\"schema\":").append(SCHEMA)
        json.append(",\"outcome\":").append(quote(outcome))
        json.append(",\"resource_type\":").append(quote(tombstone.resourceType))
        json.append(",\"group_id\":").append(quote(tombstone.remoteGroupId))
        val nodeId = tombstone.remoteNodeId
        if (nodeId != null) json.append(",\"node_id\":").append(quote(nodeId))
        return json.append('}').toString()
    }

    private fun quote(value: String): String {
        val out = StringBuilder(value.length + 2)
        out.append('"')
        for (ch in value) {
            when {
                ch == '"' -> out.append("\\\"")
                ch == '\\' -> out.append("\\\\")
                ch.code < 0x20 -> {
                    out.append("\\u")
                    val hex = Integer.toHexString(ch.code)
                    repeat(4 - hex.length) { out.append('0') }
                    out.append(hex)
                }
                else -> out.append(ch)
            }
        }
        return out.append('"').toString()
    }
}

/**
 * Books the 24-hour cleanup evidence for one prepared snapshot, inside the apply transaction.
 *
 * Two sources feed the tombstone table:
 *  - server tombstones from the snapshot, keeping their own `delete_after`;
 *  - local synthetic tombstones for every remote mapping this device owns that a complete
 *    snapshot no longer returns, with a deadline of `server_time + 24h`.
 *
 * A resource that is present in the complete snapshot always cancels its pending tombstone,
 * and is never booked. That keeps a still-visible group/node from being deleted by stale
 * evidence; the mapping generation is recorded in the superseded outcome.
 *
 * Nothing here deletes or ACKs; [StarJumpTombstoneCleanup] does the deletion, and the H3 ACK
 * evidence row stays untouched until the canonicalization contract is frozen.
 */
internal class StarJumpTombstoneBookkeeper(
    private val store: StarJumpTombstoneStore
) {

    companion object {
        const val CLEANUP_WINDOW_MILLIS: Long = 24L * 60L * 60L * 1000L

        private val devicePattern = Regex("^[A-Za-z0-9_-]{8,80}$")

        /**
         * Stable identity for a locally synthesized tombstone. Server event ids cannot contain
         * ':' (parser id pattern), so the two namespaces cannot collide.
         */
        fun localEventId(
            adminUserId: String,
            resourceType: String,
            remoteGroupId: String,
            remoteNodeId: String?
        ): String = if (remoteNodeId == null) {
            "local:$adminUserId:$resourceType:$remoteGroupId"
        } else {
            "local:$adminUserId:$resourceType:$remoteGroupId:$remoteNodeId"
        }
    }

    data class Report(
        val booked: List<StarJumpPendingTombstoneEntity>,
        val reopened: List<String>,
        val superseded: List<String>,
        val pendingUnchanged: Int
    )

    fun book(prepared: StarJumpPreparedSnapshot, now: Long): Report {
        val plan = prepared.plan
        val snapshot = prepared.snapshot
        val deviceId = plan.deviceId
        require(devicePattern.matches(deviceId)) { "H3_DEVICE_ID_INVALID" }
        require(plan.adminUserIds.isNotEmpty()) { "H3_SCOPE_REQUIRED" }
        require(now >= 0L) { "H3_CLOCK_INVALID" }
        // Never shorten the window when the device clock runs ahead of the server.
        val anchor = maxOf(snapshot.serverTime, now)
        require(anchor <= Long.MAX_VALUE - CLEANUP_WINDOW_MILLIS) { "H3_DEADLINE_OVERFLOW" }
        val localDeleteAfter = anchor + CLEANUP_WINDOW_MILLIS

        val scope = plan.adminUserIds
        val presentGroups = plan.groups
            .mapTo(HashSet()) { StarJumpSnapshotApplyPlanner.GroupKey(it.remote.adminUserId, it.remote.id) }
        val presentNodes = plan.groups.flatMapTo(HashSet()) { group ->
            group.nodes.map {
                StarJumpSnapshotApplyPlanner.NodeKey(
                    group.remote.adminUserId, group.remote.id, it.remote.id
                )
            }
        }

        val existing = store.tombstonesForDevice(deviceId).associateBy { it.eventId }
        val booked = ArrayList<StarJumpPendingTombstoneEntity>()
        val reopened = ArrayList<String>()
        val superseded = ArrayList<String>()
        var unchanged = 0

        fun isPresent(tombstone: StarJumpPendingTombstoneEntity): Boolean =
            when (tombstone.resourceType) {
                "group" -> StarJumpSnapshotApplyPlanner.GroupKey(
                    tombstone.adminUserId, tombstone.remoteGroupId
                ) in presentGroups
                "node" -> StarJumpSnapshotApplyPlanner.NodeKey(
                    tombstone.adminUserId, tombstone.remoteGroupId, tombstone.remoteNodeId.orEmpty()
                ) in presentNodes
                else -> error("H3_TOMBSTONE_RESOURCE_INVALID")
            }

        // 1. A resource present in a complete snapshot wins over any pending cleanup evidence.
        //    Admins outside this plan's scope are never cancelled by someone else's snapshot.
        for (tombstone in existing.values.sortedBy { it.eventId }) {
            if (tombstone.status != StarJumpTombstoneStatus.PENDING) continue
            if (tombstone.adminUserId !in scope) continue
            val generation = plan.generations[tombstone.adminUserId]
                ?: error("H3_TOMBSTONE_GENERATION_MISSING")
            if (generation < tombstone.generation) continue
            if (!isPresent(tombstone)) continue
            superseded += tombstone.eventId
        }
        val supersededIds = superseded.toHashSet()

        /**
         * True when this event is already known. A pending row keeps its original deadline;
         * a superseded/cleaned row is reopened (the resource disappeared again) unless it
         * already carries immutable H3 evidence, in which case the commit fails closed.
         */
        fun handleExisting(
            eventId: String,
            generation: Long,
            createdAt: Long,
            deleteAfter: Long
        ): Boolean {
            val row = existing[eventId] ?: return false
            if (row.status == StarJumpTombstoneStatus.PENDING) {
                unchanged++
                return true
            }
            val changed = store.reopenAsPending(
                deviceId, row.adminUserId, eventId, generation, createdAt, deleteAfter, now
            )
            check(changed == 1) { "H3_TOMBSTONE_REOPEN_REFUSED" }
            reopened += eventId
            return true
        }

        // 2. Server tombstones keep the deadline the server chose. Absent resources only.
        for (tombstone in snapshot.tombstones) {
            require(tombstone.adminUserId in scope) { "H3_TOMBSTONE_SCOPE_INVALID" }
            val generation = plan.generations[tombstone.adminUserId]
                ?: error("H3_TOMBSTONE_GENERATION_MISSING")
            require(tombstone.generation <= generation) { "H3_TOMBSTONE_GENERATION_INVALID" }
            if (tombstone.eventId in supersededIds) continue
            val present = when (tombstone.resourceType) {
                "group" -> StarJumpSnapshotApplyPlanner.GroupKey(
                    tombstone.adminUserId, tombstone.groupId
                ) in presentGroups
                "node" -> StarJumpSnapshotApplyPlanner.NodeKey(
                    tombstone.adminUserId, tombstone.groupId, tombstone.nodeId.orEmpty()
                ) in presentNodes
                else -> error("H3_TOMBSTONE_RESOURCE_INVALID")
            }
            // Never book (or reopen) evidence that would delete a resource this snapshot returns.
            if (present) continue
            if (handleExisting(
                    tombstone.eventId, tombstone.generation,
                    tombstone.createdAt, tombstone.deleteAfter
                )
            ) continue
            booked += StarJumpPendingTombstoneEntity(
                deviceId = deviceId,
                eventId = tombstone.eventId,
                adminUserId = tombstone.adminUserId,
                generation = tombstone.generation,
                resourceType = tombstone.resourceType,
                remoteGroupId = tombstone.groupId,
                remoteNodeId = tombstone.nodeId,
                createdAt = tombstone.createdAt,
                deleteAfter = tombstone.deleteAfter,
                status = StarJumpTombstoneStatus.PENDING,
                cleanupOutcomeJson = null,
                resultHash = null,
                canonicalizationVersion = null,
                updatedAt = now
            )
        }

        // 3. A dropped mapping becomes a local tombstone with a 24h window. Re-booking must not
        //    move the deadline: the first observation owns it.
        for (key in plan.retainedExistingGroups.sortedWith(compareBy({ it.adminUserId }, { it.remoteGroupId }))) {
            val eventId = localEventId(key.adminUserId, "group", key.remoteGroupId, null)
            if (eventId in supersededIds) continue
            val generation = plan.generations[key.adminUserId]
                ?: error("H3_LOCAL_GENERATION_MISSING")
            if (handleExisting(eventId, generation, now, localDeleteAfter)) continue
            booked += localTombstone(
                deviceId = deviceId,
                eventId = eventId,
                adminUserId = key.adminUserId,
                generation = generation,
                resourceType = "group",
                remoteGroupId = key.remoteGroupId,
                remoteNodeId = null,
                now = now,
                deleteAfter = localDeleteAfter
            )
        }
        for (key in plan.retainedExistingNodes.sortedWith(
            compareBy({ it.adminUserId }, { it.remoteGroupId }, { it.remoteNodeId })
        )) {
            val eventId = localEventId(key.adminUserId, "node", key.remoteGroupId, key.remoteNodeId)
            if (eventId in supersededIds) continue
            val generation = plan.generations[key.adminUserId]
                ?: error("H3_LOCAL_GENERATION_MISSING")
            if (handleExisting(eventId, generation, now, localDeleteAfter)) continue
            booked += localTombstone(
                deviceId = deviceId,
                eventId = eventId,
                adminUserId = key.adminUserId,
                generation = generation,
                resourceType = "node",
                remoteGroupId = key.remoteGroupId,
                remoteNodeId = key.remoteNodeId,
                now = now,
                deleteAfter = localDeleteAfter
            )
        }

        if (booked.isNotEmpty()) store.insertPending(booked)
        for (eventId in superseded) {
            val tombstone = existing.getValue(eventId)
            store.markStatus(
                deviceId,
                tombstone.adminUserId,
                tombstone.eventId,
                StarJumpTombstoneStatus.SUPERSEDED,
                StarJumpTombstoneEvidence.superseded(tombstone),
                now
            )
        }
        return Report(booked, reopened, superseded, unchanged)
    }

    private fun localTombstone(
        deviceId: String,
        eventId: String,
        adminUserId: String,
        generation: Long,
        resourceType: String,
        remoteGroupId: String,
        remoteNodeId: String?,
        now: Long,
        deleteAfter: Long
    ) = StarJumpPendingTombstoneEntity(
        deviceId = deviceId,
        eventId = eventId,
        adminUserId = adminUserId,
        generation = generation,
        resourceType = resourceType,
        remoteGroupId = remoteGroupId,
        remoteNodeId = remoteNodeId,
        createdAt = now,
        deleteAfter = deleteAfter,
        status = StarJumpTombstoneStatus.PENDING,
        cleanupOutcomeJson = null,
        resultHash = null,
        canonicalizationVersion = null,
        updatedAt = now
    )
}

/**
 * Deletes the mapped resources whose 24h deadline has passed.
 *
 * Only rows this device already mapped are candidates, and only after `delete_after`. The
 * deadline is read from the tombstone row, never recomputed. Local rows are removed only when
 * the mapping table still owns them; a group that gained user proxies is kept and merely
 * unmarked. A mapping row that reappeared after the booking (newer generation) is retained.
 */
internal class StarJumpTombstoneCleanup(
    private val store: StarJumpTombstoneStore,
    private val clock: () -> Long = { System.currentTimeMillis() }
) {

    data class Cleaned(
        val eventId: String,
        val adminUserId: String,
        val resourceType: String,
        val outcome: StarJumpCleanupOutcome,
        /** Local group the cleanup touched, so the main process can refresh exactly that UI. */
        val localGroupId: Long? = null
    )

    data class Report(val deviceId: String, val cleaned: List<Cleaned>) {
        val deleted: Int get() = cleaned.count { it.outcome == StarJumpCleanupOutcome.DELETED }
    }

    fun run(deviceId: String, now: Long = clock()): Report {
        val due = store.due(deviceId, now)
        val cleaned = ArrayList<Cleaned>(due.size)
        for (tombstone in due) {
            require(tombstone.deviceId == deviceId) { "H3_TOMBSTONE_DEVICE_MISMATCH" }
            require(tombstone.deleteAfter <= now) { "H3_TOMBSTONE_NOT_DUE" }
            val cleanedGroup = cleanAndReport(tombstone)
            store.markStatus(
                deviceId,
                tombstone.adminUserId,
                tombstone.eventId,
                StarJumpTombstoneStatus.CLEANED,
                StarJumpTombstoneEvidence.cleanup(tombstone, cleanedGroup.first),
                now
            )
            cleaned += Cleaned(
                tombstone.eventId, tombstone.adminUserId, tombstone.resourceType,
                cleanedGroup.first, cleanedGroup.second
            )
        }
        return Report(deviceId, cleaned)
    }

    private fun cleanAndReport(tombstone: StarJumpPendingTombstoneEntity): Pair<StarJumpCleanupOutcome, Long?> =
        when (tombstone.resourceType) {
            "group" -> cleanGroup(tombstone)
            "node" -> cleanNode(tombstone)
            else -> error("H3_TOMBSTONE_RESOURCE_INVALID")
        }

    private fun cleanGroup(
        tombstone: StarJumpPendingTombstoneEntity
    ): Pair<StarJumpCleanupOutcome, Long?> {
        val map = store.groupMap(
            tombstone.deviceId, tombstone.adminUserId, tombstone.remoteGroupId
        ) ?: return StarJumpCleanupOutcome.ALREADY_ABSENT to null
        if (map.generation > tombstone.generation) {
            // The mapping survived a newer complete snapshot; treat it as live again.
            return StarJumpCleanupOutcome.RETAINED_NEWER to map.localGroupId
        }
        val flags = store.localGroupFlags(map.localGroupId)
            ?: return StarJumpCleanupOutcome.RETAINED_FOREIGN to map.localGroupId
        if (!flags.starJumpRemote || flags.starJumpBuiltIn) {
            // Not created by the remote catalog; never delete a local group on remote evidence.
            return StarJumpCleanupOutcome.RETAINED_FOREIGN to map.localGroupId
        }

        // Delete only proxies this mapping owns; deleting a proxy cascades its node map row.
        for (proxyId in store.mappedProxyIds(tombstone.deviceId, tombstone.adminUserId, tombstone.remoteGroupId)) {
            store.deleteProxy(proxyId)
        }
        if (store.countProxiesInGroup(map.localGroupId) == 0 && store.deleteLocalGroup(map.localGroupId) > 0) {
            // The local group row took its mapping rows with it.
            return StarJumpCleanupOutcome.DELETED to map.localGroupId
        }
        // A user proxy lives in this group: keep the group as an ordinary local group.
        store.clearRemoteGroupFlag(map.localGroupId)
        store.deleteGroupMap(tombstone.deviceId, tombstone.adminUserId, tombstone.remoteGroupId)
        return StarJumpCleanupOutcome.UNMAPPED to map.localGroupId
    }

    private fun cleanNode(
        tombstone: StarJumpPendingTombstoneEntity
    ): Pair<StarJumpCleanupOutcome, Long?> {
        val remoteNodeId = tombstone.remoteNodeId
            ?: error("H3_NODE_TOMBSTONE_MISSING_NODE_ID")
        val map = store.nodeMap(
            tombstone.deviceId, tombstone.adminUserId, tombstone.remoteGroupId, remoteNodeId
        ) ?: return StarJumpCleanupOutcome.ALREADY_ABSENT to null
        val parent = store.groupMap(
            tombstone.deviceId, tombstone.adminUserId, tombstone.remoteGroupId
        ) ?: return StarJumpCleanupOutcome.ALREADY_ABSENT to null
        val flags = store.localGroupFlags(parent.localGroupId)
            ?: return StarJumpCleanupOutcome.RETAINED_FOREIGN to parent.localGroupId
        if (!flags.starJumpRemote || flags.starJumpBuiltIn) {
            return StarJumpCleanupOutcome.RETAINED_FOREIGN to parent.localGroupId
        }
        // A proxy the user moved out of the mapped group is user data now; never delete it.
        if (store.proxyGroupId(map.localProxyId) != parent.localGroupId) {
            return StarJumpCleanupOutcome.RETAINED_FOREIGN to parent.localGroupId
        }
        // Deleting the proxy cascades the node map row; fall back to the map row itself if the
        // local proxy is already gone.
        if (store.deleteProxy(map.localProxyId) == 0) {
            store.deleteNodeMap(
                tombstone.deviceId, tombstone.adminUserId, tombstone.remoteGroupId, remoteNodeId
            )
        }
        return StarJumpCleanupOutcome.DELETED to parent.localGroupId
    }
}
