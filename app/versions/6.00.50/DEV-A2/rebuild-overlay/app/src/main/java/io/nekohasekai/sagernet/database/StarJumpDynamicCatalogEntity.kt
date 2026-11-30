package io.nekohasekai.sagernet.database

import androidx.room.Dao
import androidx.room.Entity
import androidx.room.ForeignKey
import androidx.room.Index
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.PrimaryKey
import androidx.room.Query

@Entity(
    tableName = "starjump_remote_group_map",
    primaryKeys = ["adminUserId", "remoteGroupId"],
    indices = [Index(value = ["localGroupId"], unique = true)],
    foreignKeys = [ForeignKey(
        entity = ProxyGroup::class, parentColumns = ["id"], childColumns = ["localGroupId"],
        onDelete = ForeignKey.CASCADE
    )]
)
data class StarJumpRemoteGroupMapEntity(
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
    primaryKeys = ["adminUserId", "remoteGroupId", "remoteNodeId"],
    indices = [Index(value = ["localProxyId"], unique = true)],
    foreignKeys = [
        ForeignKey(
            entity = StarJumpRemoteGroupMapEntity::class,
            parentColumns = ["adminUserId", "remoteGroupId"],
            childColumns = ["adminUserId", "remoteGroupId"],
            onDelete = ForeignKey.CASCADE
        ),
        ForeignKey(
            entity = ProxyEntity::class, parentColumns = ["id"], childColumns = ["localProxyId"],
            onDelete = ForeignKey.CASCADE
        )
    ]
)
data class StarJumpRemoteNodeMapEntity(
    val adminUserId: String,
    val remoteGroupId: String,
    val remoteNodeId: String,
    val localProxyId: Long,
    val sourceName: String?,
    val updatedAt: Long
)

@Entity(tableName = "starjump_admin_sync_state")
data class StarJumpAdminSyncStateEntity(
    @PrimaryKey val adminUserId: String,
    val appliedGeneration: Long,
    val snapshotHash: String?,
    val canonicalizationVersion: Int?,
    val appliedAt: Long,
    val updatedAt: Long
)

@Entity(
    tableName = "starjump_pending_tombstones",
    indices = [
        Index(value = ["adminUserId", "generation"]),
        Index(value = ["status", "deleteAfter"])
    ]
)
data class StarJumpPendingTombstoneEntity(
    @PrimaryKey val eventId: String,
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
    indices = [
        Index(value = ["adminUserId", "generation"]),
        Index(value = ["status", "updatedAt"])
    ]
)
data class StarJumpAckOutboxEntity(
    @PrimaryKey val eventId: String,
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
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    fun putGroupMap(row: StarJumpRemoteGroupMapEntity)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    fun putNodeMaps(rows: List<StarJumpRemoteNodeMapEntity>)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    fun putAdminSyncState(row: StarJumpAdminSyncStateEntity)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    fun putPendingTombstones(rows: List<StarJumpPendingTombstoneEntity>)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    fun putAckOutbox(rows: List<StarJumpAckOutboxEntity>)

    @Query("SELECT * FROM starjump_remote_group_map WHERE adminUserId = :adminId ORDER BY remoteGroupId")
    fun groupsForAdmin(adminId: String): List<StarJumpRemoteGroupMapEntity>

    @Query("SELECT * FROM starjump_remote_node_map WHERE adminUserId = :adminId AND remoteGroupId = :groupId ORDER BY remoteNodeId")
    fun nodesForGroup(adminId: String, groupId: String): List<StarJumpRemoteNodeMapEntity>

    @Query("SELECT * FROM starjump_admin_sync_state WHERE adminUserId = :adminId LIMIT 1")
    fun syncState(adminId: String): StarJumpAdminSyncStateEntity?

    @Query("SELECT * FROM starjump_pending_tombstones WHERE status != 'acked' ORDER BY deleteAfter, eventId")
    fun pendingTombstones(): List<StarJumpPendingTombstoneEntity>

    @Query("SELECT * FROM starjump_ack_outbox WHERE status = 'pending' ORDER BY createdAt, eventId")
    fun pendingAckOutbox(): List<StarJumpAckOutboxEntity>

    @Query("DELETE FROM starjump_remote_node_map WHERE adminUserId = :adminId AND remoteGroupId = :groupId AND remoteNodeId = :nodeId")
    fun deleteNodeMap(adminId: String, groupId: String, nodeId: String): Int

    @Query("DELETE FROM starjump_remote_group_map WHERE adminUserId = :adminId AND remoteGroupId = :groupId")
    fun deleteGroupMap(adminId: String, groupId: String): Int
}
