package io.nekohasekai.sagernet.starjump

import java.nio.ByteBuffer
import java.nio.CharBuffer
import java.nio.charset.CodingErrorAction
import java.nio.charset.StandardCharsets
import java.security.MessageDigest

/**
 * Pure H1/JCS-v1 canonicalizer for one complete administrator catalog.
 *
 * The caller must first pass the full snapshot completeness gates and the
 * SnapshotApplyPlanner URI/metadata preflight. This object performs no Room,
 * Android, network, D1, or ACK operations.
 */
internal object StarJumpH1Canonicalizer {
    private const val DOMAIN = "starjump.app.groups.h1"
    private const val VERSION = 1L
    private const val MAX_SAFE_INTEGER = 9007199254740991L
    private val idPattern = Regex("^[A-Za-z0-9_-]{1,80}$")
    private val modes = setOf("public", "assigned", "card", "free")
    private val HEX = "0123456789abcdef"

    fun canonicalBytes(catalog: StarJumpCatalogV2.AdminCatalog): ByteArray {
        val adminId = requireId(catalog.adminUserId, "admin_user_id")
        require(catalog.generation in 0..MAX_SAFE_INTEGER) { "H1_INVALID_GENERATION" }

        val groupIds = HashSet<String>()
        val groups = catalog.groups.map { group ->
            require(group.adminUserId == adminId) { "H1_CROSS_ADMIN_GROUP" }
            require(groupIds.add(requireId(group.id, "group.id"))) { "H1_DUPLICATE_GROUP_ID" }
            require(group.nodesComplete) { "H1_INCOMPLETE_GROUP_NODES" }
            require(!isH1WhitespaceOnly(group.name)) { "H1_INVALID_GROUP_NAME" }
            require(group.mode in modes) { "H1_INVALID_GROUP_MODE" }
            require(group.locked && group.free == (group.mode == "free")) {
                "H1_INVALID_GROUP_LOCK_FREE"
            }

            val cardIds = sortedIds(group.cardIds, "card_ids")
            val entitlementIds = sortedIds(group.entitlementIds, "entitlement_ids")
            val nodeIds = HashSet<String>()
            val nodes = group.nodes.map { node ->
                require(nodeIds.add(requireId(node.id, "node.id"))) { "H1_DUPLICATE_NODE_ID" }
                require(node.port == null || node.port in 1..65535) { "H1_INVALID_NODE_PORT" }
                require(!isH1WhitespaceOnly(node.uri) && !containsH1Whitespace(node.uri)) {
                    "H1_INVALID_NODE_URI"
                }
                require(node.name == null || !isH1WhitespaceOnly(node.name)) { "H1_INVALID_NODE_NAME" }
                require(node.protocol == null || !isH1WhitespaceOnly(node.protocol)) { "H1_INVALID_NODE_PROTOCOL" }
                require(node.server == null || !isH1WhitespaceOnly(node.server)) { "H1_INVALID_NODE_SERVER" }
                listOf(node.sourceName, node.name, node.protocol, node.server, node.tier)
                    .filterNotNull().forEach(::validateUnicode)
                validateUnicode(node.uri)
                node
            }.sortedBy { it.id }

            group to Triple(cardIds, entitlementIds, nodes)
        }.sortedBy { it.first.id }

        require(groups.count { it.first.free } <= 1) { "H1_MULTIPLE_FREE_GROUPS" }

        val json = StringBuilder()
        json.append("{")
        json.append("\"admin_user_id\":").append(quote(adminId)).append(",")
        json.append("\"domain\":").append(quote(DOMAIN)).append(",")
        json.append("\"generation\":").append(catalog.generation).append(",")
        json.append("\"groups\":[")
        groups.forEachIndexed { index, item ->
            if (index > 0) json.append(",")
            val group = item.first
            val cardIds = item.second.first
            val entitlementIds = item.second.second
            val nodes = item.second.third
            json.append("{")
            json.append("\"admin_user_id\":").append(quote(group.adminUserId)).append(",")
            json.append("\"card_ids\":").append(stringArray(cardIds)).append(",")
            json.append("\"entitlement_ids\":").append(stringArray(entitlementIds)).append(",")
            json.append("\"free\":").append(group.free).append(",")
            json.append("\"id\":").append(quote(group.id)).append(",")
            json.append("\"locked\":").append(group.locked).append(",")
            json.append("\"mode\":").append(quote(group.mode)).append(",")
            json.append("\"name\":").append(quote(group.name)).append(",")
            json.append("\"nodes\":[")
            nodes.forEachIndexed { nodeIndex, node ->
                if (nodeIndex > 0) json.append(",")
                json.append("{")
                json.append("\"id\":").append(quote(node.id)).append(",")
                json.append("\"name\":").append(nullableString(node.name)).append(",")
                json.append("\"port\":").append(node.port?.toString() ?: "null").append(",")
                json.append("\"protocol\":").append(nullableString(node.protocol)).append(",")
                json.append("\"server\":").append(nullableString(node.server)).append(",")
                json.append("\"source_name\":").append(nullableString(node.sourceName)).append(",")
                json.append("\"tier\":").append(nullableString(node.tier)).append(",")
                json.append("\"uri\":").append(quote(node.uri))
                json.append("}")
            }
            json.append("]}")
        }
        json.append("],")
        json.append("\"version\":").append(VERSION)
        json.append("}")
        return strictUtf8(json.toString())
    }

