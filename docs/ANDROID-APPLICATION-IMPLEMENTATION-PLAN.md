# Android Application Architecture and Implementation Plan

**Status:** Architecture decision for the first standalone Android application. Documentation-only change; implementation and dependency installation require separate approval.

**Applies to:** `feat/android-node24-universal-host-app` and the Android application assembled from this repository.

**Authoritative baseline reviewed:** `f0e48bd1441dccd2ed065b0bda34d5b8fcc3e41c`.

## 1. Decision summary

Build one standalone Android application that reuses the repository's existing Kotlin host and React Native bridge libraries.

**The application JavaScript runtime will be React Native's bundled Hermes engine. It will not embed Node.js Mobile or libnode.**

This decision removes the custom Node.js startup path that required a handwritten JNI entry point, a separately downloaded libnode archive, a CMake target, and a Node-to-React-Native TCP channel.

The application will call the existing Kotlin React Native package directly through React Native's native-module interface. No custom JNI code, libnode, node24-runtime module, or Node TCP bridge is part of the application.

Important distinction: React Native and Hermes contain native implementation code internally. This decision removes our custom JNI/libnode integration; it does not claim that the React Native framework itself contains no JNI internally.

The repository's Node.js runtime remains the authoritative development, CLI, and test environment. Its Node-only transports remain available to Node consumers. This Android decision does not replace Node.js for desktop/server use.

## 2. Why Hermes is selected instead of another embedded Node runtime

The current repository already pins React Native 0.76.5 as the compile-time API used by `:react-native-bridge`. React Native supplies a JavaScript runtime through Hermes, with a matching Hermes build distributed alongside the React Native version.

Hermes is therefore the smallest coherent Android application runtime already aligned with the repository's existing Kotlin/React Native bridge.

Alternatives considered:

| Option | Decision | Reason |
|---|---|---|
| Node.js Mobile + libnode + custom JNI | Rejected for the Android APK | Reintroduces the custom native startup and runtime packaging path that this decision is intended to remove. |
| Standalone Node executable launched with ProcessBuilder | Rejected as the default | Upstream Node.js documents Android as unsupported/experimental; process execution, packaging, and Node child-process behavior would need independent device validation. It is not a lower-risk replacement. |
| Hermes through React Native | **Selected** | Already matches the repository's React Native bridge dependency and removes the need to embed a second JavaScript runtime. |
| JavaScriptCore | Not selected | It does not improve compatibility with Node.js built-ins and would add a second runtime choice without solving the actual boundary problem. |

Hermes is not Node.js. The Android application must not claim full Node.js API compatibility. It will use a dedicated Android entry point and explicit platform adapters instead of importing the Node entry point.

## 3. Repository architecture to preserve

The following existing modules remain the foundation and must be reused rather than copied or reimplemented:

- `:host`: Android package discovery, declared-interface inspection, Android MCP session contracts, Messenger service binding, trust store, and Android Keystore credential provider.
- `:react-native-bridge`: `AliUniversalConnectorAndroidHostPackage` and the existing Kotlin-to-JavaScript API for discovery, MCP session operations, and credential operations.
- `src/core`: connector registry, permission policy, connector manager, schema validation, and credential-vault contracts.
- `src/transports/android-host-mcp-transport-adapter.js`: the existing Android MCP transport adapter.
- `src/providers/mcp-stdio-connector-provider.js`: reusable provider orchestration for a configured transport. Its name is historical; using it with the Android-host transport does not enable STDIO.
- `src/providers/android-keystore-provider.js`: JavaScript adapter for the existing Android Keystore bridge.

The Android application must not copy these implementations into its own source tree.

## 4. Android application module

Add one Android application module at:

```text
android-host/
  app/
    build.gradle.kts
    src/main/
      AndroidManifest.xml
      java/io/ali/universalconnector/app/
        MainApplication.kt
        MainActivity.kt
        AndroidHostSessionFactory.kt
      assets/
  host/
  react-native-bridge/
  settings.gradle.kts
  build.gradle.kts
```

The exact package namespace and application ID must be finalized once, in the app module, and then used consistently by the manifest, Kotlin package declarations, and tests. Do not reuse the Messenger Lab package IDs.

The app module must use the Android application plugin and depend on:

- `project(":host")`
- `project(":react-native-bridge")`
- the React Native Android runtime at the exact React Native version selected below
- the Hermes artifact supplied for that same React Native version

The existing `:host` and `:react-native-bridge` modules remain Android libraries and continue producing AARs. The new `:app` module is the only module that produces the APK.

