package io.ali.universalconnector.androidhost

import android.content.Context
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.io.BufferedReader
import java.io.BufferedWriter
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.net.Socket
import java.nio.charset.StandardCharsets
import java.util.concurrent.atomic.AtomicReference

@RunWith(AndroidJUnit4::class)
class AndroidHostTcpBridgeServerTest {
    @Test
    fun authenticatedLoopbackPeerCanQueryNativeDiscovery() {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val server = AndroidHostTcpBridgeServer(context)
        val endpoint = server.start()

        try {
            Socket("127.0.0.1", endpoint.port).use { socket ->
                socket.soTimeout = 5_000
                val writer = BufferedWriter(
                    OutputStreamWriter(socket.getOutputStream(), StandardCharsets.UTF_8)
                )
                val reader = BufferedReader(
                    InputStreamReader(socket.getInputStream(), StandardCharsets.UTF_8)
                )

                writeFrame(writer, JSONObject()
                    .put("type", "hello")
                    .put("token", endpoint.token))
                assertEquals("ready", JSONObject(reader.readLine()).getString("type"))

                writeFrame(writer, JSONObject()
                    .put("type", "message")
                    .put("event", AndroidHostTcpBridgeServer.REQUEST_EVENT)
                    .put("message", JSONObject()
                        .put("id", 1)
                        .put("operation", "listInstalledApplications")
                        .put("payload", JSONObject())))

                val envelope = JSONObject(reader.readLine())
                assertEquals("message", envelope.getString("type"))
                assertEquals(AndroidHostTcpBridgeServer.RESPONSE_EVENT, envelope.getString("event"))
                val response = envelope.getJSONObject("message")
                assertEquals(1L, response.getLong("id"))
                assertTrue(response.getBoolean("ok"))
                assertTrue(response.get("result") is JSONArray)
            }
        } finally {
            server.close()
        }
    }

    @Test
    fun authenticatedNodePeerCanReportRuntimeStatus() {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val reported = AtomicReference<Map<String, Any?>?>()
        val server = AndroidHostTcpBridgeServer(context) { reported.set(it) }
        val endpoint = server.start()

        try {
            Socket("127.0.0.1", endpoint.port).use { socket ->
                socket.soTimeout = 5_000
                val writer = BufferedWriter(
                    OutputStreamWriter(socket.getOutputStream(), StandardCharsets.UTF_8)
                )
                val reader = BufferedReader(
                    InputStreamReader(socket.getInputStream(), StandardCharsets.UTF_8)
                )
                writeFrame(writer, JSONObject()
                    .put("type", "hello")
                    .put("token", endpoint.token))
                assertEquals("ready", JSONObject(reader.readLine()).getString("type"))

                writeFrame(writer, JSONObject()
                    .put("type", "message")
                    .put("event", AndroidHostTcpBridgeServer.REQUEST_EVENT)
                    .put("message", JSONObject()
                        .put("id", 2)
                        .put("operation", "reportRuntimeStatus")
                        .put("payload", JSONObject()
                            .put("state", "connected")
                            .put("approvedServices", 1)
                            .put("connectors", 1)
                            .put("tools", 3)
                            .put("toolCatalog", JSONArray().put(
                                JSONObject()
                                    .put("connectorId", "android.testconnector")
                                    .put("name", "Test connector")
                                    .put("operations", JSONArray().put(
                                        JSONObject()
                                            .put("id", "readStatus")
                                            .put("access", "read")
                                            .put("description", "Read current status")
                                            .put("inputSchema", JSONObject()
                                                .put("type", "object")
                                                .put("properties", JSONObject()))
                                    ))
                            )))))

                val response = JSONObject(reader.readLine()).getJSONObject("message")
                assertTrue(response.getBoolean("ok"))
                assertTrue(response.getJSONObject("result").getBoolean("accepted"))
                assertEquals("connected", reported.get()?.get("state"))
                assertEquals(3, reported.get()?.get("tools"))
                val catalog = reported.get()?.get("toolCatalog") as? List<*>
                assertEquals(1, catalog?.size)
            }
        } finally {
            server.close()
        }
    }


    @Test
    fun toolInputAndCommandBatchesReserveBridgeEnvelopeHeadroom() {
        assertTrue(
            AndroidHostTcpBridgeServer.isToolInputWithinSafeLimit(
                AndroidHostTcpBridgeServer.MAX_TOOL_INPUT_BYTES
            )
        )
        assertFalse(
            AndroidHostTcpBridgeServer.isToolInputWithinSafeLimit(
                AndroidHostTcpBridgeServer.MAX_TOOL_INPUT_BYTES + 1
            )
        )

        val largeCommand = mapOf(
            "requestId" to "test-request",
            "connectorId" to "android.testconnector",
            "operation" to "readStatus",
            "principalId" to "user:default",
            "input" to mapOf("payload" to "x".repeat(1_100_000))
        )
        val context = ApplicationProvider.getApplicationContext<Context>()
        val server = AndroidHostTcpBridgeServer(context)
        try {
            assertTrue(server.isToolCommandBatchWithinSafeLimit(listOf(largeCommand)))
            assertFalse(
                server.isToolCommandBatchWithinSafeLimit(
                    listOf(largeCommand, largeCommand)
                )
            )
            val nullableCommand = largeCommand + ("input" to mapOf("nullable" to null))
            assertTrue(server.isToolCommandBatchWithinSafeLimit(listOf(nullableCommand)))
        } finally {
            server.close()
        }
    }

