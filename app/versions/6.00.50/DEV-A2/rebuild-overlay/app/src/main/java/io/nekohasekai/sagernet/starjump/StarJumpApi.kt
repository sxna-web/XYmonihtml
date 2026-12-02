package io.nekohasekai.sagernet.starjump

import io.nekohasekai.sagernet.ktx.Logs
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URL

/** 与星跃后端通信的最小实现，不引入额外依赖。 */
object StarJumpApi {

    init {
        // The platform HTTP client had no Happy Eyeballs fallback: when DNS returned an AAAA
        // record the node could not serve, the first TLS attempt died with "connection closed".
        // Chrome worked because it retried IPv4. Prefer IPv4 for the API client.
        System.setProperty("java.net.preferIPv4Stack", "true")
        System.setProperty("java.net.preferIPv6Addresses", "false")
    }

    /** Owned domain; preferred once its Worker custom domain is live. */
    const val PREFERRED_BASE = "https://api.xingchi.work"

    /** Fallback used while the owned domain is not ready, and a second route if it dies. */
    const val DEFAULT_BASE = "https://starjump-api-staging.synahcoo.workers.dev"

    /** Domain pool: try the owned domain first, then the fallback. */
    fun candidatesFor(url: String): List<String> {
        val list = ArrayList<String>(2)
        list.add(url)
        when {
            url.startsWith(PREFERRED_BASE) -> list.add(DEFAULT_BASE + url.removePrefix(PREFERRED_BASE))
            url.startsWith(DEFAULT_BASE) -> list.add(PREFERRED_BASE + url.removePrefix(DEFAULT_BASE))
        }
        return list
    }

    data class RedeemResult(
        val ok: Boolean,
        val token: String?,
        val adminUserId: String?,
        val entitlementId: String?,
        val cardId: String?,
        val expiresAt: String?,
        val days: Int,
        val error: String?
    )

    data class ResolveResult(val ok: Boolean, val adminUserId: String?, val adminName: String?, val freeEnabled: Boolean, val error: String?)
    data class LinkItem(val title: String, val url: String)
    data class CatalogResult(val ok: Boolean, val catalog: StarJumpCatalogV2?, val error: String?)

    /** A parsed HTTP response is not applicable unless every completeness gate passes. */
    internal fun catalogResult(parsed: StarJumpCatalogV2): CatalogResult =
        if (parsed.applicable) CatalogResult(true, parsed, null)
        else CatalogResult(false, parsed, "目录快照不完整，已保留本地数据")
    data class AckResult(val ok: Boolean, val code: String?, val error: String?)

    data class AppliedGeneration(val adminUserId: String, val generation: Long, val snapshotHash: String)
    data class TombstoneAck(val eventId: String, val generation: Long, val resultHash: String)

    private fun open(urlStr: String, method: String, body: String?): Pair<Int, String> {
        // The platform client occasionally fails the first TLS attempt through the app's own
        // TUN ("connection closed") while the same host works right after; retry a few times.
        var lastError: Exception? = null
        for (url in candidatesFor(urlStr)) {
            repeat(3) { attempt ->
                try {
                    return openOnce(url, method, body)
                } catch (e: Exception) {
                    lastError = e
                    // Surfaced in the in-app 日志 page (debug level) so a failure
                    // can be diagnosed on the device without guessing.
                    runCatching { Logs.w("starjump api failed ($method $url): $e", e) }
                    if (attempt < 2) Thread.sleep(200L * (attempt + 1))
                }
            }
        }
        throw lastError ?: IllegalStateException("request failed")
    }

    private fun openOnce(urlStr: String, method: String, body: String?): Pair<Int, String> {
        val conn = URL(urlStr).openConnection() as HttpURLConnection
        conn.requestMethod = method
        conn.connectTimeout = 10000
        conn.readTimeout = 15000
        conn.setRequestProperty("Accept", "application/json")
        if (body != null) {
            conn.doOutput = true
            conn.setRequestProperty("Content-Type", "application/json; charset=utf-8")
            conn.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
        }
        val code = conn.responseCode
        val stream = if (code in 200..299) conn.inputStream else conn.errorStream
        val text = stream?.use { input ->
            BufferedReader(InputStreamReader(input, Charsets.UTF_8)).readText()
        } ?: ""
        conn.disconnect()
        return code to text
    }

    /** Pure validated credential envelope; unit tests do not depend on Android's mocked org.json. */
    internal data class BodyCredentials(
        val transportVersion: Int,
        val deviceId: String,
        val tokens: List<String>
    )