## 5. Pinned Android build baseline

Use the repository's checked-in Android CI/build contract as the source of truth:

| Setting | Required value |
|---|---:|
| Android Gradle Plugin | 8.7.3 |
| Gradle | 8.9 |
| Kotlin Gradle Plugin | 2.0.21 |
| JDK | 17 |
| compileSdk | 35 |
| Build Tools | 35.0.0 |
| targetSdk | 35 for the initial app baseline |
| minSdk | 24 for the app |
| Existing host library minSdk | 23; do not raise it solely for the app |
| React Native API currently pinned by the bridge | 0.76.5 (legacy baseline only) |
| React version paired with that legacy baseline | 18.3.1 (not a production target) |
| Java source/target compatibility | 17 |
| Kotlin JVM target | 17 |

React Native 0.76 raises its Android minimum API to 24. Therefore the application must use minSdk 24 even though the reusable host library itself continues to support API 23.

Keep compileSdk and Build Tools aligned with the repository workflow. Do not copy current React Native template values for newer SDKs, AGP, Kotlin, NDK, or Gradle into this project.

**Lifecycle blocker:** React Native 0.76 is now in the unsupported support bracket. Version 0.76.5 is the repository's current compile-time bridge pin, but it must not be treated as the production app dependency. Before adding the app module, select one currently supported React Native release and its matching React version, then migrate the bridge's `compileOnly` dependency and the Android build toolchain together. Do not mix a newer React Native release with the old AGP/Gradle/Kotlin pins by assumption. This version-baseline migration is a required implementation gate, not permission to change files in this documentation step. The current Android library CI baseline remains the baseline for the existing library modules until that coordinated migration is reviewed.

The existing bridge implements the legacy `ReactPackage` API. During the supported React Native version selection, verify its compatibility with that release's architecture and interop layer. If the selected release requires a TurboModule migration, document and test that as part of the bridge migration; do not silently assume compatibility.

Because the selected app runtime uses React Native's bundled Hermes and no custom C++ Node module, do not add a custom libnode, JNI startup, or CMake target. Pin an NDK only if the selected supported React Native build actually requires it; use that release's official template and compatibility matrix rather than copying the old Node 24 experiment's NDK.

## 6. JavaScript package plan

The repository's root `package.json` currently contains the connector's Node dependencies but does not define a React Native application. The app work will add the minimum React Native application toolchain, pinned to the existing bridge API:

- `react` and `react-native`: one matching pair from a currently supported React Native release, selected before implementation.
- the matching React Native Gradle plugin and CLI/Metro packages required by that exact release's official template.

Do not install React Native 0.76.5 for the production app: it is recorded only as the current bridge compatibility pin and is outside the active support window.

Hermes is supplied by the matching React Native Android dependency. Do not add a separately versioned Hermes package.

Keep the existing connector dependencies unchanged until the Android bundle compatibility audit proves which of them are needed by the Android entry point. Do not install Node-only packages into the Android runtime merely because they are present in the root package manifest.

Create and commit one package lockfile during the implementation phase so dependency resolution is reproducible. Do not use floating versions or install the latest versions implicitly.

No paid services, hosted runtime, remote build service, or external runtime server is required.

## 7. Android-specific JavaScript entry point

Do not bundle `src/index.js` as the Android application entry point. It exports Node-specific transports and modules, including STDIO implementations that import `node:child_process`, `node:path`, and `node:readline`.

Create a dedicated Android entry point, for example:

```text
src/platform/android/index.js
src/runtime/android-universal-connector-runtime.js
```

It may import only modules proven compatible with Hermes and the React Native runtime.

Initial Android runtime composition:

1. Construct the existing connector registry, discovery, permission policy, connector manager, transport registry, and transport manager.
2. Register only the Android-host Messenger transport for local cross-app MCP services.
3. Use the existing Android MCP transport adapter and provider orchestration.
4. Inject the Android approval callback into the existing permission-first connector manager.
5. Configure the existing Android Keystore credential provider through the React Native native module.
6. Keep Node-only STDIO providers and Node server entry points out of the Android dependency graph.

Do not import the general `createUniversalConnectorRuntime` until its static imports have been separated from Node-only modules. A dedicated Android factory is preferred over bundler aliases that pretend Node built-ins exist.

### 7.1 Core portability work required

The current core imports `randomUUID` from `node:crypto` in `ConnectorManager`, `TransportManager`, and `CredentialVault`. Remove those direct Node imports from portable core code and inject an ID provider.

