# Android Host React Native Native Module

This Android library exposes the existing Kotlin host APIs directly to a React Native application. The selected application runtime is React Native 0.88.1 with the matching Hermes V1 runtime; see [Android Application Implementation Plan](../../docs/ANDROID-APPLICATION-IMPLEMENTATION-PLAN.md).

**This library is not a standalone application and does not produce an APK.** Its current Gradle dependency pin is still the legacy React Native 0.76.5 API and must be migrated and tested as part of the coordinated application build-tool migration. Do not interpret this README as evidence that the 0.88.1 migration has already been implemented.

## Native module

- Module name: `AliUniversalConnectorAndroidHost`
- Package: `AliUniversalConnectorAndroidHostPackage`
- Kotlin module: `AliUniversalConnectorAndroidHostModule`

The application registers the package in its React Native package list and calls the exported methods directly through React Native's `NativeModules` API. No Node.js Mobile runtime, `rn-bridge`, TCP channel, custom `libnode`, or custom Node JNI startup is involved.

### Exposed methods

| Method | Purpose |
|---|---|
| `listInstalledApplications()` | Return bounded visible application metadata |
| `inspectIntegrationInterfaces()` | Inspect declared integration metadata |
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
4. Inject that session host into `AliUniversalConnectorAndroidHostPackage`.
5. Implement the deliberate approval UI described below.
6. Call the module through `NativeModules.AliUniversalConnectorAndroidHost`.

The default `UnavailableAndroidMcpSessionHost` remains deny-by-default. Do not ship a host app that relies on the default if it is expected to connect to other applications.

## Trust inspection and approval

The host application must:

1. Call `trustStore.inspectCandidate(serverId, protocol, packageName, serviceClassName)` after the user selects a discovered integration.
2. Display the integration ID, protocol, package name, service class, and SHA-256 signing-certificate fingerprint.
3. Explain that approval permits this connector to open MCP sessions with that exact service identity.
4. Call `trustStore.approve(candidate)` only after a separate, deliberate user confirmation.
5. Offer revocation through `trustStore.revoke(serverId, protocol)`.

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
