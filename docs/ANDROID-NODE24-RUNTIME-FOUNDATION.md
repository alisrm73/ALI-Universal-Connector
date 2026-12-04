# Android Node.js Mobile 24 Runtime Foundation

**Status:** extracted foundation on a feature branch; not merged into main and not a production app integration.

## Source selection

The extraction uses only the validated building blocks from experiment/android-real-host-two-app-lab:

- JNI startup pattern and pinned Node.js Mobile 24.22.1-0 ARM64 runtime recipe.
- Authenticated loopback TCP framing and Android native server.
- React Native adapter contract that matches the existing Android Host dispatcher.

The isolated React Native smoke-test screen, sample activity, test-only result writer, and standalone app configuration were not copied into the production modules.

The separate experiment/android-nodejs24-libnode branch independently confirms the pinned runtime and JNI smoke-test pattern. It is not merged wholesale.

## Extracted module boundaries

- android-host/node24-runtime: optional Android library for JNI startup and the Node-side TCP channel asset.
- android-host/react-native-bridge: existing host native module plus the new local TCP bridge and React Native channel adapter.
- android-host/settings.gradle.kts: includes the Node 24 library only when -PincludeNode24Runtime=true is supplied, so existing Android host builds remain independent of the prerelease runtime.
- test/android-node24-*.test.js: Node-side framing and React Native adapter contract tests.

## Security controls retained

- TCP server and client are restricted to 127.0.0.1.
- One authenticated peer per server start.
- Fresh 256-bit random token per start; constant-time comparison.
- 2 MiB maximum frame and event names limited to 128 characters.
- Node entry script must resolve inside app-private files storage.
- Startup arguments are bounded and string-only.
- The transport token does not confer trust for Android MCP services.
- Android MCP sessions remain deny-by-default until the app injects the existing certificate-pinned, explicitly approved session host.
- The host app must keep approval and credentials out of Android backup/shared storage as already specified by the Android host documentation.

## Build and validation

The dedicated workflow downloads the exact pinned release archive, verifies its SHA-256, compiles the optional Android runtime AAR, compiles the React Native bridge AAR, and runs the JavaScript test suite. It does not assemble an APK.

A passing AAR build proves compilation and packaging of the extracted libraries only. It does not prove that the full Universal Connector runtime has been bundled or started, that the app registers both packages, or that a real MCP service completes discovery/approval/session exchange on a physical device.

## Deferred work

1. Bundle the actual connector runtime and required JS dependencies for Node.js Mobile.
2. Build the Android host application shell and register Node24RuntimePackage plus AliUniversalConnectorAndroidHostPackage.
3. Connect the Node TCP channel to createAndroidHostNodeBridge and the React Native dispatcher.
4. Inject the real AndroidMessengerMcpSessionHost with the deny-by-default trust store and a deliberate approval UI.
5. Verify the complete physical-device path: startup, channel authentication, discovery, approval denial, explicit approval, MCP initialize/tools/list, permission denial, approved operation, and session close.
6. Only after those checks and user approval, prepare a final APK build.

No APK build, branch deletion, or experiment-branch merge is part of this extraction.
