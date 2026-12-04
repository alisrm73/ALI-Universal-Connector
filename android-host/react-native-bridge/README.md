# Android Kotlin ↔ JavaScript Discovery and MCP Session Bridge

This optional Android library connects the Kotlin host to JavaScript through a React Native Native Module and the Node.js Mobile React Native message channel.

## Included

- Kotlin React Native module: `AliUniversalConnectorAndroidHost`
- React Native package: `AliUniversalConnectorAndroidHostPackage`
- Node-side request client: `ali-android-host-node-bridge.js`
- React Native-side dispatcher: `ali-android-host-react-native.js`
- Host-supplied session interface: `AndroidMcpSessionHost`
- Explicit bound-service transport: `AndroidMessengerMcpSessionHost`
- Android Keystore credential store: `AndroidKeystoreCredentialProvider`

## Host application integration

The future Android host application must:

1. Include this module and React Native 0.76.5 (or a compatible tested version).
2. Register `AliUniversalConnectorAndroidHostPackage` in its React Native package list.
3. Construct `AndroidMessengerMcpSessionHost(context, targetResolver)` and inject it into `AliUniversalConnectorAndroidHostPackage`.
4. Implement `AndroidMcpServiceTargetResolver` using host-controlled trust configuration. It must return a target only for an explicitly approved integration and include the expected SHA-256 signing-certificate digest. Never trust a service class or certificate supplied only by the discovered app.
5. Import `installAndroidHostNodeBridge` and install it with the `nodejs-mobile-react-native` instance and `NativeModules.AliUniversalConnectorAndroidHost`.
6. In the Node runtime, create the client with `createAndroidHostNodeBridge({ channel: require("rn-bridge").channel })`.
7. Pass the resulting `openSession`, `exchange`, and `closeSession` methods to the universal runtime's `androidHostMcp.host` callbacks.
8. In Node.js, pass the `createAndroidHostNodeBridge` instance to `createAndroidKeystoreCredentialProvider({ credentialBridge: androidHostBridge })`, then pass the provider to `new CredentialVault({ provider })`.

The existing `UnavailableAndroidMcpSessionHost` remains the default. No session is opened unless the future host app explicitly injects a configured implementation.

## Android Keystore credential bridge

The native module exposes `storeCredential`, `retrieveCredential`, and
`deleteCredential`; the Node bridge forwards the same operations through the
React Native channel. All three enforce principal and connector scope. Secrets
cross the channel as canonical Base64 only, with a 1 MiB maximum; credential
errors are sanitized. AES-256-GCM ciphertext is stored under `noBackupFilesDir`,
with its encryption key held by Android Keystore. The JavaScript adapter is
exported from the package entry point. See
[Android Keystore Credential Provider](../../docs/ANDROID-KEYSTORE-CREDENTIAL-PROVIDER.md).

## Declaring an Android Messenger MCP service

An application may add this metadata to its application manifest. The service class is a discovery hint, not proof of trust:

```xml
<application>
    <meta-data
        android:name="io.ali.universalconnector.interfaces"
        android:value='[{"id":"my-mcp","protocol":"android-messenger-mcp","serviceClass":"com.example.app.McpService"}]' />
    <service
        android:name=".McpService"
        android:exported="true">
        <intent-filter>
            <action android:name="io.ali.universalconnector.action.DISCOVER_INTEGRATION" />
        </intent-filter>
    </service>
</application>
```

The host discovery result reports `serviceClass` and keeps `verified=false` unless the host trust policy approves the package/interface/protocol tuple.

## Messenger wire contract

The client binds with an explicit `ComponentName(packageName, serviceClassName)`. It verifies that the service exists, is enabled and exported, and that the installed package matches the SHA-256 signing-certificate pin supplied by host trust configuration.

Each request is a cross-process `Message`:

- `what = 1`
- `replyTo = client Messenger`
- Bundle keys: `requestId`, `action` (`open`, `exchange`, `close`), `serverId`, optional `protocol`, optional `sessionId`, and `payloadJson`.

The service replies to `replyTo` with:

- `what = 2`
- Bundle keys: same `requestId`, `ok`, `payloadJson` on success, or `error` on failure.

For `open`, the JSON payload includes `protocol`; the response must contain a valid `sessionId`. For `exchange`, the payload is a JSON-RPC 2.0 request and the response must be a JSON-RPC 2.0 object. `close` ends that session.

Limits: 2 MiB per JSON payload and a configurable timeout (15 seconds by default).

## Security requirements for the service provider

An exported service is a privileged IPC boundary. The service provider must:

- Verify the calling app identity on every incoming Binder/Messenger request using the framework-provided sender UID and the caller's signing certificate; do not trust package names passed in Bundle fields.
- Require explicit user authorization for the connector and apply that authorization to each exposed operation.
- Enforce read/write/admin policy inside the service, not only in the connector.
- Validate message action, request ID, JSON size, JSON-RPC version, session ownership, and every requested operation.
- Prefer a signature-level manifest permission when both apps share a signing certificate. For independently signed apps, use mutual certificate pinning and app-side consent.
- Never expose a service with unrestricted access to sensitive app data or write operations.

