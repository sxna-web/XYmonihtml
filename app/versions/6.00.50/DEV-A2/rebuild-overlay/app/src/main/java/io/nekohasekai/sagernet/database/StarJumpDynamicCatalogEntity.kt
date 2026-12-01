package io.nekohasekai.sagernet.database

import androidx.room.Dao
import androidx.room.Entity
import androidx.room.ForeignKey
import androidx.room.Index
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import androidx.room.Update
import androidx.room.Transaction

@Entity(
    tableName = "starjump_remote_group_map",
    primaryKeys = ["deviceId", "adminUserId", "remoteGroupId"],
    indices = [Index(value = ["localGroupId"], unique = true)],
    foreignKeys = [ForeignKey(
        entity = ProxyGroup::class, parentColumns = ["id"], childColumns = ["localGroupId"],
        onDelete = ForeignKey.CASCADE
    )]
)
data class StarJumpRemoteGroupMapEntity(
    val deviceId: String,
    val adminUserId: String,
    val remoteGroupId: String,
    val localGroupId: Long,
    val mode: String,
    val name: String,
    val cardIdsJson: String,
    val entitlementIdsJson: String,
    val generation: Long,
    val updatedAt: Long
)

@Entity(
    tableName = "starjump_remote_node_map",
    primaryKeys = ["deviceId", "adminUserId", "remoteGroupId", "remoteNodeId"],
    indices = [Index(value = ["localProxyId"], unique = true)],
    foreignKeys = [
        ForeignKey(
            entity = StarJumpRemoteGroupMapEntity::class,
            parentColumns = ["deviceId", "adminUserId", "remoteGroupId"],
            childColumns = ["deviceId", "adminUserId", "remoteGroupId"],
            onDelete = ForeignKey.CASCADE
        ),
        ForeignKey(
            entity = ProxyEntity::class, parentColumns = ["id"], childColumns = ["localProxyId"],
            onDelete = ForeignKey.CASCADE
        )
    ]
)
data class StarJumpRemoteNodeMapEntity(
    val deviceId: String,
    val adminUserId: String,
    val remoteGroupId: String,
    val remoteNodeId: String,
    val localProxyId: Long,
    val sourceName: String?,
    val updatedAt: Long
)

@Entity(tableName = "starjump_admin_sync_state", primaryKeys = ["deviceId", "adminUserId"])
data class StarJumpAdminSyncStateEntity(
    val deviceId: String,
    val adminUserId: String,
    val appliedGeneration: Long,
    val snapshotHash: String?,
    val canonicalizationVersion: Int?,
    val appliedAt: Long,
    val updatedAt: Long
)

@Entity(
    tableName = "starjump_pending_tombstones",
    primaryKeys = ["deviceId", "eventId"],
    indices = [
        Index(value = ["deviceId", "adminUserId", "generation"]),
        Index(value = ["deviceId", "status", "deleteAfter"])
    ]
)
data class StarJumpPendingTombstoneEntity(
    val deviceId: String,
    val eventId: String,
    val adminUserId: String,
    val generation: Long,
    val resourceType: String,
    val remoteGroupId: String,
    val remoteNodeId: String?,
    val createdAt: Long,
    val deleteAfter: Long,
    val status: String,
    val cleanupOutcomeJson: String?,
    val resultHash: String?,
    val canonicalizationVersion: Int?,
    val updatedAt: Long
)

@Entity(
    tableName = "starjump_ack_outbox",
    primaryKeys = ["deviceId", "eventId"],
    indices = [
        Index(value = ["deviceId", "adminUserId", "generation"]),
        Index(value = ["deviceId", "status", "updatedAt"])
    ]
)
data class StarJumpAckOutboxEntity(
    val deviceId: String,
    val eventId: String,
    val adminUserId: String,
    val generation: Long,
    val resultHash: String,
    val canonicalizationVersion: Int,
    val cleanupOutcomeJson: String,
    val attempts: Int,
    val lastAttemptAt: Long?,
    val status: String,
    val createdAt: Long,
    val updatedAt: Long,
    // Exact protocol-canonical ACK bytes are persisted once and replayed unchanged.
    // Null is reserved for pre-v11 rows; callers must not send those rows.
    val canonicalAckBytes: ByteArray? = null
)

data class StarJumpRemoteGroupFlagsRow(
    val id: Long,
    val starJumpRemote: Boolean,
    val starJumpBuiltIn: Boolean
)

data class StarJumpRemoteProxyMembershipRow(
    val id: Long,
    val groupId: Long
)

data class StarJumpRemoteOwnershipRows(
    val groups: List<StarJumpRemoteGroupMapEntity>,
    val nodes: List<StarJumpRemoteNodeMapEntity>,
    val groupFlags: List<StarJumpRemoteGroupFlagsRow> = emptyList(),
    val proxyMemberships: List<StarJumpRemoteProxyMembershipRow> = emptyList()
)

