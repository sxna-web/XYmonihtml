package io.nekohasekai.sagernet.starjump

import io.nekohasekai.sagernet.database.StarJumpEntitlementEntity
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import io.nekohasekai.sagernet.database.StarJumpRemoteGroupMapEntity
import io.nekohasekai.sagernet.database.StarJumpRemoteGroupFlagsRow
import io.nekohasekai.sagernet.database.StarJumpRemoteProxyMembershipRow
import org.junit.Test

class StarJumpCatalogPreflightTest {

    private val device = "device_12345678"
    private val admin = "admin_26"

    private fun entitlement(
        key: String,
        tokenCiphertext: String = "cipher:$key",
        adminUserId: String = admin,
        status: String = "active"
    ) = StarJumpEntitlementEntity(
        entitlementKey = key,
        entitlementId = key,
        adminUserId = adminUserId,
        cardId = "card_$key",
        expiresAt = null,
        status = status,
        tokenCiphertext = tokenCiphertext,
        lastVerifiedAt = null,
        createdAt = 1L,
        updatedAt = 1L
    )

    @Test
    fun strictEntitlementDecoderIncludesEveryRetainedProofToken() {
        val result = StarJumpEntitlementStore.decodeAllRows(
            listOf(entitlement("one"), entitlement("inactive", status = "revoked"), entitlement("two"))
        ) { ciphertext -> ciphertext.removePrefix("cipher:") }

        assertTrue(result.ok)
        assertEquals(null, result.errorCode)
        assertEquals(listOf("one", "inactive", "two"), result.entitlements.map { it.token })
    }

    @Test
    fun strictEntitlementDecoderFailsClosedInsteadOfReturningPartialTokens() {
        val result = StarJumpEntitlementStore.decodeAllRows(
            listOf(entitlement("good"), entitlement("broken"), entitlement("later"))
        ) { ciphertext ->
            if (ciphertext == "cipher:broken") error("decrypt failed")
            ciphertext.removePrefix("cipher:")
        }

        assertFalse(result.ok)
        assertEquals("ENTITLEMENT_TOKEN_DECRYPT_FAILED", result.errorCode)
        assertTrue(result.entitlements.isEmpty())
    }

    @Test
    fun strictEntitlementDecoderRejectsBlankTokenAndAdminIdentity() {
        val blankToken = StarJumpEntitlementStore.decodeAllRows(listOf(entitlement("blank"))) { "  " }
        assertFalse(blankToken.ok)
        assertEquals("ENTITLEMENT_TOKEN_INVALID", blankToken.errorCode)
        assertTrue(blankToken.entitlements.isEmpty())

        val blankAdmin = StarJumpEntitlementStore.decodeAllRows(
            listOf(entitlement("admin", adminUserId = " "))
        ) { "valid-token" }
        assertFalse(blankAdmin.ok)
        assertEquals("ENTITLEMENT_ADMIN_ID_INVALID", blankAdmin.errorCode)
    }

    @Test
    fun strictEntitlementDecoderRejectsWorkerTokenLengthAndCountLimits() {
        val longToken = StarJumpEntitlementStore.decodeAllRows(listOf(entitlement("long"))) {
            "x".repeat(201)
        }
        assertFalse(longToken.ok)
        assertEquals("ENTITLEMENT_TOKEN_INVALID", longToken.errorCode)

        val tooMany = StarJumpEntitlementStore.decodeAllRows(
            (1..101).map { entitlement("token_$it") }
        ) { ciphertext -> ciphertext.removePrefix("cipher:") }
        assertFalse(tooMany.ok)
        assertEquals("ENTITLEMENT_TOKEN_LIMIT_EXCEEDED", tooMany.errorCode)
        assertTrue(tooMany.entitlements.isEmpty())
    }

