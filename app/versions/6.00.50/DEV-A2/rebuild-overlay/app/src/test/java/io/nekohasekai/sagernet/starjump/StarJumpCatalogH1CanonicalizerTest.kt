package io.nekohasekai.sagernet.starjump

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

class StarJumpCatalogH1CanonicalizerTest {

    private val admin = "admin_26"

    private fun node(
        id: String = "node_a",
        name: String? = "东京节点",
        protocol: String? = "vless",
        server: String? = "example.test",
        port: Int? = 443,
        uri: String = "vless://node-a@example.test:443#%E4%B8%9C%E4%BA%AC%E8%8A%82%E7%82%B9",
        sourceName: String? = "源一",
        tier: String? = "free"
    ) = StarJumpCatalogV2.RemoteNode(id, sourceName, name, protocol, server, port, uri, tier)

    private fun group(
        id: String = "group_a",
        name: String = "主线路",
        mode: String = "public",
        locked: Boolean = true,
        free: Boolean = false,
        cardIds: List<String> = emptyList(),
        entitlementIds: List<String> = emptyList(),
        nodes: List<StarJumpCatalogV2.RemoteNode> = listOf(node())
    ) = StarJumpCatalogV2.RemoteGroup(
        id, admin, name, mode, locked, free, cardIds, entitlementIds, nodes, true
    )

    private fun catalog(
        generation: Long = 7,
        groups: List<StarJumpCatalogV2.RemoteGroup> = listOf(group())
    ) = StarJumpCatalogV2.AdminCatalog(admin, generation, groups)

    private val expectedCanonical =
        """{"admin_user_id":"admin_26","domain":"starjump.app.groups.h1","generation":7,"groups":[{"admin_user_id":"admin_26","card_ids":[],"entitlement_ids":[],"free":false,"id":"group_a","locked":true,"mode":"public","name":"主线路","nodes":[{"id":"node_a","name":"东京节点","port":443,"protocol":"vless","server":"example.test","source_name":"源一","tier":"free","uri":"vless://node-a@example.test:443#%E4%B8%9C%E4%BA%AC%E8%8A%82%E7%82%B9"}]}],"version":1}"""

    @Test
    fun emitsExpectedJcsCanonicalJsonAndSha256() {
        val result = StarJumpCatalogH1Canonicalizer.canonicalize(catalog())
        assertEquals(expectedCanonical, result.canonicalJson)
        assertEquals(
            "9b84b179f52e3f9f9935a64a3a798406787d5f8ba855cd82a3863c939736216f",
            result.sha256
        )
        assertEquals(expectedCanonical, result.canonicalBytes.toString(Charsets.UTF_8))
    }

    @Test
    fun canonicalizesGroupNodeAndIdArraysIndependentOfInputOrder() {
        val groupA = group(
            id = "group_a",
            mode = "card",
            cardIds = listOf("card_z", "card_a"),
            entitlementIds = listOf("ent_z", "ent_a"),
            nodes = listOf(node(id = "node_z", name = "Z"), node(id = "node_a", name = "A"))
        )
        val groupZ = group(id = "group_z", name = "Z", nodes = emptyList())
        val first = catalog(groups = listOf(groupZ, groupA))
        val reorderedA = groupA.copy(
            cardIds = groupA.cardIds.reversed(),
            entitlementIds = groupA.entitlementIds.reversed(),
            nodes = groupA.nodes.reversed()
        )
        val second = catalog(groups = listOf(reorderedA, groupZ))
        assertEquals(
            StarJumpCatalogH1Canonicalizer.canonicalize(first).canonicalJson,
            StarJumpCatalogH1Canonicalizer.canonicalize(second).canonicalJson
        )
    }

    @Test
    fun missingOptionalStringsNormalizeToNullButEmptyStringRemainsDistinct() {
        val missing = catalog(groups = listOf(group(nodes = listOf(node(sourceName = null)))))
        val empty = catalog(groups = listOf(group(nodes = listOf(node(sourceName = "")))))
        assertNotEquals(
            StarJumpCatalogH1Canonicalizer.canonicalize(missing).canonicalJson,
            StarJumpCatalogH1Canonicalizer.canonicalize(empty).canonicalJson
        )
        assertTrue(StarJumpCatalogH1Canonicalizer.canonicalize(missing).canonicalJson.contains("\"source_name\":null"))
        assertTrue(StarJumpCatalogH1Canonicalizer.canonicalize(empty).canonicalJson.contains("\"source_name\":\"\""))
    }

