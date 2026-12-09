package io.ali.connector

import android.app.Service
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.HandlerThread
import android.os.IBinder
import android.os.Message
import android.os.Messenger
import android.os.Process
import android.os.RemoteException
import io.ali.universalconnector.androidhost.AndroidOperationPermissionStore
import io.ali.universalconnector.androidhost.AndroidHttpApiConfigStore
import io.ali.universalconnector.androidhost.AndroidMcpHttpConfigStore
import io.ali.universalconnector.androidhost.AndroidKeystoreCredentialProvider
import io.ali.universalconnector.androidhost.AndroidMcpServiceTrustStore
import io.ali.universalconnector.androidhost.AndroidMcpServiceTarget
import org.json.JSONArray
import org.json.JSONObject
import java.security.MessageDigest
import java.util.concurrent.CopyOnWriteArraySet

/** Cross-process engine endpoint. Every request is checked against its Binder caller UID. */
class AliConnectorEngineService : Service() {
    private val clients = CopyOnWriteArraySet<Messenger>()
    private val permissionStore by lazy { AndroidOperationPermissionStore(this) }
    private val httpApiStore by lazy { AndroidHttpApiConfigStore(this) }
    private val mcpHttpStore by lazy { AndroidMcpHttpConfigStore(this) }
    private val credentialProvider by lazy { AndroidKeystoreCredentialProvider(this) }
    private val mcpTrustStore by lazy { AndroidMcpServiceTrustStore(this) }
    private val workerThread = HandlerThread("ali-connector-engine-requests").apply { start() }
    private val worker by lazy { Handler(workerThread.looper) }
    private val endpoint by lazy {
        Messenger(Handler(mainLooper, Handler.Callback { message ->
            handle(message)
            true
        }))
    }

    override fun onCreate() {
        super.onCreate()
        AliConnectorApplication.statusListener = { emit(EVENT_STATUS, it) }
        AliConnectorApplication.toolCatalogListener = { items ->
            emit(EVENT_CATALOG, JSONArray().apply { items.forEach { put(JSONObject(it)) } }.toString())
        }
        AliConnectorApplication.activityListener = { emit(EVENT_ACTIVITY, null) }
        AliConnectorApplication.approvalListener = { item ->
            emit(EVENT_APPROVAL, item?.let { JSONObject(it).toString() })
        }
    }

    override fun onBind(intent: Intent?): IBinder = endpoint.binder

