#!/usr/bin/env python3
"""Make Worker-core VMess/VLESS parsing independent of Android/JNI fallbacks."""
from pathlib import Path
import sys

target = Path(sys.argv[1])
source = target.read_text()

old_import = "import android.text.TextUtils\n"
if source.count(old_import) != 1:
    raise SystemExit("Expected one V2Ray TextUtils import")
source = source.replace(old_import, "", 1)

old_parse = """fun parseV2Ray(link: String): StandardV2RayBean {
    // Try parse stupid formats first

    if (!link.contains("?")) {
        try {
            return parseV2RayN(link)
        } catch (e: Exception) {
            runCatching { Logs.i("try v2rayN: " + e.readableMessage) }
        }
    }

    try {
        return tryResolveVmess4Kitsunebi(link)
    } catch (e: Exception) {
        runCatching { Logs.i("try Kitsunebi: " + e.readableMessage) }
    }

    // "std" format
"""
new_parse = """fun parseV2Ray(link: String): StandardV2RayBean {
    // VMess-only legacy formats must never be attempted for VLESS links.
    if (link.startsWith("vmess://")) {
        if (!link.contains("?")) {
            val payload = runCatching {
                decodeVmessPayload(link.substringAfter("vmess://"))
            }.getOrNull()
            if (payload?.trimStart()?.startsWith("{") == true) {
                return parseV2RayN(link)
            }
            try {
                return parseV2RayN(link)
            } catch (e: Exception) {
                runCatching { Logs.i("try v2rayN: " + e.readableMessage) }
            }
        }

        try {
            return tryResolveVmess4Kitsunebi(link)
        } catch (e: Exception) {
            runCatching { Logs.i("try Kitsunebi: " + e.readableMessage) }
        }
    }

    // "std" format
"""
if source.count(old_parse) != 1:
    raise SystemExit("Expected one complete V2Ray parse fallback block")
source = source.replace(old_parse, new_parse, 1)

helper = """/**
 * Decode a VMess QR payload without Android Base64 or native helpers.
 * Accepts standard and URL-safe alphabets, with optional padding.
 */
private fun decodeVmessPayload(encoded: String): String {
    val raw = encoded.substringBefore("#")
    val unpadded = raw.trimEnd('=')
    require(unpadded.isNotEmpty() && raw.length - unpadded.length <= 2 &&
        raw.drop(unpadded.length).all { it == '=' }) {
        "Invalid VMess Base64 payload"
    }
    val alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"
    val output = ByteArray((unpadded.length * 3) / 4 + 3)
    var buffer = 0
    var bitCount = 0
    var outputSize = 0
    for (character in unpadded) {
        val normalized = when (character) {
            '-' -> '+'
            '_' -> '/'
            else -> character
        }
        val value = alphabet.indexOf(normalized)
        require(value >= 0) { "Invalid VMess Base64 character" }
        buffer = (buffer shl 6) or value
        bitCount += 6
        if (bitCount >= 8) {
            bitCount -= 8
            output[outputSize++] = (buffer shr bitCount).toByte()
            buffer = buffer and ((1 shl bitCount) - 1)
        }
    }
    require(bitCount == 0 || bitCount == 2 || bitCount == 4) {
        "Invalid VMess Base64 length"
    }
    return String(output, 0, outputSize, Charsets.UTF_8)
}

"""
marker = "fun parseV2Ray(link: String): StandardV2RayBean {"
if source.count(marker) != 1:
    raise SystemExit("Expected one parseV2Ray declaration")
source = source.replace(marker, helper + marker, 1)

old_decode = '    val result = link.substringAfter("vmess://").decodeBase64UrlSafe()'
new_decode = '    val result = decodeVmessPayload(link.substringAfter("vmess://"))'
if source.count(old_decode) != 1:
    raise SystemExit("Expected one parseV2RayN Base64 decode")
source = source.replace(old_decode, new_decode, 1)

old_empty = """    if (TextUtils.isEmpty(vmessQRCode.add)
        || TextUtils.isEmpty(vmessQRCode.port)
        || TextUtils.isEmpty(vmessQRCode.id)
        || TextUtils.isEmpty(vmessQRCode.net)
    ) {"""
new_empty = """    if (vmessQRCode.add.isNullOrEmpty()
        || vmessQRCode.port.isNullOrEmpty()
        || vmessQRCode.id.isNullOrEmpty()
        || vmessQRCode.net.isNullOrEmpty()
    ) {"""
if source.count(old_empty) != 1:
    raise SystemExit("Expected one VMess required-field validation")
source = source.replace(old_empty, new_empty, 1)

target.write_text(source)
print("VMess JSON uses pure Kotlin Base64 decoding; VLESS skips VMess-only fallbacks.")