    @Test
    fun queuedToolInvocationReturnsTheNodeExecutionResult() {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val server = AndroidHostTcpBridgeServer(context)
        val endpoint = server.start()
        val invocation = java.util.concurrent.CompletableFuture.supplyAsync {
            server.invokeTool(
                "android.testconnector",
                "readStatus",
                "user:default",
                mapOf("filter" to "active")
            )
        }

        try {
            Socket("127.0.0.1", endpoint.port).use { socket ->
                socket.soTimeout = 5_000
                val writer = BufferedWriter(OutputStreamWriter(socket.getOutputStream(), StandardCharsets.UTF_8))
                val reader = BufferedReader(InputStreamReader(socket.getInputStream(), StandardCharsets.UTF_8))
                writeFrame(writer, JSONObject().put("type", "hello").put("token", endpoint.token))
                assertEquals("ready", JSONObject(reader.readLine()).getString("type"))

                var command: JSONObject? = null
                for (attempt in 0 until 50) {
                    writeFrame(writer, JSONObject()
                        .put("type", "message")
                        .put("event", AndroidHostTcpBridgeServer.REQUEST_EVENT)
                        .put("message", JSONObject()
                            .put("id", 21 + attempt)
                            .put("operation", "pollToolCommands")
                            .put("payload", JSONObject())))
                    val pollResponse = JSONObject(reader.readLine()).getJSONObject("message")
                    assertTrue(pollResponse.getBoolean("ok"))
                    val commands = pollResponse.getJSONArray("result")
                    if (commands.length() > 0) {
                        command = commands.getJSONObject(0)
                        break
                    }
                    Thread.sleep(100)
                }
                val queuedCommand = command ?: throw AssertionError("Tool command was not queued.")
                val requestId = queuedCommand.getString("requestId")
                assertEquals("android.testconnector", queuedCommand.getString("connectorId"))
                assertEquals("readStatus", queuedCommand.getString("operation"))
                assertEquals("active", queuedCommand.getJSONObject("input").getString("filter"))

                writeFrame(writer, JSONObject()
                    .put("type", "message")
                    .put("event", AndroidHostTcpBridgeServer.REQUEST_EVENT)
                    .put("message", JSONObject()
                        .put("id", 22)
                        .put("operation", "reportToolResult")
                        .put("payload", JSONObject()
                            .put("requestId", requestId)
                            .put("ok", true)
                            .put("result", JSONObject().put("status", "done")))))
                val resultResponse = JSONObject(reader.readLine()).getJSONObject("message")
                assertTrue(resultResponse.getBoolean("ok"))
                assertTrue(resultResponse.getJSONObject("result").getBoolean("accepted"))
                val result = invocation.get(5, java.util.concurrent.TimeUnit.SECONDS) as Map<*, *>
                assertEquals("done", result["status"])
            }
        } finally {
            server.close()
            invocation.cancel(true)
        }
    }

    @Test
    fun oversizedToolResultFailsTheWaitingInvocationImmediately() {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val server = AndroidHostTcpBridgeServer(context)
        val endpoint = server.start()
        val invocation = java.util.concurrent.CompletableFuture.supplyAsync {
            server.invokeTool(
                "android.testconnector",
                "readStatus",
                "user:default",
                emptyMap()
            )
        }

        try {
            Socket("127.0.0.1", endpoint.port).use { socket ->
                socket.soTimeout = 15_000
                val writer = BufferedWriter(OutputStreamWriter(socket.getOutputStream(), StandardCharsets.UTF_8))
                val reader = BufferedReader(InputStreamReader(socket.getInputStream(), StandardCharsets.UTF_8))
                writeFrame(writer, JSONObject().put("type", "hello").put("token", endpoint.token))
                assertEquals("ready", JSONObject(reader.readLine()).getString("type"))

                var command: JSONObject? = null
                for (attempt in 0 until 50) {
                    writeFrame(writer, JSONObject()
                        .put("type", "message")
                        .put("event", AndroidHostTcpBridgeServer.REQUEST_EVENT)
                        .put("message", JSONObject()
                            .put("id", 31 + attempt)
                            .put("operation", "pollToolCommands")
                            .put("payload", JSONObject())))
                    val response = JSONObject(reader.readLine()).getJSONObject("message")
                    assertTrue(response.getBoolean("ok"))
                    val commands = response.getJSONArray("result")
                    if (commands.length() > 0) {
                        command = commands.getJSONObject(0)
                        break
                    }
                    Thread.sleep(100)
                }
                val queuedCommand = command ?: throw AssertionError("Tool command was not queued.")
                val requestId = queuedCommand.getString("requestId")
                val oversizedResult = "x".repeat(AndroidHostTcpBridgeServer.MAX_MESSAGE_BYTES - 1024)

                writeFrame(writer, JSONObject()
                    .put("type", "message")
                    .put("event", AndroidHostTcpBridgeServer.REQUEST_EVENT)
                    .put("message", JSONObject()
                        .put("id", 90)
                        .put("operation", "reportToolResult")
                        .put("payload", JSONObject()
                            .put("requestId", requestId)
                            .put("ok", true)
                            .put("result", oversizedResult))))
                val response = JSONObject(reader.readLine()).getJSONObject("message")
                assertTrue(response.getBoolean("ok"))
                assertTrue(response.getJSONObject("result").getBoolean("accepted"))
            }

            val failure = try {
                invocation.get(5, java.util.concurrent.TimeUnit.SECONDS)
                throw AssertionError("Oversized tool result unexpectedly succeeded.")
            } catch (expected: java.util.concurrent.ExecutionException) {
                expected.cause ?: expected
            }
            assertTrue(failure.message.orEmpty().contains("Tool result exceeds the safe 2 MiB response limit."))
        } finally {
            server.close()
            invocation.cancel(true)
        }
    }

