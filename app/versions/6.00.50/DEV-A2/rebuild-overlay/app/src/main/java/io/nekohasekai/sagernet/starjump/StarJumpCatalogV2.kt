package io.nekohasekai.sagernet.starjump

import com.google.gson.JsonElement
import com.google.gson.JsonObject
import com.google.gson.JsonParser
import java.math.BigDecimal

/** Strict, side-effect-free parser for Worker49 GET /api/app/groups?schema_version=2. */
data class StarJumpCatalogV2(
    val serverTime: Long,
    val snapshotComplete: Boolean,
    val catalogs: List<AdminCatalog>,
    val tombstones: List<Tombstone>,
    val metadata: Metadata
) {
    data class AdminCatalog(val adminUserId: String, val generation: Long, val groups: List<RemoteGroup>)
    data class RemoteGroup(
        val id: String, val adminUserId: String, val name: String, val mode: String,
        val locked: Boolean, val free: Boolean, val cardIds: List<String>,
        val entitlementIds: List<String>, val nodes: List<RemoteNode>, val nodesComplete: Boolean
    )
    data class RemoteNode(
        val id: String, val sourceName: String?, val name: String?, val protocol: String?,
        val server: String?, val port: Int?, val uri: String, val tier: String?
    )
    data class Tombstone(
        val eventId: String, val adminUserId: String, val generation: Long,
        val resourceType: String, val groupId: String, val nodeId: String?,
        val createdAt: Long, val deleteAfter: Long
    )
    data class Metadata(
        val entitled: Boolean?, val adminUserId: String?, val adminUserIds: List<String>,
        val activeAdminUserIds: List<String>, val expiredAdminUserIds: List<String>,
        val freeAdminUserIds: List<String>, val cardGroupsReady: Boolean?,
        val cardGroupsError: Boolean
    )

    /** False means retain last-known-good and do not mutate Room. */
    val applicable: Boolean get() = snapshotComplete && !metadata.cardGroupsError &&
        catalogs.all { c -> c.groups.all { it.nodesComplete } }

    companion object {
        private val idPattern = Regex("^[A-Za-z0-9_-]{1,80}$")
        private val modes = setOf("public", "assigned", "free", "card")

        fun parseResponse(raw: String): StarJumpCatalogV2 {
            val root = JsonParser.parseString(raw).obj("response")
            require(root.bool("ok")) { "Worker response is not successful" }
            return parseData(root.obj("data"))
        }

        fun parseData(data: JsonObject): StarJumpCatalogV2 {
            require(data.int("schema_version") == 2) { "Unsupported catalog schema" }
            val complete = data.bool("snapshot_complete")
            val serverTime = data.long("server_time").also { require(it >= 0) }
            val catalogIds = HashSet<String>()
            val catalogs = data.array("catalogs").mapIndexed { i, e ->
                val c = e.obj("catalogs[$i]")
                val admin = c.id("admin_user_id")
                require(catalogIds.add(admin)) { "Duplicate admin catalog" }
                val groupIds = HashSet<String>()
                val groups = c.array("groups").mapIndexed { gi, ge ->
                    val g = ge.obj("groups[$gi]")
                    val id = g.id("id")
                    require(groupIds.add(id)) { "Duplicate group identity" }
                    require(g.id("admin_user_id") == admin) { "Cross-admin group" }
                    val mode = g.string("mode")
                    require(mode in modes) { "Invalid group mode" }
                    val nodeIds = HashSet<String>()
                    val nodes = g.array("nodes").mapIndexed { ni, ne ->
                        val n = ne.obj("nodes[$ni]")
                        val nodeId = n.id("id")
                        require(nodeIds.add(nodeId)) { "Duplicate node identity" }
                        val port = n.optionalInt("port")
                        if (port != null) require(port in 1..65535) { "Invalid node port" }
                        RemoteNode(nodeId, n.optionalString("source_name"), n.optionalString("name"),
                            n.optionalString("protocol"), n.optionalString("server"), port,
                            n.string("uri"), n.optionalString("tier"))
                    }
                    RemoteGroup(id, admin, g.string("name"), mode, g.bool("locked"), g.bool("free"),
                        g.stringList("card_ids"), g.stringList("entitlement_ids"), nodes,
                        g.bool("nodes_complete"))
                }
                AdminCatalog(admin, c.long("generation").also { require(it >= 0) }, groups)
            }
            val eventIds = HashSet<String>()
            val tombstones = data.array("tombstones").mapIndexed { i, e ->
                val t = e.obj("tombstones[$i]")
                val eventId = t.id("event_id")
                require(eventIds.add(eventId)) { "Duplicate tombstone event" }
                val admin = t.id("admin_user_id")
                require(admin in catalogIds) { "Tombstone outside catalog scope" }
                val generation = t.long("generation").also { require(it > 0) }
                val kind = t.string("resource_type")
                require(kind == "group" || kind == "node") { "Invalid tombstone type" }
                val nodeId = t.optionalString("node_id")
                require((kind == "node") == !nodeId.isNullOrBlank()) { "Invalid tombstone node scope" }
                val created = t.long("created_at").also { require(it >= 0) }
                val deadline = t.long("delete_after").also { require(it >= created) }
                Tombstone(eventId, admin, generation, kind, t.id("group_id"), nodeId, created, deadline)
            }
            val metadata = Metadata(
                data.optionalBoolean("entitled"), data.optionalString("admin_user_id"),
                data.stringList("admin_user_ids"), data.stringList("active_admin_user_ids"),
                data.stringList("expired_admin_user_ids"), data.stringList("free_admin_user_ids"),
                data.optionalBoolean("card_groups_ready"), data.optionalBoolean("card_groups_error") ?: false
            )
            return StarJumpCatalogV2(serverTime, complete, catalogs, tombstones, metadata)
        }

        private fun JsonElement.obj(label: String): JsonObject {
            require(isJsonObject) { "$label must be an object" }; return asJsonObject
        }
        private fun JsonObject.array(k: String) = get(k)?.takeIf { it.isJsonArray }?.asJsonArray
            ?: error("Missing/invalid array: $k")
        private fun JsonObject.string(k: String) = get(k)?.takeIf { it.isJsonPrimitive && it.asJsonPrimitive.isString }
            ?.asString?.also { require(it.isNotBlank()) { "$k is blank" } } ?: error("Missing/invalid string: $k")
        private fun JsonObject.id(k: String) = string(k).also { require(idPattern.matches(it)) { "Invalid id: $k" } }
        private fun JsonObject.optionalString(k: String): String? {
            val v = get(k) ?: return null
            if (v.isJsonNull) return null
            require(v.isJsonPrimitive && v.asJsonPrimitive.isString) { "$k must be string/null" }
            return v.asString
        }
        private fun JsonObject.bool(k: String) = get(k)?.takeIf { it.isJsonPrimitive && it.asJsonPrimitive.isBoolean }
            ?.asBoolean ?: error("Missing/invalid boolean: $k")
        private fun JsonObject.optionalBoolean(k: String): Boolean? {
            val v = get(k) ?: return null
            if (v.isJsonNull) return null
            require(v.isJsonPrimitive && v.asJsonPrimitive.isBoolean) { "$k must be boolean/null" }
            return v.asBoolean
        }
        private fun JsonObject.long(k: String) = get(k)?.integer(k) ?: error("Missing integer: $k")
        private fun JsonObject.int(k: String): Int {
            val n = long(k); require(n in Int.MIN_VALUE..Int.MAX_VALUE); return n.toInt()
        }
        private fun JsonObject.optionalInt(k: String): Int? {
            val v = get(k) ?: return null
            if (v.isJsonNull) return null
            val n = v.integer(k); require(n in Int.MIN_VALUE..Int.MAX_VALUE); return n.toInt()
        }
        private fun JsonElement.integer(k: String): Long {
            require(isJsonPrimitive && asJsonPrimitive.isNumber) { "$k must be a JSON number" }
            val n = try { BigDecimal(asString).toBigIntegerExact() } catch (_: Exception) { error("$k must be an integer") }
            require(n.bitLength() <= 63) { "$k is outside Long range" }; return n.toLong()
        }
        private fun JsonObject.stringList(k: String): List<String> {
            val values = array(k).mapIndexed { i, e ->
                require(e.isJsonPrimitive && e.asJsonPrimitive.isString) { "$k[$i] must be string" }
                e.asString.also { require(it.isNotBlank()) }
            }
            require(values.size == values.toSet().size) { "$k contains duplicates" }; return values
        }
    }
}
