package io.nekohasekai.sagernet.starjump

import java.nio.charset.StandardCharsets
import java.security.MessageDigest

/**
 * Pure H1 candidate canonicalizer for one complete administrator catalog.
 *
 * Call only after the response/apply preflight has passed. This class performs no
 * Room writes, network requests, ACK submission, or tombstone cleanup.
 */
internal object StarJumpCatalogH1Canonicalizer {

    const val DOMAIN = "starjump.app.groups.h1"
    const val VERSION = 1
    const val CANONICALIZATION_VERSION = "h1-jcs-v1"
    private const val MAX_SAFE_INTEGER = 9_007_199_254_740_991L

    private val idPattern = Regex("^[A-Za-z0-9_-]{1,80}$")
    private val modes = setOf("public", "assigned", "card", "free")
    private val supportedSchemes = setOf("vless", "vmess", "trojan", "ss")

    data class Result(
        val canonicalJson: String,
        val canonicalBytes: ByteArray,
        val sha256: String
    )

    /** Only a completed immutable Planner plan can be promoted to an H1 candidate. */
    fun canonicalize(plan: StarJumpSnapshotApplyPlanner.Plan, adminUserId: String): Result {
        require(adminUserId in plan.adminUserIds) { "STARJUMP_H1_ADMIN_SCOPE_INVALID" }
        val generation = plan.generations[adminUserId] ?: error("STARJUMP_H1_GENERATION_MISSING")
        val groups = plan.groups.filter { it.remote.adminUserId == adminUserId }.map { it.remote }
        return canonicalize(StarJumpCatalogV2.AdminCatalog(adminUserId, generation, groups))
    }

    fun canonicalize(catalog: StarJumpCatalogV2.AdminCatalog): Result {
        val adminUserId = validId(catalog.adminUserId, "admin_user_id")
        require(catalog.generation in 0..MAX_SAFE_INTEGER) {
            "STARJUMP_H1_GENERATION_UNSAFE"
        }

        val seenGroupIds = HashSet<String>()
        require(catalog.groups.count { it.free } <= 1) { "STARJUMP_H1_MULTIPLE_FREE_GROUPS" }
        val groups = catalog.groups.map { group ->
            val groupId = validId(group.id, "group.id")
            require(seenGroupIds.add(groupId)) { "STARJUMP_H1_DUPLICATE_GROUP" }
            require(group.adminUserId == adminUserId) { "STARJUMP_H1_GROUP_ADMIN_SCOPE_MISMATCH" }
            require(group.name.hasNonWhitespace()) { "STARJUMP_H1_GROUP_NAME_INVALID" }
            require(group.mode in modes) { "STARJUMP_H1_GROUP_MODE_INVALID" }
            require(group.locked && group.free == (group.mode == "free")) {
                "STARJUMP_H1_GROUP_LOCK_FREE_INVALID"
            }

            val cardIds = sortedUniqueIds(group.cardIds, "group.card_ids")
            val entitlementIds = sortedUniqueIds(group.entitlementIds, "group.entitlement_ids")
            val seenNodeIds = HashSet<String>()
            val nodes = group.nodes.map { node ->
                val nodeId = validId(node.id, "node.id")
                require(seenNodeIds.add(nodeId)) { "STARJUMP_H1_DUPLICATE_NODE" }
                val uri = node.uri.also {
                    require(it.hasNonWhitespace() && it.none(Char::isWhitespace)) {
                        "STARJUMP_H1_NODE_URI_INVALID"
                    }
                }
                val scheme = uri.substringBefore("://", missingDelimiterValue = "").lowercase()
                require(scheme in supportedSchemes) { "STARJUMP_H1_NODE_URI_UNSUPPORTED" }
                node.protocol?.let {
                    require(it.hasNonWhitespace() && it.lowercase() == scheme) {
                        "STARJUMP_H1_NODE_PROTOCOL_MISMATCH"
                    }
                }
                node.name?.let { require(it.hasNonWhitespace()) { "STARJUMP_H1_NODE_NAME_INVALID" } }
                node.server?.let { require(it.hasNonWhitespace()) { "STARJUMP_H1_NODE_SERVER_INVALID" } }
                node.port?.let { require(it in 1..65535) { "STARJUMP_H1_NODE_PORT_INVALID" } }

                linkedMapOf<String, Any?>(
                    "id" to nodeId,
                    "name" to optionalString(node.name, "node.name", nonBlank = true),
                    "port" to node.port,
                    "protocol" to optionalString(node.protocol, "node.protocol", nonBlank = true),
                    "server" to optionalString(node.server, "node.server", nonBlank = true),
                    "source_name" to optionalString(node.sourceName, "node.source_name"),
                    "tier" to optionalString(node.tier, "node.tier"),
                    "uri" to uri
                )
            }.sortedBy { it["id"] as String }

            linkedMapOf<String, Any?>(
                "admin_user_id" to adminUserId,
                "card_ids" to cardIds,
                "entitlement_ids" to entitlementIds,
                "free" to group.free,
                "id" to groupId,
                "locked" to true,
                "mode" to group.mode,
                "name" to group.name,
                "nodes" to nodes
            )
        }.sortedBy { it["id"] as String }

        val root = linkedMapOf<String, Any?>(
            "admin_user_id" to adminUserId,
            "domain" to DOMAIN,
            "generation" to catalog.generation,
            "groups" to groups,
            "version" to VERSION
        )
        val canonicalJson = canonicalJson(root)
        val canonicalBytes = canonicalJson.toByteArray(StandardCharsets.UTF_8)
        val digest = MessageDigest.getInstance("SHA-256").digest(canonicalBytes)
        val sha256 = digest.joinToString("") { byte ->
            (byte.toInt() and 0xff).toString(16).padStart(2, '0')
        }
        return Result(canonicalJson, canonicalBytes, sha256)
    }

