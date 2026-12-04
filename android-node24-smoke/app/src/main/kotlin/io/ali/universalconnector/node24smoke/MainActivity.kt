package io.ali.universalconnector.node24smoke

import android.app.Activity
import android.os.Bundle
import android.view.ViewGroup
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import java.io.File
import java.util.concurrent.TimeUnit

class MainActivity : Activity() {
    companion object {
        init {
            System.loadLibrary("c++_shared")
            System.loadLibrary("node")
            System.loadLibrary("node24smoke")
        }
    }

    private external fun nativeStart(arguments: Array<String>, tempDir: String, homeDir: String, workingDir: String): Int
    private lateinit var status: TextView
    private lateinit var runButton: Button

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        status = TextView(this).apply {
            text = "Ready. Starts a loopback-only Android TCP host and tests Node.js 24 over JNI."
            textSize = 16f
            setPadding(24, 24, 24, 24)
        }
        runButton = Button(this).apply {
            text = "Run Node.js 24 ↔ Android TCP test"
            setOnClickListener { runIntegrationTest() }
        }
        val layout = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(16, 16, 16, 16)
            addView(runButton, ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
            addView(status, ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
        }
        setContentView(layout)
    }

    private fun runIntegrationTest() {
        runButton.isEnabled = false
        status.text = "Starting Android loopback TCP host..."
        Thread {
            val server = try {
                LoopbackTcpTestServer()
            } catch (failure: Throwable) {
                runOnUiThread { status.text = "TCP host start failed: " + failure.message }
                return@Thread
            }

            try {
                val script = File(filesDir, "node24-tcp-integration.mjs")
                val output = File(filesDir, "node24-tcp-integration-result.json")
                cacheDir.resolve("node-compile-cache").mkdirs()
                output.delete()
                assets.open("node24-tcp-integration.mjs").use { input ->
                    script.outputStream().use { destination -> input.copyTo(destination) }
                }

                val info = server.startInfo
                runOnUiThread { status.text = "Starting Node.js 24 through JNI..." }
                val exitCode = nativeStart(
                    arrayOf("node", script.absolutePath, output.absolutePath, info.port.toString(), info.token),
                    cacheDir.absolutePath,
                    filesDir.absolutePath,
                    filesDir.absolutePath
                )
                val hostResult = server.awaitResult(20, TimeUnit.SECONDS)
                val scriptResult = if (output.isFile) output.readText() else "No Node.js result file."
                runOnUiThread { status.text = "node::Start exit code: " + exitCode + "\n" + hostResult + "\n" + scriptResult }
            } catch (failure: Throwable) {
                runOnUiThread { status.text = "Integration test failed: " + failure.message }
            } finally {
                server.close()
            }
        }.start()
    }
}