For Android, the existing Kotlin bridge should expose an asynchronous ID-generation operation backed by Java's `UUID.randomUUID()` / secure platform randomness. The Android runtime supplies this provider to the core. The Node composition supplies its Node implementation. Do not use `Math.random()` for identifiers.

Audit all uses of `structuredClone`, `Object.hasOwn`, `TextEncoder`, `TextDecoder`, `ReadableStream`, `AbortSignal.any`, `AbortSignal.timeout`, `Request`, `Response`, and `URL` in the Android dependency graph. Add compatibility tests against the exact Hermes version bundled with React Native 0.76.5. If an API is unavailable, use a small project-owned adapter or keep the dependent transport out of the Android bundle; do not add a broad polyfill package without a separate review.

## 8. Direct Kotlin bridge integration

The React Native application must register the existing `AliUniversalConnectorAndroidHostPackage` in its `MainApplication`.

The app must inject a real session-host implementation into that package. The default `UnavailableAndroidMcpSessionHost` is deny-by-default and must never be treated as a working connection.

Create the session host from:

- `AndroidMcpServiceTrustStore` as the target resolver;
- `AndroidMessengerMcpSessionHost` for explicit service binding and Messenger IPC;
- the app's application context.

JavaScript calls the existing `NativeModules.AliUniversalConnectorAndroidHost` API directly. A Node TCP channel, `createAndroidHostNodeBridge`, `installAndroidHostNodeBridge`, `rn-bridge`, and `node24-tcp-channel.mjs` are not used by this architecture.

The Kotlin API must continue to validate server IDs, session IDs, JSON-RPC version, payload size, and errors. Do not bypass the existing host contract.

## 9. Trust, approval, and permission flow

The application must preserve the security boundaries already defined in the repository:

1. Discover packages and declared interfaces only through `AndroidDiscoveryHost`.
2. Treat all third-party metadata as untrusted discovery data.
3. Inspect the exact package, service class, exported/enabled state, and current signing-certificate SHA-256 using `AndroidMcpServiceTrustStore.inspectCandidate`.
4. Show the candidate identity and requested integration details to the user.
5. Persist approval only after a deliberate user action through `AndroidMcpServiceTrustStore.approve`.
6. Resolve approved integrations again before binding; a changed signer, missing package, or stale entry must fail closed.
7. Bind only to an explicit `ComponentName`; never use implicit service binding.
8. Keep operation permissions in the existing ConnectorManager policy. Unknown operations remain non-read by default. Write/admin operations require the existing approval path.
9. Provide a visible revoke action and call the trust store's exact integration revocation method.
10. Store credentials only through `AndroidKeystoreCredentialProvider`; no plaintext preferences, logs, backup, or fallback storage.

Package visibility remains narrow. Do not request `QUERY_ALL_PACKAGES` to make discovery appear more complete.

## 10. Android transport support matrix

The first APK must not claim every Node transport is available on Android.

| Transport / capability | Initial Android APK |
|---|---|
| Android Messenger MCP | In scope; primary cross-app transport |
| Android package discovery | In scope |
| Declared integration interface discovery | In scope |
| Android Keystore credential storage | In scope |
| HTTPS JSON | Candidate only; enable after Hermes Fetch/timeout/response-size tests |
| MCP Streamable HTTP | Deferred until the official MCP client SDK and required Web Streams APIs pass Hermes compatibility tests |
| MCP STDIO | Not supported in the APK; requires Node child-process behavior |
| ALI-QX STDIO | Not supported in the APK |
| MCP request-once STDIO | Not supported in the APK |
| MCP stateless request-once STDIO | Not supported in the APK |
| Local MCP server / Node HTTP server | Not supported in the APK's initial scope |

The Node.js edition retains its existing transports. Android's supported transport set is a platform-specific composition, not a weakening of the permission model.

## 11. Application screens required before a real integration test

The first usable APK must include:

- A startup screen with explicit runtime initialization state and a visible error state.
- An installed-application / declared-integration discovery screen.
- An integration inspection screen showing package, service, protocol, and signer fingerprint.
- A deliberate approval confirmation screen.
- An approved-integrations screen with revoke controls.
- A connector/tool list showing access classification.
- An operation confirmation screen for write/admin actions.
- A connection/session status screen with explicit close and failure reporting.

Discovery must never open a session or invoke a tool. Approval must never imply blanket permission for every operation.

## 12. Validation gates

Do not label the APK production-ready until all applicable gates pass.

