package io.ali.universalconnector.androidhost

import android.content.Context
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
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
                            .put("tools", 3))))

                val response = JSONObject(reader.readLine()).getJSONObject("message")
                assertTrue(response.getBoolean("ok"))
                assertTrue(response.getJSONObject("result").getBoolean("accepted"))
                assertEquals("connected", reported.get()?.get("state"))
                assertEquals(3, reported.get()?.get("tools"))
            }
        } finally {
            server.close()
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

    private fun writeFrame(writer: BufferedWriter, frame: JSONObject) {
        writer.write(frame.toString())
        writer.newLine()
        writer.flush()
    }
}