@Dao
interface StarJumpDynamicCatalogDao {
    // Inserts never use SQLite REPLACE: REPLACE deletes the conflicting parent row first
    // and could cascade-delete mapped nodes. Callers must choose insert vs update explicitly.
    @Insert(onConflict = OnConflictStrategy.ABORT)
    fun insertGroupMap(row: StarJumpRemoteGroupMapEntity)

    @Update
    fun updateGroupMap(row: StarJumpRemoteGroupMapEntity)

    @Insert(onConflict = OnConflictStrategy.ABORT)
    fun insertNodeMaps(rows: List<StarJumpRemoteNodeMapEntity>)

    @Update
    fun updateNodeMaps(rows: List<StarJumpRemoteNodeMapEntity>)

    @Insert(onConflict = OnConflictStrategy.ABORT)
    fun insertAdminSyncState(row: StarJumpAdminSyncStateEntity)

    @Update
    fun updateAdminSyncState(row: StarJumpAdminSyncStateEntity)

    @Insert(onConflict = OnConflictStrategy.ABORT)
    fun insertPendingTombstones(rows: List<StarJumpPendingTombstoneEntity>)

    @Update
    fun updatePendingTombstones(rows: List<StarJumpPendingTombstoneEntity>)

    @Insert(onConflict = OnConflictStrategy.ABORT)
    fun insertAckOutbox(rows: List<StarJumpAckOutboxEntity>)

    @Update
    fun updateAckOutbox(rows: List<StarJumpAckOutboxEntity>)

    @Query("SELECT * FROM starjump_remote_group_map WHERE deviceId = :deviceId AND adminUserId = :adminId ORDER BY remoteGroupId")
    fun groupsForAdmin(deviceId: String, adminId: String): List<StarJumpRemoteGroupMapEntity>

    @Query("SELECT * FROM starjump_remote_node_map WHERE deviceId = :deviceId AND adminUserId = :adminId AND remoteGroupId = :groupId ORDER BY remoteNodeId")
    fun nodesForGroup(deviceId: String, adminId: String, groupId: String): List<StarJumpRemoteNodeMapEntity>

    /** Read all ownership rows for one device, independent of the current entitlement scope. */
    @Query("SELECT * FROM starjump_remote_group_map WHERE deviceId = :deviceId ORDER BY adminUserId, remoteGroupId")
    fun remoteGroupMapsForDevice(deviceId: String): List<StarJumpRemoteGroupMapEntity>

    @Query("SELECT * FROM starjump_remote_node_map WHERE deviceId = :deviceId ORDER BY adminUserId, remoteGroupId, remoteNodeId")
    fun remoteNodeMapsForDevice(deviceId: String): List<StarJumpRemoteNodeMapEntity>

    /** Lightweight projections deliberately avoid decoding ProxyEntity protocol/ChainBean BLOBs. */
    @Query("SELECT id, starJumpRemote, starJumpBuiltIn FROM proxy_groups WHERE id IN (:localGroupIds)")
    fun remoteGroupFlagsForIds(localGroupIds: List<Long>): List<StarJumpRemoteGroupFlagsRow>

    @Query("SELECT id, groupId FROM proxy_entities WHERE id IN (:localProxyIds)")
    fun remoteProxyMembershipsForIds(localProxyIds: List<Long>): List<StarJumpRemoteProxyMembershipRow>

    /** All map and local-parent projections must come from one read transaction. */
    @Transaction
    fun ownershipRowsForDevice(deviceId: String): StarJumpRemoteOwnershipRows {
        val groups = remoteGroupMapsForDevice(deviceId)
        val nodes = remoteNodeMapsForDevice(deviceId)
        val groupIds = groups.map { it.localGroupId }.distinct()
        val proxyIds = nodes.map { it.localProxyId }.distinct()
        return StarJumpRemoteOwnershipRows(
            groups = groups,
            nodes = nodes,
            groupFlags = if (groupIds.isEmpty()) emptyList() else remoteGroupFlagsForIds(groupIds),
            proxyMemberships = if (proxyIds.isEmpty()) emptyList() else remoteProxyMembershipsForIds(proxyIds)
        )
    }

    @Query("SELECT * FROM starjump_admin_sync_state WHERE deviceId = :deviceId AND adminUserId = :adminId LIMIT 1")
    fun syncState(deviceId: String, adminId: String): StarJumpAdminSyncStateEntity?

    @Query("SELECT * FROM starjump_pending_tombstones WHERE deviceId = :deviceId AND adminUserId = :adminId AND status != 'acked' ORDER BY deleteAfter, eventId")
    fun pendingTombstones(deviceId: String, adminId: String): List<StarJumpPendingTombstoneEntity>

