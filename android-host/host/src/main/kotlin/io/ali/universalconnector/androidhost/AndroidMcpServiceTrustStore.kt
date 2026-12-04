package io.ali.universalconnector.androidhost

import android.content.Context
import android.content.SharedPreferences
import android.content.pm.PackageManager
import android.content.pm.Signature
import android.os.Build
import org.json.JSONObject
import java.security.MessageDigest

/**
 * App-private, deny-by-default allowlist for Android Messenger MCP integrations.
 *
 * The host UI must show the candidate details returned by [inspectCandidate] and
 * call [approve] only after a deliberate user confirmation. Discovery metadata
 * is never written to this store automatically.
 */
class AndroidMcpServiceTrustStore(context: Context) : AndroidMcpServiceTargetResolver {
    private val appContext = context.applicationContext
    private val packageManager = appContext.packageManager
    private val preferences: SharedPreferences = appContext.getSharedPreferences(
        PREFERENCES_NAME,
        Context.MODE_PRIVATE
    )

    data class ApprovalCandidate(
        val serverId: String,
        val protocol: String,
        val packageName: String,
        val serviceClassName: String,
        val signingCertificateSha256: String
    )

    /**
     * Inspects an installed, exported service and obtains its signing identity
     * from PackageManager. This method does not approve or persist anything.
     */
    @Synchronized
    fun inspectCandidate(
        serverId: String,
        protocol: String,
        packageName: String,
        serviceClassName: String
    ): ApprovalCandidate {
        val normalizedProtocol = AndroidMcpProtocol.normalize(protocol)
        validateIntegration(serverId, normalizedProtocol)
        validatePackageName(packageName)
        require(serviceClassName.isNotBlank() && serviceClassName.length <= 256) {
            "Invalid target service class name."
        }
        val service = getServiceInfo(packageName, serviceClassName)
        require(service.enabled && service.applicationInfo.enabled) {
            "Android MCP service is disabled."
        }
        require(service.exported) {
            "Android MCP service is not exported for cross-app binding."
        }
        require(service.packageName == packageName) {
            "Resolved Android service package mismatch."
        }
        return ApprovalCandidate(
            serverId = serverId,
            protocol = normalizedProtocol,
            packageName = packageName,
            serviceClassName = serviceClassName,
            signingCertificateSha256 = currentSignerSha256(packageName)
        )
    }

    /**
     * Persists one explicit approval. The installed service and signing
     * certificate are re-inspected immediately before saving.
     */
    @Synchronized
    fun approve(candidate: ApprovalCandidate) {
        val normalizedProtocol = AndroidMcpProtocol.normalize(candidate.protocol)
        validateIntegration(candidate.serverId, normalizedProtocol)
        val current = inspectCandidate(
            candidate.serverId,
            normalizedProtocol,
            candidate.packageName,
            candidate.serviceClassName
        )
        require(current.signingCertificateSha256.equals(
            candidate.signingCertificateSha256,
            ignoreCase = true
        )) {
            "The application's signing certificate changed after inspection."
        }
        val key = preferenceKey(candidate.serverId, normalizedProtocol)
        val record = JSONObject()
            .put(KEY_SERVER_ID, candidate.serverId)
            .put(KEY_PROTOCOL, normalizedProtocol)
            .put(KEY_PACKAGE_NAME, candidate.packageName)
            .put(KEY_SERVICE_CLASS, candidate.serviceClassName)
            .put(KEY_CERT_SHA256, current.signingCertificateSha256)
        check(preferences.edit().putString(key, record.toString()).commit()) {
            "Could not persist Android MCP approval."
        }
    }

    /** Removes approval for exactly one integration and protocol. */
    @Synchronized
    fun revoke(serverId: String, protocol: String) {
        val normalizedProtocol = AndroidMcpProtocol.normalize(protocol)
        validateIntegration(serverId, normalizedProtocol)
        check(preferences.edit().remove(preferenceKey(serverId, normalizedProtocol)).commit()) {
            "Could not revoke Android MCP approval."
        }
    }

