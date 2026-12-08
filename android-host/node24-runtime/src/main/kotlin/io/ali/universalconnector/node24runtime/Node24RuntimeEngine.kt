package io.ali.universalconnector.node24runtime

import android.content.Context
import android.util.AtomicFile
import java.io.File
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Starts the embedded Node.js Mobile runtime without React Native.
 *
 * The app-owned JavaScript runtime and the native host bridge are copied into
 * app-private storage before Node is started. No package installation or
 * network code download is performed at runtime.
 */
class Node24RuntimeEngine(context: Context) {
    companion object {
        private const val MAX_ARGUMENTS = 32
        private const val MAX_ARGUMENT_LENGTH = 4096
        private const val MAX_ARGUMENT_BYTES = 32768
        private const val RUNTIME_DIRECTORY = "ali-connector-runtime"
        private val ROOT_ASSETS = listOf(
            "node24-tcp-channel.mjs",
            "node24-entry.mjs",
            "ali-android-host-node-bridge.js"
        )
        private val SOURCE_DIRECTORIES = listOf("core", "providers", "runtime", "transports")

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
     * Stages the reviewed connector core and bridge sources under filesDir.
     * Each file is written atomically; the destination is never shared.
     */
    fun stageRuntimeAssets(): File {
        val directory = File(appContext.filesDir, RUNTIME_DIRECTORY).canonicalFile
        check(directory.isDirectory || directory.mkdirs()) {
            "Unable to prepare private Node.js runtime storage."
        }

        ROOT_ASSETS.forEach { asset ->
            copyAssetTree(asset, File(directory, asset))
        }
        SOURCE_DIRECTORIES.forEach { assetDirectory ->
            copyAssetTree(assetDirectory, File(directory, assetDirectory))
        }
        writeAtomic(
            File(directory, "package.json"),
            """{"type":"module"}""".toByteArray(Charsets.UTF_8)
        )
        return directory
    }

    private fun copyAssetTree(assetPath: String, destination: File) {
        require(assetPath.isNotBlank() && !assetPath.startsWith("/") &&
            !assetPath.split('/').any { it == "." || it == ".." }) {
            "Invalid packaged runtime asset path."
        }
        val children = appContext.assets.list(assetPath)?.toList().orEmpty()
        if (children.isNotEmpty()) {
            check(destination.isDirectory || destination.mkdirs()) {
                "Unable to prepare a private runtime asset directory."
            }
            children.forEach { child ->
                require(child.isNotBlank() && child != "." && child != ".." &&
                    '/' !in child && '\\' !in child) {
                    "Invalid packaged runtime asset entry."
                }
                copyAssetTree("$assetPath/$child", File(destination, child))
            }
            return
        }

        val canonicalRoot = File(appContext.filesDir, RUNTIME_DIRECTORY).canonicalFile
        val canonicalDestination = destination.canonicalFile
        check(canonicalDestination.path.startsWith(canonicalRoot.path + File.separator)) {
            "Runtime asset destination escaped app-private storage."
        }
        appContext.assets.open(assetPath).use { input ->
            val temporary = File(destination.parentFile, destination.name + ".stage")
            temporary.outputStream().use { output ->
                input.copyTo(output)
                output.flush()
                output.fd.sync()
            }
            check(temporary.renameTo(destination) || run {
                destination.delete()
                temporary.renameTo(destination)
            }) {
                temporary.delete()
                "Unable to commit a staged runtime asset."
            }
        }
    }

    private fun writeAtomic(destination: File, bytes: ByteArray) {
        val atomicFile = AtomicFile(destination)
        var output: java.io.FileOutputStream? = null
        try {
            val stream = atomicFile.startWrite()
            output = stream
            stream.write(bytes)
            stream.fd.sync()
            atomicFile.finishWrite(stream)
            output = null
        } catch (failure: Throwable) {
            output?.let(atomicFile::failWrite)
            throw failure
        }
    }

    /**
     * Starts Node once per app process. The entry script must already exist
     * inside filesDir. A true return means the native thread launched; readiness
     * is reported later through the authenticated host bridge.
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
}