    private fun handle(message: Message) {
        val uid = message.sendingUid
        if (!trusted(uid)) {
            replyError(message.replyTo, message.data.getString(KEY_REQUEST_ID), "Caller identity is not trusted.")
            return
        }
        when (message.what) {
            MSG_REGISTER_CLIENT -> {
                val target = message.replyTo ?: return
                if (message.data.getInt(KEY_PROTOCOL_VERSION, 0) != PROTOCOL_VERSION) {
                    replyError(target, null, "Unsupported IPC protocol version.")
                    return
                }
                clients.add(target)
                snapshot(target)
            }
            MSG_UNREGISTER_CLIENT -> message.replyTo?.let { clients.remove(it) }
            MSG_EXECUTE_TOOL -> {
                val target = message.replyTo ?: return
                val id = message.data.getString(KEY_REQUEST_ID) ?: return
                val connector = message.data.getString(KEY_CONNECTOR_ID).orEmpty()
                val operation = message.data.getString(KEY_OPERATION_ID).orEmpty()
                val principal = message.data.getString(KEY_PRINCIPAL_ID) ?: "user:default"
                val inputJson = message.data.getString(KEY_INPUT_JSON) ?: "{}"
                if (target !in clients || id.length > 128 || connector.isBlank() || connector.length > 128 ||
                    operation.isBlank() || operation.length > 128 || principal != "user:default" ||
                    inputJson.toByteArray(Charsets.UTF_8).size > MAX_MESSAGE_BYTES
                ) {
                    replyError(target, id, "Invalid or oversized tool request.")
                    return
                }
                worker.post {
                    try {
                        val input = toMap(JSONObject(inputJson))
                        val result = (application as AliConnectorApplication)
                            .executeTool(connector, operation, "user:default", input)
                        val json = JSONObject().put("value", result).toString()
                        require(json.toByteArray(Charsets.UTF_8).size <= MAX_MESSAGE_BYTES) {
                            "Tool result exceeds the IPC size limit."
                        }
                        replySuccess(target, id, json)
                    } catch (failure: Throwable) {
                        replyError(target, id, failure.message ?: "Tool execution failed.")
                    }
                }
            }
            MSG_STORAGE_REQUEST -> {
                if (uid != Process.myUid()) {
                    replyError(message.replyTo, message.data.getString(KEY_REQUEST_ID), "Only the connector owner can change storage or permissions.")
                    return
                }
                val target = message.replyTo ?: return
                val id = message.data.getString(KEY_REQUEST_ID) ?: return
                val action = message.data.getString(KEY_STORAGE_ACTION).orEmpty()
                val raw = message.data.getString(KEY_STORAGE_JSON) ?: "{}"
                val receivedSecret = message.data.getByteArray(KEY_SECRET)
                val secret = receivedSecret?.clone()
                receivedSecret?.fill(0)
                if (target !in clients || id.length > 128 || action.isBlank() || action.length > 64 ||
                    raw.toByteArray(Charsets.UTF_8).size + (secret?.size ?: 0) > MAX_MESSAGE_BYTES ||
                    (secret?.size ?: 0) > MAX_SECRET_BYTES
                ) {
                    secret?.fill(0)
                    replyError(target, id, "Invalid or oversized storage request.")
                    return
                }
                worker.post {
                    try {
                        val result = performStorageAction(action, JSONObject(raw), secret)
                        val json = JSONObject().put("value", result).toString()
                        require(json.toByteArray(Charsets.UTF_8).size <= MAX_MESSAGE_BYTES) {
                            "Storage result exceeds the IPC size limit."
                        }
                        replySuccess(target, id, json)
                    } catch (failure: Throwable) {
                        replyError(target, id, failure.message ?: "Storage request failed.")
                    } finally {
                        secret?.fill(0)
                    }
                }
            }
            MSG_RESOLVE_APPROVAL -> {
                val target = message.replyTo ?: return
                val id = message.data.getString(KEY_REQUEST_ID)
                if (target !in clients || id.isNullOrBlank() || id.length > 128) {
                    replyError(target, id, "Invalid approval response.")
                    return
                }
                // The caller has already passed trusted(uid): the connector owner or
                // the pinned QX package. Storage and credential actions remain owner-only.
                AliConnectorApplication.resolveOperationApproval(id, message.data.getBoolean(KEY_APPROVED, false))
            }
            else -> replyError(message.replyTo, message.data.getString(KEY_REQUEST_ID), "Unknown IPC action.")
        }
    }

