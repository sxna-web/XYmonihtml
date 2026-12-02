package io.nekohasekai.sagernet.starjump

import io.nekohasekai.sagernet.database.ProxyEntity

/**
 * Owner rule (2026-12-02): an unusable selected node must never stay selected while usable nodes
 * exist. The replacement is chosen in this order:
 *
 *  1. a usable node in the same region as the previous one (same-region latency is the best
 *     predictor the app has without per-node throughput data);
 *  2. otherwise the usable node with the lowest measured latency.
 *
 * "Usable" is strict: the URL test succeeded and the latency is non-negative. The owner also
 * warned that the lowest latency is not always the best real-world experience; that is why a
 * same-region candidate always wins over a lower-latency node in another region, and why only
 * verified nodes are considered at all.
 */
internal object StarJumpNodeSelection {

    /** Node view used by the pure selection logic (kept independent of Room for unit tests). */
    data class Candidate(
        val id: Long,
        val groupId: Long,
        val name: String,
        val status: Int,
        val ping: Int,
    ) {
        val usable: Boolean get() = status == 1 && ping >= 0
    }

    /** Country/region tokens as they appear in the remote node names. */
    private val regions: List<Pair<String, List<String>>> = listOf(
        "香港" to listOf("香港", "hong kong", "hongkong", "hk"),
        "台湾" to listOf("台湾", "台灣", "taiwan", "tw"),
        "日本" to listOf("日本", "东京", "大阪", "japan", "jp", "tokyo", "osaka"),
        "新加坡" to listOf("新加坡", "狮城", "singapore", "sg"),
        "美国" to listOf("美国", "美國", "usa", "united states", "america", "us"),
        "韩国" to listOf("韩国", "韓國", "korea", "kr", "seoul"),
        "英国" to listOf("英国", "英國", "united kingdom", "england", "uk", "gb"),
        "德国" to listOf("德国", "德國", "germany", "de"),
        "法国" to listOf("法国", "法國", "france", "fr"),
        "荷兰" to listOf("荷兰", "荷蘭", "netherlands", "nl"),
        "加拿大" to listOf("加拿大", "canada", "ca"),
        "澳大利亚" to listOf("澳大利亚", "澳洲", "australia", "au"),
        "土耳其" to listOf("土耳其", "turkey", "tr"),
        "印度" to listOf("印度", "india", "in"),
        "俄罗斯" to listOf("俄罗斯", "俄羅斯", "russia", "ru"),
        "巴西" to listOf("巴西", "brazil", "br"),
        "泰国" to listOf("泰国", "泰國", "thailand", "th"),
        "越南" to listOf("越南", "vietnam", "vn"),
        "马来西亚" to listOf("马来西亚", "馬來西亞", "malaysia", "my"),
    )

    fun regionOfName(name: String): String? {
        if (name.isBlank()) return null
        val lower = name.lowercase()
        return regions.firstOrNull { (_, tokens) ->
            tokens.any { token -> matches(name, lower, token) }
        }?.first
    }

    private fun matches(raw: String, lower: String, token: String): Boolean {
        // Two-letter codes must be a standalone word, otherwise "us" would match "russia".
        if (token.length <= 2 && token.all { it.isLetter() && it.code < 128 }) {
            return Regex("(?i)(^|[^a-z])${Regex.escape(token)}([^a-z]|$)").containsMatchIn(raw)
        }
        return lower.contains(token)
    }

    fun isUsable(entity: ProxyEntity): Boolean = entity.status == 1 && entity.ping >= 0

    fun regionOf(entity: ProxyEntity): String? =
        runCatching { regionOfName(entity.displayName()) }.getOrNull()

    /**
     * Pure selection rule. Returns null when the current node is already usable or when no
     * verified alternative exists.
     */
    fun choose(selected: Candidate?, nodes: List<Candidate>): Candidate? {
        if (selected != null && selected.usable) return null
        val usable = nodes.filter { it.id != selected?.id && it.usable }
        if (usable.isEmpty()) return null
        val region = selected?.let { regionOfName(it.name) }
        if (region != null) {
            val sameRegion = usable.filter { regionOfName(it.name) == region }
            if (sameRegion.isNotEmpty()) return best(sameRegion)
        }
        return best(usable)
    }

    /** Adapter for the Room entities: same rule, extracted from the display name. */
    fun pickReplacement(selected: ProxyEntity?, nodes: List<ProxyEntity>): ProxyEntity? {
        val candidates = nodes.map {
            Candidate(
                id = it.id,
                groupId = it.groupId,
                name = runCatching { it.displayName() }.getOrDefault(""),
                status = it.status,
                ping = it.ping,
            )
        }
        val chosen = choose(
            selected?.let {
                Candidate(
                    id = it.id,
                    groupId = it.groupId,
                    name = runCatching { it.displayName() }.getOrDefault(""),
                    status = it.status,
                    ping = it.ping,
                )
            },
            candidates
        ) ?: return null
        return nodes.firstOrNull { it.id == chosen.id }
    }

    private fun best(nodes: List<Candidate>): Candidate? =
        nodes.minWithOrNull(compareBy<Candidate> { it.ping }.thenBy { it.id })
}
