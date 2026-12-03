package io.ali.universalconnector.messengerlab.provider

import android.content.pm.PackageManager
import android.os.Build
import io.ali.universalconnector.androidhost.AliUniversalConnectorMcpService
import org.json.JSONObject
import java.security.MessageDigest
import java.util.UUID

class MessengerLabProviderService : AliUniversalConnectorMcpService() {
    override fun isTrustedConnector(callingUid: Int): Boolean {
        val packages = packageManager.getPackagesForUid(callingUid) ?: return false
        if (HOST_PACKAGE !in packages) return false
        val ownCertificateDigest = signingCertificateDigest(packageName) ?: return false
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            packageManager.hasSigningCertificate(
                HOST_PACKAGE,
                ownCertificateDigest,
                PackageManager.CERT_INPUT_SHA256
            )
        } else {
            @Suppress("DEPRECATION")
            packageManager.getPackageInfo(HOST_PACKAGE, PackageManager.GET_SIGNATURES)
                .signatures.orEmpty().any {
                    MessageDigest.getInstance("SHA-256").digest(it.toByteArray())
                        .contentEquals(ownCertificateDigest)
                }
        }
    }

    override fun isOperationAuthorized(
        callingUid: Int,
        serverId: String,
        action: String,
        payload: JSONObject
    ): Boolean = serverId == SERVER_ID &&
        action in setOf(ACTION_OPEN, ACTION_EXCHANGE, ACTION_CLOSE) &&
        (action != ACTION_EXCHANGE || payload.optString("method") == "ping")

    override fun onOpenMcpSession(
        callingUid: Int,
        serverId: String,
        protocol: String,
        payload: JSONObject
    ): String = UUID.randomUUID().toString()

    override fun onExchangeMcpSession(
        callingUid: Int,
        serverId: String,
        sessionId: String,
        request: JSONObject
    ): JSONObject {
        require(request.optString("method") == "ping") { "Lab provider only supports JSON-RPC ping." }
        return JSONObject()
            .put("jsonrpc", "2.0")
            .put("id", request.get("id"))
            .put("result", JSONObject())
    }

    override fun onCloseMcpSession(callingUid: Int, serverId: String, sessionId: String) = Unit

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
        private const val HOST_PACKAGE = "io.ali.universalconnector.messengerlab.host"
        private const val SERVER_ID = "messenger-lab"
    }
}
