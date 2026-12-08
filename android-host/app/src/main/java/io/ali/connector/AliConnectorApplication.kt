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
    private var hostBridge: AndroidHostTcpBridgeServer? = null

    override fun onCreate() {
        super.onCreate()
        Thread({ startEmbeddedRuntime() }, "ali-connector-bootstrap").apply {
            isDaemon = true
            start()
        }
    }

    private fun startEmbeddedRuntime() {
        if (Build.VERSION.SDK_INT < 24 || Build.SUPPORTED_ABIS.none { it == "arm64-v8a" }) {
            publishStatus("المحرك غير متاح على هذا الجهاز")
            return
        }

        val bridge = AndroidHostTcpBridgeServer(this, ::onRuntimeStatusChanged)
        try {
            hostBridge = bridge
            val endpoint = bridge.start()
            val engine = Node24RuntimeEngine(this)
            val runtimeDirectory = engine.stageRuntimeAssets()
            val configFile = File(runtimeDirectory, "startup.json")
            writeStartupConfiguration(configFile, endpoint.port, endpoint.token)

            val started = engine.start(
                entryScriptRelativePath = "ali-connector-runtime/node24-entry.mjs",
                extraArguments = listOf(configFile.absolutePath),
                onExit = {
                    publishStatus("توقف المحرك")
                    bridge.close()
                },
                onFailure = {
                    publishStatus("تعذر تشغيل المحرك")
                    bridge.close()
                }
            )
            if (started) {
                publishStatus("جاري توصيل المحرك")
            } else {
                publishStatus("تعذر بدء المحرك")
                bridge.close()
            }
        } catch (_: Throwable) {
            bridge.close()
            hostBridge = null
            publishStatus("تعذر بدء المحرك")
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

    private fun onRuntimeStatusChanged(status: Map<String, Any?>) {
        val state = status["state"] as? String
        val approvedServices = (status["approvedServices"] as? Number)?.toInt() ?: 0
        val connectors = (status["connectors"] as? Number)?.toInt() ?: 0
        val tools = (status["tools"] as? Number)?.toInt() ?: 0
        val label = when {
            state != "connected" -> "تعذر تحديث الأدوات"
            approvedServices == 0 -> "المحرك متصل"
            tools > 0 -> "متصل • $tools أداة"
            connectors > 0 -> "الاتصال موثوق"
            else -> "الخدمة موثوقة"
        }
        publishStatus(label)
    }

    companion object {
        @Volatile
        var runtimeStatusLabel: String = "قيد التجهيز"
            private set

        @Volatile
        var statusListener: ((String) -> Unit)? = null

        private fun publishStatus(value: String) {
            runtimeStatusLabel = value
            statusListener?.invoke(value)
        }
    }
}
