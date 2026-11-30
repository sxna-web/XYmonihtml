package io.nekohasekai.sagernet.starjump

import io.nekohasekai.sagernet.database.StarJumpEntitlementEntity
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class StarJumpCatalogSyncCoordinatorTest {

    private val device = "device_12345678"
    private val admin = "admin_26"

    private fun ownership() = StarJumpSnapshotApplyPlanner.ExistingRemoteOwnership(
        groups = emptySet(),
        nodes = emptySet()
    )

    private fun credentials(
        status: String = "revoked",
        token: String = "proof-token"
    ) = StarJumpEntitlementStore.StrictReadResult(
        ok = true,
        entitlements = listOf(
            StarJumpEntitlementStore.DecryptedEntitlement(
                StarJumpEntitlementEntity(
                    entitlementKey = "entitlement:$admin:ent_1",
                    entitlementId = "ent_1",
                    adminUserId = admin,
                    cardId = "card_1",
                    expiresAt = "2026-11-30T00:00:00Z",
                    status = status,
                    tokenCiphertext = "ciphertext",
                    lastVerifiedAt = null,
                    createdAt = 1L,
                    updatedAt = 1L
                ),
                token
            )
        ),
        errorCode = null
    )

    private fun cardSnapshot(): StarJumpCatalogV2 {
        val node = StarJumpCatalogV2.RemoteNode(
            id = "node_1",
            sourceName = "源一",
            name = "节点一",
            protocol = "vless",
            server = "node.example",
            port = 443,
            uri = "vless://00000000-0000-0000-0000-000000000001@node.example:443",
            tier = "card"
        )
        val group = StarJumpCatalogV2.RemoteGroup(
            id = "group_1",
            adminUserId = admin,
            name = "主线路",
            mode = "card",
            locked = true,
            free = false,
            cardIds = listOf("card_1"),
            entitlementIds = listOf("ent_1"),
            nodes = listOf(node),
            nodesComplete = true
        )
        return StarJumpCatalogV2(
            serverTime = 100L,
            snapshotComplete = true,
            catalogs = listOf(StarJumpCatalogV2.AdminCatalog(admin, 7L, listOf(group))),
            tombstones = emptyList(),
            metadata = StarJumpCatalogV2.Metadata(
                entitled = true,
                adminUserId = admin,
                adminUserIds = listOf(admin),
                activeAdminUserIds = listOf(admin),
                expiredAdminUserIds = emptyList(),
                freeAdminUserIds = emptyList(),
                entitlements = listOf(
                    StarJumpCatalogV2.Entitlement("ent_1", admin, "card_1", null, null, "active")
                ),
                expiredEntitlements = emptyList(),
                cardGroupsReady = true,
                cardGroupsError = false
            )
        )
    }

    private fun freeSnapshot(): StarJumpCatalogV2 = StarJumpCatalogV2(
        serverTime = 100L,
        snapshotComplete = true,
        catalogs = listOf(StarJumpCatalogV2.AdminCatalog(admin, 0L, emptyList())),
        tombstones = emptyList(),
        metadata = StarJumpCatalogV2.Metadata(
            entitled = true,
            adminUserId = null,
            adminUserIds = emptyList(),
            activeAdminUserIds = emptyList(),
            expiredAdminUserIds = emptyList(),
            freeAdminUserIds = listOf(admin),
            entitlements = emptyList(),
            expiredEntitlements = emptyList(),
            cardGroupsReady = true,
            cardGroupsError = false
        )
    )

    @Test
    fun prepareFromBindsPreparedH1ToTheSameValidatedSnapshotAndCredentialScope() {
        val result = StarJumpCatalogSyncCoordinator.prepareFrom(
            credentials(status = "expired"),
            StarJumpApi.CatalogResult(true, cardSnapshot(), null),
            device,
            ownership()
        )
        assertTrue(result is StarJumpCatalogSyncCoordinator.PreparationResult.Ready)
        val prepared = (result as StarJumpCatalogSyncCoordinator.PreparationResult.Ready).prepared
        assertEquals(device, prepared.plan.deviceId)
        assertEquals(setOf(admin), prepared.plan.adminUserIds)
        assertEquals(7L, prepared.h1Receipts.getValue(admin).generation)
    }

    @Test
    fun prepareFromStopsWhenStrictCredentialReadFailed() {
        val failed = StarJumpEntitlementStore.StrictReadResult(
            false,
            emptyList(),
            "ENTITLEMENT_STORE_UNAVAILABLE"
        )
        val result = StarJumpCatalogSyncCoordinator.prepareFrom(
            failed,
            StarJumpApi.CatalogResult(true, cardSnapshot(), null),
            device,
            ownership()
        )
        assertEquals(
            "ENTITLEMENT_STORE_UNAVAILABLE",
            (result as StarJumpCatalogSyncCoordinator.PreparationResult.Rejected).errorCode
        )
    }

    @Test
    fun prepareFromRejectsCardAdminNotBackedByLocalCredential() {
        val empty = StarJumpEntitlementStore.StrictReadResult(true, emptyList(), null)
        val result = StarJumpCatalogSyncCoordinator.prepareFrom(
            empty,
            StarJumpApi.CatalogResult(true, cardSnapshot(), null),
            device,
            ownership()
        )
        assertEquals(
            "STARJUMP_PREFLIGHT_ENTITLEMENT_ADMIN_NOT_BACKED_BY_LOCAL_CREDENTIAL",
            (result as StarJumpCatalogSyncCoordinator.PreparationResult.Rejected).errorCode
        )
    }

    @Test
    fun prepareFromAllowsConfirmedFreeOnlyDeviceWithoutCardTokens() {
        val empty = StarJumpEntitlementStore.StrictReadResult(true, emptyList(), null)
        val result = StarJumpCatalogSyncCoordinator.prepareFrom(
            empty,
            StarJumpApi.CatalogResult(true, freeSnapshot(), null),
            device,
            ownership()
        )
        assertTrue(result is StarJumpCatalogSyncCoordinator.PreparationResult.Ready)
        val prepared = (result as StarJumpCatalogSyncCoordinator.PreparationResult.Ready).prepared
        assertEquals(setOf(admin), prepared.plan.adminUserIds)
    }

    @Test
    fun prepareFromRejectsInvalidDeviceAndIncompleteResponse() {
        val creds = credentials()
        val invalidDevice = StarJumpCatalogSyncCoordinator.prepareFrom(
            creds,
            StarJumpApi.CatalogResult(true, cardSnapshot(), null),
            "bad",
            ownership()
        )
        assertEquals(
            "INVALID_DEVICE_ID",
            (invalidDevice as StarJumpCatalogSyncCoordinator.PreparationResult.Rejected).errorCode
        )

        val failedResponse = StarJumpCatalogSyncCoordinator.prepareFrom(
            creds,
            StarJumpApi.CatalogResult(false, null, "network failure"),
            device,
            ownership()
        )
        assertEquals(
            "CATALOG_FETCH_FAILED",
            (failedResponse as StarJumpCatalogSyncCoordinator.PreparationResult.Rejected).errorCode
        )
    }
}