    /** Counts and device-scoped cleanup used by the backup-restore self-heal. */
    @Query("SELECT COUNT(*) FROM starjump_remote_group_map WHERE deviceId = :deviceId")
    fun groupMapCount(deviceId: String): Int

    @Query("SELECT COUNT(*) FROM starjump_remote_node_map WHERE deviceId = :deviceId")
    fun nodeMapCount(deviceId: String): Int

    @Query("SELECT COUNT(*) FROM starjump_admin_sync_state WHERE deviceId = :deviceId")
    fun syncStateCount(deviceId: String): Int

    @Query("SELECT COUNT(*) FROM starjump_pending_tombstones WHERE deviceId = :deviceId")
    fun tombstoneCount(deviceId: String): Int

    @Query("SELECT COUNT(*) FROM starjump_ack_outbox WHERE deviceId = :deviceId")
    fun ackOutboxCount(deviceId: String): Int

    @Query("DELETE FROM starjump_admin_sync_state WHERE deviceId = :deviceId")
    fun deleteSyncStates(deviceId: String): Int

    @Query("DELETE FROM starjump_pending_tombstones WHERE deviceId = :deviceId")
    fun deleteTombstones(deviceId: String): Int

    @Query("DELETE FROM starjump_ack_outbox WHERE deviceId = :deviceId")
    fun deleteAckOutbox(deviceId: String): Int

    /** Every tombstone this device knows; booking cancels on resurrection and reopens on relapse. */
    @Query("SELECT * FROM starjump_pending_tombstones WHERE deviceId = :deviceId ORDER BY eventId")
    fun tombstonesForDevice(deviceId: String): List<StarJumpPendingTombstoneEntity>

    /** Tombstones whose 24h deadline has passed; the deadline is never recomputed locally. */
    @Query("SELECT * FROM starjump_pending_tombstones WHERE deviceId = :deviceId AND status = 'pending' AND deleteAfter <= :now ORDER BY deleteAfter, eventId")
    fun dueTombstones(deviceId: String, now: Long): List<StarJumpPendingTombstoneEntity>

    /** Booking is idempotent: an existing event keeps its original deadline and evidence. */
    @Insert(onConflict = OnConflictStrategy.IGNORE)
    fun insertPendingTombstonesIgnore(rows: List<StarJumpPendingTombstoneEntity>)

    /**
     * Reopens an event that was superseded/cleaned and then disappeared again. Rows that
     * already carry immutable H3 evidence (`resultHash`) are never rewritten: the update
     * matches zero rows and the caller fails closed.
     */
    @Query("UPDATE starjump_pending_tombstones SET status = 'pending', cleanupOutcomeJson = NULL, generation = :generation, createdAt = :createdAt, deleteAfter = :deleteAfter, updatedAt = :updatedAt WHERE deviceId = :deviceId AND adminUserId = :adminId AND eventId = :eventId AND resultHash IS NULL")
    fun reopenTombstone(deviceId: String, adminId: String, eventId: String, generation: Long, createdAt: Long, deleteAfter: Long, updatedAt: Long): Int

    /** Status/outcome only; the H3 result hash columns are never cleared by a lifecycle step. */
    @Query("UPDATE starjump_pending_tombstones SET status = :status, cleanupOutcomeJson = :outcomeJson, updatedAt = :updatedAt WHERE deviceId = :deviceId AND adminUserId = :adminId AND eventId = :eventId")
    fun markTombstoneStatus(deviceId: String, adminId: String, eventId: String, status: String, outcomeJson: String?, updatedAt: Long): Int

    @Query("SELECT groupId FROM proxy_entities WHERE id = :localProxyId LIMIT 1")
    fun localProxyGroupId(localProxyId: Long): Long?

    @Query("SELECT * FROM starjump_remote_group_map WHERE deviceId = :deviceId AND adminUserId = :adminId AND remoteGroupId = :groupId LIMIT 1")
    fun groupMap(deviceId: String, adminId: String, groupId: String): StarJumpRemoteGroupMapEntity?

    @Query("SELECT * FROM starjump_remote_node_map WHERE deviceId = :deviceId AND adminUserId = :adminId AND remoteGroupId = :groupId AND remoteNodeId = :nodeId LIMIT 1")
    fun nodeMap(deviceId: String, adminId: String, groupId: String, nodeId: String): StarJumpRemoteNodeMapEntity?

    @Query("SELECT * FROM starjump_ack_outbox WHERE deviceId = :deviceId AND adminUserId = :adminId AND eventId = :eventId LIMIT 1")
    fun ackOutboxItem(deviceId: String, adminId: String, eventId: String): StarJumpAckOutboxEntity?

