# Android React Native Host App — Initial Foundation

Date: 2026-12-05

## What was added

A separate feature branch adds an optional React Native Android application
under `android-host/app`. The existing Android host and React Native bridge
libraries remain separate library modules.

The app shell:

1. Registers `AliUniversalConnectorAndroidHostPackage`.
2. Injects `AndroidMessengerMcpSessionHost` backed by
   `AndroidMcpServiceTrustStore`.
3. Registers `Node24RuntimePackage`.
4. Starts the loopback TCP bridge and Node.js Mobile only after an explicit
   user action in the app.
5. Bundles the existing Universal Connector runtime source and Android bridge
   client into the Node.js Mobile entry script.
6. Uses the existing Node 24 TCP channel and React Native dispatcher to carry
   host discovery and session requests.
7. Disables Android app backup so trust preferences are not silently restored
   from an app backup.

The optional app module is included only with
`-PincludeAndroidApp=true`. The default Android library build remains
unchanged.

## Deny-by-default behavior

- The app injects the trust store into the Messenger session host.
- No discovered service is approved automatically.
- The Android trust store is injected into both discovery and session handling.
- Trust inspection, approval, and revocation are exposed to the host UI.
- The runtime only attempts MCP discovery if it receives an explicit
  `ali-runtime-start` message for one selected, trusted integration.
- Tool invocation remains subject to the existing connector permission policy
  and a separate user approval callback. No operation is silently authorized.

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
sources. It deliberately does not invoke `assembleDebug` or
`assembleRelease`, and does not produce an APK.


## First CI attempt

The dedicated compile workflow was triggered, but GitHub did not assign a
runner to the job: the job reported `runner_id = 0` and an empty steps list.
The run therefore ended before dependency installation or compilation began.
This is not evidence of a source compilation failure; app compilation remains
unverified until a runner is available.

Run: https://github.com/alisrm73/ALI-Universal-Connector/actions/runs/47431832517

The workflow was adjusted to compile the host, React Native bridge, and Node 24
AARs before compiling the app's Kotlin/Java sources. It still does not invoke
an APK-producing task.

## Android application discovery UI — 2026-12-05

The existing discovery results are now passed from the existing Node entry
script to the React Native app instead of sending counts only.

The existing app screen now displays:
- Android-visible applications returned by the existing native discovery host.
- Each application's package name, enabled state, and launchability.
- Interfaces declared by each application, including protocol and current
  host-verification state.
- An explicit note when no discoverable integration interface is declared.

Only existing React Native components and existing native discovery methods
are used. No dependency, library, protocol, or additional runtime was added.

This is discovery display only. It does not establish a connection, approve an
application, or expose trust-store approval/revocation controls. The existing
Node runtime still has a deny-all approval callback, and the MCP start event
still requires explicit server configuration. No build, APK generation,
workflow run, or physical-device test was performed for this UI change.


## Android integration trust and session connection — 2026-12-05

The existing Android trust store is now shared by the React Native native
module, discovery host, and Messenger session host.

The host UI now:
- Inspects a selected `android-messenger-mcp` service through the existing
  trust store and displays its package, service class, protocol, and current
  signing-certificate SHA-256.
- Saves trust only after the user presses the explicit approval action.
- Shows the trust state returned by the existing discovery host.
- Allows revoking the stored trust decision.
- Offers a connection action only for a declared Messenger MCP service whose
  trust state is verified.
- Starts the existing Android-host MCP transport with the selected service ID.
- Displays the connection result and allows closing the session.

Operation approval requests from the existing runtime are routed to a
confirmation dialog in the host UI and expire as denied after 60 seconds.
The existing permission policy still denies operations that have not been
granted. The host UI now lists the discovered operations, accepts JSON input, and sends
an explicit operation request. The runtime grants the selected operation only
for that invocation, then revokes that temporary policy grant. Write/admin
operations additionally require a separate confirmation dialog; denial or a
60-second timeout rejects the operation.

Only existing project components, APIs, and dependencies are used. No new
technology, library, protocol, or application was added.

No Android build, APK generation, workflow run, or physical-device Messenger
IPC test was performed for these changes. Compilation and real service
connection remain unverified.


The connected-service screen also displays each discovered MCP operation and
its declared access level. The user can submit JSON object input for an
operation. A temporary permission-policy grant is created only for that
specific invocation and revoked in a `finally` block. Write/admin operations
must additionally pass the host UI confirmation callback; read operations
still require the user to press the operation button. Results and errors are
returned to the same operation row.

This provides the existing Android Messenger MCP path with a user-facing
service approval, session connection, operation request, and per-operation
approval flow. It remains unverified until the existing compile-only build and
a real target service test succeed.
