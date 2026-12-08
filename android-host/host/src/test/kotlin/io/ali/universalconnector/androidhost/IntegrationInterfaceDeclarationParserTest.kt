package io.ali.universalconnector.androidhost

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class IntegrationInterfaceDeclarationParserTest {
    @Test
    fun `android messenger declaration maps to the native host MCP protocol`() {
        assertEquals("mcp", trustStoreProtocolForDeclaration("android-messenger-mcp"))
        assertEquals(null, trustStoreProtocolForDeclaration("https-json"))
        assertEquals(null, trustStoreProtocolForDeclaration("mcp-streamable-http"))
    }

    @Test
    fun `untrusted application metadata remains unverified`() {
        val result = IntegrationInterfaceDeclarationParser.parse(
            packageName = "example.reader",
            rawMetadata = """[{"id":"reader-api","protocol":"https-json"}]""",
            isTrusted = { _, _, _ -> false }
        )

        assertEquals(1, result.size)
        assertEquals("reader-api", result.single()["id"])
        assertEquals("https-json", result.single()["protocol"])
        assertFalse(result.single()["verified"] as Boolean)
    }

    @Test
    fun `unsupported Android transport cannot become verified through trust policy alone`() {
        val result = IntegrationInterfaceDeclarationParser.parse(
            packageName = "example.reader",
            rawMetadata = """[{"id":"reader-api","protocol":"https-json"}]""",
            isTrusted = { _, _, _ -> true }
        )

        assertFalse(result.single()["supported"] as Boolean)
        assertFalse(result.single()["verified"] as Boolean)
    }

    @Test
    fun `supported messenger transport can be verified by host trust policy`() {
        val result = IntegrationInterfaceDeclarationParser.parse(
            packageName = "example.reader",
            rawMetadata = """[{"id":"reader-mcp","protocol":"android-messenger-mcp","serviceClass":"example.reader.McpService"}]""",
            isTrusted = { packageName, interfaceId, protocol ->
                packageName == "example.reader" &&
                    interfaceId == "reader-mcp" &&
                    protocol == "android-messenger-mcp"
            }
        )

        assertTrue(result.single()["supported"] as Boolean)
        assertTrue(result.single()["verified"] as Boolean)
    }

    @Test
    fun `android messenger service declaration exposes its component only as metadata`() {
        val result = IntegrationInterfaceDeclarationParser.parse(
            packageName = "example.reader",
            rawMetadata = """[{"id":"reader-mcp","protocol":"android-messenger-mcp","serviceClass":"example.reader.connector.McpService"}]""",
            isTrusted = { _, _, _ -> false }
        )

        assertEquals("example.reader.connector.McpService", result.single()["serviceClass"])
        assertFalse(result.single()["verified"] as Boolean)
    }

    @Test(expected = IllegalArgumentException::class)
    fun `uppercase interface identifiers are rejected before trust lookup`() {
        IntegrationInterfaceDeclarationParser.parse(
            "example.reader",
            """[{"id":"Reader-MCP","protocol":"android-messenger-mcp","serviceClass":"example.reader.McpService"}]"""
        ) { _, _, _ -> false }
    }

    @Test(expected = IllegalArgumentException::class)
    fun `android messenger protocol requires a fully qualified service class`() {
        IntegrationInterfaceDeclarationParser.parse(
            "example.reader",
            """[{"id":"reader-mcp","protocol":"android-messenger-mcp","serviceClass":".McpService"}]"""
        ) { _, _, _ -> true }
    }

    @Test(expected = IllegalArgumentException::class)
    fun `service class is rejected for non messenger protocols`() {
        IntegrationInterfaceDeclarationParser.parse(
            "example.reader",
            """[{"id":"reader-api","protocol":"https-json","serviceClass":"example.reader.McpService"}]"""
        ) { _, _, _ -> false }
    }

    @Test(expected = IllegalArgumentException::class)
    fun `unsupported protocols are rejected`() {
        IntegrationInterfaceDeclarationParser.parse(
            "example.reader",
            """[{"id":"unknown","protocol":"raw-socket"}]"""
        ) { _, _, _ -> true }
    }

    @Test(expected = IllegalArgumentException::class)
    fun `duplicate interface identifiers are rejected`() {
        IntegrationInterfaceDeclarationParser.parse(
            "example.reader",
            """[
                {"id":"same","protocol":"https-json"},
                {"id":"same","protocol":"mcp-streamable-http"}
            ]"""
        ) { _, _, _ -> false }
    }

    @Test(expected = IllegalArgumentException::class)
    fun `unknown declaration fields are rejected`() {
        IntegrationInterfaceDeclarationParser.parse(
            "example.reader",
            """[{"id":"api","protocol":"https-json","endpoint":"https://example.invalid"}]"""
        ) { _, _, _ -> false }
    }

    @Test(expected = IllegalArgumentException::class)
    fun `oversized interface lists are rejected`() {
        val declarations = (0..20).joinToString(
            prefix = "[",
            postfix = "]"
        ) { index ->
            """{"id":"api-$index","protocol":"https-json"}"""
        }
        IntegrationInterfaceDeclarationParser.parse(
            "example.reader",
            declarations
        ) { _, _, _ -> false }
    }
}
