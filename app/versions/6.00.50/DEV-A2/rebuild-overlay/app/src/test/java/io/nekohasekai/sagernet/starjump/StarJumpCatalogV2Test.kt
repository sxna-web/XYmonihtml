package io.nekohasekai.sagernet.starjump

import org.junit.Assert.*
import org.junit.Test

class StarJumpCatalogV2Test {
    @Test fun appCredentialsUseVersionedJsonBodyAndDeduplicateTokens() {
        val body = StarJumpApi.bodyCredentials(
            "device-12345678",
            listOf("secret-token-a", "secret-token-b", "secret-token-a")
        )
        assertEquals(1, body.transportVersion)
        assertEquals("device-12345678", body.deviceId)
        assertEquals(2, body.tokens.size)
        assertFalse(body.tokens.any { it == "token" })
    }

    @Test fun appCredentialsAllowEmptyTokenSetForFreeGrantOnlyDevice() {
        val body = StarJumpApi.bodyCredentials("device-12345678", emptyList())
        assertTrue(body.tokens.isEmpty())
    }

    @Test(expected = IllegalArgumentException::class)
    fun rejectsInvalidBodyCredentialDeviceId() {
        StarJumpApi.bodyCredentials("bad id", listOf("secret-token"))
    }

    @Test(expected = IllegalArgumentException::class)
    fun rejectsOversizedBodyCredentialSet() {
        StarJumpApi.bodyCredentials(
            "device-12345678",
            (0..100).map { "token-$it" }
        )
    }

    @Test(expected = IllegalArgumentException::class)
    fun rejectsBlankBodyCredentialToken() {
        StarJumpApi.bodyCredentials("device-12345678", listOf(" "))
    }

    @Test(expected = IllegalArgumentException::class)
    fun rejectsWhitespacePaddedBodyCredentialToken() {
        StarJumpApi.bodyCredentials("device-12345678", listOf(" token-value "))
    }
    private fun response(
        complete: String = "true",
        generation: String = "7",
        groupAdmin: String = "\"admin-A\"",
        port: String = "443",
        tombstones: String = "[]"
    ) = """
        {
          "ok": true,
          "data": {
            "schema_version": 2,
            "snapshot_complete": $complete,
            "server_time": 1795910400,
            "catalogs": [{
              "admin_user_id": "admin-A",
              "generation": $generation,
              "groups": [{
                "id": "group-A", "admin_user_id": $groupAdmin,
                "name": "测试分组", "mode": "public", "locked": true, "free": false,
                "card_ids": [], "entitlement_ids": [],
                "nodes": [{
                  "source_name": "来源", "id": "node-A", "name": "节点",
                  "protocol": "vmess", "server": "example.invalid", "port": $port,
                  "uri": "vmess://example", "tier": null
                }],
                "nodes_complete": true
              }]
            }],
            "tombstones": $tombstones,
            "entitled": true, "admin_user_id": "admin-A",
            "admin_user_ids": ["admin-A"], "active_admin_user_ids": ["admin-A"],
            "expired_admin_user_ids": [], "free_admin_user_ids": [],
            "entitlements": [], "expired_entitlements": [], "card_groups_ready": true
          }
        }
    """.trimIndent()

    @Test fun completeSnapshotParses() {
        val parsed = StarJumpCatalogV2.parseResponse(response())
        assertTrue(parsed.applicable)
        assertEquals(1, parsed.catalogs.size)
        assertEquals(7L, parsed.catalogs.single().generation)
        assertEquals("node-A", parsed.catalogs.single().groups.single().nodes.single().id)
        assertEquals(443, parsed.catalogs.single().groups.single().nodes.single().port ?: -1)
    }

    @Test fun incompleteSnapshotIsNeverApplicable() {
        assertFalse(StarJumpCatalogV2.parseResponse(response(complete = "false")).applicable)
    }

    @Test fun incompleteSnapshotIsNotReportedAsApiSuccess() {
        val parsed = StarJumpCatalogV2.parseResponse(response(complete = "false"))
        val result = StarJumpApi.catalogResult(parsed)
        assertFalse(result.ok)
        assertNotNull(result.catalog)
        assertNotNull(result.error)
    }