    @Test
    fun strictEntitlementDecoderRejectsDuplicateTokensAndDaoFailures() {
        val duplicate = StarJumpEntitlementStore.decodeAllRows(
            listOf(entitlement("one"), entitlement("two", tokenCiphertext = "cipher:one"))
        ) { ciphertext -> ciphertext.removePrefix("cipher:") }
        assertFalse(duplicate.ok)
        assertEquals("ENTITLEMENT_TOKEN_DUPLICATE", duplicate.errorCode)
        assertTrue(duplicate.entitlements.isEmpty())

        val daoFailure = StarJumpEntitlementStore.readRowsStrict(
            loadRows = { error("database unavailable") },
            decrypt = { error("must not be called") }
        )
        assertFalse(daoFailure.ok)
        assertEquals("ENTITLEMENT_STORE_UNAVAILABLE", daoFailure.errorCode)
        assertTrue(daoFailure.entitlements.isEmpty())
    }

    @Test
    fun strictEntitlementDecoderAllowsAConfirmedEmptyStore() {
        val result = StarJumpEntitlementStore.decodeAllRows(emptyList()) { error("must not be called") }
        assertTrue(result.ok)
        assertTrue(result.entitlements.isEmpty())
    }

    private fun remoteNode(
        id: String = "node_a",
        name: String = "东京节点",
        uri: String = "vless://00000000-0000-0000-0000-000000000001@node.example:443"
    ) = StarJumpCatalogV2.RemoteNode(
        id = id,
        sourceName = "源一",
        name = name,
        protocol = "vless",
        server = "node.example",
        port = 443,
        uri = uri,
        tier = "free"
    )

    private fun remoteGroup(
        id: String = "group_a",
        adminUserId: String = admin,
        name: String = "主线路",
        nodes: List<StarJumpCatalogV2.RemoteNode> = listOf(remoteNode()),
        nodesComplete: Boolean = true
    ) = StarJumpCatalogV2.RemoteGroup(
        id = id,
        adminUserId = adminUserId,
        name = name,
        mode = "public",
        locked = true,
        free = false,
        cardIds = emptyList(),
        entitlementIds = emptyList(),
        nodes = nodes,
        nodesComplete = nodesComplete
    )

    private fun snapshot(
        catalogs: List<StarJumpCatalogV2.AdminCatalog> = listOf(
            StarJumpCatalogV2.AdminCatalog(admin, 7L, listOf(remoteGroup()))
        ),
        tombstones: List<StarJumpCatalogV2.Tombstone> = emptyList(),
        serverTime: Long = 100L,
        complete: Boolean = true,
        cardGroupsError: Boolean = false,
        metadataAdminIds: List<String> = catalogs.map { it.adminUserId },
        activeAdminIds: List<String> = metadataAdminIds,
        expiredAdminIds: List<String> = emptyList(),
        freeAdminIds: List<String> = emptyList()
    ) = StarJumpCatalogV2(
        serverTime = serverTime,
        snapshotComplete = complete,
        catalogs = catalogs,
        tombstones = tombstones,
        metadata = StarJumpCatalogV2.Metadata(
            entitled = true,
            adminUserId = activeAdminIds.firstOrNull(),
            adminUserIds = metadataAdminIds,
            activeAdminUserIds = activeAdminIds,
            expiredAdminUserIds = expiredAdminIds,
            freeAdminUserIds = freeAdminIds,
            entitlements = activeAdminIds.mapIndexed { index, adminId ->
                StarJumpCatalogV2.Entitlement("ent_$index", adminId, "card_$index", null, null, "active")
            },
            expiredEntitlements = expiredAdminIds.mapIndexed { index, adminId ->
                StarJumpCatalogV2.ExpiredEntitlement("expired_$index", adminId, null, 0L, 86400L, "expired")
            },
            cardGroupsReady = true,
            cardGroupsError = cardGroupsError
        )
    )

    private fun emptyOwnership() = StarJumpSnapshotApplyPlanner.ExistingRemoteOwnership(
        groups = emptySet(),
        nodes = emptySet()
    )

    private fun prepareSnapshot(
        snapshot: StarJumpCatalogV2,
        credentialAdminIds: Set<String> = setOf(admin)
    ) = StarJumpCatalogPreflight.prepare(snapshot, device, emptyOwnership(), credentialAdminIds)