    internal fun bodyCredentials(deviceId: String, tokens: List<String>): BodyCredentials {
        require(Regex("^[A-Za-z0-9_-]{8,80}$").matches(deviceId)) { "INVALID_DEVICE_ID" }
        require(tokens.size <= 100 && tokens.all { it.isNotBlank() && it == it.trim() && it.length <= 200 }) {
            "INVALID_ENTITLEMENT_TOKENS"
        }
        return BodyCredentials(1, deviceId, tokens.distinct())
    }

    /** Serialize credentials only into JSON request bodies, never URL query strings. */
    private fun credentialsJson(deviceId: String, tokens: List<String>): JSONObject {
        val credentials = bodyCredentials(deviceId, tokens)
        return JSONObject()
            .put("transport_version", credentials.transportVersion)
            .put("device_id", credentials.deviceId)
            .put("tokens", JSONArray(credentials.tokens))
    }

    fun redeem(base: String, code: String, deviceId: String): RedeemResult {
        return try {
            val body = JSONObject().put("code", code).put("device_id", deviceId).toString()
            val (status, text) = open("$base/api/app/redeem", "POST", body)
            val json = JSONObject(text)
            if (status == 201 && json.optBoolean("ok")) {
                val data = json.getJSONObject("data")
                val ent = data.getJSONObject("entitlement")
                RedeemResult(true, data.optString("token"), data.optString("admin_user_id"),
                    ent.optString("id").takeIf { it.isNotBlank() && it != "null" }
                        ?: ent.optString("entitlement_id").takeIf { it.isNotBlank() && it != "null" },
                    ent.optString("card_id").takeIf { it.isNotBlank() && it != "null" }
                        ?: data.optString("card_id").takeIf { it.isNotBlank() && it != "null" },
                    ent.optString("expires_at"), data.optInt("days"), null)
            } else {
                RedeemResult(false, null, null, null, null, null, 0, json.optString("error", "激活失败"))
            }
        } catch (e: Exception) {
            RedeemResult(false, null, null, null, null, null, 0, "网络错误：" + (e.message ?: "未知"))
        }
    }

    fun resolve(base: String, code: String): ResolveResult {
        return try {
            val (status, text) = open("$base/api/app/resolve?code=$code", "GET", null)
            val json = JSONObject(text)
            if (status == 200 && json.optBoolean("ok")) {
                val d = json.getJSONObject("data")
                ResolveResult(true, d.optString("admin_user_id"), d.optString("admin_name"), d.optBoolean("free_group_enabled"), null)
            } else {
                ResolveResult(false, null, null, false, json.optString("error", "编号无效"))
            }
        } catch (e: Exception) {
            ResolveResult(false, null, null, false, "网络错误：" + (e.message ?: "未知"))
        }
    }

    data class FreeGrantResult(
        val ok: Boolean,
        val adminUserId: String?,
        val adminName: String?,
        val alreadyGranted: Boolean,
        val code: String?,
        val error: String?
    )

    /**
     * Claim this device's FREE grant for the administrator behind a share code.
     *
     * Contract (Worker candidate): POST `/api/app/free-grant` with `{code, device_id}`; the
     * device id is the proof, no token is issued. Idempotent per device+admin; the Worker
     * refuses when the administrator has closed FREE (`FREE_GROUP_DISABLED`).
     */
    fun freeGrant(base: String, code: String, deviceId: String): FreeGrantResult {
        val normalized = code.trim().uppercase()
        if (!Regex("^[A-Z0-9]{4,12}$").matches(normalized)) {
            return FreeGrantResult(false, null, null, false, "FREE_GRANT_CODE_INVALID", "管理员编号格式不正确")
        }
        if (!Regex("^[A-Za-z0-9_-]{8,80}$").matches(deviceId)) {
            return FreeGrantResult(false, null, null, false, "INVALID_DEVICE_ID", "设备标识无效")
        }
        return try {
            val body = JSONObject().put("code", normalized).put("device_id", deviceId).toString()
            val (status, text) = open("$base/api/app/free-grant", "POST", body)
            val json = runCatching { JSONObject(text) }.getOrElse { JSONObject() }
            if (status == 200 && json.optBoolean("ok")) {
                val data = json.optJSONObject("data")
                FreeGrantResult(
                    ok = true,
                    adminUserId = data?.optString("admin_user_id")?.takeIf { it.isNotBlank() && it != "null" },
                    adminName = data?.optString("admin_name")?.takeIf { it.isNotBlank() && it != "null" },
                    alreadyGranted = data?.optBoolean("already_granted") ?: false,
                    code = null,
                    error = null
                )
            } else {
                FreeGrantResult(
                    ok = false, adminUserId = null, adminName = null, alreadyGranted = false,
                    code = json.optString("code").takeIf { it.isNotBlank() },
                    error = json.optString("error", "领取免费分组失败")
                )
            }
        } catch (e: Exception) {
            FreeGrantResult(
                false, null, null, false, null,
                "网络错误：" + (e.message ?: "未知")
            )
        }
    }

