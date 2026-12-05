# Android Application Architecture and Minimal Implementation Plan

**Status:** Authoritative application decision for the Android connector.
**Target branch:** `feat/android-node24-universal-host-app`
**Scope:** One small Android application whose purpose is to discover, inspect, approve, and securely connect to cooperating Android applications through the existing connector contracts.

## 1. Product boundary

This application is a connector host. It is not a general automation tool and must not attempt to control arbitrary applications.

The first version has one primary job:

1. Discover other installed applications that explicitly declare a supported integration.
2. Let the user inspect the exact application, exported service, protocol, and signing-certificate fingerprint.
3. Require explicit approval for that exact integration.
4. Open an authenticated Messenger session and exchange MCP requests.
5. Apply the existing read/write/admin permission policy and allow the user to revoke access.

A discovered application is not automatically trusted. Discovery must never open a session, invoke a tool, or grant permission.

## 2. Android runtime decision

Use **React Native 0.88.1 with its bundled Hermes V1 runtime** for the Android application.

Use the matching upstream baseline:

| Component | Selected version |
|---|---:|
| React Native | 0.88.1 |
| React | 19.3.0 |
| JavaScript engine | Hermes V1, supplied by React Native |
| Android Gradle Plugin | 9.2.1 |
| Gradle | 9.4.1 |
| Kotlin | 2.2.0 |
| JDK | 17 |
| compileSdk | 37 |
| targetSdk | 36 |
| minSdk | 24 |
| Build Tools | 37.0.0 |
| NDK | 27.1.12297006, only where the selected RN build requires it |

These versions form one coordinated baseline. Do not mix them piecemeal with the repository's older Android build versions.

React Native/Hermes contains its own native implementation. The decision is to remove this project's custom Node.js Mobile, libnode, JNI startup, and Node-to-React-Native TCP integration—not to claim that React Native itself has no native code.

Node.js remains the runtime for the existing Node.js package, CLI, and Node test suite. It is not embedded in the Android APK.

## 3. Existing repository components to preserve

Reuse these existing components; do not duplicate or replace them without a demonstrated defect:

- `:host`: Android package discovery, integration declaration parsing, Messenger service trust and binding, session handling, and Android Keystore credential storage.
- `:react-native-bridge`: Kotlin `AliUniversalConnectorAndroidHostPackage` and its native methods.
- `src/core`: connector registry, discovery, permission policy, connector manager, and credential-vault contracts.
- `src/transports/android-host-mcp-transport-adapter.js`: Android Messenger MCP transport adapter.
- `src/providers/mcp-stdio-connector-provider.js`: reusable provider orchestration when configured with the Android transport. Its historical name does not enable STDIO.
- `src/providers/android-keystore-provider.js`: existing JavaScript credential-provider contract, after its Android binding is adapted to direct React Native NativeModule calls.

The repository currently has Android library modules `:host` and `:react-native-bridge`, but **does not yet have an Android application module `:app`**. The libraries alone do not produce an installable APK.

## 4. Remove the obsolete Android runtime path

The following are not part of the selected Android application architecture:

- Node.js Mobile runtime and `rn-bridge`.
- `ali-android-host-node-bridge.js` and `ali-android-host-react-native.js` as the Android app's communication path.
- Custom `libnode`, custom JNI startup, Node TCP channel, and Node child-process execution inside the APK.

The Kotlin React Native module is called directly through React Native's `NativeModules` API. A small direct JavaScript adapter may map its methods to the existing host callback contract; it must not recreate a Node runtime or a message-channel layer.

Do not delete the two legacy JavaScript bridge files until the direct NativeModule adapter and its replacement tests exist. Then remove the obsolete bridge and its Node-bridge-only test in the same reviewed change. Historical validation documents may remain as archive records, clearly marked as superseded for the Android application.

Do not remove Node.js transports, Node dependencies, or Node tests from the general connector package merely because they are excluded from the APK. They remain part of the separate Node.js product surface.

## 5. Minimal Android feature scope

Keep the first application to three main areas:

1. **Integrations:** discover and list compatible applications; show discovery and connection status.
2. **Integration details:** show package, service, protocol, and signer fingerprint; approve or revoke the exact integration.
3. **Tools and permissions:** list available tools, classify access, and request confirmation for write/admin operations.

Do not add dashboards, accounts, cloud services, analytics, workflow builders, arbitrary app launching, or unrelated settings.

## 6. Android JavaScript boundary

Do not bundle the root `src/index.js` as the Android entry point. It exports Node-specific transports and modules, including implementations that use Node built-ins such as `node:child_process`, `node:path`, and `node:readline`.

Create a dedicated Android entry point that imports only modules verified to run under the selected Hermes version. Register only the Android Messenger MCP transport in the first APK.

The general `createUniversalConnectorRuntime` currently imports Node-only adapters statically. Do not import it into the Android bundle until those dependencies have been separated. Prefer a small Android-specific composition over bundler aliases or fake Node built-ins.