    @Test
    fun preflightBuildsOneH1ReceiptPerAdminFromTheValidatedPlan() {
        val catalog = StarJumpCatalogV2.AdminCatalog(admin, 7L, listOf(remoteGroup()))
        val prepared = prepareSnapshot(snapshot(catalogs = listOf(catalog)))

        assertEquals(device, prepared.plan.deviceId)
        assertEquals(setOf(admin), prepared.plan.adminUserIds)
        assertEquals(setOf(admin), prepared.h1Receipts.keys)
        val receipt = prepared.h1Receipts.getValue(admin)
        assertEquals(7L, receipt.generation)
        assertEquals(1, receipt.canonicalizationVersion)
        assertEquals(
            StarJumpH1Canonicalizer.sha256Hex(receipt.canonicalBytes()),
            receipt.snapshotHash
        )
        val plannedCatalog = StarJumpCatalogV2.AdminCatalog(
            admin,
            prepared.plan.generations.getValue(admin),
            prepared.plan.groups.filter { it.remote.adminUserId == admin }.map { it.remote }
        )
        assertArrayEquals(
            StarJumpH1Canonicalizer.canonicalBytes(plannedCatalog),
            receipt.canonicalBytes()
        )
    }

    @Test
    fun preflightGeneratesIndependentReceiptsForMultipleAdmins() {
        val adminB = "admin_27"
        val first = StarJumpCatalogV2.AdminCatalog(admin, 7L, listOf(remoteGroup()))
        val second = StarJumpCatalogV2.AdminCatalog(
            adminB,
            3L,
            listOf(remoteGroup(id = "group_b", adminUserId = adminB, name = "备用线路",
                nodes = listOf(remoteNode(id = "node_b", name = "备用节点"))))
        )
        val prepared = prepareSnapshot(snapshot(catalogs = listOf(first, second), metadataAdminIds = listOf(admin, adminB)), setOf(admin, adminB))

        assertEquals(setOf(admin, adminB), prepared.h1Receipts.keys)
        assertEquals(7L, prepared.h1Receipts.getValue(admin).generation)
        assertEquals(3L, prepared.h1Receipts.getValue(adminB).generation)
        assertNotEquals(
            prepared.h1Receipts.getValue(admin).snapshotHash,
            prepared.h1Receipts.getValue(adminB).snapshotHash
        )
    }

    @Test
    fun preflightH1ExcludesServerTimeAndTombstones() {
        val base = snapshot()
        val withServerOnlyChanges = snapshot(
            serverTime = 999L,
            tombstones = listOf(
                StarJumpCatalogV2.Tombstone(
                    eventId = "event_1",
                    adminUserId = admin,
                    generation = 7L,
                    resourceType = "group",
                    groupId = "group_old",
                    nodeId = null,
                    createdAt = 10L,
                    deleteAfter = 86_410L
                )
            )
        )
        val a = prepareSnapshot(base)
        val b = prepareSnapshot(withServerOnlyChanges)
        assertEquals(
            a.h1Receipts.getValue(admin).snapshotHash,
            b.h1Receipts.getValue(admin).snapshotHash
        )
    }

    @Test
    fun preflightRejectsIncompleteSnapshotAndEmptyAdminScope() {
        assertThrows(IllegalArgumentException::class.java) {
            prepareSnapshot(snapshot(complete = false))
        }
        assertThrows(IllegalArgumentException::class.java) {
            prepareSnapshot(snapshot(catalogs = emptyList()), emptySet())
        }
    }

    @Test
    fun preflightRejectsMetadataScopeMismatchBeforeProducingReceipts() {
        val bad = snapshot(metadataAdminIds = listOf(admin, "admin_other"))
        assertThrows(IllegalArgumentException::class.java) {
            prepareSnapshot(bad)
        }
    }

