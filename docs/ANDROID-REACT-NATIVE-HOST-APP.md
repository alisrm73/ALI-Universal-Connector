# Android React Native Host App — Initial Foundation

Date: 2026-12-05

## What was added

A separate feature branch adds an optional React Native Android application
under \`android-host/app\`. The existing Android host and React Native bridge
libraries remain separate library modules.

The app shell:

1. Registers \`AliUniversalConnectorAndroidHostPackage\`.
2. Injects \`AndroidMessengerMcpSessionHost\` backed by
   \`AndroidMcpServiceTrustStore\`.
3. Registers \`Node24RuntimePackage\`.
4. Starts the loopback TCP bridge and Node.js Mobile only after an explicit
   user action in the app.
5. Bundles the existing Universal Connector runtime source and Android bridge
   client into the Node.js Mobile entry script.
6. Uses the existing Node 24 TCP channel and React Native dispatcher to carry
   host discovery and session requests.
7. Disables Android app backup so trust preferences are not silently restored
   from an app backup.

The optional app module is included only with
\`-PincludeAndroidApp=true\`. The default Android library build remains
unchanged.

## Deny-by-default behavior

- The app injects the trust store into the Messenger session host.
- No discovered service is approved automatically.
- The Node-side runtime approval callback returns \`false\`.
- The runtime only attempts MCP discovery if it receives an explicit
  \`ali-runtime-start\` message containing configured server definitions.
- The current UI does not yet expose trust candidate inspection, approval, or
  revocation. No real integration can be approved from this initial shell.

## Validation boundary

This change creates the app source structure and a compile-only CI workflow.
It does not claim that the Android application has been compiled successfully
until that workflow passes.

Not performed:
- No APK build or signing.
- No installation on a physical Android device.
- No real Messenger IPC test.
- No approval UI or end-user integration management.
- No automatic connector activation.
- No proof that the Node.js Mobile prerelease is production-ready.

Node.js Mobile 24.22.1-0 remains pinned as an evaluation prerelease and the
native runtime is limited to ARM64.

## Compile-only check

The dedicated workflow installs the React Native and Node runtime dependencies,
verifies the pinned ARM64 libnode archive, and compiles the app's Kotlin/Java
sources. It deliberately does not invoke \`assembleDebug\` or
\`assembleRelease\`, and does not produce an APK.


## First CI attempt

The dedicated compile workflow was triggered, but GitHub did not assign a
runner to the job: the job reported \`runner_id = 0\` and an empty steps list.
The run therefore ended before dependency installation or compilation began.
This is not evidence of a source compilation failure; app compilation remains
unverified until a runner is available.

Run: https://github.com/alisrm73/ALI-Universal-Connector/actions/runs/47431832517

The workflow was adjusted to compile the host, React Native bridge, and Node 24
AARs before compiling the app's Kotlin/Java sources. It still does not invoke
an APK-producing task.
