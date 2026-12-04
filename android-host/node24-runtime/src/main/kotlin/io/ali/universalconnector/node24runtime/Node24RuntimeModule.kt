package io.ali.universalconnector.node24runtime

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReadableArray
import com.facebook.react.bridge.ReadableType
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.uimanager.ViewManager
import java.io.File
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

class Node24RuntimeModule(context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
    companion object {
        private const val MAX_ARGUMENTS = 32
        private const val MAX_ARGUMENT_LENGTH = 4096
        private const val MAX_ARGUMENT_BYTES = 32768

        init {
            System.loadLibrary("c++_shared")
            System.loadLibrary("node")
            System.loadLibrary("ali_node24_runtime")
        }
    }

    private val worker = Executors.newSingleThreadExecutor()
    private val started = AtomicBoolean(false)

    override fun getName(): String = "AliNode24Runtime"

    private external fun nativeStart(
        arguments: Array<String>,
        tempDir: String,
        homeDir: String,
        workingDir: String
    ): Int

    @ReactMethod
    fun prepareRuntimeAssets(promise: Promise) {
        try {
            val destination = File(reactApplicationContext.filesDir, "node24-tcp-channel.mjs")
            reactApplicationContext.assets.open("node24-tcp-channel.mjs").use { input ->
                destination.outputStream().use { output -> input.copyTo(output) }
            }
            promise.resolve(destination.absolutePath)
        } catch (failure: Throwable) {
            promise.reject("NODE24_ASSET_PREPARATION_FAILED", failure.message, failure)
        }
    }

    @ReactMethod
    fun startNodeRuntime(entryScriptRelativePath: String, extraArguments: ReadableArray, promise: Promise) {
        if (started.get()) {
            promise.reject("NODE24_ALREADY_STARTED", "Node.js 24 can be started only once per app process.")
            return
        }
        try {
            require(entryScriptRelativePath.isNotBlank() && !File(entryScriptRelativePath).isAbsolute) {
                "A relative app-private entry script path is required."
            }
            val root = reactApplicationContext.filesDir.canonicalFile
            val script = File(root, entryScriptRelativePath).canonicalFile
            require(script.path.startsWith(root.path + File.separator) && script.isFile) {
                "The Node.js entry script must be an existing file inside app-private storage."
            }
            require(extraArguments.size() <= MAX_ARGUMENTS) { "Too many Node.js startup arguments." }
            val args = ArrayList<String>(extraArguments.size())
            var totalBytes = script.absolutePath.toByteArray(Charsets.UTF_8).size
            for (index in 0 until extraArguments.size()) {
                require(extraArguments.getType(index) == ReadableType.String) {
                    "Node.js startup arguments must be strings."
                }
                val value = extraArguments.getString(index) ?: throw IllegalArgumentException("Null startup argument.")
                require(value.length <= MAX_ARGUMENT_LENGTH) { "A Node.js startup argument is too long." }
                totalBytes += value.toByteArray(Charsets.UTF_8).size
                require(totalBytes <= MAX_ARGUMENT_BYTES) { "Node.js startup arguments exceed the configured limit." }
                args.add(value)
            }
            if (!started.compareAndSet(false, true)) {
                promise.reject("NODE24_ALREADY_STARTED", "Node.js 24 can be started only once per app process.")
                return
            }
            worker.execute {
                try {
                    File(reactApplicationContext.cacheDir, "node-compile-cache").mkdirs()
                    val argv = arrayOf("node", script.absolutePath, *args.toTypedArray())
                    val exitCode = nativeStart(
                        argv,
                        reactApplicationContext.cacheDir.absolutePath,
                        reactApplicationContext.filesDir.absolutePath,
                        root.absolutePath
                    )
                    promise.resolve(Arguments.createMap().apply { putInt("exitCode", exitCode) })
                } catch (failure: Throwable) {
                    promise.reject("NODE24_START_FAILED", failure.message, failure)
                }
            }
        } catch (failure: Throwable) {
            promise.reject("NODE24_INVALID_STARTUP", failure.message, failure)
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