    @Test
    fun preflightRejectsUriMetadataMismatchBeforeProducingReceipts() {
        val badNode = remoteNode(uri = "vless://00000000-0000-0000-0000-000000000001@other.example:443")
        val bad = snapshot(catalogs = listOf(
            StarJumpCatalogV2.AdminCatalog(admin, 7L, listOf(remoteGroup(nodes = listOf(badNode))))
        ))
        assertThrows(IllegalArgumentException::class.java) {
            prepareSnapshot(bad)
        }
    }

    @Test
    fun preparedReceiptBytesAreDefensivelyCopied() {
        val prepared = prepareSnapshot(snapshot())
        val receipt = prepared.h1Receipts.getValue(admin)
        val first = receipt.canonicalBytes()
        first[0] = 0
        val second = receipt.canonicalBytes()
        assertEquals('{'.code.toByte(), second[0])
    } 
    @Test
    fun strictEntitlementReadFailsClosedOnDaoFailure() {
        val result = StarJumpEntitlementStore.readRowsStrict(
            { error("dao unavailable") },
            { ciphertext -> ciphertext }
        )
        assertFalse(result.ok)
        assertEquals("ENTITLEMENT_STORE_UNAVAILABLE", result.errorCode)
        assertTrue(result.entitlements.isEmpty())
    }

    @Test
    fun strictEntitlementDecoderRejectsDuplicateTokensAcrossRows() {
        val result = StarJumpEntitlementStore.decodeAllRows(
            listOf(entitlement("one"), entitlement("two", tokenCiphertext = "cipher:one"))
        ) { ciphertext -> ciphertext.removePrefix("cipher:") }
        assertFalse(result.ok)
        assertEquals("ENTITLEMENT_TOKEN_DUPLICATE", result.errorCode)
        assertTrue(result.entitlements.isEmpty())
    }

    @Test
    fun preflightAcceptsFreeOnlyCatalogAndExpiredOnlyCatalogScopes() {
        val freeOnly = snapshot(
            catalogs = listOf(StarJumpCatalogV2.AdminCatalog(admin, 0L, emptyList())),
            metadataAdminIds = emptyList(),
            activeAdminIds = emptyList(),
            freeAdminIds = listOf(admin)
        )
        val freePrepared = prepareSnapshot(freeOnly, emptySet())
        assertEquals(setOf(admin), freePrepared.h1Receipts.keys)

        val expiredOnly = snapshot(
            catalogs = listOf(StarJumpCatalogV2.AdminCatalog(admin, 2L, emptyList())),
            metadataAdminIds = emptyList(),
            activeAdminIds = emptyList(),
            expiredAdminIds = listOf(admin)
        )
        val expiredPrepared = prepareSnapshot(expiredOnly, setOf(admin))
        assertEquals(setOf(admin), expiredPrepared.h1Receipts.keys)
    }

    @Test
    fun preflightRejectsCatalogAdminsMissingFromMetadataUnion() {
        val bad = snapshot(
            metadataAdminIds = emptyList(),
            activeAdminIds = emptyList(),
            expiredAdminIds = emptyList(),
            freeAdminIds = emptyList()
        )
        assertThrows(IllegalArgumentException::class.java) {
            prepareSnapshot(bad)
        }
    }

    @Test
    fun preflightRejectsAdminUserIdsThatDifferFromActiveAdminIds() {
        val bad = snapshot(
            metadataAdminIds = listOf(admin),
            activeAdminIds = emptyList()
        )
        assertThrows(IllegalArgumentException::class.java) {
            prepareSnapshot(bad)
        }
    }

    @Test
    fun preflightRejectsCardGroupErrorBeforeProducingReceipts() {
        assertThrows(IllegalArgumentException::class.java) {
            prepareSnapshot(snapshot(cardGroupsError = true))
        }
    }

    @Test
    fun preflightRejectsEntitlementAdminNotBackedByLocalCredential() {
        val adminB = "admin_27"
        val catalogs = listOf(
            StarJumpCatalogV2.AdminCatalog(admin, 7L, listOf(remoteGroup())),
            StarJumpCatalogV2.AdminCatalog(adminB, 4L, emptyList())
        )
        val bad = snapshot(catalogs = catalogs, metadataAdminIds = listOf(admin, adminB))
        assertThrows(IllegalArgumentException::class.java) {
            prepareSnapshot(bad, setOf(admin))
        }
    }

