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
        val supported = uri.startsWith("sn://") ||
            uri.startsWith("socks://") || uri.startsWith("socks4://") ||
            uri.startsWith("socks4a://") || uri.startsWith("socks5://") ||
            uri.startsWith("http://") || uri.startsWith("https://") ||
            uri.startsWith("vmess://") || uri.startsWith("vless://") ||
            uri.startsWith("trojan://") || uri.startsWith("trojan-go://") ||
            uri.startsWith("ss://") || uri.startsWith("naive+") ||
            uri.startsWith("hysteria://") || uri.startsWith("hysteria2://") ||
            uri.startsWith("hy2://") || uri.startsWith("tuic://") ||
            uri.startsWith("anytls://")
        require(supported) { "STARJUMP_NODE_URI_UNSUPPORTED" }
        val bean = try {
            when {
                uri.startsWith("sn://") -> parseUniversal(uri)
                uri.startsWith("socks://") || uri.startsWith("socks4://") ||
                    uri.startsWith("socks4a://") || uri.startsWith("socks5://") -> parseSOCKS(uri)
                uri.startsWith("http://") || uri.startsWith("https://") -> parseHttp(uri)
                uri.startsWith("vmess://") || uri.startsWith("vless://") -> parseV2Ray(uri)
                uri.startsWith("trojan://") -> parseTrojan(uri)
                uri.startsWith("trojan-go://") -> parseTrojanGo(uri)
                uri.startsWith("ss://") -> parseShadowsocks(uri)
                uri.startsWith("naive+") -> parseNaive(uri)
                uri.startsWith("hysteria://") -> parseHysteria1(uri)
                uri.startsWith("hysteria2://") || uri.startsWith("hy2://") -> parseHysteria2(uri)
                uri.startsWith("tuic://") -> parseTuic(uri)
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
