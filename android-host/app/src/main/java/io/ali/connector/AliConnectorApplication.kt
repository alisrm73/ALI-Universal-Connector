package io.ali.connector

import android.app.Application
import android.os.Build
import android.util.AtomicFile
import io.ali.universalconnector.androidhost.AndroidHostTcpBridgeServer
import io.ali.universalconnector.node24runtime.Node24RuntimeEngine
import org.json.JSONObject
import java.io.File

/**
 * Owns one app-process Node runtime and its authenticated loopback host bridge.
 * API 23 and non-ARM64 devices retain the native UI and host discovery features,
 * but do not load the API-24/ARM64 Node runtime.
 */
class AliConnectorApplication : Application() {
    @Volatile private var hostBridge: AndroidHostTcpBridgeServer? = null

    override fun onCreate() {
        super.onCreate()
        Thread({ startEmbeddedRuntime() }, "ali-connector-bootstrap").apply {
            isDaemon = true
            start()
        }
    }

    fun executeTool(
        connectorId: String,
        operation: String,
        principalId: String,
        input: Map<String, Any?>
    ): Any? {
        val bridge = hostBridge ?: throw IllegalStateException("المحرك غير متصل حالياً.")
        return bridge.invokeTool(connectorId, operation, principalId, input)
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
            if (started) {
                publishStatus("جاري توصيل المحرك")
            } else {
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
        val resolver = pendingApprovalResolver
        pendingApprovalResolver = null
        pendingOperationApproval = null
        try {
            resolver?.invoke(false)
        } catch (_: Throwable) {
            // A stopped runtime must not retain an unresolved approval.
        }
        try {
            toolCatalogListener?.invoke(emptyList())
        } catch (_: Throwable) {
            // UI listeners cannot prevent bridge shutdown.
        }
        try {
            approvalListener?.invoke(null)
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

        fun resolveOperationApproval(requestId: String, approved: Boolean) {
            val pending = pendingOperationApproval ?: return
            if (pending["requestId"] != requestId) return
            val resolver = pendingApprovalResolver
            pendingApprovalResolver = null
            pendingOperationApproval = null
            resolver?.invoke(approved)
            approvalListener?.invoke(null)
        }

        private fun publishStatus(value: String) {
            runtimeStatusLabel = value
            statusListener?.invoke(value)
        }
    }
}
