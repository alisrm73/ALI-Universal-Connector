package io.ali.connector

import android.content.Context
import android.os.SystemClock
import android.test.InstrumentationTestCase
import io.ali.universalconnector.androidhost.AndroidHttpApiConfigStore
import io.ali.universalconnector.androidhost.AndroidMcpHttpConfigStore
import io.ali.universalconnector.androidhost.AndroidOperationPermissionStore

/**
 * Runs in the target application process on an ARM64 Android emulator/device.
 * The Application starts Node 24 automatically; a connected status is accepted
 * only after Node authenticates to the native loopback bridge and reports back.
 */
class EmbeddedNodeRuntimeSmokeTest : InstrumentationTestCase() {
    private val context: Context
        get() = instrumentation.targetContext.applicationContext

    fun testEmbeddedNodeRuntimeConnectsToNativeHost() {
        val deadline = SystemClock.elapsedRealtime() + 60_000L
        var status = AliConnectorApplication.runtimeStatusLabel

        while (SystemClock.elapsedRealtime() < deadline) {
            status = AliConnectorApplication.runtimeStatusLabel
            if (status == "المحرك متصل" ||
                status.startsWith("متصل •") ||
                status == "الاتصال موثوق" ||
                status == "الخدمة موثوقة"
            ) {
                return
            }
            if (status == "تعذر بدء المحرك" ||
                status == "تعذر تحديث الأدوات" ||
                status == "توقف المحرك" ||
                status == "المحرك غير متاح على هذا الجهاز"
            ) {
                fail("Embedded Node 24 runtime did not connect: $status")
            }
            SystemClock.sleep(250L)
        }

        fail("Embedded Node 24 runtime did not report a connected native bridge within 60 seconds. Last status: $status")
    }

    /**
     * Exercises the actual app-owned config store -> Node 24 runtime -> remote
     * MCP transport -> native permission check -> tool result path. The public
     * fixture is read-only and receives only a deterministic echo string.
     */
    fun testApprovedRemoteMcpCanDiscoverDenyGrantInvokeAndRevoke() {
        val application = context as AliConnectorApplication
        val config = AndroidMcpHttpConfigStore(context)
        val permissions = AndroidOperationPermissionStore(context)
        val connectorId = "android.test.remote-mcp"
        val principalId = "user:default"
        val operation = "echo"
        config.revoke(connectorId)
        permissions.revoke(principalId, connectorId, operation)

        try {
            config.approve(
                """{"id":"$connectorId","name":"Android Remote MCP E2E","version":"1.0.0","config":{"url":"https://mcptest.io/fixtures/echo-stateful/mcp"}}"""
            )
            awaitTool(connectorId, operation)

            val denied = try {
                application.executeTool(
                    connectorId, operation, principalId,
                    mapOf("message" to "ali-connector-android-mcp-e2e")
                )
                null
            } catch (failure: Exception) {
                failure
            }
            assertNotNull("Remote MCP invocation must be denied before an explicit grant.", denied)
            assertTrue(
                "Expected default-deny permission failure, got: ${denied?.message}",
                denied?.message?.contains("Permission denied", ignoreCase = true) == true
            )

            permissions.grant(principalId, connectorId, operation)
            val result = application.executeTool(
                connectorId, operation, principalId,
                mapOf("message" to "ali-connector-android-mcp-e2e")
            )
            val content = (result as? Map<*, *>)?.get("content") as? List<*>
            val echoedText = content.orEmpty()
                .mapNotNull { (it as? Map<*, *>)?.get("text") as? String }
                .firstOrNull()
            assertEquals("ali-connector-android-mcp-e2e", echoedText)

            permissions.revoke(principalId, connectorId, operation)
            val revoked = try {
                application.executeTool(
                    connectorId, operation, principalId,
                    mapOf("message" to "must-not-run-after-revoke")
                )
                null
            } catch (failure: Exception) {
                failure
            }
            assertNotNull("Revoked remote MCP permission must block the next invocation.", revoked)
            assertTrue(
                "Expected permission denial after revocation, got: ${revoked?.message}",
                revoked?.message?.contains("Permission denied", ignoreCase = true) == true
            )
        } finally {
            permissions.revoke(principalId, connectorId, operation)
            config.revoke(connectorId)
            awaitToolRemoval(connectorId)
        }
    }

