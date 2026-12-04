package io.ali.universalconnector.node24bridge

import android.util.Base64
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.WritableMap
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.facebook.react.uimanager.ViewManager
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

private const val MAX_FRAME_BYTES = 2 * 1024 * 1024
private const val RN_EVENT = "ALI_NODE24_TCP_MESSAGE"

/**
 * Experimental loopback-only transport between embedded Node.js 24 and React Native.
 * The listener is explicitly bound to 127.0.0.1 and accepts one authenticated peer.
 */
class Node24TcpBridgeModule(
    reactContext: ReactApplicationContext
) : ReactContextBaseJavaModule(reactContext) {
    private val worker: ExecutorService = Executors.newSingleThreadExecutor()
    private val running = AtomicBoolean(false)
    @Volatile private var server: ServerSocket? = null
    @Volatile private var peer: Socket? = null
    private val writeLock = Any()

    override fun getName(): String = "AliNode24TcpBridge"

    @ReactMethod
    fun startServer(promise: Promise) {
        try {
            worker.execute {
                try {
                    check(running.compareAndSet(false, true)) { "Node 24 TCP bridge is already running." }
                    val secret = ByteArray(32).also { SecureRandom().nextBytes(it) }
                    val listener = ServerSocket(0, 1, InetAddress.getByName("127.0.0.1"))
                    server = listener
                    Thread({ acceptPeer(listener, secret) }, "ali-node24-tcp-accept").apply {
                        isDaemon = true
                        start()
                    }
                    val result = Arguments.createMap().apply {
                        putString("host", "127.0.0.1")
                        putInt("port", listener.localPort)
                        putString("token", Base64.encodeToString(secret, Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING))
                        putInt("maxMessageBytes", MAX_FRAME_BYTES)
                    }
                    promise.resolve(result)
                } catch (error: Throwable) {
                    stopInternal()
                    promise.reject("NODE24_TCP_START_FAILED", error.message, error)
                }
            }
        } catch (error: Throwable) {
            promise.reject("NODE24_TCP_START_FAILED", error.message, error)
        }
    }

    @ReactMethod
    fun sendToNode(jsonFrame: String, promise: Promise) {
        try {
            val bytes = jsonFrame.toByteArray(Charsets.UTF_8)
            require(bytes.size in 1..MAX_FRAME_BYTES) { "Frame exceeds the 2 MiB limit." }
            val frame = JSONObject(jsonFrame)
            require(frame.optString("type") == "message") { "Only message frames are accepted." }
            val socket = peer ?: throw IllegalStateException("Node 24 is not connected.")
            synchronized(writeLock) {
                socket.getOutputStream().apply {
                    write(bytes)
                    write('\n'.code)
                    flush()
                }
            }
            promise.resolve(true)
        } catch (error: Throwable) {
            promise.reject("NODE24_TCP_SEND_FAILED", error.message, error)
        }
    }

    @ReactMethod
    fun stopServer(promise: Promise) {
        stopInternal()
        promise.resolve(true)
    }

    private fun acceptPeer(listener: ServerSocket, expectedToken: ByteArray) {
        try {
            listener.soTimeout = 30000
            val socket = listener.accept()
            socket.tcpNoDelay = true
            socket.soTimeout = 10000
            val hello = JSONObject(readFrame(socket))
            val supplied = hello.optString("token", "").toByteArray(Charsets.UTF_8)
            val expected = Base64.encodeToString(expectedToken, Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING)
                .toByteArray(Charsets.UTF_8)
            if (hello.optString("type") != "hello" || !MessageDigest.isEqual(supplied, expected)) {
                socket.close()
                return
            }
            socket.soTimeout = 0
            peer = socket
            socket.getOutputStream().apply {
                write("{\"type\":\"ready\"}\n".toByteArray(Charsets.UTF_8))
                flush()
            }
            emit("ALI_NODE24_TCP_CONNECTED", Arguments.createMap())
            while (running.get() && !socket.isClosed) {
                val line = readFrame(socket)
                val frame = JSONObject(line)
                require(frame.optString("type") == "message") { "Unsupported TCP bridge frame." }
                val event = frame.optString("event")
                require(event.length in 1..128) { "Invalid event name." }
                emit(RN_EVENT, Arguments.createMap().apply { putString("json", line) })
            }
        } catch (_: Throwable) {
            // Socket teardown is handled in finally; callers receive the disconnect event.
        } finally {
            try { peer?.close() } catch (_: Throwable) {}
            peer = null
            emit("ALI_NODE24_TCP_DISCONNECTED", Arguments.createMap())
            stopInternal()
        }
    }

    private fun readFrame(socket: Socket): String {
        val output = ByteArrayOutputStream()
        val input = socket.getInputStream()
        while (true) {
            val value = input.read()
            if (value < 0) throw IllegalStateException("Node 24 TCP peer disconnected.")
            if (value == '\n'.code) return output.toString(Charsets.UTF_8.name())
            if (output.size() >= MAX_FRAME_BYTES) {
                throw IllegalArgumentException("TCP bridge frame exceeds the 2 MiB limit.")
            }
            output.write(value)
        }
    }

    private fun emit(name: String, payload: WritableMap) {
        if (reactApplicationContext.hasActiveReactInstance()) {
            reactApplicationContext
                .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                .emit(name, payload)
        }
    }

    private fun stopInternal() {
        running.set(false)
        try { peer?.close() } catch (_: Throwable) {}
        try { server?.close() } catch (_: Throwable) {}
        peer = null
        server = null
    }

    override fun invalidate() {
        stopInternal()
        worker.shutdownNow()
        super.invalidate()
    }
}

class Node24TcpBridgePackage : ReactPackage {
    override fun createNativeModules(
        reactContext: ReactApplicationContext
    ): List<NativeModule> = listOf(Node24TcpBridgeModule(reactContext))

    override fun createViewManagers(
        reactContext: ReactApplicationContext
    ): List<ViewManager<*, *>> = emptyList()
}
