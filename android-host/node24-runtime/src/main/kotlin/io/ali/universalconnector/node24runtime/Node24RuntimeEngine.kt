package io.ali.universalconnector.node24runtime

import android.content.Context
import java.io.File
import java.io.FileOutputStream
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Starts the embedded Node.js Mobile runtime without React Native.
 *
 * The app owns the JavaScript entrypoint and all runtime dependencies. This
 * class only stages the small native-channel asset and starts one in-process
 * Node instance from app-private storage.
 */
class Node24RuntimeEngine(context: Context) {
    companion object {
        private const val MAX_ARGUMENTS = 32
        private const val MAX_ARGUMENT_LENGTH = 4096
        private const val MAX_ARGUMENT_BYTES = 32768
        private const val CHANNEL_ASSET = "node24-tcp-channel.mjs"

        init {
            System.loadLibrary("c++_shared")
            System.loadLibrary("node")
            System.loadLibrary("ali_node24_runtime")
        }
    }

    private val appContext = context.applicationContext
    private val started = AtomicBoolean(false)

    @Volatile
    var isRunning: Boolean = false
        private set

    private external fun nativeStart(
        arguments: Array<String>,
        tempDir: String,
        homeDir: String,
        workingDir: String
    ): Int

    /**
     * Copies the Node TCP channel client into a private runtime directory.
     * The returned directory is under filesDir and is not shared with other apps.
     */
    fun stageRuntimeAssets(): File {
        val directory = File(appContext.filesDir, RUNTIME_DIRECTORY).canonicalFile
        check(directory.isDirectory || directory.mkdirs()) {
            "Unable to prepare private Node.js runtime storage."
        }

        val destination = File(directory, CHANNEL_ASSET)
        val temporary = File(directory, ".$CHANNEL_ASSET.tmp")
        try {
            appContext.assets.open(CHANNEL_ASSET).use { input ->
                FileOutputStream(temporary).use { output ->
                    input.copyTo(output)
                    output.fd.sync()
                }
            }
            if (destination.exists() && !destination.delete()) {
                throw IllegalStateException("Unable to replace the staged Node.js channel asset.")
            }
            if (!temporary.renameTo(destination)) {
                throw IllegalStateException("Unable to finalize the staged Node.js channel asset.")
            }
        } catch (failure: Throwable) {
            temporary.delete()
            throw failure
        }
        return directory
    }

    /**
     * Starts Node once per app process. The entry script must already exist
     * inside filesDir. Callbacks run on the dedicated Node thread.
     *
     * A true return value means the native start thread was launched, not that
     * the JavaScript application or any integration is ready.
     */
    fun start(
        entryScriptRelativePath: String,
        extraArguments: List<String> = emptyList(),
        onExit: (Int) -> Unit = {},
        onFailure: (Throwable) -> Unit = {}
    ): Boolean {
        require(entryScriptRelativePath.isNotBlank()) {
            "A relative Node.js entry script path is required."
        }
        require(!File(entryScriptRelativePath).isAbsolute) {
            "The Node.js entry script path must be relative."
        }
        require(extraArguments.size <= MAX_ARGUMENTS) {
            "Too many Node.js startup arguments."
        }

        val root = appContext.filesDir.canonicalFile
        val script = File(root, entryScriptRelativePath).canonicalFile
        require(script.path.startsWith(root.path + File.separator) && script.isFile) {
            "The Node.js entry script must be an existing file inside app-private storage."
        }

        var totalBytes = script.absolutePath.toByteArray(Charsets.UTF_8).size
        extraArguments.forEach { value ->
            require(value.length <= MAX_ARGUMENT_LENGTH) {
                "A Node.js startup argument is too long."
            }
            totalBytes += value.toByteArray(Charsets.UTF_8).size
            require(totalBytes <= MAX_ARGUMENT_BYTES) {
                "Node.js startup arguments exceed the configured limit."
            }
        }

        if (!started.compareAndSet(false, true)) return false

        val arguments = arrayOf("node", script.absolutePath, *extraArguments.toTypedArray())
        Thread({
            isRunning = true
            try {
                val cache = File(appContext.cacheDir, "node-compile-cache")
                check(cache.isDirectory || cache.mkdirs()) {
                    "Unable to prepare the private Node.js compile cache."
                }
                val exitCode = nativeStart(
                    arguments,
                    cache.absolutePath,
                    appContext.filesDir.absolutePath,
                    root.absolutePath
                )
                isRunning = false
                onExit(exitCode)
            } catch (failure: Throwable) {
                isRunning = false
                onFailure(failure)
            }
        }, "ali-connector-node24").apply {
            isDaemon = true
            start()
        }
        return true
    }

    companion object RuntimePaths {
        private const val RUNTIME_DIRECTORY = "ali-connector-runtime"
    }
}
