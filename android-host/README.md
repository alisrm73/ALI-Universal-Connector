# ALI Universal Connector — Android Host

This directory contains the Android host libraries and an optional React Native
application shell.

## Library modules

- \`host\`: Android package discovery, Android Keystore credentials, MCP trust
  store, and the explicit Messenger session host.
- \`react-native-bridge\`: React Native native modules and the Node/RN bridge.
- \`node24-runtime\`: optional Node.js Mobile 24 JNI runtime library. It is
  excluded from the default build because the pinned upstream mobile release
  is an evaluation prerelease and its ARM64 native binary is staged separately.

The default build remains a library build and does not create an APK.

## Optional React Native Android application

The application shell is in \`app/\`. It registers the Android Host and Node 24
packages, injects the deny-by-default trust store into the Messenger session
host, and starts the Node runtime only after a user action.

From this directory, install the React Native dependencies and stage the
pinned Node.js Mobile ARM64 runtime:

\`\`\`bash
npm install
bash node24-runtime/scripts/fetch-libnode-arm64.sh
gradle -PincludeAndroidApp=true :host:assembleDebug :react-native-bridge:assembleDebug :node24-runtime:assembleDebug :app:compileDebugKotlin :app:compileDebugJavaWithJavac
\`\`\`

The command above compiles app source code only. It does not build an APK.
The optional app module is included only when
\`-PincludeAndroidApp=true\` is supplied.

## Security and current limitations

- The app manifest sets \`android:allowBackup="false"\`.
- Android MCP trust is deny-by-default; discovery metadata never grants trust.
- The Node runtime approval callback currently denies every request.
- The app shell does not yet expose trust candidate inspection, approval, or
  revocation in its UI. No external MCP service can be approved through this
  initial shell.
- Node.js Mobile 24.22.1-0 is an evaluation prerelease, limited here to
  \`arm64-v8a\`.
- No APK build, device installation, or real-device end-to-end MCP test is
  included in this stage.

See [Android React Native Host App Foundation](../docs/ANDROID-REACT-NATIVE-HOST-APP.md).
