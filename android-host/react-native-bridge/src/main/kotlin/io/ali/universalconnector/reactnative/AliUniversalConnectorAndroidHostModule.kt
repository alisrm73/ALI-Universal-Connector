package io.ali.universalconnector.reactnative

import android.util.Base64
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.WritableArray
import com.facebook.react.bridge.WritableMap
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.uimanager.ViewManager
import io.ali.universalconnector.androidhost.AndroidDiscoveryHost
import io.ali.universalconnector.androidhost.AndroidKeystoreCredentialProvider
import io.ali.universalconnector.androidhost.AndroidIntegrationIdentity
import io.ali.universalconnector.androidhost.AndroidMcpServiceTrustStore
import io.ali.universalconnector.androidhost.AndroidMcpSessionHost
import io.ali.universalconnector.androidhost.UnavailableAndroidMcpSessionHost
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

/**
 * React Native bridge for discovery, host-supplied MCP sessions, and
 * Android Keystore-backed credentials.
 */
class AliUniversalConnectorAndroidHostModule(
    reactContext: ReactApplicationContext,
    private val sessionHost: AndroidMcpSessionHost,
    private val trustStore: AndroidMcpServiceTrustStore
) : ReactContextBaseJavaModule(reactContext) {
    private val worker: ExecutorService = Executors.newSingleThreadExecutor()
    private val discoveryHost = AndroidDiscoveryHost(reactContext.applicationContext) { packageName, interfaceId, protocol ->
        protocol == "android-messenger-mcp" &&
            trustStore.resolve(AndroidIntegrationIdentity.serverIdFor(packageName, interfaceId), "mcp") != null
    }
    private val credentialProvider = AndroidKeystoreCredentialProvider(reactContext.applicationContext)

    override fun getName(): String = MODULE_NAME

    @ReactMethod
    fun listInstalledApplications(promise: Promise) {
        execute(promise) { toWritableArray(discoveryHost.listInstalledApplications()) }
    }

    @ReactMethod
    fun inspectIntegrationInterfaces(promise: Promise) {
        execute(promise) { toWritableArray(discoveryHost.inspectIntegrationInterfaces()) }
    }

    @ReactMethod
    fun inspectMcpService(
        serverId: String,
        packageName: String,
        serviceClassName: String,
        promise: Promise
    ) {
        execute(promise) {
            requireServerId(serverId)
            val candidate = trustStore.inspectCandidate(serverId, "mcp", packageName, serviceClassName)
            Arguments.createMap().apply {
                putString("serverId", candidate.serverId)
                putString("protocol", candidate.protocol)
                putString("packageName", candidate.packageName)
                putString("serviceClassName", candidate.serviceClassName)
                putString("signingCertificateSha256", candidate.signingCertificateSha256)
            }
        }
    }

    @ReactMethod
    fun approveMcpService(
        serverId: String,
        packageName: String,
        serviceClassName: String,
        signingCertificateSha256: String,
        promise: Promise
    ) {
        execute(promise) {
            requireServerId(serverId)
            trustStore.approve(
                AndroidMcpServiceTrustStore.ApprovalCandidate(
                    serverId = serverId,
                    protocol = "mcp",
                    packageName = packageName,
                    serviceClassName = serviceClassName,
                    signingCertificateSha256 = signingCertificateSha256
                )
            )
            Arguments.createMap().apply { putBoolean("approved", true) }
        }
    }

    @ReactMethod
    fun isMcpServiceApproved(serverId: String, promise: Promise) {
        execute(promise) {
            requireServerId(serverId)
            Arguments.createMap().apply {
                putBoolean("approved", trustStore.resolve(serverId, "mcp") != null)
            }
        }
    }

    @ReactMethod
    fun revokeMcpService(serverId: String, promise: Promise) {
        execute(promise) {
            requireServerId(serverId)
            trustStore.revoke(serverId, "mcp")
            Arguments.createMap().apply { putBoolean("revoked", true) }
        }
    }

    @ReactMethod
    fun openSession(serverId: String, protocol: String, promise: Promise) {
        execute(promise) {
            requireServerId(serverId)
            require(protocol == "mcp" || protocol == "ali-qx") { "Unsupported MCP protocol." }
            toWritableMap(sessionHost.openSession(serverId, protocol))
        }
    }

    @ReactMethod
    fun exchange(serverId: String, sessionId: String, request: ReadableMap, promise: Promise) {
        execute(promise) {
            requireServerId(serverId)
            requireSessionId(sessionId)
            val payload = request.toHashMap()
            require(payload["jsonrpc"] == "2.0") { "Only JSON-RPC 2.0 requests are accepted." }
            toWritableMap(sessionHost.exchange(serverId, sessionId, payload))
        }
    }

    @ReactMethod
    fun closeSession(serverId: String, sessionId: String, promise: Promise) {
        execute(promise) {
            requireServerId(serverId)
            requireSessionId(sessionId)
            sessionHost.closeSession(serverId, sessionId)
            Arguments.createMap().apply { putBoolean("closed", true) }
        }
    }

    @ReactMethod
    fun storeCredential(
        reference: String,
        principalId: String,
        connectorId: String,
        secretBase64: String,
        promise: Promise
    ) {
        executeCredential(promise) {
            require(secretBase64.length <= MAX_BASE64_LENGTH) { "Credential payload exceeds the 1 MiB limit." }
            val secret = Base64.decode(secretBase64, Base64.NO_WRAP)
            try {
                require(secret.isNotEmpty() && secret.size <= MAX_SECRET_BYTES) {
                    "Credential secret must be between 1 byte and 1 MiB."
                }
                require(Base64.encodeToString(secret, Base64.NO_WRAP) == secretBase64) {
                    "Credential payload must use canonical Base64 encoding."
                }
                credentialProvider.store(reference, principalId, connectorId, secret)
                Arguments.createMap().apply { putBoolean("stored", true) }
            } finally {
                secret.fill(0)
            }
        }
    }

    @ReactMethod
    fun retrieveCredential(
        reference: String,
        principalId: String,
        connectorId: String,
        promise: Promise
    ) {
        executeCredential(promise) {
            val secret = credentialProvider.retrieve(reference, principalId, connectorId)
            try {
                secret?.let { Base64.encodeToString(it, Base64.NO_WRAP) }
            } finally {
                secret?.fill(0)
            }
        }
    }

    @ReactMethod
    fun deleteCredential(
        reference: String,
        principalId: String,
        connectorId: String,
        promise: Promise
    ) {
        executeCredential(promise) {
            credentialProvider.delete(reference, principalId, connectorId)
            Arguments.createMap().apply { putBoolean("deleted", true) }
        }
    }

    private fun requireServerId(value: String) {
        require(Regex("^[a-z0-9][a-z0-9._-]{1,127}$").matches(value)) {
            "Invalid Android integration server ID."
        }
    }

    private fun requireSessionId(value: String) {
        require(Regex("^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$").matches(value)) {
            "Invalid Android MCP session ID."
        }
    }

    private fun executeCredential(promise: Promise, operation: () -> Any?) {
        try {
            worker.execute {
                try { promise.resolve(operation()) }
                catch (_: Throwable) { promise.reject("ANDROID_CREDENTIAL_OPERATION_FAILED", "Android credential operation failed.") }
            }
        } catch (_: Throwable) {
            promise.reject("ANDROID_CREDENTIAL_UNAVAILABLE", "Android credential operation is unavailable.")
        }
    }

    private fun execute(promise: Promise, operation: () -> Any?) {
        try {
            worker.execute {
                try {
                    promise.resolve(operation())
                } catch (error: Throwable) {
                    promise.reject("ANDROID_HOST_OPERATION_FAILED", error.message, error)
                }
            }
        } catch (error: Throwable) {
            promise.reject("ANDROID_HOST_UNAVAILABLE", error.message, error)
        }
    }

    private fun toWritableArray(records: List<Map<String, Any?>>): WritableArray =
        Arguments.makeNativeArray(records.map { Arguments.makeNativeMap(it) })

    private fun toWritableMap(record: Map<String, Any?>): WritableMap =
        Arguments.makeNativeMap(record)

    override fun invalidate() {
        worker.shutdownNow()
        super.invalidate()
    }

    companion object {
        const val MODULE_NAME = "AliUniversalConnectorAndroidHost"
        private const val MAX_SECRET_BYTES = 1024 * 1024
        private const val MAX_BASE64_LENGTH = ((MAX_SECRET_BYTES + 2) / 3) * 4
    }
}

class AliUniversalConnectorAndroidHostPackage(
    private val sessionHost: AndroidMcpSessionHost,
    private val trustStore: AndroidMcpServiceTrustStore
) : ReactPackage {
    override fun createNativeModules(
        reactContext: ReactApplicationContext
    ): List<NativeModule> = listOf(AliUniversalConnectorAndroidHostModule(reactContext, sessionHost, trustStore))

    override fun createViewManagers(
        reactContext: ReactApplicationContext
    ): List<ViewManager<*, *>> = emptyList()
}
