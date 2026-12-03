# Android Node.js 24 runtime smoke test

This isolated experimental Android application verifies that the pinned Node.js Mobile 24 runtime can start in-process through JNI on an ARM64 Android device.

It does not modify the existing Android host or React Native bridge modules, and it is not a production host application.

## Pinned runtime

- Recipe repository: https://github.com/fogtape/nodejs-mobile
- Release: https://github.com/fogtape/nodejs-mobile/releases/tag/v24.22.1-0
- Node.js: 24.22.1
- Mobile release: 24.22.1-0 (prerelease; evaluation only)
- Android archive: nodejs-mobile-android-24.22.1-0.zip
- SHA-256: d6fd9f610fe5d81fede8f0d400c5a62723247725a19831835f15abf4f0604250
- License declared by upstream recipe: MIT

The 112 MB runtime archive is not committed. The fetch script verifies the exact SHA-256 published in the GitHub release metadata before extracting the ARM64 library and headers.

## Requirements

- Linux build environment
- JDK 17
- Android SDK platform 35
- Android NDK and CMake 3.22.1
- Gradle 8.9
- ARM64 Android device or emulator (arm64-v8a)

## Prepare the runtime

From the repository root:

    bash android-node24-smoke/scripts/fetch-libnode-arm64.sh

This stages ignored local files under android-node24-smoke/app/libnode. Do not commit the downloaded archive or shared library.

## Build and install

    cd android-node24-smoke
    gradle :app:assembleDebug
    adb install -r app/build/outputs/apk/debug/app-debug.apk

Open the app and press “Run Node.js 24 smoke test”.

## Scope of proof

A successful run proves only that this exact native library loads in this test app and node::Start() executes a small in-process JavaScript file on the tested device.

It does not prove that the Universal Connector runtime, MCP adapters, React Native bridge, or STDIO subprocess workflows are compatible. Those require separate tests.

## Android constraints

- Node.js is initialized at most once per process.
- The runtime starts on a background thread.
- TMPDIR, HOME, working directory, and compile cache are set to app-private directories before startup.
- Android child-process launch is not assumed to work; MCP STDIO subprocess support is outside this smoke test.
- No production dependency, existing Android module, workflow, or main-branch file is changed by this experiment.