    /** Returns the approved target only while its package identity still matches. */
    @Synchronized
    override fun resolve(serverId: String, protocol: String): AndroidMcpServiceTarget? {
        val normalizedProtocol = AndroidMcpProtocol.normalize(protocol)
        validateIntegration(serverId, normalizedProtocol)
        val raw = preferences.getString(preferenceKey(serverId, normalizedProtocol), null) ?: return null
        return try {
            val record = JSONObject(raw)
            if (record.optString(KEY_SERVER_ID) != serverId ||
                record.optString(KEY_PROTOCOL) != normalizedProtocol
            ) return null

            val packageName = record.getString(KEY_PACKAGE_NAME)
            val serviceClassName = record.getString(KEY_SERVICE_CLASS)
            val certificate = record.getString(KEY_CERT_SHA256)
            val current = inspectCandidate(serverId, normalizedProtocol, packageName, serviceClassName)
            if (!current.signingCertificateSha256.equals(certificate, ignoreCase = true)) {
                null
            } else {
                AndroidMcpServiceTarget(packageName, serviceClassName, certificate)
            }
        } catch (_: Exception) {
            // Corrupt, stale, uninstalled, or changed entries fail closed.
            null
        }
    }

    private fun getServiceInfo(packageName: String, serviceClassName: String) =
        try {
            val component = android.content.ComponentName(packageName, serviceClassName)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                packageManager.getServiceInfo(
                    component,
                    PackageManager.ComponentInfoFlags.of(0L)
                )
            } else {
                @Suppress("DEPRECATION")
                packageManager.getServiceInfo(component, 0)
            }
        } catch (error: PackageManager.NameNotFoundException) {
            throw IllegalArgumentException("The declared Android MCP service is not installed.", error)
        }

    private fun currentSignerSha256(packageName: String): String {
        val signatures: List<Signature> = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            val info = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                packageManager.getPackageInfo(
                    packageName,
                    PackageManager.PackageInfoFlags.of(PackageManager.GET_SIGNING_CERTIFICATES.toLong())
                )
            } else {
                @Suppress("DEPRECATION")
                packageManager.getPackageInfo(packageName, PackageManager.GET_SIGNING_CERTIFICATES)
            }
            val signers = info.signingInfo?.apkContentsSigners
                ?: throw IllegalArgumentException("Signing certificate information is unavailable.")
            require(signers.size == 1) {
                "Android MCP approval currently requires exactly one current app signer."
            }
            signers.toList()
        } else {
            @Suppress("DEPRECATION")
            val info = packageManager.getPackageInfo(packageName, PackageManager.GET_SIGNATURES)
            info.signatures.orEmpty().toList().also {
                require(it.size == 1) {
                    "Android MCP approval currently requires exactly one app signer."
                }
            }
        }
        return MessageDigest.getInstance("SHA-256")
            .digest(signatures.single().toByteArray())
            .joinToString("") { "%02x".format(it) }
    }

    private fun validateIntegration(serverId: String, protocol: String) {
        require(serverId.matches(Regex("^[a-z0-9][a-z0-9._-]{1,127}$"))) {
            "Invalid Android integration server ID."
        }
        require(protocol == "mcp" || protocol == "ali-qx") {
            "Unsupported MCP protocol."
        }
    }

    private fun validatePackageName(packageName: String) {
        require(packageName.matches(Regex("^[A-Za-z0-9_]+(\\.[A-Za-z0-9_]+)+$"))) {
            "Invalid target package name."
        }
    }

    private fun preferenceKey(serverId: String, protocol: String): String =
        "approval_" + MessageDigest.getInstance("SHA-256")
            .digest("$serverId|$protocol".toByteArray(Charsets.UTF_8))
            .joinToString("") { "%02x".format(it) }

    companion object {
        const val PREFERENCES_NAME = "ali_universal_connector_mcp_trust"
        private const val KEY_SERVER_ID = "serverId"
        private const val KEY_PROTOCOL = "protocol"
        private const val KEY_PACKAGE_NAME = "packageName"
        private const val KEY_SERVICE_CLASS = "serviceClassName"
        private const val KEY_CERT_SHA256 = "signingCertificateSha256"
    }
}
