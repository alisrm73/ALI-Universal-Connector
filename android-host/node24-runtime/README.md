# Node.js Mobile 24 Android runtime foundation

This optional Android library hosts the pinned Node.js Mobile 24 runtime in-process through JNI. It is intentionally excluded from the default Android host build because the upstream mobile release is a prerelease and the native ARM64 runtime is downloaded separately.

## Pinned runtime

- Node.js Mobile: 24.22.1-0 (evaluation only; prerelease)
- Node.js: 24.22.1
- ABI: arm64-v8a
- Release archive SHA-256: d6fd9f610fe5d81fede8f0d400c5a62723247725a19831835f15abf4f0604250

## Prepare and compile the AAR

From the repository root:

\`\`\`bash
bash android-host/node24-runtime/scripts/fetch-libnode-arm64.sh
cd android-host
gradle -PincludeNode24Runtime=true :node24-runtime:assembleDebug
\`\`\`

The archive and extracted native library/headers are not committed. The library produces an AAR; this step does not build an APK.

## React Native API

Register Node24RuntimePackage in the host app's React Native package list. The module exposes:

- prepareRuntimeAssets(): copies the authenticated loopback channel module to app-private files and returns its path.
- startNodeRuntime(relativeEntryScriptPath, extraArguments): starts Node.js once per app process. The entry script must already exist inside the app's private files directory. Arguments are strings with bounded count and size.

The Node runtime module does not automatically start the connector or open MCP sessions. The host app must prepare and validate the application bundle and explicitly start the runtime.

## Native bridge transport

The existing AliUniversalConnectorAndroidHostPackage also registers AliNode24TcpBridge. It opens one TCP listener on 127.0.0.1, generates a fresh 256-bit token, authenticates one Node peer, and enforces a 2 MiB frame limit. The token must remain in process memory and must not be logged, persisted to shared storage, or sent outside the app.

On the Node side, use connectNode24TcpChannel({ port, token }) from the copied asset. On the React Native side, use createNode24ReactNativeAdapter({ nativeModule: NativeModules.AliNode24TcpBridge, deviceEventEmitter: DeviceEventEmitter }) as the channel passed to installAndroidHostNodeBridge.

The transport token authenticates only the local Node/RN channel. It does not replace Android package signing-certificate trust, explicit user approval, or target-side per-operation authorization. The default Android MCP session host remains unavailable/deny-by-default unless the app injects an explicitly configured trusted host.

## Boundaries

This module does not include a standalone Android application, visual approval screen, full connector JS bundle, automatic startup, APK workflow, or proof of physical-device end-to-end MCP operation. Node.js Mobile 24.22.1-0 remains evaluation-only until its prerelease status and compatibility are assessed separately. Android child-process/STDIO support is not assumed.
