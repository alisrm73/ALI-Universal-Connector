# Android Kotlin ↔ JavaScript Discovery and MCP Session Bridge

This optional Android library connects the Kotlin host to JavaScript through a React Native Native Module and the Node.js Mobile React Native message channel.

## Included

- Kotlin React Native module: `AliUniversalConnectorAndroidHost`
- React Native package: `AliUniversalConnectorAndroidHostPackage`
- Node-side request client: `ali-android-host-node-bridge.js`
- React Native-side dispatcher: `ali-android-host-react-native.js`
- Host-supplied session interface: `AndroidMcpSessionHost`
- Explicit bound-service transport: `AndroidMessengerMcpSessionHost`

## Host application integration

The future Android host application must:

1. Include this module and React Native 0.76.5 (or a compatible tested version).
2. Register `AliUniversalConnectorAndroidHostPackage` in its React Native package list.
3. Construct `AndroidMessengerMcpSessionHost(context, targetResolver)` and inject it into `AliUniversalConnectorAndroidHostPackage`.
4. Implement `AndroidMcpServiceTargetResolver` using host-controlled trust configuration. It must return a target only for an explicitly approved integration and include the expected SHA-256 signing-certificate digest. Never trust a service class or certificate supplied only by the discovered app.
5. Import `installAndroidHostNodeBridge` and install it with the `nodejs-mobile-react-native` instance and `NativeModules.AliUniversalConnectorAndroidHost`.
6. In the Node runtime, create the client with `createAndroidHostNodeBridge({ channel: require("rn-bridge").channel })`.
7. Pass the resulting `openSession`, `exchange`, and `closeSession` methods to the universal runtime's `androidHostMcp.host` callbacks.

The existing `UnavailableAndroidMcpSessionHost` remains the default. No session is opened unless the future host app explicitly injects a configured implementation.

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
- Node.js Mobile runtime compatibility with this repository's `engines.node >=20` requirement remains unresolved.