Android's service manifest permission checks and Binder identity guidance are documented in the Android security documentation.

## Scope and limitations

- The connector-side explicit Messenger binding implementation is now present in the Android host library.
- This PR does not add a service implementation to third-party apps; each target app must implement the wire contract and its own caller authorization.
- No arbitrary service discovery, implicit service binding, shell, or child-process execution is used.
- No APK, standalone host app, or physical-device end-to-end test is included.
- Node.js Mobile 24.22.1-0 passed the isolated Android ARM64 JNI smoke test and satisfies `engines.node >=20`. This is experimental smoke compatibility only; see [Android Node.js Mobile Compatibility Decision](../../docs/ANDROID-NODEJS-MOBILE-COMPATIBILITY.md).


## Implementing the provider side in a cooperating app

The library now includes `AliUniversalConnectorMcpService`, an abstract Android `Service` base class implementing the Messenger request/reply envelope and session ownership checks. A cooperating app can depend on the Android host library and subclass it:

```kotlin
class MyConnectorService : AliUniversalConnectorMcpService() {
    override fun isTrustedConnector(callingUid: Int): Boolean {
        // Resolve packages from the OS-provided UID, then verify the expected
        // connector signing certificate using this app's own pinned policy.
        val packages = packageManager.getPackagesForUid(callingUid) ?: return false
        return packages.any { packageName ->
            packageManager.hasSigningCertificate(
                packageName,
                trustedConnectorCertificateSha256,
                PackageManager.CERT_INPUT_SHA256
            )
        }
    }

    override fun isOperationAuthorized(
        callingUid: Int,
        serverId: String,
        action: String,
        payload: JSONObject
    ): Boolean {
        // Check the user's current consent and the operation's access tier.
        return consentStore.isConnectorEnabled(callingUid, serverId) &&
            permissionPolicy.allows(callingUid, serverId, action, payload)
    }

    override fun onOpenMcpSession(
        callingUid: Int,
        serverId: String,
        protocol: String,
        payload: JSONObject
    ): String = mcpEngine.openSession(callingUid, protocol)

    override fun onExchangeMcpSession(
        callingUid: Int,
        serverId: String,
        sessionId: String,
        request: JSONObject
    ): JSONObject = mcpEngine.exchange(callingUid, sessionId, request)

    override fun onCloseMcpSession(
        callingUid: Int,
        serverId: String,
        sessionId: String
    ) {
        mcpEngine.closeSession(callingUid, sessionId)
    }
}
```

The example is illustrative: `trustedConnectorCertificateSha256`, `consentStore`, `permissionPolicy`, and `mcpEngine` are owned by the target application and must be implemented there. The target must not trust a package name supplied in the incoming Bundle; it derives package identity from `Message.sendingUid`.

Declare the concrete service in the target application's manifest:

```xml
<service
    android:name=".MyConnectorService"
    android:exported="true">
    <intent-filter>
        <action android:name="io.ali.universalconnector.action.DISCOVER_INTEGRATION" />
    </intent-filter>
</service>
```

Also add the application metadata declaration shown above, with the exact fully qualified service class. If both apps share a signing certificate, prefer a signature-level manifest permission as an additional OS-enforced boundary. For independently signed apps, keep the target-side caller certificate pin and user consent checks mandatory.

The base class:
- Requires a valid Messenger sender UID and checks the target app's caller-trust callback on every message.
- Calls the target app's authorization callback for every open, exchange, and close request.
- Validates message/action/protocol identifiers, JSON-RPC 2.0 requests and response IDs, and the 2 MiB payload limit.
- Binds each session to the actual caller UID and connector integration ID; cross-caller and cross-integration session use is rejected.
- Keeps sessions in memory; the target app must tolerate process death and reconnect by opening a new session.


## Host-owned MCP trust and approval API

The host app can use the deny-by-default trust store with the existing Messenger session host:

```kotlin
val trustStore = AndroidMcpServiceTrustStore(applicationContext)
val sessionHost = AndroidMessengerMcpSessionHost(applicationContext, trustStore)
val connectorPackage = AliUniversalConnectorAndroidHostPackage(sessionHost)
```

The app's own approval screen must:
1. Call `trustStore.inspectCandidate(serverId, protocol, packageName, serviceClassName)` after the user selects a discovered integration.
2. Display the returned integration ID, protocol, package name, service class, and SHA-256 signing-certificate fingerprint.
3. Explain that approval permits this connector to open MCP sessions with that exact service identity.
4. Call `trustStore.approve(candidate)` only after a separate, deliberate user confirmation.
5. Offer revocation through `trustStore.revoke(serverId, protocol)`.

Inspection is not approval. Discovery metadata must never call `approve` automatically. If the package is updated with a different signing identity, the stored approval stops resolving and the user must inspect and approve the new identity again.

The trust store does not implement a visual approval screen or decide which MCP operations are allowed inside the remote application. The target service must continue enforcing its own caller-certificate trust, consent, and per-operation authorization. The future host application should disable Android backup for trust state so user approvals are not silently restored onto another installation.
