# Android Host React Native Native Module

This Android library exposes the existing Kotlin host APIs directly to a React Native application. The selected application runtime is React Native 0.88.1 with the matching Hermes V1 runtime; see [Android Application Implementation Plan](../../docs/ANDROID-APPLICATION-IMPLEMENTATION-PLAN.md).

**This library is not a standalone application and does not produce an APK.** Its current Gradle compile-time dependency pin is React Native 0.88.1, aligned with the selected application runtime. Compilation against the actual 0.88.1 Android artifacts and the enabled architecture remains unverified until the build and bridge tests pass.

## Native module

- Module name: `AliUniversalConnectorAndroidHost`
- Package: `AliUniversalConnectorAndroidHostPackage`
- Kotlin module: `AliUniversalConnectorAndroidHostModule`

The application registers the package in its React Native package list and calls the exported methods directly through React Native's `NativeModules` API. No Node.js Mobile runtime, `rn-bridge`, TCP channel, custom `libnode`, or custom Node JNI startup is involved.

### Exposed methods

| Method | Purpose |
|---|---|
| `listInstalledApplications()` | Return bounded visible application metadata |
| `inspectIntegrationInterfaces()` | Inspect declared integration metadata and trust status |
| `inspectMcpService(serverId, packageName, serviceClassName)` | Inspect exact service identity and signer fingerprint |
| `approveMcpService(serverId, packageName, serviceClassName, signingCertificateSha256)` | Persist explicit approval for the inspected identity |
| `isMcpServiceApproved(serverId)` | Resolve current approval against installed identity |
| `revokeMcpService(serverId)` | Revoke the exact MCP service approval |
| `openSession(serverId, protocol)` | Open an approved Android Messenger MCP session |
| `exchange(serverId, sessionId, request)` | Exchange a JSON-RPC 2.0 request |
| `closeSession(serverId, sessionId)` | Close the session |
| `storeCredential(reference, principalId, connectorId, secretBase64)` | Store a scoped secret |
| `retrieveCredential(reference, principalId, connectorId)` | Retrieve a scoped secret |
| `deleteCredential(reference, principalId, connectorId)` | Delete a scoped secret |

The JavaScript Android adapter should call these methods directly and map their results to the existing host callback/provider contracts. It must not import Node-specific runtime modules or reintroduce a message-channel abstraction.

## Application host integration

The application must:

1. Register `AliUniversalConnectorAndroidHostPackage`.
2. Construct `AndroidMcpServiceTrustStore(context)`.
3. Construct `AndroidMessengerMcpSessionHost(context, trustStore)`.
4. Inject the session host and trust store into `AliUniversalConnectorAndroidHostPackage`.
5. Call the module through `NativeModules.AliUniversalConnectorAndroidHost`.
6. Keep approval tied to the exact package, service class, and signer fingerprint.

The explicit `UnavailableAndroidMcpSessionHost` remains deny-by-default. The current `MainApplication` injects `AndroidMessengerMcpSessionHost` with the trust store; do not replace this with an untrusted resolver.

## Trust inspection and approval

The current Arabic application UI performs this flow through the NativeModule:

1. Calls `inspectMcpService` after the user selects a declared Messenger integration.
2. Displays the integration ID, protocol, package name, service class, and SHA-256 signing-certificate fingerprint.
3. Explains that approval permits this connector to open MCP sessions with that exact service identity.
4. Calls `approveMcpService` only after a separate confirmation dialog.
5. Offers revocation through `revokeMcpService`.

The UI and native calls are committed but not yet compiled or exercised on-device.

Inspection is not approval. Discovery metadata must never call `approve` automatically. If the package is updated with a different signing identity, the stored approval stops resolving and the user must inspect and approve the new identity again.

The trust store does not implement a visual approval screen or decide which MCP operations are allowed inside the remote application. The remote service must continue enforcing its own caller-certificate trust, user consent, and per-operation authorization. The future host application should disable Android backup for trust state so approvals are not silently restored onto another installation.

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

## Security requirements for cooperating applications

An exported service is a privileged IPC boundary. The service provider must:

- Verify the calling app identity on every incoming Binder/Messenger request using the framework-provided sender UID and the caller's signing certificate; do not trust package names passed in Bundle fields.
- Require explicit user authorization for the connector and apply that authorization to each exposed operation.
- Enforce read/write/admin policy inside the service, not only in the connector.
- Validate message action, request ID, JSON size, JSON-RPC version, session ownership, and every requested operation.
- Prefer a signature-level manifest permission when both apps share a signing certificate. For independently signed apps, use mutual certificate pinning and app-side consent.
- Never expose a service with unrestricted access to sensitive app data or write operations.

The repository includes `AliUniversalConnectorMcpService`, an abstract Android `Service` base class implementing the Messenger request/reply envelope and session ownership checks. A cooperating app subclasses it and supplies its own caller-trust, consent, permission, and MCP-engine implementations. The target derives caller identity from `Message.sendingUid`, not a package name supplied in the Bundle.

The base class checks caller trust and operation authorization for each message, validates protocol/message fields and JSON-RPC request/response IDs, enforces the payload limit, and binds each session to the actual caller UID and connector integration ID. Sessions are in memory; the target app must tolerate process death and reconnect by opening a new session.

## Scope and limitations

- The connector-side explicit Messenger binding implementation is present in the Android host library.
- The provider-side abstract service is available for cooperating applications; each target app must implement its own authorization policy and MCP engine.
- No arbitrary service discovery, implicit service binding, shell, or child-process execution is used.
- This remains a library integration surface: no standalone host app, APK, or physical-device end-to-end test is claimed by this document.
- The Node.js Mobile/JNI and TCP bridge material belongs to historical isolated experiments and is not part of the selected Android application architecture.

See [Android Host MCP Session Contract V1](../../docs/ANDROID-HOST-MCP-SESSION-CONTRACT-V1.md), [Messenger MCP Service Contract V1](../../docs/ANDROID-MESSENGER-MCP-SERVICE-CONTRACT-V1.md), and [Android Keystore Credential Provider](../../docs/ANDROID-KEYSTORE-CREDENTIAL-PROVIDER.md).
