package io.ali.universalconnector.node24smoke

import android.util.Base64
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.io.OutputStream
import java.net.InetAddress
import java.net.ServerSocket
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.concurrent.CompletableFuture
import java.util.concurrent.TimeUnit

data class LoopbackStartInfo(val port: Int, val token: String)

class LoopbackTcpTestServer : AutoCloseable {
    private val secret = ByteArray(32).also { SecureRandom().nextBytes(it) }
    private val token = Base64.encodeToString(secret, Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING)
    private val listener = ServerSocket(0, 1, InetAddress.getByName("127.0.0.1"))
    private val result = CompletableFuture<String>()
    val startInfo = LoopbackStartInfo(listener.localPort, token)

    init {
        Thread(::serve, "node24-loopback-test-server").apply { isDaemon = true; start() }
    }

    fun awaitResult(timeout: Long, unit: TimeUnit): String = result.get(timeout, unit)

    private fun serve() {
        try {
            listener.soTimeout = 20000
            listener.accept().use { socket ->
                socket.tcpNoDelay = true
                socket.soTimeout = 15000
                val input = socket.getInputStream()
                val output = socket.getOutputStream()
                val hello = JSONObject(readBoundedLine(input))
                val supplied = hello.optString("token", "").toByteArray(Charsets.UTF_8)
                val expected = token.toByteArray(Charsets.UTF_8)
                check(hello.optString("type") == "hello" && MessageDigest.isEqual(supplied, expected)) {
                    "Node.js 24 TCP authentication failed."
                }
                writeFrame(output, JSONObject().put("type", "ready"))

                var completed = false
                while (!completed) {
                    val frame = JSONObject(readBoundedLine(input))
                    check(frame.optString("type") == "message") { "Unexpected frame received from Node.js 24." }
                    when (frame.optString("event")) {
                        "node-ready" -> {
                            val message = frame.optJSONObject("message")
                            check(message?.optString("status") == "NODE24_CONNECTED") {
                                "Node.js 24 ready handshake payload was invalid."
                            }
                            writeFrame(
                                output,
                                JSONObject().put("type", "message").put("event", "host-event")
                                    .put("message", JSONObject().put("status", "ANDROID_HOST_CONNECTED"))
                            )
                        }
                        "node-ack" -> {
                            val message = frame.optJSONObject("message")
                            check(message?.optString("status") == "NODE24_ACK_OK") {
                                "Node.js 24 did not acknowledge the Android host response."
                            }
                            result.complete("ANDROID_TCP_BIDIRECTIONAL_OK")
                            completed = true
                        }
                        else -> error("Unexpected Node.js 24 event.")
                    }
                }
            }
        } catch (failure: Throwable) {
            result.completeExceptionally(failure)
        }
    }

    private fun readBoundedLine(input: InputStream): String {
        val output = ByteArrayOutputStream()
        while (true) {
            val value = input.read()
            if (value < 0) error("Node.js 24 disconnected before completing the test.")
            if (value == '\\n'.code) return output.toString(Charsets.UTF_8.name())
            require(output.size() < 2 * 1024 * 1024) { "TCP test frame exceeded 2 MiB." }
            output.write(value)
        }
    }

    private fun writeFrame(writer: OutputStream, frame: JSONObject) {
        val encoded = frame.toString()
        require(encoded.toByteArray(Charsets.UTF_8).size <= 2 * 1024 * 1024) { "TCP test frame exceeded 2 MiB." }
        writer.write(encoded.toByteArray(Charsets.UTF_8))
        writer.write('\\n'.code)
        writer.flush()
    }

    override fun close() {
        try { listener.close() } catch (_: Throwable) {}
    }
}