    private fun performStorageAction(action: String, data: JSONObject, secret: ByteArray?): Any? {
        fun text(key: String): String = data.getString(key)
        fun apiProfile(profile: AndroidHttpApiConfigStore.Profile): Map<String, Any?> = mapOf(
            "id" to profile.id, "name" to profile.name, "host" to profile.host,
            "hasBearerAuth" to profile.hasBearerAuth
        )
        fun mcpProfile(profile: AndroidMcpHttpConfigStore.Profile): Map<String, Any?> = mapOf(
            "id" to profile.id, "name" to profile.name, "host" to profile.host,
            "url" to profile.url, "hasBearerAuth" to profile.hasBearerAuth
        )
        return when (action) {
            "http_api.approve" -> apiProfile(httpApiStore.approve(text("definition")))
            "http_api.list" -> httpApiStore.list().map(::apiProfile)
            "http_api.revoke" -> { httpApiStore.revoke(text("id")); true }
            "http_api.set_bearer" -> { httpApiStore.setBearerAuth(text("id")); true }
            "http_api.clear_bearer" -> { httpApiStore.clearBearerAuth(text("id")); true }
            "mcp_http.approve" -> mcpProfile(mcpHttpStore.approve(text("definition")))
            "mcp_http.list" -> mcpHttpStore.list().map(::mcpProfile)
            "mcp_http.revoke" -> { mcpHttpStore.revoke(text("id")); true }
            "mcp_http.set_bearer" -> { mcpHttpStore.setBearerAuth(text("id")); true }
            "mcp_http.clear_bearer" -> { mcpHttpStore.clearBearerAuth(text("id")); true }
            "permission.has" -> permissionStore.has(text("principalId"), text("connectorId"), text("operation"))
            "permission.grant" -> { permissionStore.grant(text("principalId"), text("connectorId"), text("operation")); true }
            "permission.revoke" -> { permissionStore.revoke(text("principalId"), text("connectorId"), text("operation")); true }
            "permission.revoke_connector" -> { permissionStore.revokeConnector(text("connectorId")); true }
            "permission.list" -> permissionStore.list().map {
                mapOf("principalId" to it.principalId, "connectorId" to it.connectorId,
                    "operation" to it.operation, "grantedAt" to it.grantedAt)
            }
            "credential.store" -> {
                val bytes = secret ?: throw IllegalArgumentException("Credential bytes are missing.")
                credentialProvider.store(text("reference"), text("principalId"), text("connectorId"), bytes)
                true
            }
            "credential.delete" -> {
                credentialProvider.delete(text("reference"), text("principalId"), text("connectorId"))
                true
            }
            "mcp_trust.inspect" -> {
                val candidate = mcpTrustStore.inspectCandidate(
                    text("serverId"), text("protocol"), text("packageName"), text("serviceClassName")
                )
                mapOf(
                    "serverId" to candidate.serverId,
                    "protocol" to candidate.protocol,
                    "packageName" to candidate.packageName,
                    "serviceClassName" to candidate.serviceClassName,
                    "signingCertificateSha256" to candidate.signingCertificateSha256
                )
            }
            "mcp_trust.approve" -> {
                mcpTrustStore.approve(
                    AndroidMcpServiceTrustStore.ApprovalCandidate(
                        text("serverId"), text("protocol"), text("packageName"),
                        text("serviceClassName"), text("signingCertificateSha256")
                    )
                )
                true
            }
            "mcp_trust.revoke" -> {
                mcpTrustStore.revoke(text("serverId"), text("protocol"))
                true
            }
            "mcp_trust.resolve" -> mcpTrustStore.resolve(text("serverId"), text("protocol"))?.let {
                mapOf(
                    "packageName" to it.packageName,
                    "serviceClassName" to it.serviceClassName,
                    "signingCertificateSha256" to it.signingCertificateSha256
                )
            }
            "activity.record" -> {
                (application as AliConnectorApplication).activityLogStore.record(
                    text("kind"), text("connectorId"), text("operation")
                )
                emit(EVENT_ACTIVITY, null)
                true
            }
            "activity.list" -> (application as AliConnectorApplication).activityLogStore.list(
                data.optInt("limit", 50).coerceIn(1, 50)
            ).map {
                mapOf("kind" to it.kind, "connectorId" to it.connectorId,
                    "operation" to it.operation, "timestamp" to it.timestamp)
            }
            else -> throw IllegalArgumentException("Unknown engine storage action.")
        }
    }

    private fun snapshot(target: Messenger) {
        emit(target, EVENT_STATUS, AliConnectorApplication.runtimeStatusLabel)
        emit(target, EVENT_CATALOG, JSONArray().apply {
            AliConnectorApplication.runtimeToolCatalog.forEach { put(JSONObject(it)) }
        }.toString())
        emit(target, EVENT_APPROVAL, AliConnectorApplication.pendingOperationApproval?.let { JSONObject(it).toString() })
        emit(target, EVENT_ACTIVITY, null)
    }

    private fun emit(type: String, payload: String?) = clients.forEach { emit(it, type, payload) }

    private fun emit(target: Messenger, type: String, payload: String?) {
        val message = Message.obtain(null, MSG_EVENT)
        message.data = Bundle().apply {
            putString(KEY_EVENT_TYPE, type)
            if (payload != null) putString(KEY_PAYLOAD_JSON, payload)
        }
        try { target.send(message) } catch (_: RemoteException) { clients.remove(target) }
    }

