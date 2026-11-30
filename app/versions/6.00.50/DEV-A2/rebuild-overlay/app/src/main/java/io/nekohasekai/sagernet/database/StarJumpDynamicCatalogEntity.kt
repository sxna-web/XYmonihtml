package io.nekohasekai.sagernet.database

import androidx.room.Dao
import androidx.room.Entity
import androidx.room.ForeignKey
import androidx.room.Index
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.PrimaryKey
import androidx.room.Query
import androidx.room.Update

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
    val updatedAt: Long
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

    @Query("SELECT * FROM starjump_admin_sync_state WHERE deviceId = :deviceId AND adminUserId = :adminId LIMIT 1")
    fun syncState(deviceId: String, adminId: String): StarJumpAdminSyncStateEntity?

    @Query("SELECT * FROM starjump_pending_tombstones WHERE deviceId = :deviceId AND adminUserId = :adminId AND status != 'acked' ORDER BY deleteAfter, eventId")
    fun pendingTombstones(deviceId: String, adminId: String): List<StarJumpPendingTombstoneEntity>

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
