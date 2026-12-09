package io.ali.connector

import android.app.ActivityManager
import android.app.Application
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.content.ComponentName
import android.os.Bundle
import android.os.Handler
import android.os.HandlerThread
import android.os.IBinder
import android.os.Message
import android.os.Messenger
import android.os.Process
import android.os.RemoteException
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import android.os.Build
import android.util.AtomicFile
import io.ali.universalconnector.androidhost.AndroidHostTcpBridgeServer
import io.ali.universalconnector.node24runtime.Node24RuntimeEngine
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/**
 * Owns the Node runtime in the isolated :engine process and proxies UI calls over Messenger.
 * API 23 and non-ARM64 devices retain the native UI and host discovery features,
 * but do not load the API-24/ARM64 Node runtime.
 */
class AliConnectorApplication : Application() {
    @Volatile private var hostBridge: AndroidHostTcpBridgeServer? = null
    private val isEngineProcess by lazy { processName() == "$packageName:engine" }
    private val callbackThread = HandlerThread("ali-connector-ipc-callbacks").apply { start() }
    private val pending = ConcurrentHashMap<String, PendingResponse>()
    @Volatile private var remote: Messenger? = null
    @Volatile private var connected = CountDownLatch(1)
    private var bound = false

    private val callbackMessenger = Messenger(Handler(callbackThread.looper, Handler.Callback { message ->
        when (message.what) {
            AliConnectorEngineService.MSG_RESULT -> {
                val id = message.data.getString(AliConnectorEngineService.KEY_REQUEST_ID)
                if (id != null) pending.remove(id)?.complete(Bundle(message.data))
            }
            AliConnectorEngineService.MSG_EVENT -> {
                connected.countDown()
                applyEngineEvent(message.data)
            }
        }
        true
    }))

    private val connection = object : ServiceConnection {
        override fun onServiceConnected(name: ComponentName, binder: IBinder) {
            remote = Messenger(binder)
            try {
                val register = Message.obtain(null, AliConnectorEngineService.MSG_REGISTER_CLIENT)
                register.data = Bundle().apply {
                    putInt(AliConnectorEngineService.KEY_PROTOCOL_VERSION, AliConnectorEngineService.PROTOCOL_VERSION)
                }
                register.replyTo = callbackMessenger
                remote?.send(register)
            } catch (_: RemoteException) {
                remote = null
            }
        }

        override fun onServiceDisconnected(name: ComponentName) {
            remote = null
            connected = CountDownLatch(1)
            pending.values.forEach { it.fail(IllegalStateException("انقطع اتصال المحرك.")) }
            pending.clear()
        }
    }

    override fun onCreate() {
        super.onCreate()
        if (isEngineProcess) {
            Thread({ startEmbeddedRuntime() }, "ali-connector-bootstrap").apply {
                isDaemon = true
                start()
            }
        } else {
            remoteApprovalResolver = { id, approved ->
                Thread({ sendApprovalResolution(id, approved) }, "ali-connector-approval-ipc").apply {
                    isDaemon = true
                    start()
                }
            }
            bound = bindService(Intent(this, AliConnectorEngineService::class.java), connection, Context.BIND_AUTO_CREATE)
            if (!bound) publishStatus("تعذر الاتصال بخدمة المحرك")
        }
    }

    fun executeTool(
        connectorId: String,
        operation: String,
        principalId: String,
        input: Map<String, Any?>
    ): Any? {
        if (isEngineProcess) {
            val bridge = hostBridge ?: throw IllegalStateException("المحرك غير متصل حالياً.")
            return bridge.invokeTool(connectorId, operation, principalId, input)
        }
        val json = JSONObject(input).toString()
        require(json.toByteArray(Charsets.UTF_8).size <= AliConnectorEngineService.MAX_MESSAGE_BYTES) {
            "حجم طلب الأداة يتجاوز الحد المسموح."
        }
        val id = UUID.randomUUID().toString()
        val future = PendingResponse()
        pending[id] = future
        try {
            val request = Message.obtain(null, AliConnectorEngineService.MSG_EXECUTE_TOOL)
            request.data = Bundle().apply {
                putString(AliConnectorEngineService.KEY_REQUEST_ID, id)
                putString(AliConnectorEngineService.KEY_CONNECTOR_ID, connectorId)
                putString(AliConnectorEngineService.KEY_OPERATION_ID, operation)
                putString(AliConnectorEngineService.KEY_PRINCIPAL_ID, principalId)
                putString(AliConnectorEngineService.KEY_INPUT_JSON, json)
            }
            request.replyTo = callbackMessenger
            awaitRemote().send(request)
            val response = future.await()
            if (!response.getBoolean(AliConnectorEngineService.KEY_OK, false)) {
                throw IllegalStateException(response.getString(AliConnectorEngineService.KEY_ERROR) ?: "تعذر تنفيذ الأداة.")
            }
            val result = response.getString(AliConnectorEngineService.KEY_RESULT_JSON)
                ?: throw IllegalStateException("استجابة المحرك فارغة.")
            return fromJson(JSONObject(result).opt("value"))
        } finally {
            pending.remove(id)
        }
    }

