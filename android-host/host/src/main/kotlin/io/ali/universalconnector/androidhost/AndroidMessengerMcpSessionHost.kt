package io.ali.universalconnector.androidhost

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.content.pm.PackageManager
import android.content.pm.Signature
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.Message
import android.os.Messenger
import android.os.RemoteException
import org.json.JSONArray
import org.json.JSONObject
import java.security.MessageDigest
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/**
 * A service target must come from host-controlled trust configuration, never
 * directly from an unverified application declaration.
 */
data class AndroidMcpServiceTarget(
    val packageName: String,
    val serviceClassName: String,
    /** SHA-256 digest of the target application's signing certificate, lowercase hex. */
    val signingCertificateSha256: String
)

fun interface AndroidMcpServiceTargetResolver {
    fun resolve(serverId: String, protocol: String): AndroidMcpServiceTarget?
}

/**
 * Cross-application MCP transport using an explicit Android bound Service and
 * Messenger IPC. The resolver is the host application's allowlist/trust gate.
 *
 * Remote service wire contract:
 * request Message.what=1, data keys "action", "serverId", "protocol",
 * "sessionId", "payloadJson"; replyTo is the client's Messenger.
 * response Message.what=2, data keys "ok", "payloadJson", "error".
 */
class AndroidMessengerMcpSessionHost(
    context: Context,
    private val targetResolver: AndroidMcpServiceTargetResolver,
    private val timeoutMs: Long = DEFAULT_TIMEOUT_MS
) : AndroidMcpSessionHost {
    private val appContext = context.applicationContext
    private val packageManager = appContext.packageManager
    private val sessions = ConcurrentHashMap<String, BoundSession>()

    init {
        require(timeoutMs in 100L..120_000L) { "timeoutMs must be between 100 and 120000." }
    }

    override fun openSession(serverId: String, protocol: String): Map<String, Any?> {
        require(validServerId(serverId)) { "Invalid Android integration server ID." }
        require(protocol == "mcp" || protocol == "ali-qx") { "Unsupported MCP protocol." }
        val target = targetResolver.resolve(serverId, protocol)
            ?: throw SecurityException("No trusted Android MCP service is configured for this integration.")
        verifyTarget(target)

        val connection = BoundSession(target, serverId, protocol)
        connection.bind()
        try {
            val response = connection.request(
                ACTION_OPEN,
                serverId,
                protocol,
                null,
                mapOf("protocol" to protocol)
            )
            val sessionId = response["sessionId"] as? String
                ?: throw IllegalStateException("Android MCP service did not return a sessionId.")
            require(validSessionId(sessionId)) { "Android MCP service returned an invalid sessionId." }
            val existing = sessions.putIfAbsent(sessionId, connection)
            check(existing == null) { "Android MCP service returned a duplicate sessionId." }
            return mapOf("sessionId" to sessionId, "serverId" to serverId, "protocol" to protocol)
        } catch (error: Throwable) {
            connection.unbind()
            throw error
        }
    }

    override fun exchange(
        serverId: String,
        sessionId: String,
        request: Map<String, Any?>
    ): Map<String, Any?> {
        require(validServerId(serverId)) { "Invalid Android integration server ID." }
        require(validSessionId(sessionId)) { "Invalid Android MCP session ID." }
        require(request["jsonrpc"] == "2.0") { "Only JSON-RPC 2.0 requests are accepted." }
        val session = sessions[sessionId]
            ?: throw IllegalStateException("Android MCP session is not open.")
        require(session.serverId == serverId) { "Android MCP session belongs to a different integration." }
        val currentTarget = targetResolver.resolve(serverId, session.protocol)
            ?: throw SecurityException("Android MCP service trust was revoked.")
        require(currentTarget == session.target) {
            "Android MCP service identity changed during the session."
        }
        verifyTarget(currentTarget)
        val response = session.request(ACTION_EXCHANGE, serverId, null, sessionId, request)
        require(response["jsonrpc"] == "2.0") { "Android MCP service returned an invalid JSON-RPC response." }
        return response
    }

    override fun closeSession(serverId: String, sessionId: String) {
        require(validServerId(serverId)) { "Invalid Android integration server ID." }
        require(validSessionId(sessionId)) { "Invalid Android MCP session ID." }
        val session = sessions[sessionId]
            ?: throw IllegalStateException("Android MCP session is not open.")
        require(session.serverId == serverId) { "Android MCP session belongs to a different integration." }
        check(sessions.remove(sessionId, session)) { "Android MCP session is already closing." }
        try {
            session.request(ACTION_CLOSE, serverId, null, sessionId, emptyMap())
        } finally {
            session.unbind()
        }
    }

    private fun verifyTarget(target: AndroidMcpServiceTarget) {
        require(target.packageName.matches(Regex("^[A-Za-z0-9_]+(\\.[A-Za-z0-9_]+)+$"))) {
            "Invalid target package name."
        }
        require(target.serviceClassName.isNotBlank() && target.serviceClassName.length <= 256) {
            "Invalid target service class name."
        }
        require(target.signingCertificateSha256.matches(Regex("^[a-fA-F0-9]{64}$"))) {
            "A pinned SHA-256 signing certificate is required."
        }

        val component = ComponentName(target.packageName, target.serviceClassName)
        val info = try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                packageManager.getServiceInfo(
                    component,
                    PackageManager.ComponentInfoFlags.of(0L)
                )
            } else {
                @Suppress("DEPRECATION")
                packageManager.getServiceInfo(component, 0)
            }
        } catch (error: PackageManager.NameNotFoundException) {
            throw IllegalStateException("The declared Android MCP service is not installed.", error)
        }
        require(info.enabled && info.applicationInfo.enabled) { "Android MCP service is disabled." }
        require(info.exported) { "Android MCP service is not exported for cross-app binding." }
        require(info.packageName == target.packageName) { "Resolved Android service package mismatch." }

        val digest = target.signingCertificateSha256.lowercase()
        val trusted = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            packageManager.hasSigningCertificate(
                target.packageName,
                digest.chunked(2).map { it.toInt(16).toByte() }.toByteArray(),
                PackageManager.CERT_INPUT_SHA256
            )
        } else {
            @Suppress("DEPRECATION")
            val packageInfo = packageManager.getPackageInfo(
                target.packageName,
                PackageManager.GET_SIGNATURES
            )
            packageInfo.signatures.orEmpty().any { signature ->
                sha256(signature).equals(digest, ignoreCase = true)
            }
        }
        if (!trusted) throw SecurityException("Android MCP service signing certificate is not trusted.")
    }

    private inner class BoundSession(val target: AndroidMcpServiceTarget, val serverId: String, val protocol: String) {
        private val connected = CountDownLatch(1)
        @Volatile private var remote: Messenger? = null
        @Volatile private var connectionError: Throwable? = null
        @Volatile private var bound = false

        private val serviceConnection = object : ServiceConnection {
            override fun onServiceConnected(name: ComponentName, binder: android.os.IBinder) {
                remote = Messenger(binder)
                connected.countDown()
            }

            override fun onServiceDisconnected(name: ComponentName) {
                remote = null
                connectionError = IllegalStateException("Android MCP service disconnected.")
                connected.countDown()
            }

            override fun onBindingDied(name: ComponentName) {
                remote = null
                connectionError = IllegalStateException("Android MCP service binding died.")
                connected.countDown()
            }

            override fun onNullBinding(name: ComponentName) {
                connectionError = IllegalStateException("Android MCP service returned a null binding.")
                connected.countDown()
            }
        }

        fun bind() {
            val intent = Intent().setComponent(
                ComponentName(target.packageName, target.serviceClassName)
            )
            bound = try {
                appContext.bindService(intent, serviceConnection, Context.BIND_AUTO_CREATE)
            } catch (error: SecurityException) {
                throw SecurityException("Android denied access to the declared MCP service.", error)
            }
            if (!bound) throw IllegalStateException("Android refused to bind the declared MCP service.")
            if (!connected.await(timeoutMs, TimeUnit.MILLISECONDS)) {
                unbind()
                throw IllegalStateException("Timed out while binding the Android MCP service.")
            }
            connectionError?.let { unbind(); throw it }
            if (remote == null) {
                unbind()
                throw IllegalStateException("Android MCP service did not provide a Messenger binder.")
            }
        }

        fun request(
            action: String,
            serverId: String,
            protocol: String?,
            sessionId: String?,
            payload: Map<String, Any?>
        ): Map<String, Any?> {
            val targetMessenger = remote
                ?: throw IllegalStateException("Android MCP service is not connected.")
            val latch = CountDownLatch(1)
            val response = VolatileBox<Bundle?>(null)
            val requestId = UUID.randomUUID().toString()
            val replyMessenger = Messenger(Handler(Looper.getMainLooper()) { message ->
                if (message.what == RESPONSE_MESSAGE &&
                    message.data.getString(KEY_REQUEST_ID) == requestId
                ) {
                    response.value = Bundle(message.data)
                    latch.countDown()
                }
                true
            })
            val payloadJson = JSONObject(payload).toString()
            require(payloadJson.toByteArray(Charsets.UTF_8).size <= MAX_MESSAGE_BYTES) {
                "Android MCP request exceeds the 2 MiB limit."
            }
            val message = Message.obtain(null, REQUEST_MESSAGE)
            message.data = Bundle().apply {
                putString(KEY_REQUEST_ID, requestId)
                putString(KEY_ACTION, action)
                putString(KEY_SERVER_ID, serverId)
                putString(KEY_PROTOCOL, protocol)
                putString(KEY_SESSION_ID, sessionId)
                putString(KEY_PAYLOAD_JSON, payloadJson)
            }
            message.replyTo = replyMessenger
            try {
                targetMessenger.send(message)
            } catch (error: RemoteException) {
                throw IllegalStateException("Could not send a request to the Android MCP service.", error)
            }
            if (!latch.await(timeoutMs, TimeUnit.MILLISECONDS)) {
                throw IllegalStateException("Android MCP service request timed out.")
            }
            val result = response.value ?: throw IllegalStateException("Android MCP service returned no response.")
            if (!result.getBoolean(KEY_OK, false)) {
                throw IllegalStateException(result.getString(KEY_ERROR) ?: "Android MCP service rejected the request.")
            }
            val responseJson = result.getString(KEY_PAYLOAD_JSON)
                ?: throw IllegalStateException("Android MCP service response is missing payloadJson.")
            require(responseJson.toByteArray(Charsets.UTF_8).size <= MAX_MESSAGE_BYTES) {
                "Android MCP response exceeds the 2 MiB limit."
            }
            return jsonObjectToMap(JSONObject(responseJson))
        }

        fun unbind() {
            if (!bound) return
            bound = false
            try {
                appContext.unbindService(serviceConnection)
            } catch (_: IllegalArgumentException) {
                // Already unbound by Android after a binding failure.
            }
            remote = null
        }
    }

    private class VolatileBox<T>(@Volatile var value: T)

    companion object {
        const val ACTION_OPEN = "open"
        const val ACTION_EXCHANGE = "exchange"
        const val ACTION_CLOSE = "close"
        const val REQUEST_MESSAGE = 1
        const val RESPONSE_MESSAGE = 2
        const val KEY_REQUEST_ID = "requestId"
        const val KEY_ACTION = "action"
        const val KEY_SERVER_ID = "serverId"
        const val KEY_PROTOCOL = "protocol"
        const val KEY_SESSION_ID = "sessionId"
        const val KEY_PAYLOAD_JSON = "payloadJson"
        const val KEY_OK = "ok"
        const val KEY_ERROR = "error"
        const val MAX_MESSAGE_BYTES = 2 * 1024 * 1024
        const val DEFAULT_TIMEOUT_MS = 15_000L

        private fun validServerId(value: String): Boolean =
            value.matches(Regex("^[a-z0-9][a-z0-9._-]{1,127}$"))

        private fun validSessionId(value: String): Boolean =
            value.matches(Regex("^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$"))

        private fun sha256(signature: Signature): String =
            MessageDigest.getInstance("SHA-256").digest(signature.toByteArray())
                .joinToString("") { "%02x".format(it) }

        private fun jsonObjectToMap(json: JSONObject): Map<String, Any?> =
            json.keys().asSequence().associateWith { key -> jsonValue(json.get(key)) }

        private fun jsonValue(value: Any?): Any? = when (value) {
            JSONObject.NULL -> null
            is JSONObject -> jsonObjectToMap(value)
            is JSONArray -> (0 until value.length()).map { jsonValue(value.get(it)) }
            else -> value
        }
    }
}
