package io.nekohasekai.sagernet.starjump

import com.google.gson.JsonObject
import com.google.gson.JsonParser
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class StarJumpH1CanonicalizerTest {

    private fun fixture(name: String): JsonObject {
        val stream = javaClass.getResourceAsStream("/starjump-h1/$name.json")
            ?: error("Missing H1 fixture: $name")
        return stream.bufferedReader(Charsets.UTF_8).use {
            JsonParser.parseString(it.readText()).asJsonObject
        }
    }

    private fun optionalString(obj: JsonObject, key: String): String? =
        obj.get(key)?.takeUnless { it.isJsonNull }?.asString

    private fun catalog(name: String): StarJumpCatalogV2.AdminCatalog =
        catalogFromInput(fixture(name).getAsJsonObject("input"))

    private fun catalogFromInput(input: JsonObject): StarJumpCatalogV2.AdminCatalog {
        val admin = input.get("admin_user_id").asString
        val groups = input.getAsJsonArray("groups").map { element ->
            val group = element.asJsonObject
            val nodes = group.getAsJsonArray("nodes").map { nodeElement ->
                val node = nodeElement.asJsonObject
                val port = node.get("port")?.takeUnless { it.isJsonNull }?.asInt
                StarJumpCatalogV2.RemoteNode(
                    id = node.get("id").asString,
                    sourceName = optionalString(node, "source_name"),
                    name = optionalString(node, "name"),
                    protocol = optionalString(node, "protocol"),
                    server = optionalString(node, "server"),
                    port = port,
                    uri = node.get("uri").asString,
                    tier = optionalString(node, "tier")
                )
            }
            StarJumpCatalogV2.RemoteGroup(
                id = group.get("id").asString,
                adminUserId = group.get("admin_user_id").asString,
                name = group.get("name").asString,
                mode = group.get("mode").asString,
                locked = group.get("locked").asBoolean,
                free = group.get("free").asBoolean,
                cardIds = group.getAsJsonArray("card_ids").map { it.asString },
                entitlementIds = group.getAsJsonArray("entitlement_ids").map { it.asString },
                nodes = nodes,
                nodesComplete = true
            )
        }
        return StarJumpCatalogV2.AdminCatalog(
            adminUserId = admin,
            generation = input.get("generation").asLong,
            groups = groups
        )
    }

    private fun hex(bytes: ByteArray): String = buildString(bytes.size * 2) {
        bytes.forEach { byte ->
            val value = byte.toInt() and 0xff
            append("0123456789abcdef"[value ushr 4])
            append("0123456789abcdef"[value and 0x0f])
        }
    }

    @Test
    fun h106AndH107PermutationPairMatchesVerifiedGoldenBytesAndSha() {
        val fixtureA = fixture("H1-06")
        val fixtureB = fixture("H1-07")
        val bytesA = StarJumpH1Canonicalizer.canonicalBytes(catalog("H1-06"))
        val bytesB = StarJumpH1Canonicalizer.canonicalBytes(catalog("H1-07"))
        assertArrayEquals(bytesA, bytesB)
        val hashA = StarJumpH1Canonicalizer.sha256Hex(bytesA)
        val hashB = StarJumpH1Canonicalizer.sha256Hex(bytesB)
        assertEquals("verified", fixtureA.get("status").asString)
        assertEquals("h1-jcs-v1", fixtureA.get("canonicalization_version").asString)
        assertEquals(fixtureA.get("expected_canonical_bytes_hex").asString, hex(bytesA))
        assertEquals(fixtureA.get("expected_sha256").asString, hashA)
        assertEquals(fixtureA.get("expected_canonical_bytes_hex").asString, fixtureB.get("expected_canonical_bytes_hex").asString)
        assertEquals(fixtureA.get("expected_sha256").asString, fixtureB.get("expected_sha256").asString)
        assertEquals(hashA, hashB)
        assertTrue(Regex("^[a-f0-9]{64}$").matches(hashA))
        println("H1_VECTOR H1-06 ${hex(bytesA)} $hashA")
        println("H1_VECTOR H1-07 ${hex(bytesB)} $hashB")
    }

    @Test
    fun verifiedH101ThroughH105FixturesMatchCanonicalBytesAndSha() {
        val ids = listOf("H1-01", "H1-02", "H1-03", "H1-04", "H1-05")
        val outputs = ids.associateWith { id ->
            val vector = fixture(id)
            val bytes = StarJumpH1Canonicalizer.canonicalBytes(catalog(id))
            val hash = StarJumpH1Canonicalizer.sha256Hex(bytes)
            val bytesHex = hex(bytes)
            assertEquals("verified", vector.get("status").asString)
            assertEquals("h1-jcs-v1", vector.get("canonicalization_version").asString)
            assertEquals(vector.get("expected_canonical_bytes_hex").asString, bytesHex)
            assertEquals(vector.get("expected_sha256").asString, hash)
            println("H1_VECTOR_VERIFIED $id $bytesHex $hash")
            bytes
        }
        assertNotEquals(hex(outputs.getValue("H1-01")), hex(outputs.getValue("H1-04")))
        assertTrue(String(outputs.getValue("H1-05"), Charsets.UTF_8).contains("\"mode\":\"free\""))
    }

    @Test
    fun canonicalRootAndNestedObjectsUseFixedJcsKeyOrder() {
        val json = String(StarJumpH1Canonicalizer.canonicalBytes(catalog("H1-06")), Charsets.UTF_8)
        assertTrue(json.startsWith("{\"admin_user_id\":"))
        assertTrue(json.indexOf("\"domain\"") < json.indexOf("\"generation\""))
        assertTrue(json.indexOf("\"generation\"") < json.indexOf("\"groups\""))
        assertTrue(json.endsWith("\"version\":1}"))
        assertTrue(json.contains("\"admin_user_id\":\"admin_26\",\"card_ids\":["))
        assertTrue(json.contains("\"id\":\"node_a\",\"name\":"))
    }

    @Test
    fun missingAndNullOptionalFieldsNormalizeToSameCanonicalBytes() {
        val missingInput = fixture("H1-06").getAsJsonObject("input").deepCopy()
        val nullInput = fixture("H1-06").getAsJsonObject("input").deepCopy()
        val missingNode = missingInput.getAsJsonArray("groups")[0].asJsonObject
            .getAsJsonArray("nodes")[0].asJsonObject
        val nullNode = nullInput.getAsJsonArray("groups")[0].asJsonObject
            .getAsJsonArray("nodes")[0].asJsonObject
        missingNode.remove("source_name")
        nullNode.add("source_name", com.google.gson.JsonNull.INSTANCE)
        assertArrayEquals(
            StarJumpH1Canonicalizer.canonicalBytes(catalogFromInput(missingInput)),
            StarJumpH1Canonicalizer.canonicalBytes(catalogFromInput(nullInput))
        )
    }

    @Test
    fun emptyOptionalStringRemainsDifferentFromNull() {
        val emptyInput = fixture("H1-06").getAsJsonObject("input").deepCopy()
        val nullInput = fixture("H1-06").getAsJsonObject("input").deepCopy()
        val emptyNode = emptyInput.getAsJsonArray("groups")[0].asJsonObject
            .getAsJsonArray("nodes")[0].asJsonObject
        val nullNode = nullInput.getAsJsonArray("groups")[0].asJsonObject
            .getAsJsonArray("nodes")[0].asJsonObject
        emptyNode.addProperty("source_name", "")
        nullNode.add("source_name", com.google.gson.JsonNull.INSTANCE)
        assertNotEquals(
            hex(StarJumpH1Canonicalizer.canonicalBytes(catalogFromInput(emptyInput))),
            hex(StarJumpH1Canonicalizer.canonicalBytes(catalogFromInput(nullInput)))
        )
    }

    @Test
    fun jcsStringEscapingPreservesUnicodeWithoutNormalization() {
        val original = catalog("H1-06")
        val group = original.groups.first()
        val node = group.nodes.first()
        val value = "quote\" slash/ backslash\\ line\n control\u0001 e\u0301 🚀 \u2028\u2029"
        val changed = original.copy(groups = listOf(group.copy(nodes = listOf(node.copy(sourceName = value)))))
        val json = String(StarJumpH1Canonicalizer.canonicalBytes(changed), Charsets.UTF_8)
        assertTrue(json.contains("\\n"))
        assertTrue(json.contains("\\u0001"))
        val parsed = JsonParser.parseString(json).asJsonObject
        val parsedValue = parsed.getAsJsonArray("groups")[0].asJsonObject
            .getAsJsonArray("nodes")[0].asJsonObject.get("source_name").asString
        assertEquals(value, parsedValue)
    }

    @Test
    fun rejectsUnsafeGenerationAndInvalidCardOrEntitlementIds() {
        val original = catalog("H1-06")
        val group = original.groups.first()
        try {
            StarJumpH1Canonicalizer.canonicalBytes(original.copy(generation = 9007199254740992L))
            throw AssertionError("unsafe generation accepted")
        } catch (_: IllegalArgumentException) {
        }
        try {
            StarJumpH1Canonicalizer.canonicalBytes(original.copy(generation = -1))
            throw AssertionError("negative generation accepted")
        } catch (_: IllegalArgumentException) {
        }
        val badCard = original.copy(groups = listOf(group.copy(cardIds = listOf("bad id"))))
        try {
            StarJumpH1Canonicalizer.canonicalBytes(badCard)
            throw AssertionError("invalid card ID accepted")
        } catch (_: IllegalArgumentException) {
        }
        val badEntitlement = original.copy(groups = listOf(group.copy(entitlementIds = listOf("bad/id"))))
        try {
            StarJumpH1Canonicalizer.canonicalBytes(badEntitlement)
            throw AssertionError("invalid entitlement ID accepted")
        } catch (_: IllegalArgumentException) {
        }
    }

    @Test
    fun ecmaWhitespaceBlankAndUriRulesMatchWorker() {
        val original = catalog("H1-06")
        val group = original.groups.first()
        val node = group.nodes.first()
        val blankGroup = original.copy(groups = listOf(group.copy(name = "\uFEFF")))
        try {
            StarJumpH1Canonicalizer.canonicalBytes(blankGroup)
            throw AssertionError("ECMAScript FEFF whitespace group name accepted")
        } catch (_: IllegalArgumentException) {
        }
        val blankNode = original.copy(groups = listOf(group.copy(nodes = listOf(node.copy(name = "\u00A0")))))
        try {
            StarJumpH1Canonicalizer.canonicalBytes(blankNode)
            throw AssertionError("NBSP-only node name accepted")
        } catch (_: IllegalArgumentException) {
        }
        val uriWhitespace = original.copy(groups = listOf(group.copy(nodes = listOf(node.copy(uri = "vless://host\uFEFF")))))
        try {
            StarJumpH1Canonicalizer.canonicalBytes(uriWhitespace)
            throw AssertionError("FEFF whitespace in URI accepted")
        } catch (_: IllegalArgumentException) {
        }
    }

    @Test
    fun acceptsMaximumSafeGenerationAndNullableMinimumMaximumPorts() {
        val original = catalog("H1-06")
        val group = original.groups.first()
        val node = group.nodes.first()
        val maxGeneration = original.copy(
            generation = 9_007_199_254_740_991L,
            groups = listOf(group.copy(nodes = listOf(node.copy(port = null))))
        )
        val canonical = String(StarJumpH1Canonicalizer.canonicalBytes(maxGeneration), Charsets.UTF_8)
        assertTrue(canonical.contains("\"generation\":9007199254740991"))
        assertTrue(canonical.contains("\"port\":null"))

        listOf(1, 65535).forEach { port ->
            val boundary = original.copy(
                groups = listOf(group.copy(nodes = listOf(node.copy(port = port))))
            )
            StarJumpH1Canonicalizer.canonicalBytes(boundary)
        }
    }

    @Test
    fun rejectsMoreThanOneFreeGroupForAnAdministrator() {
        val original = catalog("H1-05")
        val freeGroup = original.groups.single()
        val second = freeGroup.copy(
            id = "group_free_2",
            nodes = freeGroup.nodes.map { it.copy(id = "node_free_2") }
        )
        val invalid = original.copy(groups = listOf(freeGroup, second))
        try {
            StarJumpH1Canonicalizer.canonicalBytes(invalid)
            throw AssertionError("multiple FREE groups accepted")
        } catch (_: IllegalArgumentException) {
        }
    }

    @Test
    fun rejectsUnpairedSurrogateAndDuplicateIdentity() {
        val original = catalog("H1-06")
        val group = original.groups.first()
        val node = group.nodes.first()
        val malformed = original.copy(groups = listOf(group.copy(nodes = listOf(node.copy(sourceName = "\uD800")))))
        try {
            StarJumpH1Canonicalizer.canonicalBytes(malformed)
            throw AssertionError("unpaired surrogate accepted")
        } catch (_: IllegalArgumentException) {
        }
        val duplicate = original.copy(groups = listOf(group.copy(nodes = group.nodes + group.nodes.first())))
        try {
            StarJumpH1Canonicalizer.canonicalBytes(duplicate)
            throw AssertionError("duplicate node accepted")
        } catch (_: IllegalArgumentException) {
        }
    }
}
