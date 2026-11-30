package io.nekohasekai.sagernet.starjump

import io.nekohasekai.sagernet.fmt.AbstractBean
import io.nekohasekai.sagernet.fmt.http.parseHttp
import io.nekohasekai.sagernet.fmt.hysteria.parseHysteria1
import io.nekohasekai.sagernet.fmt.hysteria.parseHysteria2
import io.nekohasekai.sagernet.fmt.naive.parseNaive
import io.nekohasekai.sagernet.fmt.parseUniversal
import io.nekohasekai.sagernet.fmt.shadowsocks.parseShadowsocks
import io.nekohasekai.sagernet.fmt.socks.parseSOCKS
import io.nekohasekai.sagernet.fmt.trojan.parseTrojan
import io.nekohasekai.sagernet.fmt.trojan_go.parseTrojanGo
import io.nekohasekai.sagernet.fmt.tuic.parseTuic
import io.nekohasekai.sagernet.fmt.v2ray.parseV2Ray
import moe.matsuri.nb4a.proxy.anytls.parseAnytls

/**
 * Side-effect-free parser for one server-owned node URI.
 *
 * Unlike the general subscription parser, this class never logs the URI. A single
 * malformed/unsupported node rejects the complete preflight list; callers must not
 * begin a Room write transaction until parseAll has returned successfully.
 */
internal object StarJumpRemoteNodeParser {

    internal data class ParsedNode(
        val remote: StarJumpCatalogV2.RemoteNode,
        val bean: AbstractBean
    )

    fun parseAll(nodes: List<StarJumpCatalogV2.RemoteNode>): List<ParsedNode> {
        require(nodes.map { it.id }.distinct().size == nodes.size) {
            "STARJUMP_DUPLICATE_REMOTE_NODE"
        }
        return nodes.map { ParsedNode(it, parseOne(it.uri)) }
    }

    private fun parseOne(uri: String): AbstractBean {
        require(uri.isNotBlank() && uri == uri.trim() && uri.none { it.isWhitespace() }) {
            "STARJUMP_NODE_URI_INVALID"
        }
        val scheme = uri.substringBefore("://", missingDelimiterValue = "").lowercase()
        val supported = scheme in setOf(
            "sn", "socks", "socks4", "socks4a", "socks5", "http", "https",
            "vmess", "vless", "trojan", "trojan-go", "ss", "hysteria",
            "hysteria2", "hy2", "tuic", "anytls"
        ) || scheme.startsWith("naive+")
        require(supported) { "STARJUMP_NODE_URI_UNSUPPORTED" }
        val bean = try {
            when {
                scheme == "sn" -> parseUniversal(uri)
                scheme in setOf("socks", "socks4", "socks4a", "socks5") -> parseSOCKS(uri)
                scheme == "http" || scheme == "https" -> parseHttp(uri)
                scheme == "vmess" || scheme == "vless" -> parseV2Ray(uri)
                scheme == "trojan" -> parseTrojan(uri)
                scheme == "trojan-go" -> parseTrojanGo(uri)
                scheme == "ss" -> parseShadowsocks(uri)
                scheme.startsWith("naive+") -> parseNaive(uri)
                scheme == "hysteria" -> parseHysteria1(uri)
                scheme == "hysteria2" || scheme == "hy2" -> parseHysteria2(uri)
                scheme == "tuic" -> parseTuic(uri)
                else -> parseAnytls(uri)
            }
        } catch (_: Exception) {
            // Never propagate parser messages: some libraries include the input URI.
            throw IllegalArgumentException("STARJUMP_NODE_URI_PARSE_FAILED")
        }
        bean.initializeDefaultValues()
        return bean
    }
}