    private fun validId(value: String, label: String): String {
        require(idPattern.matches(value)) { "STARJUMP_H1_INVALID_ID:$label" }
        return value
    }

    private fun sortedUniqueIds(values: List<String>, label: String): List<String> {
        val ids = values.mapIndexed { index, value -> validId(value, "$label[$index]") }
        require(ids.distinct().size == ids.size) { "STARJUMP_H1_DUPLICATE_ID:$label" }
        return ids.sorted()
    }

    private fun optionalString(value: String?, label: String, nonBlank: Boolean = false): String? {
        if (value == null) return null
        requireWellFormedUnicode(value, label)
        if (nonBlank) require(value.hasNonWhitespace()) { "STARJUMP_H1_BLANK:$label" }
        return value
    }

    private fun String.hasNonWhitespace(): Boolean = any { !it.isWhitespace() }

    private fun requireWellFormedUnicode(value: String, label: String) {
        var index = 0
        while (index < value.length) {
            val current = value[index]
            when {
                Character.isHighSurrogate(current) -> {
                    require(index + 1 < value.length && Character.isLowSurrogate(value[index + 1])) {
                        "STARJUMP_H1_UNPAIRED_SURROGATE:$label"
                    }
                    index += 2
                }
                Character.isLowSurrogate(current) ->
                    throw IllegalArgumentException("STARJUMP_H1_UNPAIRED_SURROGATE:$label")
                else -> index += 1
            }
        }
    }

    /** RFC 8785-compatible serializer for this fixed whitelist (string keys, safe integers only). */
    private fun canonicalJson(value: Any?): String = buildString {
        appendCanonicalValue(this, value)
    }

    private fun appendCanonicalValue(out: StringBuilder, value: Any?) {
        when (value) {
            null -> out.append("null")
            is String -> appendQuotedString(out, value)
            is Boolean -> out.append(if (value) "true" else "false")
            is Byte, is Short, is Int -> out.append((value as Number).toInt())
            is Long -> {
                require(value in -MAX_SAFE_INTEGER..MAX_SAFE_INTEGER) {
                    "STARJUMP_H1_NUMBER_UNSAFE"
                }
                out.append(value)
            }
            is List<*> -> {
                out.append('[')
                value.forEachIndexed { index, item ->
                    if (index > 0) out.append(',')
                    appendCanonicalValue(out, item)
                }
                out.append(']')
            }
            is Map<*, *> -> {
                val entries = value.entries.map { entry ->
                    val key = entry.key as? String ?: error("STARJUMP_H1_OBJECT_KEY_INVALID")
                    requireWellFormedUnicode(key, "object-key")
                    key to entry.value
                }.sortedBy { it.first }
                out.append('{')
                entries.forEachIndexed { index, (key, item) ->
                    if (index > 0) out.append(',')
                    appendQuotedString(out, key)
                    out.append(':')
                    appendCanonicalValue(out, item)
                }
                out.append('}')
            }
            else -> throw IllegalArgumentException("STARJUMP_H1_VALUE_TYPE_UNSUPPORTED")
        }
    }

    private fun appendQuotedString(out: StringBuilder, value: String) {
        requireWellFormedUnicode(value, "string")
        out.append('"')
        value.forEach { char ->
            when (char) {
                '"' -> out.append("\\\"")
                '\\' -> out.append("\\\\")
                '\b' -> out.append("\\b")
                '\t' -> out.append("\\t")
                '\n' -> out.append("\\n")
                '\u000c' -> out.append("\\f")
                '\r' -> out.append("\\r")
                else -> {
                    if (char.code < 0x20) {
                        out.append("\\u")
                        out.append(char.code.toString(16).padStart(4, '0'))
                    } else {
                        out.append(char)
                    }
                }
            }
        }
        out.append('"')
    }
}
