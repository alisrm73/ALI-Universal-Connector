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
import org.json.JSONArray
import org.json.JSONObject
import java.security.MessageDigest
import java.util.concurrent.CopyOnWriteArraySet

/** Cross-process engine endpoint. Every request is checked against its Binder caller UID. */
class AliConnectorEngineService : Service() {
    private val clients = CopyOnWriteArraySet<Messenger>()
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
            MSG_RESOLVE_APPROVAL -> {
                if (uid != Process.myUid()) {
                    replyError(message.replyTo, message.data.getString(KEY_REQUEST_ID), "Only the connector owner can resolve approvals.")
                    return
                }
                val id = message.data.getString(KEY_REQUEST_ID) ?: return
                AliConnectorApplication.resolveOperationApproval(id, message.data.getBoolean(KEY_APPROVED, false))
            }
            else -> replyError(message.replyTo, message.data.getString(KEY_REQUEST_ID), "Unknown IPC action.")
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
        const val KEY_PROTOCOL_VERSION = "protocolVersion"
        const val KEY_REQUEST_ID = "requestId"
        const val KEY_CONNECTOR_ID = "connectorId"
        const val KEY_OPERATION_ID = "operationId"
        const val KEY_PRINCIPAL_ID = "principalId"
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
        const val QX_PACKAGE = "com.qxstudio.qx_studio"
        const val CERTIFICATE_SHA256 = "7ee3094b8015f47636196cab97a39055ff6e32cb1bde46e889dca7fc66cde01d"
    }
}