    private class PendingResponse {
        private val latch = CountDownLatch(1)
        @Volatile private var value: Bundle? = null
        @Volatile private var failure: Throwable? = null

        fun complete(result: Bundle) {
            value = result
            latch.countDown()
        }

        fun fail(error: Throwable) {
            failure = error
            latch.countDown()
        }

        fun await(): Bundle {
            if (!latch.await(90, TimeUnit.SECONDS)) {
                throw IllegalStateException("انتهت مهلة استجابة المحرك.")
            }
            failure?.let { throw it }
            return value ?: throw IllegalStateException("لم تصل استجابة من المحرك.")
        }
    }

    fun callEngineStorage(
        action: String,
        payload: Map<String, Any?> = emptyMap(),
        secret: ByteArray? = null
    ): Any? {
        check(!isEngineProcess) { "Storage proxy is only available from the UI process." }
        require(action.isNotBlank() && action.length <= 64) { "Invalid engine storage action." }
        val json = JSONObject(payload).toString()
        val requestBytes = json.toByteArray(Charsets.UTF_8).size + (secret?.size ?: 0)
        require(requestBytes <= AliConnectorEngineService.MAX_MESSAGE_BYTES) {
            "Storage request exceeds the IPC size limit."
        }
        require(secret == null || secret.size <= AliConnectorEngineService.MAX_SECRET_BYTES) {
            "Credential exceeds the IPC size limit."
        }
        val id = UUID.randomUUID().toString()
        val response = PendingResponse()
        pending[id] = response
        val secretCopy = secret?.copyOf()
        try {
            val request = Message.obtain(null, AliConnectorEngineService.MSG_STORAGE_REQUEST)
            request.data = Bundle().apply {
                putString(AliConnectorEngineService.KEY_REQUEST_ID, id)
                putString(AliConnectorEngineService.KEY_STORAGE_ACTION, action)
                putString(AliConnectorEngineService.KEY_STORAGE_JSON, json)
                if (secretCopy != null) putByteArray(AliConnectorEngineService.KEY_SECRET, secretCopy)
            }
            request.replyTo = callbackMessenger
            awaitRemote().send(request)
            val result = response.await()
            if (!result.getBoolean(AliConnectorEngineService.KEY_OK, false)) {
                throw IllegalStateException(result.getString(AliConnectorEngineService.KEY_ERROR) ?: "Storage request failed.")
            }
            val resultJson = result.getString(AliConnectorEngineService.KEY_RESULT_JSON)
                ?: throw IllegalStateException("Storage response is empty.")
            return fromJson(JSONObject(resultJson).opt("value"))
        } finally {
            secretCopy?.fill(0)
            pending.remove(id)
        }
    }

    private fun sendApprovalResolution(id: String, approved: Boolean) {
        try {
            val request = Message.obtain(null, AliConnectorEngineService.MSG_RESOLVE_APPROVAL)
            request.data = Bundle().apply {
                putString(AliConnectorEngineService.KEY_REQUEST_ID, id)
                putBoolean(AliConnectorEngineService.KEY_APPROVED, approved)
            }
            awaitRemote().send(request)
        } catch (_: Throwable) {
            // Expired approvals are denied by the engine.
        }
    }

    private fun awaitRemote(): Messenger {
        if (!connected.await(20, TimeUnit.SECONDS)) throw IllegalStateException("خدمة المحرك المستقلة لم تستجب.")
        return remote ?: throw IllegalStateException("خدمة المحرك غير متاحة.")
    }