    @Test
    fun preservesNfdUnicodeAndRawPercentEncodedUriWithoutNormalization() {
        val nfd = "e\u0301 星跃 🚀"
        val nfc = java.text.Normalizer.normalize(nfd, java.text.Normalizer.Form.NFC)
        val first = catalog(groups = listOf(group(
            name = nfd,
            nodes = listOf(node(name = nfd, uri = "vless://node-a@example.test:443?path=%2f#e%CC%81"))
        )))
        val second = catalog(groups = listOf(group(
            name = nfc,
            nodes = listOf(node(name = nfc, uri = "vless://node-a@example.test:443?path=%2f#e%CC%81"))
        )))
        val firstJson = StarJumpCatalogH1Canonicalizer.canonicalize(first).canonicalJson
        val secondJson = StarJumpCatalogH1Canonicalizer.canonicalize(second).canonicalJson
        assertNotEquals(firstJson, secondJson)
        assertTrue(firstJson.contains("path=%2f"))
    }

    @Test
    fun acceptsFreeGroupWithExplicitFreeSemantics() {
        val free = group(
            mode = "free",
            free = true,
            cardIds = emptyList(),
            entitlementIds = emptyList(),
            nodes = listOf(node(id = "node_free", name = "免费节点",
                uri = "vless://free@free.example:443#%E5%85%8D%E8%B4%B9%E8%8A%82%E7%82%B9",
                server = "free.example"))
        )
        val result = StarJumpCatalogH1Canonicalizer.canonicalize(catalog(generation = 0, groups = listOf(free)))
        assertTrue(result.canonicalJson.contains("\"mode\":\"free\""))
        assertTrue(result.canonicalJson.contains("\"free\":true"))
    }

    @Test
    fun acceptsOnlyAValidatedPlannerPlanForSnapshotEntryPoint() {
        val current = catalog()
        val metadata = StarJumpCatalogV2.Metadata(
            entitled = true,
            adminUserId = admin,
            adminUserIds = listOf(admin),
            activeAdminUserIds = listOf(admin),
            expiredAdminUserIds = emptyList(),
            freeAdminUserIds = emptyList(),
            entitlements = emptyList(),
            expiredEntitlements = emptyList(),
            cardGroupsReady = true,
            cardGroupsError = false
        )
        val snapshot = StarJumpCatalogV2(100, true, listOf(current), emptyList(), metadata)
        val plan = StarJumpSnapshotApplyPlanner.build(
            snapshot,
            StarJumpSnapshotApplyPlanner.Scope("device_12345678", setOf(admin)),
            StarJumpSnapshotApplyPlanner.ExistingRemoteOwnership(emptySet(), emptySet())
        )
        assertEquals(expectedCanonical, StarJumpCatalogH1Canonicalizer.canonicalize(plan, admin).canonicalJson)
    }

    @Test
    fun rejectsUnsafeGenerationAndDuplicateGroupOrNodeIdentity() {
        assertThrows(IllegalArgumentException::class.java) {
            StarJumpCatalogH1Canonicalizer.canonicalize(catalog(generation = 9_007_199_254_740_992L))
        }
        assertThrows(IllegalArgumentException::class.java) {
            StarJumpCatalogH1Canonicalizer.canonicalize(catalog(groups = listOf(group(), group())))
        }
        assertThrows(IllegalArgumentException::class.java) {
            StarJumpCatalogH1Canonicalizer.canonicalize(
                catalog(groups = listOf(group(nodes = listOf(node(), node()))))
            )
        }
        assertThrows(IllegalArgumentException::class.java) {
            StarJumpCatalogH1Canonicalizer.canonicalize(
                catalog(groups = listOf(
                    group(id = "group_free_1", mode = "free", free = true),
                    group(id = "group_free_2", mode = "free", free = true)
                ))
            )
        }
    }

    @Test
    fun rejectsAdminScopeModeProtocolUriPortAndUnpairedSurrogate() {
        assertThrows(IllegalArgumentException::class.java) {
            StarJumpCatalogH1Canonicalizer.canonicalize(
                catalog(groups = listOf(group().copy(adminUserId = "admin_other")))
            )
        }
        assertThrows(IllegalArgumentException::class.java) {
            StarJumpCatalogH1Canonicalizer.canonicalize(catalog(groups = listOf(group(mode = "free"))))
        }
        assertThrows(IllegalArgumentException::class.java) {
            StarJumpCatalogH1Canonicalizer.canonicalize(catalog(groups = listOf(group(
                nodes = listOf(node(protocol = "trojan"))
            ))))
        }
        assertThrows(IllegalArgumentException::class.java) {
            StarJumpCatalogH1Canonicalizer.canonicalize(catalog(groups = listOf(group(
                nodes = listOf(node(uri = "custom://opaque"))
            ))))
        }
        assertThrows(IllegalArgumentException::class.java) {
            StarJumpCatalogH1Canonicalizer.canonicalize(catalog(groups = listOf(group(
                nodes = listOf(node(port = 65536))
            ))))
        }
        assertThrows(IllegalArgumentException::class.java) {
            StarJumpCatalogH1Canonicalizer.canonicalize(catalog(groups = listOf(group(
                nodes = listOf(node(sourceName = String(charArrayOf('\uD800'))))
            ))))
        }
    }
}