    @Test(expected = IllegalArgumentException::class)
    fun rejectsStringGeneration() {
        StarJumpCatalogV2.parseResponse(response(generation = "\"7\""))
    }

    @Test(expected = IllegalArgumentException::class)
    fun rejectsDecimalIntegerLexeme() {
        StarJumpCatalogV2.parseResponse(response(generation = "7.0"))
    }

    @Test(expected = IllegalArgumentException::class)
    fun rejectsExponentIntegerLexeme() {
        StarJumpCatalogV2.parseResponse(response(generation = "7e0"))
    }

    @Test(expected = IllegalArgumentException::class)
    fun rejectsFractionalPort() {
        StarJumpCatalogV2.parseResponse(response(port = "443.5"))
    }

    @Test(expected = IllegalArgumentException::class)
    fun rejectsCrossAdminGroup() {
        StarJumpCatalogV2.parseResponse(response(groupAdmin = "\"admin-B\""))
    }

    @Test(expected = IllegalArgumentException::class)
    fun rejectsTombstoneOutsideAdminScope() {
        val t = """[{"event_id":"event-A","admin_user_id":"admin-B","generation":8,"resource_type":"group","group_id":"group-A","node_id":null,"created_at":1795910400,"delete_after":1795996800}]"""
        StarJumpCatalogV2.parseResponse(response(tombstones = t))
    }

    @Test
    fun groupWithIncompleteNodeListIsNotApplicable() {
        val raw = response().replace("\"nodes_complete\": true", "\"nodes_complete\": false")
        assertFalse(StarJumpCatalogV2.parseResponse(raw).applicable)
    }

    @Test
    fun cardGroupsErrorMakesSnapshotNotApplicable() {
        val raw = response().replace("\"card_groups_ready\": true", "\"card_groups_ready\": true, \"card_groups_error\": true")
        assertFalse(StarJumpCatalogV2.parseResponse(raw).applicable)
    }

    @Test(expected = IllegalArgumentException::class)
    fun rejectsDuplicateCatalogAdmin() {
        val root = com.google.gson.JsonParser.parseString(response()).asJsonObject
        val data = root.getAsJsonObject("data")
        val catalogs = data.getAsJsonArray("catalogs")
        catalogs.add(catalogs[0].deepCopy())
        StarJumpCatalogV2.parseResponse(root.toString())
    }

    @Test(expected = IllegalArgumentException::class)
    fun rejectsLongOverflow() {
        StarJumpCatalogV2.parseResponse(response().replace("1795910400", "9223372036854775808"))
    }

    @Test(expected = IllegalArgumentException::class)
    fun rejectsUnsafeJavaScriptInteger() {
        StarJumpCatalogV2.parseResponse(response(generation = "9007199254740992"))
    }

    @Test(expected = IllegalArgumentException::class)
    fun rejectsUnsupportedGroupMode() {
        StarJumpCatalogV2.parseResponse(response().replace("\"mode\": \"public\"", "\"mode\": \"unknown\""))
    }

    @Test(expected = IllegalArgumentException::class)
    fun rejectsDuplicateNodeIdentity() {
        val root = com.google.gson.JsonParser.parseString(response()).asJsonObject
        val data = root.getAsJsonObject("data")
        val catalogs = data.getAsJsonArray("catalogs")
        val groups = catalogs[0].asJsonObject.getAsJsonArray("groups")
        val nodes = groups[0].asJsonObject.getAsJsonArray("nodes")
        nodes.add(nodes[0].deepCopy())
        StarJumpCatalogV2.parseResponse(root.toString())
    }


    @Test(expected = IllegalArgumentException::class)
    fun rejectsInvalidCardId() {
        val raw = response().replace("\\"card_ids\\": []", "\\"card_ids\\": [\\"bad id\\"]")
        StarJumpCatalogV2.parseResponse(raw)
    }

    @Test(expected = IllegalArgumentException::class)
    fun rejectsInvalidEntitlementId() {
        val raw = response().replace("\\"entitlement_ids\\": []", "\\"entitlement_ids\\": [\\"bad/id\\"]")
        StarJumpCatalogV2.parseResponse(raw)
    }


}