### Gate A — build graph
- Gradle resolves the app, host, and React Native bridge modules.
- `:app:assembleDebug` produces an APK.
- The APK contains the matching Hermes runtime and app bundle.
- No libnode, custom Node JNI library, Node TCP bridge, or Messenger Lab fixture is packaged.

### Gate B — Hermes compatibility
- The Android entry point bundles without Node built-in resolution errors.
- Core registry, policy, schema validation, credential-vault contracts, and Android transport tests pass under Hermes.
- ID generation uses the injected platform provider.
- Every runtime API used by the Android bundle is covered by a compatibility test.

### Gate C — Android native integration
- The app registers `AliUniversalConnectorAndroidHostPackage`.
- Discovery returns bounded, declared metadata.
- Android Keystore store/retrieve/delete tests pass on an API 35 emulator/device.
- The injected session host is the real trust-store-backed implementation, not the unavailable default.

### Gate D — real cross-app security and IPC
- Unapproved integrations cannot bind or open sessions.
- Explicit approval succeeds only for the inspected package/service/signer.
- A signer change invalidates approval.
- Read operations work only under their granted policy.
- Write/admin operations are denied until explicitly approved.
- Messenger open, exchange, and close succeed with a separately installed provider fixture.
- Revocation prevents subsequent session opening.

### Gate E — delivery
- Debug APK installs and launches on an API 24+ ARM64 device.
- Startup errors are visible and do not silently close the activity.
- APK package ID, min/target SDK, ABI contents, and signing certificate are inspected.
- Release signing is a separate decision; no signing secrets are committed.

Run checks manually as approved by the project owner. Do not add or invoke GitHub Actions for this work.

## 13. Implementation sequence

Proceed in this order, one reviewed step at a time:

1. Add this application architecture document and reconcile any older Android runtime notes that conflict with it.
2. Audit the Android JavaScript dependency graph and define the minimal Android entry point. No code changes in this audit step.
3. Add the React Native application dependencies and lockfile, after approval.
4. Add the `:app` module and register the existing Kotlin libraries.
5. Add the Hermes-compatible Android runtime composition and injected platform ID provider.
6. Add the application screens and connect the trust-store-backed session host.
7. Run focused unit/build checks, then a real Messenger integration test.
8. Build and inspect the debug APK.

A failed gate stops the sequence. Do not work around a failed compatibility or security check by adding an unreviewed runtime, polyfill, service, dependency, or permission.

## 14. Explicit non-goals

- No changes to the Node.js CLI/runtime behavior.
- No changes to ALI-QX.
- No merge to `main`.
- No branch merge or branch deletion.
- No GitHub Actions workflow creation or execution.
- No Node.js Mobile/libnode/JNI runtime integration in the APK.
- No arbitrary shell or child-process execution in the APK.
- No broad package visibility permission.
- No automatic connector approval or automatic tool execution.
- No paid service or mandatory external server.
- No APK build or release signing as part of this documentation decision.

## 15. Source documents and precedence

This plan is the authoritative Android **application** integration decision for the initial APK. The following existing documents remain authoritative for their respective contracts:

- `android-host/README.md`: Android library behavior, package visibility, and library build baseline.
- `docs/ANDROID-HOST-MCP-SESSION-CONTRACT-V1.md`: JavaScript-to-host session contract.
- `docs/ANDROID-MESSENGER-MCP-SERVICE-CONTRACT-V1.md`: cross-application Messenger security and message protocol.
- `docs/ANDROID-KEYSTORE-CREDENTIAL-PROVIDER.md`: credential encryption, scoping, and storage behavior.
- `docs/ARCHITECTURE.md` and `docs/UNIVERSAL-CONNECTOR-CONTRACT-V1.md`: platform-neutral connector and permission model.

The Node.js Mobile / JNI foundation and compatibility notes remain historical experiments and reference material. Their Node runtime integration instructions are superseded for the Android APK by this decision only. They are not deleted, and their experimental validation results are not reinterpreted as proof of the Hermes application.

## 16. External technical references

- React Native release support policy: https://github.com/reactwg/react-native-releases/blob/main/docs/support.md
- React Native 0.76 Android minimum SDK announcement: https://github.com/react-native-community/discussions-and-proposals/discussions/802
- React Native Hermes documentation: https://reactnative.dev/docs/hermes
- React Native Android application integration: https://reactnative.dev/docs/integration-with-existing-apps
- React Native 0.76 New Architecture compatibility: https://reactnative.dev/architecture/landing-page
- Node.js upstream Android build status: https://github.com/nodejs/node/blob/main/BUILDING.md
- Repository Android CI baseline: `.github/workflows/android-host.yml`
