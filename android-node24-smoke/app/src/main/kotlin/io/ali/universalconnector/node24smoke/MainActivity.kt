package io.ali.universalconnector.node24smoke

import android.app.Activity
import android.os.Bundle
import android.view.ViewGroup
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import java.io.File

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
            text = "Ready. Node.js can be started once in this app process."
            textSize = 16f
            setPadding(24, 24, 24, 24)
        }
        runButton = Button(this).apply {
            text = "Run Node.js 24 + connector module test"
            setOnClickListener { runSmokeTest() }
        }
        val layout = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(16, 16, 16, 16)
            addView(runButton, ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
            addView(status, ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
        }
        setContentView(layout)
    }

    private fun runSmokeTest() {
        runButton.isEnabled = false
        status.text = "Starting Node.js and loading connector module..."
        val script = File(filesDir, "node24-smoke.mjs")
        val output = File(filesDir, "node24-smoke-result.json")
        val moduleFile = File(filesDir, "permission-policy.mjs")
        File(cacheDir, "node-compile-cache").mkdirs()
        output.delete()
        assets.open("permission-policy.mjs").use { input ->
            moduleFile.outputStream().use { destination -> input.copyTo(destination) }
        }
        script.writeText(
            "import { writeFileSync } from 'node:fs';\\n" +
            "import { PermissionPolicy } from './permission-policy.mjs';\\n" +
            "const result = { version: process.version, mobile: process.versions.mobile ?? null, arch: process.arch, platform: process.platform, moduleLoaded: typeof PermissionPolicy === 'function', moduleExport: 'PermissionPolicy' };\\n" +
            "writeFileSync(process.argv[2], JSON.stringify(result));\\n"
        )
        Thread {
            val exitCode = nativeStart(
                arrayOf("node", script.absolutePath, output.absolutePath),
                cacheDir.absolutePath,
                filesDir.absolutePath,
                filesDir.absolutePath
            )
            val result = if (output.isFile) output.readText() else "No result file was produced."
            runOnUiThread { status.text = "node::Start exit code: " + exitCode + "\\n" + result }
        }.start()
    }
}