    fun sha256Hex(bytes: ByteArray): String {
        val digest = MessageDigest.getInstance("SHA-256").digest(bytes)
        return buildString(digest.size * 2) {
            digest.forEach { byte ->
                val value = byte.toInt() and 0xff
                append(HEX[value ushr 4])
                append(HEX[value and 0x0f])
            }
        }
    }

    private fun requireId(value: String, label: String): String {
        require(idPattern.matches(value)) { "H1_INVALID_ID:$label" }
        return value
    }

    private fun sortedIds(values: List<String>, label: String): List<String> {
        val seen = HashSet<String>()
        values.forEach { value ->
            requireId(value, label)
            require(seen.add(value)) { "H1_DUPLICATE_ID:$label" }
        }
        return values.sorted()
    }

    private fun stringArray(values: List<String>): String =
        values.joinToString(prefix = "[", postfix = "]", separator = ",") { quote(it) }

    private fun nullableString(value: String?): String = value?.let(::quote) ?: "null"

    // Match ECMAScript WhiteSpace + LineTerminator exactly so Kotlin and Worker
    // reject the same blank fields and URI whitespace (including U+FEFF).
    private fun isH1Whitespace(codePoint: Int): Boolean = when (codePoint) {
        0x0009, 0x000a, 0x000b, 0x000c, 0x000d, 0x0020, 0x00a0,
        0x1680, 0x2028, 0x2029, 0x202f, 0x205f, 0x3000, 0xfeff -> true
        in 0x2000..0x200a -> true
        else -> false
    }

    private fun isH1WhitespaceOnly(value: String): Boolean {
        if (value.isEmpty()) return true
        var index = 0
        while (index < value.length) {
            val codePoint = value.codePointAt(index)
            if (!isH1Whitespace(codePoint)) return false
            index += Character.charCount(codePoint)
        }
        return true
    }

    private fun containsH1Whitespace(value: String): Boolean {
        var index = 0
        while (index < value.length) {
            val codePoint = value.codePointAt(index)
            if (isH1Whitespace(codePoint)) return true
            index += Character.charCount(codePoint)
        }
        return false
    }

    private fun validateUnicode(value: String) {
        var index = 0
        while (index < value.length) {
            val ch = value[index]
            when {
                Character.isHighSurrogate(ch) -> {
                    require(index + 1 < value.length && Character.isLowSurrogate(value[index + 1])) {
                        "H1_UNPAIRED_SURROGATE"
                    }
                    index += 2
                }
                Character.isLowSurrogate(ch) -> throw IllegalArgumentException("H1_UNPAIRED_SURROGATE")
                else -> index++
            }
        }
    }

    private fun quote(value: String): String {
        validateUnicode(value)
        val out = StringBuilder(value.length + 2)
        out.append('"')
        value.forEach { ch ->
            when (ch) {
                '"' -> out.append("\\\"")
                '\\' -> out.append("\\\\")
                '\b' -> out.append("\\b")
                '\t' -> out.append("\\t")
                '\n' -> out.append("\\n")
                '\u000c' -> out.append("\\f")
                '\r' -> out.append("\\r")
                else -> if (ch.code < 0x20) {
                    out.append("\\u00")
                    out.append(HEX[(ch.code ushr 4) and 0x0f])
                    out.append(HEX[ch.code and 0x0f])
                } else {
                    out.append(ch)
                }
            }
        }
        out.append('"')
        return out.toString()
    }

    private fun strictUtf8(value: String): ByteArray {
        val encoder = StandardCharsets.UTF_8.newEncoder()
            .onMalformedInput(CodingErrorAction.REPORT)
            .onUnmappableCharacter(CodingErrorAction.REPORT)
        val buffer: ByteBuffer = encoder.encode(CharBuffer.wrap(value))
        return ByteArray(buffer.remaining()).also { buffer.get(it) }
    }
}