The portable core currently uses Node crypto APIs for identifiers. Replace direct Node-only ID generation in portable core code with an injected secure ID provider: Node supplies its existing Node implementation; Android supplies a platform-backed implementation through the native module. Do not use `Math.random()`.

Audit the actual Android dependency graph for unsupported runtime APIs before bundling. Do not add broad polyfills or dependencies without a specific compatibility failure and separate review.

## 7. Initial Android transport support

| Capability | First APK |
|---|---|
| Android package discovery | Included |
| Declared integration discovery | Included |
| Trust inspection and explicit approval | Included |
| Android Messenger MCP sessions | Included; primary transport |
| Android Keystore credentials | Included |
| HTTPS JSON | Deferred until tested on Hermes |
| MCP Streamable HTTP | Deferred until SDK and Web Streams compatibility are proven |
| STDIO and all STDIO variants | Excluded from APK; remain available to Node.js |
| Local Node HTTP/MCP server | Excluded from APK |

Do not claim that every Node.js transport is available on Android.

## 8. Security requirements

- Do not request `QUERY_ALL_PACKAGES`; retain narrow package visibility.
- Treat third-party metadata as untrusted discovery data.
- Inspect the exact package, service class, enabled/exported state, and current signing-certificate SHA-256.
- Persist approval only after a deliberate user action.
- Re-resolve and re-check the signer before every service bind.
- Bind only with an explicit component; never use implicit service binding.
- Keep the existing permission policy. Unknown operations must not be treated as reads.
- Require explicit approval for write/admin operations and provide revocation.
- Store secrets only through Android Keystore-backed storage; do not add plaintext fallbacks.
- The remote application must independently authenticate the connector caller and enforce its own consent and operation policy.

The existing Messenger service contract and Keystore contract remain authoritative for their detailed message and storage rules.

## 9. Build migration gate

The current repository build files still use the older baseline (AGP 8.7.3, Gradle 8.9, Kotlin 2.0.21, and compileSdk 35), and the bridge currently pins React Native 0.76.5. These are legacy settings, not the selected application baseline.

Before adding the application module:

1. Update the Android build toolchain as one coordinated migration to the selected React Native 0.88.1 baseline.
2. Update the bridge's React Native compile-time API pin to the matching release.
3. Verify that the existing `ReactPackage` and `ReactContextBaseJavaModule` implementation is compatible with that release and its architecture.
4. Keep `:host` and `:react-native-bridge` as libraries; add only one `:app` module.
5. Confirm the library unit/instrumentation tests and the application build manually.

Do not assume that changing version numbers alone is sufficient. If the selected upstream template requires a build-script or native-module compatibility change, make that change explicitly and test it.

## 10. Ordered implementation sequence

Proceed one reviewed step at a time:

1. Reconcile the Android application and bridge documentation with this decision.
2. Audit the Android JavaScript dependency graph and identify the smallest Hermes-compatible composition.
3. Replace the Node.js Mobile bridge with direct NativeModule access and replacement tests; then remove the obsolete bridge files and their obsolete test.
4. Migrate the Android build toolchain and bridge API pin together.
5. Add the single `:app` module and register the existing libraries.
6. Add the minimal three-area application and connect it to the trust-store-backed Messenger session host.
7. Run focused tests and a real cross-app Messenger test manually.
8. Build and inspect the debug APK.

A failed compatibility or security check stops the sequence. Do not work around it by adding unreviewed dependencies, permissions, services, runtimes, or fallback mechanisms.

## 11. Explicit constraints

- No changes to `main`, no merge, and no pull request.
- No GitHub Actions creation or execution.
- No Termux use in this phase.
- No paid service, hosted runtime, or mandatory external server.
- No changes to ALI-QX or unrelated project functionality.
- No custom Node.js Mobile/libnode/JNI runtime in the APK.
- No unrelated features or broad project expansion.
- No APK build or release signing until the implementation gates are passed and separately reviewed.

## 12. Document precedence

This file is the authoritative decision for the Android application runtime, scope, and implementation sequence.

The following files remain authoritative for their narrower contracts:

- `android-host/README.md`: Android library behavior and package visibility.
- `docs/ANDROID-HOST-MCP-SESSION-CONTRACT-V1.md`: host session callback contract.
- `docs/ANDROID-MESSENGER-MCP-SERVICE-CONTRACT-V1.md`: cross-application Messenger IPC and security.
- `docs/ANDROID-KEYSTORE-CREDENTIAL-PROVIDER.md`: credential encryption and storage.
- `docs/ARCHITECTURE.md` and `docs/UNIVERSAL-CONNECTOR-CONTRACT-V1.md`: platform-neutral connector and permission model.

Older Node.js Mobile/JNI documents are historical experiment records only. Their runtime instructions are superseded for the Android APK by this plan; their recorded test results must not be represented as proof of the Hermes application.
