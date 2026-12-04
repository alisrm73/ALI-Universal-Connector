# ALI Universal Connector — React Native Android host

This is the optional Android application shell. It registers:

- \`AliUniversalConnectorAndroidHostPackage\`, injected with
  \`AndroidMessengerMcpSessionHost\` and the deny-by-default
  \`AndroidMcpServiceTrustStore\`.
- \`Node24RuntimePackage\`, which starts the pinned Node.js Mobile 24 runtime.
- The React Native TCP adapter and Android Host dispatcher.

The app copies the generated Node runtime entry into app-private storage,
starts the authenticated loopback bridge only after the user taps the start
button, and reports bounded Android application/interface discovery counts.

## Enable the app module

From \`android-host\`:

\`\`\`bash
npm install
bash node24-runtime/scripts/fetch-libnode-arm64.sh
gradle -PincludeAndroidApp=true :host:assembleDebug :react-native-bridge:assembleDebug :node24-runtime:assembleDebug :app:compileDebugKotlin :app:compileDebugJavaWithJavac
\`\`\`

The optional app module is not included in the default Android library build.
The compile-only validation does not run \`assembleDebug\`, \`assembleRelease\`,
or any APK-producing task.

## Current safety and validation boundary

- Android MCP trust remains deny-by-default.
- No discovered app is automatically trusted or connected.
- The Node-side runtime approval callback returns \`false\`.
- The app currently does not expose trust-store inspect/approve/revoke methods
  in its UI. Therefore no real MCP integration can be approved through this
  initial shell.
- Node.js Mobile 24.22.1-0 is an evaluation prerelease, ARM64-only here.
- No physical-device end-to-end test or APK build is claimed.
