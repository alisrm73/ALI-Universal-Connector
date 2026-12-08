package io.ali.universalconnector.androidhost

import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class AndroidMessengerMcpSessionHostTest {
    @Test
    fun approvedMessengerServiceCanExchangeMcpAndRevocationBlocksTheNextRequest() {
        val context = InstrumentationRegistry.getInstrumentation().context
        val serverId = "test.messenger"
        val protocol = "mcp"
        val trustStore = AndroidMcpServiceTrustStore(context)
        val sessionHost = AndroidMessengerMcpSessionHost(context, trustStore)
        TestMessengerMcpService.exchangeCount = 0
        trustStore.revoke(serverId, protocol)

        var sessionId: String? = null
        try {
            val candidate = trustStore.inspectCandidate(
                serverId,
                protocol,
                context.packageName,
                TestMessengerMcpService::class.java.name
            )
            trustStore.approve(candidate)
            assertNotNull(trustStore.resolve(serverId, protocol))

            sessionId = sessionHost.openSession(serverId, protocol)["sessionId"] as String
            val initialized = sessionHost.exchange(
                serverId,
                sessionId,
                mapOf(
                    "jsonrpc" to "2.0",
                    "id" to 1,
                    "method" to "initialize",
                    "params" to mapOf(
                        "protocolVersion" to "2025-11-25",
                        "capabilities" to emptyMap<String, Any>(),
                        "clientInfo" to mapOf("name" to "test", "version" to "1.0.0")
                    )
                )
            )
            val initializeResult = initialized["result"] as Map<*, *>
            assertEquals("2025-11-25", initializeResult["protocolVersion"])

            val listed = sessionHost.exchange(
                serverId,
                sessionId,
                mapOf("jsonrpc" to "2.0", "id" to 2, "method" to "tools/list")
            )
            val result = listed["result"] as Map<*, *>
            val tools = result["tools"] as List<*>
            assertEquals("ping", (tools.single() as Map<*, *>)["name"])
            assertEquals(2, TestMessengerMcpService.exchangeCount)

            trustStore.revoke(serverId, protocol)
            var denied = false
            try {
                sessionHost.exchange(
                    serverId,
                    sessionId,
                    mapOf("jsonrpc" to "2.0", "id" to 3, "method" to "tools/list")
                )
            } catch (_: SecurityException) {
                denied = true
            }
            assertTrue("A revoked trust record must block the next MCP exchange.", denied)
            assertEquals(
                "The revoked request must not reach the bound service.",
                2,
                TestMessengerMcpService.exchangeCount
            )
        } finally {
            if (sessionId != null) {
                sessionHost.closeSession(serverId, sessionId)
            }
            trustStore.revoke(serverId, protocol)
        }
    }
}
