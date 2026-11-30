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
}