    /** Worker49 schema v2 snapshot via body credential transport v1. */
    fun groups(base: String, deviceId: String, tokens: List<String>): CatalogResult {
        return try {
            val body = credentialsJson(deviceId, tokens).put("schema_version", 2)
            val (status, text) = open("$base/api/app/groups/snapshot", "POST", body.toString())
            if (status != 200) {
                val error = runCatching { JSONObject(text).optString("error", "目录同步失败") }.getOrDefault("目录同步失败")
                CatalogResult(false, null, error)
            } else {
                catalogResult(StarJumpCatalogV2.parseResponse(text))
            }
        } catch (e: Exception) {
            CatalogResult(false, null, "网络或目录数据错误：" + (e.message ?: "未知"))
        }
    }

    /**
     * Submit H2/H3 receipts only after the caller has durably committed the corresponding
     * Room state and supplies protocol-frozen hashes. This method does not compute hashes.
     */
    fun acknowledge(
        base: String,
        deviceId: String,
        tokens: List<String>,
        applied: List<AppliedGeneration>,
        acks: List<TombstoneAck>
    ): AckResult {
        return try {
            require(applied.size <= 100 && acks.size <= 100) { "ACK_BATCH_TOO_LARGE" }
            val appliedJson = JSONArray()
            applied.forEach { item ->
                appliedJson.put(JSONObject()
                    .put("admin_user_id", item.adminUserId)
                    .put("generation", item.generation)
                    .put("snapshot_hash", item.snapshotHash))
            }
            val acksJson = JSONArray()
            acks.forEach { item ->
                acksJson.put(JSONObject()
                    .put("event_id", item.eventId)
                    .put("generation", item.generation)
                    .put("result_hash", item.resultHash))
            }
            val body = credentialsJson(deviceId, tokens)
                .put("schema_version", 2)
                .put("applied_generations", appliedJson)
                .put("acks", acksJson)
            val (status, text) = open("$base/api/app/groups/ack", "POST", body.toString())
            val json = runCatching { JSONObject(text) }.getOrElse { JSONObject() }
            if (status == 200 && json.optBoolean("ok")) {
                AckResult(true, null, null)
            } else {
                AckResult(false, json.optString("code").takeIf { it.isNotBlank() },
                    json.optString("error", "目录回执提交失败"))
            }
        } catch (e: Exception) {
            AckResult(false, null, e.message ?: "目录回执提交失败")
        }
    }

    /** All entitlement tokens are sent in the JSON body, not query parameters. */
    fun links(base: String, deviceId: String, token: String): List<LinkItem> =
        links(base, deviceId, listOf(token))

    fun links(base: String, deviceId: String, tokens: List<String>): List<LinkItem> {
        if (tokens.isEmpty()) return emptyList()
        return try {
            val body = credentialsJson(deviceId, tokens)
            val (status, text) = open("$base/api/app/links", "POST", body.toString())
            if (status != 200) return emptyList()
            val arr = JSONObject(text).optJSONArray("data") ?: return emptyList()
            (0 until arr.length()).map {
                val o = arr.getJSONObject(it)
                LinkItem(o.optString("title"), o.optString("url"))
            }
        } catch (_: Exception) {
            emptyList()
        }
    }

    /**
     * Purchase entry for this device's administrator. The Worker resolves the admin from the
     * entitlement token, so the user never types an admin code. Null means "keep the public
     * fallback".
     */
    fun purchaseUrl(base: String, deviceId: String, tokens: List<String>): String? {
        if (tokens.isEmpty()) return null
        return try {
            val body = credentialsJson(deviceId, tokens)
            val (status, text) = open("$base/api/app/purchase", "POST", body.toString())
            if (status != 200) return null
            JSONObject(text).optJSONObject("data")?.optString("url")?.takeIf { it.isNotBlank() }
        } catch (_: Exception) {
            null
        }
    }

    fun version(base: String, current: Int): JSONObject? {
        return try {
            val (status, text) = open("$base/api/app/version?platform=android&current=$current", "GET", null)
            if (status != 200) null else JSONObject(text).optJSONObject("data")
        } catch (e: Exception) { null }
    }
}
