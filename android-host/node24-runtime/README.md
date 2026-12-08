# Embedded Node.js Mobile 24 runtime

This module embeds the pinned Node.js Mobile runtime through JNI. It has no React Native dependency and is now part of the Android application build.

## Pinned runtime

- Mobile runtime: `24.22.1-0` (pre-release mobile packaging)
- Upstream Node.js: `24.22.1`
- Full ICU build for Arabic and other locale support
- Native ABI: `arm64-v8a` only
- Native runtime minimum: Android API 24
- Archive SHA-256: `d6fd9f610fe5d81fede8f0d400c5a62723247725a19831835f15abf4f0604250`
- License: MIT

The mobile packaging is still pre-release. It must pass a physical ARM64 device smoke test before a release build is approved.

## Android compatibility

The application keeps its existing minimum SDK 23. The manifest explicitly overrides this library's API-24 minimum, and the application starts the Node runtime only when both conditions are met:

- Android API 24 or newer
- Device supports `arm64-v8a`

On API 23 or non-ARM64 devices, the native application and discovery UI remain available; the embedded Node runtime is not loaded. Do not remove this runtime guard or the manifest compatibility declaration without reviewing this boundary.

## Build

From the repository root:

```bash
bash android-host/node24-runtime/scripts/fetch-libnode-arm64.sh
cd android-host
gradle :app:assembleDebug
```

The pinned archive is downloaded and SHA-256 verified during the build. The native runtime is large (approximately 112 MB before APK packaging); it is not committed to Git. CI installs the matching Android NDK and CMake toolchain.

## App startup and bridge

At app-process startup, `AliConnectorApplication`:

1. Starts `AndroidHostTcpBridgeServer` on `127.0.0.1` and an ephemeral port.
2. Writes the one-time 256-bit bridge token to app-private startup configuration.
3. Stages the connector JavaScript sources, TCP channel, and transport-neutral Android bridge into app-private storage.
4. Starts one in-process Node runtime.

The Node entrypoint deletes the startup configuration after reading it, authenticates to the loopback server, and uses the existing Android bridge for application discovery, integration inspection, Messenger MCP sessions, and Keystore credentials. No package installation or remote code download occurs at runtime.

## Trust and execution boundaries

- Only interfaces explicitly approved in the app's integrations screen are passed to the MCP runtime.
- Discovery metadata alone never grants trust.
- The trust record is bound to the Android package, exported service component, and signing-certificate SHA-256.
- The host revalidates trust and signer identity on every MCP exchange; revocation blocks subsequent calls immediately.
- The runtime polls for approved integrations and discovers their MCP tools.
- Tool execution remains deny-by-default. The app exposes per-operation grants/revocation and a JSON input action for each discovered tool. The native host checks the persisted grant on every invocation; write/admin operations also require a one-time approval dialog and a final permission re-check.
- The authenticated native queue forwards UI invocations to the Node runtime, which calls the existing `ConnectorManager.invoke` path. This is implemented in source, but actual Android end-to-end execution remains unverified until the instrumentation and physical-device gates pass.
- The Android runtime currently activates only explicitly approved `android-messenger-mcp` declarations. Other provider/transport implementations in the general JavaScript engine are not automatically exposed in this app.
- The Android Keystore provider and bridge methods exist, and the Node runtime constructs a `CredentialVault`. There is not yet a user-facing credential-management flow or a connection from that vault into MCP tool handlers; do not describe credential management as fully activated.
- The Home activity card records bounded metadata-only events. It does not store credentials, tool arguments, resource contents, or response bodies.

A connected runtime or discovered tool count is not proof that an external integration is available. The runtime can report connected with zero approved services and zero tools.

## Verification boundary

- Latest source validation recorded on 2026-12-08: 218 Node tests passed; Node syntax checks passed; Kotlin compilation passed for the app, app instrumentation sources, host library, host instrumentation sources, and Node runtime module.
- These checks did not assemble or install an APK and did not execute Android instrumentation tests.
- The standard x86_64 emulator does not execute the ARM64 Node native library. A physical ARM64 device smoke test is still required to prove in-app Node startup, live host discovery, approval, MCP tool discovery, actual tool execution, and immediate revocation before release.
- No APK build, install, emulator/device runtime test, or CI run is claimed by this validation record.