    @Query("UPDATE starjump_ack_outbox SET canonicalAckBytes = :canonicalAckBytes, resultHash = :resultHash, canonicalizationVersion = :canonicalizationVersion, updatedAt = :updatedAt WHERE deviceId = :deviceId AND adminUserId = :adminId AND eventId = :eventId AND canonicalAckBytes IS NULL")
    fun storeCanonicalAckEvidence(deviceId: String, adminId: String, eventId: String, canonicalAckBytes: ByteArray, resultHash: String, canonicalizationVersion: Int, updatedAt: Long): Int

    /**
     * Fix H2 evidence exactly once for a device/admin/generation. Replaying the same
     * generation is allowed only when both hash and canonicalization version match.
     */
    @Transaction
    fun persistAppliedGenerationReceipt(row: StarJumpAdminSyncStateEntity) {
        require(row.appliedGeneration >= 0) { "H2_INVALID_GENERATION" }
        require(!row.snapshotHash.isNullOrBlank()) { "H2_SNAPSHOT_HASH_REQUIRED" }
        require(row.canonicalizationVersion != null && row.canonicalizationVersion > 0) {
            "H2_CANONICALIZATION_VERSION_REQUIRED"
        }
        val current = syncState(row.deviceId, row.adminUserId)
        if (current == null) {
            insertAdminSyncState(row)
            return
        }
        check(row.appliedGeneration >= current.appliedGeneration) { "H2_GENERATION_ROLLBACK" }
        if (row.appliedGeneration == current.appliedGeneration) {
            check(current.snapshotHash == row.snapshotHash &&
                current.canonicalizationVersion == row.canonicalizationVersion) {
                "H2_RECEIPT_HASH_CONFLICT"
            }
            return
        }
        updateAdminSyncState(row)
    }

    /**
     * Persist the exact canonical ACK bytes once. Retries may only replay identical
     * bytes/hash/version; recomputing or replacing an existing H3 receipt is forbidden.
     */
    @Transaction
    fun persistCanonicalAckEvidence(
        deviceId: String,
        adminId: String,
        eventId: String,
        canonicalAckBytes: ByteArray,
        resultHash: String,
        canonicalizationVersion: Int,
        updatedAt: Long
    ): Boolean {
        require(canonicalAckBytes.isNotEmpty()) { "H3_CANONICAL_ACK_BYTES_REQUIRED" }
        require(Regex("^[a-f0-9]{64}$").matches(resultHash)) { "H3_RESULT_HASH_INVALID" }
        require(canonicalizationVersion > 0) { "H3_CANONICALIZATION_VERSION_REQUIRED" }
        val changed = storeCanonicalAckEvidence(
            deviceId, adminId, eventId, canonicalAckBytes, resultHash, canonicalizationVersion, updatedAt
        )
        if (changed == 1) return true
        val existing = ackOutboxItem(deviceId, adminId, eventId)
            ?: error("H3_ACK_OUTBOX_ITEM_NOT_FOUND")
        check(existing.canonicalAckBytes?.contentEquals(canonicalAckBytes) == true &&
            existing.resultHash == resultHash &&
            existing.canonicalizationVersion == canonicalizationVersion) {
            "H3_ACK_EVIDENCE_CONFLICT"
        }
        return false
    }


    @Query("SELECT * FROM starjump_ack_outbox WHERE deviceId = :deviceId AND adminUserId = :adminId AND status = 'pending' ORDER BY createdAt, eventId")
    fun pendingAckOutbox(deviceId: String, adminId: String): List<StarJumpAckOutboxEntity>

    @Query("UPDATE starjump_pending_tombstones SET status = :status, cleanupOutcomeJson = :outcomeJson, resultHash = :resultHash, canonicalizationVersion = :canonicalizationVersion, updatedAt = :updatedAt WHERE deviceId = :deviceId AND adminUserId = :adminId AND eventId = :eventId")
    fun updateTombstoneOutcome(deviceId: String, adminId: String, eventId: String, status: String, outcomeJson: String?, resultHash: String?, canonicalizationVersion: Int?, updatedAt: Long): Int

    @Query("UPDATE starjump_ack_outbox SET status = :status, attempts = :attempts, lastAttemptAt = :attemptAt, updatedAt = :updatedAt WHERE deviceId = :deviceId AND adminUserId = :adminId AND eventId = :eventId")
    fun updateAckAttempt(deviceId: String, adminId: String, eventId: String, status: String, attempts: Int, attemptAt: Long?, updatedAt: Long): Int

    @Query("DELETE FROM starjump_remote_node_map WHERE deviceId = :deviceId AND adminUserId = :adminId AND remoteGroupId = :groupId AND remoteNodeId = :nodeId")
    fun deleteNodeMap(deviceId: String, adminId: String, groupId: String, nodeId: String): Int

    @Query("DELETE FROM starjump_remote_group_map WHERE deviceId = :deviceId AND adminUserId = :adminId AND remoteGroupId = :groupId")
    fun deleteGroupMap(deviceId: String, adminId: String, groupId: String): Int
}
