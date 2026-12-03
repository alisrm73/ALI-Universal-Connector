package io.ali.universalconnector.androidhost

import android.app.Service
import android.content.Intent
import android.os.Bundle
import android.os.Handler
import android.os.HandlerThread
import android.os.IBinder
import android.os.Message
import android.os.Messenger
import android.os.RemoteException
import org.json.JSONObject

/**
 * Base class for an application that intentionally exposes an MCP endpoint
 * to a trusted connector through the Android Messenger service contract.
 *
 * The application must implement caller identity verification, user consent,
 * operation-level authorization, and its own MCP operation handlers.
 * Nothing is trusted or authorized by this base class automatically.
 */
abstract class AliUniversalConnectorMcpService : Service() {
    private lateinit var worker: HandlerThread
    private lateinit var messenger: Messenger
    private val sessions = LinkedHashMap<String, SessionOwner>()

    private data class SessionOwner(val uid: Int, val serverId: String)

    final override fun onCreate() {
        super.onCreate()
        worker = HandlerThread("AliUniversalConnectorMcpService").apply { start() }
        messenger = Messenger(Handler(worker.looper, ::handleMessage))
    }

    final override fun onBind(intent: Intent?): IBinder = messenger.binder

    final override fun onDestroy() {
        if (::worker.isInitialized) worker.quitSafely()
        super.onDestroy()
    }

    /**
     * Must validate the real Messenger sender UID and the connector's signing
     * certificate against this app's own trust configuration.
     */
    protected abstract fun isTrustedConnector(callingUid: Int): Boolean

    /**
     * Must enforce the user's current consent and the operation's read/write/
     * admin policy for every request, including open and close.
     */
    protected abstract fun isOperationAuthorized(
        callingUid: Int,
        serverId: String,
        action: String,
        payload: JSONObject
    ): Boolean

    /** Create an app-owned MCP session and return a unique opaque session ID. */
    protected abstract fun onOpenMcpSession(
        callingUid: Int,
        serverId: String,
        protocol: String,
        payload: JSONObject
    ): String

    /** Execute one authorized JSON-RPC request in the app-owned session. */
    protected abstract fun onExchangeMcpSession(
        callingUid: Int,
        serverId: String,
        sessionId: String,
        request: JSONObject
    ): JSONObject

    /** Close an app-owned MCP session. */
    protected abstract fun onCloseMcpSession(
        callingUid: Int,
        serverId: String,
        sessionId: String
    )

    private fun handleMessage(message: Message): Boolean {
        val replyTo = message.replyTo ?: return true
        val requestId = message.data?.getString(KEY_REQUEST_ID)
        try {
            require(message.what == REQUEST_MESSAGE) { "Unsupported Messenger message type." }
            require(requestId != null && REQUEST_ID_PATTERN.matches(requestId)) {
                "Missing or invalid requestId."
            }

            // Message.sendingUid is populated by Android for Messenger IPC.
            val callerUid = message.sendingUid
            require(callerUid >= 0) { "Messenger sender UID is unavailable." }
            if (!isTrustedConnector(callerUid)) {
                throw SecurityException("Connector caller is not trusted by this application.")
            }

            val bundle = message.data ?: throw IllegalArgumentException("Request Bundle is missing.")
            val action = bundle.getString(KEY_ACTION)
                ?: throw IllegalArgumentException("Request action is missing.")
            val serverId = bundle.getString(KEY_SERVER_ID)
                ?: throw IllegalArgumentException("serverId is missing.")
            require(SERVER_ID_PATTERN.matches(serverId)) { "Invalid serverId." }

            val payloadText = bundle.getString(KEY_PAYLOAD_JSON)
                ?: throw IllegalArgumentException("payloadJson is missing.")
            require(payloadText.toByteArray(Charsets.UTF_8).size <= MAX_MESSAGE_BYTES) {
                "Request payload exceeds the 2 MiB limit."
            }
            val payload = JSONObject(payloadText)

            if (!isOperationAuthorized(callerUid, serverId, action, payload)) {
                throw SecurityException("The user or operation policy denied this request.")
            }

            val result = when (action) {
                ACTION_OPEN -> openSession(callerUid, serverId, bundle, payload)
                ACTION_EXCHANGE -> exchangeSession(callerUid, serverId, bundle, payload)
                ACTION_CLOSE -> closeSession(callerUid, serverId, bundle)
                else -> throw IllegalArgumentException("Unsupported action.")
            }
            sendReply(replyTo, requestId, true, result, null)
        } catch (error: Throwable) {
            sendReply(
                replyTo,
                requestId?.takeIf { REQUEST_ID_PATTERN.matches(it) } ?: "invalid-request",
                false,
                null,
                error.message?.take(MAX_ERROR_CHARS) ?: "Request rejected."
            )
        }
        return true
    }

