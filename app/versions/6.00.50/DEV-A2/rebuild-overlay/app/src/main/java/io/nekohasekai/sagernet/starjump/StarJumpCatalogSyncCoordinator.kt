package io.nekohasekai.sagernet.starjump

import android.content.Context

/**
 * The only APP entry point for preparing a dynamic catalog snapshot.
 *
 * This stage deliberately stops before Room writes, H2 receipt persistence,
 * network ACK, WorkManager scheduling, or H3 cleanup.
 */
internal object StarJumpCatalogSyncCoordinator {

    sealed class PreparationResult {
        data class Ready(val prepared: StarJumpPreparedSnapshot) : PreparationResult()
        data class Rejected(val errorCode: String) : PreparationResult()
    }

    /**
     * Fetch and prepare using the strict encrypted entitlement vault.
     * Tokens remain local variables and are never included in the result or logs.
     */
    fun prepare(
        context: Context,
        base: String,
        deviceId: String
    ): PreparationResult {
        if (!Regex("^[A-Za-z0-9_-]{8,80}$").matches(deviceId)) {
            return PreparationResult.Rejected("INVALID_DEVICE_ID")
        }

        val credentials = StarJumpEntitlementStore.readAllStrict(context)
        if (!credentials.ok) {
            return PreparationResult.Rejected(
                credentials.errorCode ?: "ENTITLEMENT_READ_FAILED"
            )
        }

        val ownership = StarJumpRemoteOwnershipStore.readAllStrict(deviceId)
        if (!ownership.ok || ownership.ownership == null || ownership.snapshot == null) {
            return PreparationResult.Rejected(
                ownership.errorCode ?: "OWNERSHIP_SNAPSHOT_MISSING"
            )
        }

        val tokens = credentials.entitlements.map { it.token }
        val response = StarJumpApi.groups(base, deviceId, tokens)
        return prepareFrom(credentials, response, deviceId, ownership.ownership, ownership.snapshot)
    }

    /**
     * Side-effect-free seam for unit tests and deterministic preflight.
     * The same strict credential snapshot supplies both request tokens and admin scope.
     */
    internal fun prepareFrom(
        credentials: StarJumpEntitlementStore.StrictReadResult,
        response: StarJumpApi.CatalogResult,
        deviceId: String,
        existing: StarJumpSnapshotApplyPlanner.ExistingRemoteOwnership,
        ownershipSnapshot: StarJumpRemoteOwnershipStore.OwnershipSnapshot? = null
    ): PreparationResult {
        if (!credentials.ok) {
            return PreparationResult.Rejected(
                credentials.errorCode ?: "ENTITLEMENT_READ_FAILED"
            )
        }
        if (!Regex("^[A-Za-z0-9_-]{8,80}$").matches(deviceId)) {
            return PreparationResult.Rejected("INVALID_DEVICE_ID")
        }
        if (!response.ok || response.catalog == null) {
            return PreparationResult.Rejected("CATALOG_FETCH_FAILED")
        }

        val credentialAdminIds = credentials.entitlements
            .map { it.record.adminUserId }
            .toSet()

        return try {
            val prepared = StarJumpCatalogPreflight.prepare(
                snapshot = response.catalog,
                deviceId = deviceId,
                existing = existing,
                credentialAdminIds = credentialAdminIds,
                ownershipSnapshot = ownershipSnapshot
            )
            PreparationResult.Ready(prepared)
        } catch (e: IllegalArgumentException) {
            val stableCode = e.message?.takeIf {
                Regex("^[A-Z0-9_]{3,100}$").matches(it)
            } ?: "CATALOG_PREFLIGHT_REJECTED"
            PreparationResult.Rejected(stableCode)
        } catch (_: Exception) {
            PreparationResult.Rejected("CATALOG_PREFLIGHT_FAILED")
        }
    }
}
