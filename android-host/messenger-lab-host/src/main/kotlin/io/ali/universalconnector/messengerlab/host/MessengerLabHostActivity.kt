package io.ali.universalconnector.messengerlab.host

import android.app.Activity
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import io.ali.universalconnector.androidhost.AndroidMcpServiceTarget
import io.ali.universalconnector.androidhost.AndroidMcpServiceTargetResolver
import io.ali.universalconnector.androidhost.AndroidMessengerMcpSessionHost
import java.security.MessageDigest

class MessengerLabHostActivity : Activity() {
    private lateinit var status: TextView

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        status = TextView(this).apply {
            text = "Ready. Install the ALI Messenger Lab Provider app, then run the test."
            textSize = 16f
            setPadding(32, 32, 32, 32)
        }
        val run = Button(this).apply {
            text = "Test real Messenger connection"
            setOnClickListener { runConnectionTest() }
        }
        setContentView(LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(24, 24, 24, 24)
            addView(status)
            addView(run)
        })
    }

    private fun runConnectionTest() {
        status.text = "Connecting to provider app..."
        Thread {
            try {
                val ownCertificate = signingCertificateDigest(packageName)
                    ?: error("Could not read host signing certificate.")
                val target = AndroidMcpServiceTarget(
                    packageName = PROVIDER_PACKAGE,
                    serviceClassName = PROVIDER_SERVICE,
                    signingCertificateSha256 = ownCertificate.joinToString("") { "%02x".format(it) }
                )
                val sessionHost = AndroidMessengerMcpSessionHost(
                    applicationContext,
                    AndroidMcpServiceTargetResolver { serverId, protocol ->
                        if (serverId == SERVER_ID && protocol == "mcp") target else null
                    }
                )

                val opened = sessionHost.openSession(SERVER_ID, "mcp")
                val sessionId = opened["sessionId"] as String
                val response = sessionHost.exchange(
                    SERVER_ID,
                    sessionId,
                    mapOf(
                        "jsonrpc" to "2.0",
                        "id" to 1,
                        "method" to "ping",
                        "params" to emptyMap<String, Any?>()
                    )
                )
                check(response["jsonrpc"] == "2.0" && response["id"] == 1) {
                    "Provider returned an unexpected JSON-RPC response."
                }
                sessionHost.closeSession(SERVER_ID, sessionId)

                runOnUiThread {
                    status.text = "PASS: real cross-app Android Messenger connection.\n\nopenSession: OK\nexchange ping: OK\ncloseSession: OK\n\nNo ALI-QX tools or files were involved."
                }
            } catch (error: Throwable) {
                runOnUiThread {
                    status.text = "FAIL: ${error.javaClass.simpleName}: ${error.message}"
                }
            }
        }.start()
    }

    private fun signingCertificateDigest(packageName: String): ByteArray? = try {
        val info = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            packageManager.getPackageInfo(
                packageName,
                PackageManager.PackageInfoFlags.of(PackageManager.GET_SIGNING_CERTIFICATES.toLong())
            )
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            @Suppress("DEPRECATION")
            packageManager.getPackageInfo(packageName, PackageManager.GET_SIGNING_CERTIFICATES)
        } else {
            @Suppress("DEPRECATION")
            packageManager.getPackageInfo(packageName, PackageManager.GET_SIGNATURES)
        }
        val certificate = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            info.signingInfo?.apkContentsSigners?.firstOrNull()?.toByteArray()
        } else {
            @Suppress("DEPRECATION")
            info.signatures?.firstOrNull()?.toByteArray()
        } ?: return null
        MessageDigest.getInstance("SHA-256").digest(certificate)
    } catch (_: Exception) {
        null
    }

    companion object {
        private const val PROVIDER_PACKAGE = "io.ali.universalconnector.messengerlab.provider"
        private const val PROVIDER_SERVICE =
            "io.ali.universalconnector.messengerlab.provider.MessengerLabProviderService"
        private const val SERVER_ID = "messenger-lab"
    }
}