    @Test
    fun invalidTokenIsDeniedBeforeAnyHostOperation() {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val server = AndroidHostTcpBridgeServer(context)
        val endpoint = server.start()

        try {
            Socket("127.0.0.1", endpoint.port).use { socket ->
                socket.soTimeout = 5_000
                val writer = BufferedWriter(
                    OutputStreamWriter(socket.getOutputStream(), StandardCharsets.UTF_8)
                )
                val reader = BufferedReader(
                    InputStreamReader(socket.getInputStream(), StandardCharsets.UTF_8)
                )
                writeFrame(writer, JSONObject()
                    .put("type", "hello")
                    .put("token", "A".repeat(43)))
                assertEquals("denied", JSONObject(reader.readLine()).getString("type"))
            }
        } finally {
            server.close()
        }
    }


    @Test
    fun operationPermissionsAreDeniedByDefaultAndCanBeGrantedAndRevoked() {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val store = AndroidOperationPermissionStore(context)
        val connectorId = "android.permissiontest"
        val operation = "readStatus"
        try {
            store.revoke("user:default", connectorId, operation)
            assertFalse(store.has("user:default", connectorId, operation))
            store.grant("user:default", connectorId, operation)
            store.grant("user:default", connectorId, "writeStatus")
            assertTrue(store.has("user:default", connectorId, operation))
            assertTrue(store.list().any {
                it.principalId == "user:default" && it.connectorId == connectorId && it.operation == operation
            })
            store.revokeConnector(connectorId)
            assertFalse(store.has("user:default", connectorId, operation))
            assertFalse(store.has("user:default", connectorId, "writeStatus"))
        } finally {
            store.revoke("user:default", connectorId, operation)
        }
    }


    @Test
    fun approvalDecisionIsRecordedAfterTheNativePermissionCheck() {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val permissions = AndroidOperationPermissionStore(context)
        val connectorId = "android.approvaltest"
        val operation = "writeStatus"
        val events = java.util.concurrent.CopyOnWriteArrayList<Map<String, Any?>>()
        permissions.grant("user:default", connectorId, operation)
        val server = AndroidHostTcpBridgeServer(
            context,
            onActivityEvent = { events.add(it) },
            onOperationApprovalRequested = { _, respond -> respond(true) }
        )
        val endpoint = server.start()
        try {
            Socket("127.0.0.1", endpoint.port).use { socket ->
                socket.soTimeout = 5_000
                val writer = BufferedWriter(OutputStreamWriter(socket.getOutputStream(), StandardCharsets.UTF_8))
                val reader = BufferedReader(InputStreamReader(socket.getInputStream(), StandardCharsets.UTF_8))
                writeFrame(writer, JSONObject().put("type", "hello").put("token", endpoint.token))
                assertEquals("ready", JSONObject(reader.readLine()).getString("type"))
                writeFrame(writer, JSONObject()
                    .put("type", "message")
                    .put("event", AndroidHostTcpBridgeServer.REQUEST_EVENT)
                    .put("message", JSONObject()
                        .put("id", 9)
                        .put("operation", "requestOperationApproval")
                        .put("payload", JSONObject()
                            .put("requestId", "approval-test")
                            .put("principalId", "user:default")
                            .put("connectorId", connectorId)
                            .put("connectorName", "Test")
                            .put("operation", operation)
                            .put("access", "write"))))
                val response = JSONObject(reader.readLine()).getJSONObject("message")
                assertTrue(response.getBoolean("ok"))
                assertTrue(response.getBoolean("result"))
                assertEquals("approval_approved", events.single()["kind"])
                assertEquals(operation, events.single()["operation"])
            }
        } finally {
            server.close()
            permissions.revoke("user:default", connectorId, operation)
        }
    }

    private fun writeFrame(writer: BufferedWriter, frame: JSONObject) {
        writer.write(frame.toString())
        writer.newLine()
        writer.flush()
    }
}