    /**
     * Exercises a real read-only HTTPS JSON API request through the Android
     * host-owned approval store and embedded runtime. No credentials or writes.
     */
    fun testApprovedHttpsJsonApiCanDiscoverDenyGrantReadAndRevoke() {
        val application = context as AliConnectorApplication
        val config = AndroidHttpApiConfigStore(context)
        val permissions = AndroidOperationPermissionStore(context)
        val connectorId = "android.test.json-api"
        val principalId = "user:default"
        val operation = "read_todo"
        config.revoke(connectorId)
        permissions.revoke(principalId, connectorId, operation)

        try {
            config.approve(
                """{"id":"$connectorId","name":"Android HTTPS JSON E2E","version":"1.0.0","config":{"baseUrl":"https://jsonplaceholder.typicode.com"},"operations":[{"name":"$operation","method":"GET","path":"/todos/1","inputSchema":{"type":"object","properties":{},"additionalProperties":false}}]}"""
            )
            awaitTool(connectorId, operation)

            val denied = try {
                application.executeTool(connectorId, operation, principalId, emptyMap())
                null
            } catch (failure: Exception) {
                failure
            }
            assertNotNull("HTTPS API invocation must be denied before an explicit grant.", denied)
            assertTrue(
                "Expected default-deny permission failure, got: ${denied?.message}",
                denied?.message?.contains("Permission denied", ignoreCase = true) == true
            )

            permissions.grant(principalId, connectorId, operation)
            val result = application.executeTool(connectorId, operation, principalId, emptyMap())
            val response = result as? Map<*, *>
            assertNotNull("HTTPS JSON API should return a JSON object.", response)
            assertEquals(1, (response?.get("id") as? Number)?.toInt())
            assertTrue(response?.get("title") is String)

            permissions.revoke(principalId, connectorId, operation)
            val revoked = try {
                application.executeTool(connectorId, operation, principalId, emptyMap())
                null
            } catch (failure: Exception) {
                failure
            }
            assertNotNull("Revoked HTTPS API permission must block the next invocation.", revoked)
            assertTrue(
                "Expected permission denial after revocation, got: ${revoked?.message}",
                revoked?.message?.contains("Permission denied", ignoreCase = true) == true
            )
        } finally {
            permissions.revoke(principalId, connectorId, operation)
            config.revoke(connectorId)
            awaitToolRemoval(connectorId)
        }
    }

    private fun awaitTool(connectorId: String, operation: String) {
        val deadline = SystemClock.elapsedRealtime() + 90_000L
        while (SystemClock.elapsedRealtime() < deadline) {
            val found = AliConnectorApplication.runtimeToolCatalog.any { connector ->
                connector["connectorId"] == connectorId &&
                    (connector["operations"] as? List<*>)?.any { item ->
                        (item as? Map<*, *>)?.get("id") == operation
                    } == true
            }
            if (found) return
            val status = AliConnectorApplication.runtimeStatusLabel
            if (status == "تعذر بدء المحرك" || status == "توقف المحرك") {
                fail("Embedded runtime stopped before discovering $connectorId/$operation: $status")
            }
            SystemClock.sleep(250L)
        }
        fail("Timed out waiting for Android runtime discovery of $connectorId/$operation. Status: ${AliConnectorApplication.runtimeStatusLabel}")
    }

    private fun awaitToolRemoval(connectorId: String) {
        val deadline = SystemClock.elapsedRealtime() + 20_000L
        while (SystemClock.elapsedRealtime() < deadline) {
            if (AliConnectorApplication.runtimeToolCatalog.none { it["connectorId"] == connectorId }) return
            SystemClock.sleep(250L)
        }
        fail("Runtime did not remove revoked connector $connectorId from its tool catalog.")
    }
}