    private fun applyEngineEvent(data: Bundle) {
        when (data.getString(AliConnectorEngineService.KEY_EVENT_TYPE)) {
            AliConnectorEngineService.EVENT_STATUS -> {
                val value = data.getString(AliConnectorEngineService.KEY_PAYLOAD_JSON) ?: return
                runtimeStatusLabel = value
                statusListener?.invoke(value)
            }
            AliConnectorEngineService.EVENT_CATALOG -> {
                val array = JSONArray(data.getString(AliConnectorEngineService.KEY_PAYLOAD_JSON) ?: "[]")
                runtimeToolCatalog = (0 until array.length()).mapNotNull { i ->
                    array.optJSONObject(i)?.let(::toMap)
                }
                toolCatalogListener?.invoke(runtimeToolCatalog)
            }
            AliConnectorEngineService.EVENT_APPROVAL -> {
                pendingOperationApproval = data.getString(AliConnectorEngineService.KEY_PAYLOAD_JSON)
                    ?.let { toMap(JSONObject(it)) }
                approvalListener?.invoke(pendingOperationApproval)
            }
            AliConnectorEngineService.EVENT_ACTIVITY -> activityListener?.invoke()
        }
    }

    private fun processName(): String {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) return Application.getProcessName()
        val manager = getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
        return manager.runningAppProcesses?.firstOrNull { it.pid == Process.myPid() }?.processName ?: packageName
    }

    private fun toMap(json: JSONObject): Map<String, Any?> =
        json.keys().asSequence().associateWith { key -> fromJson(json.get(key)) }

    private fun fromJson(value: Any?): Any? = when (value) {
        JSONObject.NULL -> null
        is JSONObject -> toMap(value)
        is JSONArray -> (0 until value.length()).map { fromJson(value.get(it)) }
        else -> value
    }

    private fun startEmbeddedRuntime() {
        if (Build.VERSION.SDK_INT < 24 || Build.SUPPORTED_ABIS.none { it == "arm64-v8a" }) {
            publishStatus("المحرك غير متاح على هذا الجهاز")
            return
        }

        val bridge = AndroidHostTcpBridgeServer(
            this,
            onActivityEvent = ::onActivityEvent,
            onOperationApprovalRequested = ::onOperationApprovalRequested,
            onRuntimeStatusChanged = ::onRuntimeStatusChanged
        )
        try {
            hostBridge = bridge
            val endpoint = bridge.start()
            val engine = Node24RuntimeEngine(this)
            val runtimeDirectory = engine.stageRuntimeAssets()
            val configFile = File(runtimeDirectory, "startup.json")
            writeStartupConfiguration(configFile, endpoint.port, endpoint.token)

            publishStatus("جاري توصيل المحرك")
            val started = engine.start(
                entryScriptRelativePath = "ali-connector-runtime/node24-entry.bundle.mjs",
                extraArguments = listOf(configFile.absolutePath),
                onExit = {
                    markRuntimeUnavailable(bridge, "توقف المحرك")
                },
                onFailure = {
                    markRuntimeUnavailable(bridge, "تعذر تشغيل المحرك")
                }
            )
            if (!started) {
                markRuntimeUnavailable(bridge, "تعذر بدء المحرك")
            }
        } catch (_: Throwable) {
            markRuntimeUnavailable(bridge, "تعذر بدء المحرك")
        }
    }

    private fun markRuntimeUnavailable(
        bridge: AndroidHostTcpBridgeServer,
        status: String
    ) {
        if (hostBridge === bridge) hostBridge = null
        runtimeToolCatalog = emptyList()
        val pendingRequestId = pendingOperationApproval?.get("requestId") as? String
        if (pendingRequestId != null) {
            try {
                resolveOperationApproval(pendingRequestId, approved = false)
            } catch (_: Throwable) {
                // A stopped runtime must not retain an unresolved approval.
            }
        }
        try {
            toolCatalogListener?.invoke(emptyList())
        } catch (_: Throwable) {
            // UI listeners cannot prevent bridge shutdown.
        }
        try {
            publishStatus(status)
        } finally {
            bridge.close()
        }
    }

    private fun writeStartupConfiguration(file: File, port: Int, token: String) {
        val atomicFile = AtomicFile(file)
        var output: java.io.FileOutputStream? = null
        try {
            val stream = atomicFile.startWrite()
            output = stream
            val bytes = JSONObject()
                .put("port", port)
                .put("token", token)
                .toString()
                .toByteArray(Charsets.UTF_8)
            stream.write(bytes)
            stream.fd.sync()
            atomicFile.finishWrite(stream)
            output = null
        } catch (failure: Throwable) {
            output?.let(atomicFile::failWrite)
            throw failure
        }
    }

    private fun onActivityEvent(event: Map<String, Any?>) {
        activityLogStore.record(
            kind = event["kind"] as? String ?: return,
            connectorId = event["connectorId"] as? String ?: return,
            operation = event["operation"] as? String ?: return
        )
        activityListener?.invoke()
    }

    private fun onOperationApprovalRequested(
        approval: Map<String, Any?>,
        respond: (Boolean) -> Unit
    ) {
        publishOperationApproval(approval, respond)
    }

    private fun onRuntimeStatusChanged(status: Map<String, Any?>) {
        val catalog = (status["toolCatalog"] as? List<*>)
            ?.mapNotNull { it as? Map<String, Any?> }
            .orEmpty()
        if (runtimeToolCatalog != catalog) {
            runtimeToolCatalog = catalog
            toolCatalogListener?.invoke(catalog)
        }
        val state = status["state"] as? String
        val approvedServices = (status["approvedServices"] as? Number)?.toInt() ?: 0
        val connectors = (status["connectors"] as? Number)?.toInt() ?: 0
        val tools = (status["tools"] as? Number)?.toInt() ?: 0
        val diagnosticLabel = when (status["diagnostic"] as? String) {
            "network_error" -> "تحقق من الشبكة وعنوان الخدمة"
            "http_error" -> "الخادم ردّ بخطأ HTTP"
            "protocol_error" -> "الخادم لم يستجب ببروتوكول التكامل"
            "invalid_config" -> "راجع إعدادات التكامل المحفوظة"
            "host_bridge_error" -> "تعذرت قراءة إعدادات التكامل"
            "provider_discovery_error" -> "فشل اكتشاف أدوات الخدمة"
            "runtime_sync_error" -> "تعذرت مزامنة التكاملات"
            else -> null
        }
        val baseLabel = when {
            state == "degraded" && connectors > 0 && tools > 0 ->
                "اتصال جزئي • $connectors تكامل • $tools أداة"
            state == "degraded" && connectors > 0 ->
                "اتصال جزئي • $connectors تكامل"
            state != "connected" -> "تعذر تحديث الأدوات"
            approvedServices == 0 -> "المحرك متصل"
            tools > 0 -> "متصل • $tools أداة"
            connectors > 0 -> "الاتصال موثوق"
            else -> "الخدمة موثوقة"
        }
        val label = if (state == "degraded" && diagnosticLabel != null) {
            "$baseLabel • $diagnosticLabel"
        } else {
            baseLabel
        }
        publishStatus(label)
    }

    val activityLogStore by lazy { ActivityLogStore(applicationContext) }

    companion object {
        @Volatile
        var activityListener: (() -> Unit)? = null

        @Volatile
        var runtimeStatusLabel: String = "قيد التجهيز"
            private set

        @Volatile
        var statusListener: ((String) -> Unit)? = null

        @Volatile
        var runtimeToolCatalog: List<Map<String, Any?>> = emptyList()
            private set

        @Volatile
        var toolCatalogListener: ((List<Map<String, Any?>>) -> Unit)? = null

        @Volatile
        var approvalListener: ((Map<String, Any?>?) -> Unit)? = null

        @Volatile
        var pendingOperationApproval: Map<String, Any?>? = null
            private set

        @Volatile
        private var pendingApprovalResolver: ((Boolean) -> Unit)? = null

        private fun publishOperationApproval(approval: Map<String, Any?>, respond: (Boolean) -> Unit) {
            pendingApprovalResolver?.invoke(false)
            pendingOperationApproval = approval
            pendingApprovalResolver = respond
            approvalListener?.invoke(approval)
        }

        @Volatile
        var remoteApprovalResolver: ((String, Boolean) -> Unit)? = null

        fun resolveOperationApproval(requestId: String, approved: Boolean) {
            val pending = pendingOperationApproval
            if (pending != null && pending["requestId"] == requestId) {
                val resolver = pendingApprovalResolver
                pendingApprovalResolver = null
                pendingOperationApproval = null
                if (resolver != null) {
                    resolver.invoke(approved)
                    approvalListener?.invoke(null)
                    return
                }
            }
            remoteApprovalResolver?.invoke(requestId, approved)
        }

        private fun publishStatus(value: String) {
            runtimeStatusLabel = value
            statusListener?.invoke(value)
        }
    }
}
