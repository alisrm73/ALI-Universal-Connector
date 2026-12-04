# Android Node.js 24 — Termux Validation Log

## Scope and safety boundary
- Repository: ALI-Universal-Connector
- Working branch: feat/android-node24-universal-host-app
- Validation environment: Termux on Android, Node.js v24.22.3
- ALI-QX remains read-only.
- No APK build was run.
- This log records reported device results only; it does not claim full Android application integration.

## 2026-12-04 — Dependency installation and Android Host runtime test

### Initial failure in shared Android storage
The first test attempt from /storage/emulated/0/Download/ALI-Universal-Connector failed during ESM module resolution because @modelcontextprotocol/client was not present in the local installation. The package is declared in package.json. This was a local dependency-installation problem, not evidence of a defect in the Android Host runtime test.

Running npm install in shared Android storage then failed while npm attempted to create a symbolic link:

    EACCES: permission denied, symlink '../which/bin/node-which'

### Termux-home workaround and copy caveat
A copy was attempted into $HOME/ALI-Universal-Connector. The copy command reported a permission error for .git/objects/info/commit-graphs/commit-graph-chain. Therefore, the copy operation was not fully successful, and the copied Git metadata must not be assumed complete. No deletion or modification of the original shared-storage project was reported.

Despite that copy warning, the user changed into the Termux-home directory, removed the copied node_modules directory, and ran npm install there.

Reported installation result:
- added 17 packages
- found 0 vulnerabilities
- npm command completed successfully

### Android Host MCP runtime test
Command: node --test test/android-host-universal-runtime.test.js

Reported result:
- Tests: 1
- Passed: 1
- Failed: 0
- Cancelled: 0
- Skipped: 0
- Duration: approximately 824 ms
- Test: universal runtime composes Android Host MCP with discovery, permission checks, invocation, and close

The passing test exercises the Universal Connector runtime with a fixture/fake Android host callback implementation. It verifies provider composition, discovery registration, default permission denial, explicit permission grant, MCP tool invocation, and session close.

### What this result proves
It proves that the tested JavaScript Universal Runtime + Android Host MCP adapter path works under Node.js v24.22.3 in Termux after dependencies were installed.

### What this result does not prove
- Node.js Mobile 24 embedded inside a real Android application.
- JNI/libnode startup and lifecycle in the actual app.
- A live React Native ↔ Node.js 24 bridge connection.
- Registration and operation of the real Android native host package.
- Real Android Messenger IPC or a production Android MCP session host.
- Trusted package identity, user approval UI, or end-to-end permission enforcement on-device.
- APK assembly or installation.

## Next validation step
Run the complete JavaScript test suite from the Termux-home working directory with: npm test
Record the full summary and investigate any failure before proceeding to native/app integration.

## Current status
- Dependency installation in Termux home: PASSED.
- Focused Android Host MCP Universal Runtime test: PASSED (1/1).
- Completeness of copied Git metadata: NOT VERIFIED; copy emitted a permission error.
- Full JavaScript test suite: NOT YET RUN in this working copy.
- Real Android application integration: NOT YET VERIFIED.
- APK build: NOT STARTED.

## 2026-12-04 — Complete JavaScript test suite

Command: `npm test`

Reported result from the Termux-home working copy:
- Tests: 172
- Passed: 172
- Failed: 0
- Cancelled: 0
- Skipped: 0
- Todo: 0
- Duration: approximately 10.08 seconds

The reported suite output includes successful coverage for discovery of remote MCP and HTTP API providers through one manager, and a real local MCP STDIO child-process invocation.

### What this result proves
The complete JavaScript test suite passed in the reported Termux environment using Node.js v24.22.3.

### What this result does not prove
This is JavaScript test-suite evidence. It does not by itself prove Node.js Mobile embedded in the Android app, a live React Native/native bridge, production Android Messenger IPC, or a built APK.

## Updated status
- Focused Android Host MCP Universal Runtime test: PASSED (1/1).
- Complete JavaScript test suite: PASSED (172/172).
- Copied Git metadata completeness: NOT VERIFIED; original copy emitted a permission error.
- Real Android application integration: NOT YET VERIFIED.
- APK build: NOT STARTED.
## 2026-12-04 — Selective audit of the Node.js Mobile 24 experiments

