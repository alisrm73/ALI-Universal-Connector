# Android Kotlin ↔ JavaScript Discovery, MCP Session, and Credential Bridge

This optional Android library connects the Kotlin host to JavaScript through a React Native Native Module and the Node.js Mobile React Native message channel.

## Included

- Kotlin React Native module: `AliUniversalConnectorAndroidHost`
- React Native package: `AliUniversalConnectorAndroidHostPackage`
- Node-side request client: `ali-android-host-node-bridge.js`
- React Native-side dispatcher: `ali-android-host-react-native.js`
- Host-supplied session interface: `AndroidMcpSessionHost`
- Explicit bound-service transport: `AndroidMessengerMcpSessionHost`
- Android Keystore-backed credential store: `AndroidKeystoreCredentialProvider`

## Host application integration

The future Android host application must:

1. Include this module and React Native 0.76.5 (or a compatible tested version).
2. Register `AliUniversalConnectorAndroidHostPackage` in its React Native package list.
3. Construct `AndroidMessengerMcpSessionHost(context, targetResolver)` and inject it into `AliUniversalConnectorAndroidHostPackage`.
4. Implement `AndroidMcpServiceTargetResolver` using host-controlled trust configuration. It must return a target only for an explicitly approved integration and include the expected SHA-256 signing-certificate digest. Never trust a service class or certificate supplied only by the discovered app.
5. Import `installAndroidHostNodeBridge` and install it with the `nodejs-mobile-react-native` instance and `NativeModules.AliUniversalConnectorAndroidHost`.
6. In the Node runtime, create the client with `createAndroidHostNodeBridge({ channel: require("rn-bridge").channel })`.
7. Pass the resulting `openSession`, `exchange`, and `closeSession` methods to the universal runtime's `androidHostMcp.host` callbacks.
8. Construct the credential provider with `createAndroidKeystoreCredentialProvider({ nativeModule: NativeModules.AliUniversalConnectorAndroidHost })` and pass it to `new CredentialVault({ provider })`.

The existing `UnavailableAndroidMcpSessionHost` remains the default. No MCP session is opened unless the future host app explicitly injects a configured implementation.

## Credential bridge methods

The native module exposes:
- `storeCredential(reference, principalId, connectorId, secretBase64)`
- `retrieveCredential(reference, principalId, connectorId)`
- `deleteCredential(reference, principalId, connectorId)`

The native implementation uses AES-256-GCM with a key generated in Android Keystore. Ciphertext is atomically stored under `noBackupFilesDir`; scope is authenticated for both retrieval and deletion. The JavaScript adapter is exported from the package entry point. See [Android Keystore Credential Provider](../../docs/ANDROID-KEYSTORE-CREDENTIAL-PROVIDER.md).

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

The service replies to `replyTo` with `what = 2`, the same request ID, an `ok` flag, and a JSON payload or error. JSON payloads are limited to 2 MiB and the default timeout is 15 seconds.

## Security requirements for the service provider

An exported service is a privileged IPC boundary. The service provider must:
- Verify the calling app identity on every incoming Binder/Messenger request using the framework-provided sender UID and the caller's signing certificate.
- Require explicit user authorization for the connector and apply that authorization to each exposed operation.
- Enforce read/write/admin policy inside the service, not only in the connector.
- Validate message action, request ID, JSON size, JSON-RPC version, session ownership, and every requested operation.
- Prefer a signature-level manifest permission when both apps share a signing certificate. For independently signed apps, use mutual certificate pinning and app-side consent.

## Scope and limitations

- The connector-side explicit Messenger binding implementation is present in the Android host library.
- Each target app must implement the wire contract and its own caller authorization.
- No arbitrary service discovery, implicit service binding, shell, or child-process execution is used.
- This remains a library integration, not a standalone host application or APK.
- Node.js Mobile 24.22.1-0 passed the isolated Android ARM64 JNI smoke test and satisfies `engines.node >=20`; this prerelease result does not prove that the complete connector runtime is integrated. See [Android Node.js Mobile Compatibility Decision](../../docs/ANDROID-NODEJS-MOBILE-COMPATIBILITY.md).
