package io.nekohasekai.sagernet.starjump

import org.junit.Assert.assertEquals
import org.junit.Test

class StarJumpRemoteNodeParserTest {

    private fun node(id: String, uri: String) = StarJumpCatalogV2.RemoteNode(
        id = id,
        sourceName = null,
        name = "test",
        protocol = null,
        server = null,
        port = null,
        uri = uri,
        tier = null
    )

    @Test
    fun parsesSingleSocksNodeWithoutSubscriptionParser() {
        val parsed = StarJumpRemoteNodeParser.parseAll(
            listOf(node("node-1", "socks5://127.0.0.1:1080#node"))
        )
        assertEquals(1, parsed.size)
        assertEquals("node-1", parsed.single().remote.id)
    }

    @Test
    fun acceptsUppercaseUriSchemeLikeWorkerParser() {
        val parsed = StarJumpRemoteNodeParser.parseAll(
            listOf(node("node-1", "SOCKS5://127.0.0.1:1080#node"))
        )
        assertEquals(1, parsed.size)
        assertEquals("node-1", parsed.single().remote.id)
    }

    @Test(expected = IllegalArgumentException::class)
    fun rejectsUnsupportedScheme() {
        StarJumpRemoteNodeParser.parseAll(listOf(node("node-1", "custom://opaque")))
    }

    @Test(expected = IllegalArgumentException::class)
    fun rejectsWhitespacePaddedUri() {
        StarJumpRemoteNodeParser.parseAll(listOf(node("node-1", " socks5://127.0.0.1:1080#node ")))
    }

    @Test(expected = IllegalArgumentException::class)
    fun rejectsWholePreflightWhenAnyNodeIsInvalid() {
        StarJumpRemoteNodeParser.parseAll(
            listOf(
                node("node-1", "socks5://127.0.0.1:1080#node"),
                node("node-2", "unsupported://opaque")
            )
        )
    }

    @Test(expected = IllegalArgumentException::class)
    fun rejectsDuplicateRemoteNodeIdentityBeforeParsing() {
        StarJumpRemoteNodeParser.parseAll(
            listOf(
                node("node-1", "socks5://127.0.0.1:1080#one"),
                node("node-1", "socks5://127.0.0.1:1081#two")
            )
        )
    }

    @Test
    fun parsesWorkerCoreVlessVectorWithIpv6AndDefaultPort() {
        val parsed = StarJumpRemoteNodeParser.parseAll(
            listOf(node(
                "vless-ipv6",
                "vless://00000000-0000-0000-0000-000000000001@[2001:db8::1]#vless-ipv6"
            ))
        ).single().bean
        assertEquals("2001:db8::1", parsed.serverAddress)
        assertEquals(443, parsed.serverPort)
    }

    @Test
    fun parsesWorkerCoreTrojanVectorWithPercentEncodedCredentialAndDefaultPort() {
        val parsed = StarJumpRemoteNodeParser.parseAll(
            listOf(node(
                "trojan-encoded",
                "trojan://p%40ss%3Aword@trojan.example#trojan%20vector"
            ))
        ).single().bean
        assertEquals("trojan.example", parsed.serverAddress)
        assertEquals(443, parsed.serverPort)
    }

    @Test
    fun parsesWorkerCoreVmessBase64JsonVector() {
        val parsed = StarJumpRemoteNodeParser.parseAll(
            listOf(node(
                "vmess-json",
                "vmess://eyJ2IjoiMiIsInBzIjoi8J-YgMO_IiwiYWRkIjoidm1lc3MuZXhhbXBsZSIsInBvcnQiOiI4NDQzIiwiaWQiOiIwMDAwMDAwMC0wMDAwLTAwMDAtMDAwMC0wMDAwMDAwMDAwMDEiLCJhaWQiOiIwIiwibmV0IjoidGNwIiwidHlwZSI6Im5vbmUiLCJob3N0IjoiIiwicGF0aCI6IiIsInRscyI6IiJ9"
            ))
        ).single().bean
        assertEquals("vmess.example", parsed.serverAddress)
        assertEquals(8443, parsed.serverPort)
        assertEquals("😀ÿ", parsed.name)
    }

    @Test
    fun parsesWorkerCoreShadowsocksMethodPasswordWithIpv6() {
        val parsed = StarJumpRemoteNodeParser.parseAll(
            listOf(node(
                "ss-ipv6",
                "ss://aes-128-gcm:pass@[2001:db8::2]:8388#ss-vector"
            ))
        ).single().bean
        assertEquals("2001:db8::2", parsed.serverAddress)
        assertEquals(8388, parsed.serverPort)
    }

}