### Sources inspected
- `experiment/android-real-host-two-app-lab`: isolated `android-node24-smoke` React Native/JNI application and `experiments/node24-react-native-channel` prototypes.
- `main`: Android Host library, React Native bridge library, Android Messenger session host, and Universal Connector runtime.
- `feat/android-node24-universal-host-app`: current integration branch and Android Host library wiring.

### Reusable experimental components
- ARM64 Node.js Mobile 24.22.1-0 packaging and JNI startup pattern (`libnode.so`, Node headers, CMake, and `node::Start`).
- Android loopback TCP bridge bound to `127.0.0.1`, using an ephemeral port, a fresh 256-bit per-start token, newline-delimited JSON, and a 2 MiB frame bound.
- Node-side channel API (`on`, `removeListener`, `post`, `close`) and React Native adapter API (`addListener`, `removeListener`, `post`, `close`). These method shapes match the existing Android Host bridge's expected channel contracts.
- Existing isolated tests cover the in-memory channel contract, the TCP framing/authentication path against a local fake peer, and the React Native adapter against a fake event emitter/native module.

### Integration gaps confirmed by source inspection
- The experimental `android-node24-smoke` app's `MainApplication` registers only `Node24TcpBridgePackage` and `Node24RuntimePackage`; it does not register `AliUniversalConnectorAndroidHostPackage`.
- The experimental app's Gradle dependencies include React Native/Hermes and AppCompat only; they do not include the repository's `:host` and `:react-native-bridge` Android library projects.
- The smoke app's Node runtime copies and runs only `node24-tcp-integration.mjs` and `node24-tcp-channel.mjs`. It does not stage or load the complete `src/` Universal Connector runtime or its npm dependencies.
- The smoke app's React Native screen performs a TCP readiness/response/acknowledgement demonstration. It does not install `installAndroidHostNodeBridge` or call the Android Host native module.
- The existing production Android Host package defaults to `UnavailableAndroidMcpSessionHost`. A real app must explicitly inject an `AndroidMcpSessionHost` backed by host-controlled trust and certificate-pinned approval. No such production resolver/consent implementation is present in the smoke app.
- The experiment README explicitly limits its proof to Node.js Mobile ↔ Android loopback TCP ↔ React Native event delivery; it excludes Android Host MCP dispatch, provider discovery, Messenger IPC, and the full Universal Connector runtime.

### Integration decision
Do not merge either experiment branch wholesale. Preserve both experiment branches for now. Selectively reuse the Node.js Mobile JNI/bootstrap and bounded loopback transport only after adapting them into the current host-app project. The integration must additionally:
1. Include the existing `:host` and `:react-native-bridge` Android libraries and register `AliUniversalConnectorAndroidHostPackage`.
2. Wire the React Native TCP adapter to `installAndroidHostNodeBridge` and the registered native module.
3. Start the actual Universal Connector runtime inside Node.js Mobile and supply the resulting host callbacks to `androidHostMcp`.
4. Keep session access denied by default until a real host-controlled approval/trust resolver and signing-certificate pin are implemented.
5. Package and resolve the engine source and required npm dependencies inside the app-private Node.js runtime filesystem, then verify module loading on-device.

### Audit outcome
This was a read-only source audit. No experiment branch was merged, no production source was changed, no experimental branch or file was deleted, and no APK was built. The existing experiment branches remain preserved.

## Updated integration status
- Node.js Mobile 24 JNI smoke compatibility: experimentally demonstrated on-device in the earlier recorded isolated app.
- Node.js 24 ↔ React Native loopback transport: experimental source and fake-peer tests present; physical-device result is not claimed by this audit.
- Existing Android Host MCP bridge: available as Android libraries, but not registered or wired into the smoke app.
- Full Universal Connector runtime inside Node.js Mobile Android app: NOT YET INTEGRATED.
- Trusted Android Messenger session host in the app: NOT YET CONFIGURED.
- APK build for the integrated connector app: NOT STARTED.
## 2026-12-04 — Review of the experimental Android TCP workflow failure