    private fun replySuccess(target: Messenger, id: String, json: String) {
        val message = Message.obtain(null, MSG_RESULT)
        message.data = Bundle().apply {
            putString(KEY_REQUEST_ID, id)
            putBoolean(KEY_OK, true)
            putString(KEY_RESULT_JSON, json)
        }
        try { target.send(message) } catch (_: RemoteException) { clients.remove(target) }
    }

    private fun replyError(target: Messenger?, id: String?, error: String) {
        target ?: return
        val message = Message.obtain(null, MSG_RESULT)
        message.data = Bundle().apply {
            if (id != null) putString(KEY_REQUEST_ID, id)
            putBoolean(KEY_OK, false)
            putString(KEY_ERROR, error.take(2048))
        }
        try { target.send(message) } catch (_: RemoteException) { clients.remove(target) }
    }

    private fun trusted(uid: Int): Boolean {
        if (uid == Process.myUid()) return true
        val names = packageManager.getPackagesForUid(uid) ?: return false
        if (names.size != 1 || names[0] != QX_PACKAGE) return false
        val digest = CERTIFICATE_SHA256.chunked(2).map { it.toInt(16).toByte() }.toByteArray()
        return try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                packageManager.hasSigningCertificate(QX_PACKAGE, digest, PackageManager.CERT_INPUT_SHA256)
            } else {
                @Suppress("DEPRECATION")
                val info = packageManager.getPackageInfo(QX_PACKAGE, PackageManager.GET_SIGNATURES)
                @Suppress("DEPRECATION")
                info.signatures.orEmpty().any {
                    MessageDigest.getInstance("SHA-256").digest(it.toByteArray()).contentEquals(digest)
                }
            }
        } catch (_: Throwable) { false }
    }

    private fun toMap(json: JSONObject): Map<String, Any?> =
        json.keys().asSequence().associateWith { key -> fromJson(json.get(key)) }

    private fun fromJson(value: Any?): Any? = when (value) {
        JSONObject.NULL -> null
        is JSONObject -> toMap(value)
        is JSONArray -> (0 until value.length()).map { fromJson(value.get(it)) }
        else -> value
    }

    override fun onDestroy() {
        AliConnectorApplication.statusListener = null
        AliConnectorApplication.toolCatalogListener = null
        AliConnectorApplication.activityListener = null
        AliConnectorApplication.approvalListener = null
        workerThread.quitSafely()
        clients.clear()
        super.onDestroy()
    }

    companion object {
        const val PROTOCOL_VERSION = 1
        const val MSG_REGISTER_CLIENT = 1
        const val MSG_UNREGISTER_CLIENT = 2
        const val MSG_EXECUTE_TOOL = 3
        const val MSG_RESOLVE_APPROVAL = 4
        const val MSG_EVENT = 5
        const val MSG_RESULT = 6
        const val MSG_STORAGE_REQUEST = 7
        const val KEY_PROTOCOL_VERSION = "protocolVersion"
        const val KEY_REQUEST_ID = "requestId"
        const val KEY_CONNECTOR_ID = "connectorId"
        const val KEY_OPERATION_ID = "operationId"
        const val KEY_PRINCIPAL_ID = "principalId"
        const val KEY_STORAGE_ACTION = "storageAction"
        const val KEY_STORAGE_JSON = "storageJson"
        const val KEY_SECRET = "secret"
        const val KEY_INPUT_JSON = "inputJson"
        const val KEY_APPROVED = "approved"
        const val KEY_OK = "ok"
        const val KEY_ERROR = "error"
        const val KEY_RESULT_JSON = "resultJson"
        const val KEY_EVENT_TYPE = "eventType"
        const val KEY_PAYLOAD_JSON = "payloadJson"
        const val EVENT_STATUS = "status"
        const val EVENT_CATALOG = "catalog"
        const val EVENT_APPROVAL = "approval"
        const val EVENT_ACTIVITY = "activity"
        const val MAX_MESSAGE_BYTES = 512 * 1024
        const val MAX_SECRET_BYTES = 512 * 1024
        const val QX_PACKAGE = "com.qxstudio.qx_studio"
        const val CERTIFICATE_SHA256 = "af50011946512e505f48ccffdc285cf9bab1b970ea44b6620b89cbbffb620502"
    }
}