    private fun openSession(
        callerUid: Int,
        serverId: String,
        bundle: Bundle,
        payload: JSONObject
    ): JSONObject {
        val protocol = bundle.getString(KEY_PROTOCOL)
            ?: throw IllegalArgumentException("protocol is missing.")
        require(protocol == PROTOCOL_MCP || protocol == PROTOCOL_ALI_QX) {
            "Unsupported MCP protocol."
        }
        require(payload.optString("protocol") == protocol) {
            "Payload protocol does not match the request protocol."
        }
        val sessionId = onOpenMcpSession(callerUid, serverId, protocol, payload)
        require(SESSION_ID_PATTERN.matches(sessionId)) { "Application returned an invalid session ID." }
        check(!sessions.containsKey(sessionId)) { "Application returned a duplicate session ID." }
        sessions[sessionId] = SessionOwner(callerUid, serverId)
        return JSONObject().put("sessionId", sessionId)
    }

    private fun exchangeSession(
        callerUid: Int,
        serverId: String,
        bundle: Bundle,
        payload: JSONObject
    ): JSONObject {
        val sessionId = requireOwnedSession(callerUid, serverId, bundle)
        require(payload.optString("jsonrpc") == "2.0") { "Only JSON-RPC 2.0 requests are accepted." }
        require(payload.has("id") && !payload.isNull("id")) {
            "JSON-RPC request id is required for MCP exchange."
        }
        val response = onExchangeMcpSession(callerUid, serverId, sessionId, payload)
        require(response.optString("jsonrpc") == "2.0") {
            "Application returned an invalid JSON-RPC response."
        }
        require(response.has("id") && response.get("id").toString() == payload.get("id").toString()) {
            "JSON-RPC response id does not match the request."
        }
        require(response.toString().toByteArray(Charsets.UTF_8).size <= MAX_MESSAGE_BYTES) {
            "Response payload exceeds the 2 MiB limit."
        }
        return response
    }

    private fun closeSession(
        callerUid: Int,
        serverId: String,
        bundle: Bundle
    ): JSONObject {
        val sessionId = requireOwnedSession(callerUid, serverId, bundle)
        onCloseMcpSession(callerUid, serverId, sessionId)
        sessions.remove(sessionId)
        return JSONObject()
    }

    private fun requireOwnedSession(
        callerUid: Int,
        serverId: String,
        bundle: Bundle
    ): String {
        val sessionId = bundle.getString(KEY_SESSION_ID)
            ?: throw IllegalArgumentException("sessionId is missing.")
        require(SESSION_ID_PATTERN.matches(sessionId)) { "Invalid sessionId." }
        val owner = sessions[sessionId]
            ?: throw IllegalStateException("MCP session is not open.")
        require(owner.uid == callerUid && owner.serverId == serverId) {
            "MCP session belongs to a different caller or integration."
        }
        return sessionId
    }

    private fun sendReply(
        replyTo: Messenger,
        requestId: String,
        ok: Boolean,
        payload: JSONObject?,
        error: String?
    ) {
        val reply = Message.obtain(null, RESPONSE_MESSAGE)
        reply.data = Bundle().apply {
            putString(KEY_REQUEST_ID, requestId)
            putBoolean(KEY_OK, ok)
            if (ok) putString(KEY_PAYLOAD_JSON, (payload ?: JSONObject()).toString())
            else putString(KEY_ERROR, error ?: "Request rejected.")
        }
        try {
            replyTo.send(reply)
        } catch (_: RemoteException) {
            // The caller may have disconnected; no local operation is retried.
        }
    }

    companion object {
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

        const val ACTION_OPEN = "open"
        const val ACTION_EXCHANGE = "exchange"
        const val ACTION_CLOSE = "close"
        const val PROTOCOL_MCP = "mcp"
        const val PROTOCOL_ALI_QX = "ali-qx"
        const val MAX_MESSAGE_BYTES = 2 * 1024 * 1024
        const val MAX_ERROR_CHARS = 512

        private val REQUEST_ID_PATTERN = Regex("^[A-Za-z0-9._:-]{1,128}$")
        private val SERVER_ID_PATTERN = Regex("^[a-z0-9][a-z0-9._-]{1,127}$")
        private val SESSION_ID_PATTERN = Regex("^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$")
    }
}
