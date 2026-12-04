package io.ali.universalconnector.node24smoke

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.uimanager.ViewManager
import java.io.File
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

class Node24RuntimeModule(context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
    companion object {
        init {
            System.loadLibrary("c++_shared")
            System.loadLibrary("node")
            System.loadLibrary("node24smoke")
        }
    }

    private val worker = Executors.newSingleThreadExecutor()
    private val started = AtomicBoolean(false)

    override fun getName(): String = "AliNode24Runtime"

    private external fun nativeStart(arguments: Array<String>, tempDir: String, homeDir: String, workingDir: String): Int

    @ReactMethod
    fun startNodeRuntime(port: Int, token: String, promise: Promise) {
        if (port !in 1..65535 || token.length !in 32..256) {
            promise.reject("NODE24_INVALID_ARGUMENTS", "Invalid loopback TCP bridge parameters.")
            return
        }
        if (!started.compareAndSet(false, true)) {
            promise.reject("NODE24_ALREADY_STARTED", "Node.js 24 can be started only once per app process.")
            return
        }
        try {
            worker.execute {
                try {
                    val script = File(reactApplicationContext.filesDir, "node24-tcp-integration.mjs")
                    val output = File(reactApplicationContext.filesDir, "node24-tcp-integration-result.json")
                    reactApplicationContext.cacheDir.resolve("node-compile-cache").mkdirs()
                    output.delete()
                    reactApplicationContext.assets.open("node24-tcp-integration.mjs").use { input ->
                        script.outputStream().use { destination -> input.copyTo(destination) }
                    }
                    val channelModule = File(reactApplicationContext.filesDir, "node24-tcp-channel.mjs")
                    reactApplicationContext.assets.open("node24-tcp-channel.mjs").use { input ->
                        channelModule.outputStream().use { destination -> input.copyTo(destination) }
                    }
                    val exitCode = nativeStart(
                        arrayOf("node", script.absolutePath, output.absolutePath, port.toString(), token),
                        reactApplicationContext.cacheDir.absolutePath,
                        reactApplicationContext.filesDir.absolutePath,
                        reactApplicationContext.filesDir.absolutePath
                    )
                    val result = if (output.isFile) output.readText() else "No Node.js result file was produced."
                    promise.resolve(Arguments.createMap().apply {
                        putInt("exitCode", exitCode)
                        putString("result", result)
                    })
                } catch (failure: Throwable) {
                    promise.reject("NODE24_START_FAILED", failure.message, failure)
                }
            }
        } catch (failure: Throwable) {
            promise.reject("NODE24_START_FAILED", failure.message, failure)
        }
    }

    override fun invalidate() {
        worker.shutdownNow()
        super.invalidate()
    }
}

class Node24RuntimePackage : ReactPackage {
    override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> =
        listOf(Node24RuntimeModule(reactContext))

    override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> = emptyList()
}