    @Test
    fun preflightAllowsStaleLocalCredentialAdminToBeAbsentFromCurrentCatalog() {
        val prepared = prepareSnapshot(snapshot(), setOf(admin, "admin_old"))
        assertEquals(setOf(admin), prepared.h1Receipts.keys)
    }

    @Test
    fun preflightRejectsDuplicateMetadataAdminIds() {
        val bad = snapshot(
            metadataAdminIds = listOf(admin, admin),
            activeAdminIds = listOf(admin, admin)
        )
        assertThrows(IllegalArgumentException::class.java) {
            prepareSnapshot(bad)
        }
    }

    @Test
    fun preflightRejectsGroupWithIncompleteNodes() {
        val bad = snapshot(
            catalogs = listOf(
                StarJumpCatalogV2.AdminCatalog(admin, 7L, listOf(remoteGroup(nodesComplete = false)))
            )
        )
        assertThrows(IllegalArgumentException::class.java) {
            prepareSnapshot(bad)
        }
    }

    @Test
    fun preflightRejectsOwnershipSnapshotFromAnotherDevice() {
        val ownership = StarJumpRemoteOwnershipStore.OwnershipSnapshot(
            deviceId = "device_87654321",
            groups = emptyList(),
            nodes = emptyList(),
            groupFlags = emptyList(),
            proxyMemberships = emptyList()
        )
        assertThrows(IllegalArgumentException::class.java) {
            StarJumpCatalogPreflight.prepare(
                snapshot(), device, emptyOwnership(), setOf(admin), ownership
            )
        }
    }

    @Test
    fun preflightRejectsOwnershipSnapshotKeysThatDifferFromPlannerInput() {
        val row = StarJumpRemoteGroupMapEntity(
            deviceId = device,
            adminUserId = admin,
            remoteGroupId = "old_group",
            localGroupId = 10L,
            mode = "card",
            name = "旧组",
            cardIdsJson = "[]",
            entitlementIdsJson = "[]",
            generation = 7L,
            updatedAt = 100L
        )
        val ownership = StarJumpRemoteOwnershipStore.OwnershipSnapshot(
            deviceId = device,
            groups = listOf(row),
            nodes = emptyList(),
            groupFlags = listOf(StarJumpRemoteGroupFlagsRow(10L, true, false)),
            proxyMemberships = emptyList()
        )
        assertThrows(IllegalArgumentException::class.java) {
            StarJumpCatalogPreflight.prepare(
                snapshot(), device, emptyOwnership(), setOf(admin), ownership
            )
        }
    }

    @Test
    fun preparedSnapshotCarriesTheExactValidatedOwnershipRows() {
        val row = StarJumpRemoteGroupMapEntity(
            deviceId = device,
            adminUserId = admin,
            remoteGroupId = "old_group",
            localGroupId = 10L,
            mode = "card",
            name = "旧组",
            cardIdsJson = "[]",
            entitlementIdsJson = "[]",
            generation = 6L,
            updatedAt = 100L
        )
        val ownership = StarJumpRemoteOwnershipStore.OwnershipSnapshot(
            deviceId = device,
            groups = listOf(row),
            nodes = emptyList(),
            groupFlags = listOf(StarJumpRemoteGroupFlagsRow(10L, true, false)),
            proxyMemberships = emptyList()
        )
        val existing = StarJumpSnapshotApplyPlanner.ExistingRemoteOwnership(
            groups = setOf(StarJumpSnapshotApplyPlanner.GroupKey(admin, "old_group")),
            nodes = emptySet()
        )
        val prepared = StarJumpCatalogPreflight.prepare(
            snapshot(), device, existing, setOf(admin), ownership
        )
        assertEquals(ownership, prepared.ownershipSnapshot)
        assertEquals(setOf(StarJumpSnapshotApplyPlanner.GroupKey(admin, "old_group")),
            prepared.plan.retainedExistingGroups)
    }

}