Workflow inspected: [Node 24 Android Loopback TCP Integration — run 47330103293](https://github.com/alisrm73/ALI-Universal-Connector/actions/runs/47330103293).

Job: `Build ARM64 Node 24 Android TCP test app` (job ID `145031298434`).

Observed result: dependency installation, JDK/Android SDK setup, Gradle setup, and pinned ARM64 Node.js Mobile download/checksum verification all passed. The `:app:assembleDebug` step failed during React Native Gradle project configuration.

Exact reported configuration errors:
- `Couldn't determine CLI location!` — React Native Gradle plugin requested an explicit `react { cliFile = file(...) }` pointing to the React Native CLI.
- It also attempted to read `/home/runner/work/ALI-Universal-Connector/ALI-Universal-Connector/node_modules/react-native/ReactAndroid/gradle.properties`, which did not exist at that repository-root path.

Interpretation: this is a React Native Gradle root/CLI path configuration failure in the isolated experiment workflow, before Android app compilation or APK packaging. It is not evidence that the JNI source or Node.js runtime failed to compile. The workflow run produced no APK artifact.

Action taken: read-only diagnosis only. No workflow rerun, build, source edit, or experiment-branch change was made.

### Updated experiment evidence
- The separate `experiment/android-nodejs24-libnode` workflow run `47229946507` is recorded as successful and produced the earlier isolated JNI smoke APK.
- The newer loopback TCP app workflow run `47330103293` failed at React Native Gradle configuration; its TCP app APK was not produced by that run.
- The current integration branch must use its own correct React Native CLI/root paths; do not copy the failed experiment workflow configuration blindly.

## 2026-12-04 — Android host application integration preparation

### Existing production components verified
- `android-host/host` already contains `AndroidMessengerMcpSessionHost` and the `AndroidMcpServiceTargetResolver` interface.
- The resolver must return a target only from host-controlled trust configuration. A missing target is rejected with `SecurityException`; the target must include a 64-character SHA-256 signing-certificate pin.
- `AndroidMessengerMcpSessionHost` verifies that the target service exists, is enabled and exported, and that its installed signing certificate matches the configured pin before binding.
- `AliUniversalConnectorAndroidHostPackage` accepts an injected `AndroidMcpSessionHost`; its default remains `UnavailableAndroidMcpSessionHost`.
- `installAndroidHostNodeBridge` requires the registered native module and the Node.js Mobile React Native channel. The Node-side `createAndroidHostNodeBridge` exposes the callbacks required by `createUniversalConnectorRuntime({ androidHostMcp })`.
- The current `android-host/settings.gradle.kts` includes only the `:host` and `:react-native-bridge` library modules. It does not yet include a standalone application module.

### Host integration constraints
- Do not use discovered package metadata as an approval decision or as the source of a trusted certificate pin.
- The host app must own a persistent, explicit approval/allowlist flow that binds the integration ID, package name, service class, protocol, and SHA-256 signing-certificate digest.
- The initial trust store must be empty and the resolver must deny every integration not explicitly approved by the host user.
- Register the existing native package with an injected `AndroidMessengerMcpSessionHost`; do not change the library's safe unavailable default.
- Keep the Node.js Mobile TCP listener bound to `127.0.0.1`, with an ephemeral port and per-start token. Do not expose a network listener beyond loopback.
- Do not enable STDIO child-process providers in the embedded Android runtime until their support is separately validated. Android Host MCP is the intended Android-native path.
- Do not start APK packaging until the application bootstrap, engine module loading, trust/consent path, and native bridge tests pass.

### Preparation outcome
This pass verified the integration contracts and documented the host-app requirements. It did not create an Android app module, alter production runtime code, change either experiment branch, or run an APK build. The next implementation unit is the host-owned deny-by-default trust store and explicit approval interface, followed by injection into the existing native package.


## 2026-12-04 — Deny-by-default Android MCP trust store added

### Implementation
Added `AndroidMcpServiceTrustStore` in the Android host library. It implements the existing `AndroidMcpServiceTargetResolver` contract and persists approvals in app-private SharedPreferences.

The API is deliberately split into separate operations:
1. `inspectCandidate(serverId, protocol, packageName, serviceClassName)` validates the installed service and reads its current signing-certificate SHA-256 from Android PackageManager. It does not grant trust.
2. The host application's approval UI must display the integration ID, protocol, package name, service class, and certificate fingerprint, then obtain an explicit user confirmation.
3. `approve(candidate)` re-inspects the installed service and certificate before persisting the approval. A changed certificate is rejected.
4. `resolve(serverId, protocol)` returns a target only when a stored approval exists and the currently installed package/service/certificate still match. Missing, malformed, stale, uninstalled, or changed entries fail closed.
5. `revoke(serverId, protocol)` removes one approval.

### Security properties and limits
- The trust store starts empty; discovery never writes approvals.
- Only `mcp` and `ali-qx` protocols and validated integration/package identifiers are accepted.
- The service must exist, be enabled, and be exported.
- The signing identity is obtained from PackageManager, not accepted as a caller-supplied fingerprint.
- The current implementation intentionally supports exactly one current app signer; multi-signer packages are rejected.
- The host app must call `approve` only from a deliberate confirmation action. The library provides the trust storage and candidate inspection API, not a finished user interface.
- The trust record contains identity metadata, not credentials. It is stored in app-private SharedPreferences; credential secrets remain in the existing Android Keystore provider.
- The existing `UnavailableAndroidMcpSessionHost` default is unchanged. The new trust store must still be explicitly injected by the future host app.

### Verification status
- Source was reviewed after creation.
- Android 9–12 signer lookup uses the legacy PackageManager overload; Android 13+ uses `PackageInfoFlags`.
- No Android compile, unit test, instrumentation test, device test, or APK build has yet been run for this new class. Treat compile/runtime validation as pending.
- No existing production runtime or experiment branch was modified.


## 2026-12-04 — Kotlin signer variance fix and CI verification

### Source correction
Commit: `8b8d8c4c77bd7d0b2e72aff8c536f670a02e3f79` — `Fix Kotlin signer array variance in Android MCP trust store`.

In `android-host/host/src/main/kotlin/io/ali/universalconnector/androidhost/AndroidMcpServiceTrustStore.kt`, the signer collection was changed from an invariant array declaration to `List<Signature>`, and the PackageManager signer arrays are converted to lists before the single-signer validation. This resolves the Kotlin array variance/type mismatch while retaining the existing one-current-signer policy.

### Android Discovery Host workflow
Workflow run [Android Discovery Host #174](https://github.com/alisrm73/ALI-Universal-Connector/actions/runs/47422309747), on commit `8b8d8c4c77bd7d0b2e72aff8c536f670a02e3f79`:
- Overall result: **SUCCESS**.
- Android host unit tests: passed.
- Android host library compilation: passed.
- React Native Android bridge library compilation: passed.
- Android Keystore instrumentation tests ran on the Android emulator: **3 tests completed successfully**.
- The Gradle instrumentation task reported `BUILD SUCCESSFUL`.

### Connector Tests workflow
Workflow run [Connector Tests #451](https://github.com/alisrm73/ALI-Universal-Connector/actions/runs/47422309450), on the same commit:
- Overall result: **SUCCESS**.
- Node.js unit test suite: passed.
- Live GitHub read-only integration: passed.

### Updated verification status
- Kotlin signer variance correction: VERIFIED by successful Android Kotlin compilation.
- Android host unit tests: PASSED.
- Android host library compilation: PASSED.
- React Native Android bridge library compilation: PASSED.
- Android Keystore emulator instrumentation: PASSED (3 tests completed).
- Connector test workflow and read-only GitHub integration: PASSED.
- Full Android application integration with embedded Node.js Mobile 24: NOT YET VERIFIED.
- Production React Native ↔ Node.js Mobile bridge wiring and real Messenger MCP session: NOT YET VERIFIED.
- APK build: NOT STARTED.

These workflows validate the Android libraries and their tests; they do not establish that a standalone Android application or integrated connector APK has been assembled.


## 2026-12-05 — Android Messenger MCP protocol normalization

### Change
- Kept the discovered service declaration protocol `android-messenger-mcp` unchanged in package metadata and discovery results.
- Added an internal protocol boundary mapping: `android-messenger-mcp` → `mcp`; existing `mcp` and `ali-qx` values remain unchanged.
- The trust store normalizes before validation, persistence, lookup, and revocation, so an approval is keyed consistently as MCP and discovery metadata is not rewritten.
- `AndroidMessengerMcpSessionHost` resolves the trusted target and sends the canonical `mcp` protocol over the Messenger session contract.
- Added unit coverage for alias normalization, existing protocol preservation, and rejection of unsupported protocols. Existing parser coverage continues to assert that the declared `android-messenger-mcp` protocol remains discovery metadata.

### Security boundary
- The mapping does not create or grant trust. The trust store remains empty by default, and session opening still requires an explicitly approved package/service/signing-certificate target.
- The original Android service declaration and service component are unchanged.

### Verification status
- Source changes and test additions committed to `feat/android-node24-runtime-foundation`.
- Android/Connector CI verification: pending.
- Real device Messenger IPC and end-to-end app path: not yet verified.
- APK build: not started.
