# Android Node.js Mobile Compatibility Decision

> **Historical archive — not the Android application architecture.** This file preserves results from the isolated Node.js Mobile/JNI experiment. That experiment is superseded for the Android application by [Android Application Implementation Plan](ANDROID-APPLICATION-IMPLEMENTATION-PLAN.md), which selects React Native 0.88.1 with Hermes V1 and direct React Native NativeModule access. The recorded experiment results remain historical evidence only; they do not establish production application integration or Hermes compatibility.


**Decision date:** 2026-12-04  
**Repository requirement:** `engines.node >=20`  
**Validated runtime:** Node.js Mobile `24.22.1-0`, ARM64

## Decision

Node.js Mobile `24.22.1-0` is the validated Android ARM64 smoke-test runtime for this repository. It satisfies the repository's declared Node.js major-version floor (`>=20`) and has been started in-process through JNI on a physical Android ARM64 device.

Node.js Mobile `18.20.4` does not satisfy the repository requirement and is not a compatible runtime for this project.

The validated `24.22.1-0` package is a prerelease. This decision therefore establishes **experimental Android runtime compatibility**, not a production support commitment or a guarantee for every Node.js Mobile release.

## Physical-device evidence

The user-installed Android test application returned:

```text
node::Start exit code: 0

{
  "version": "v24.22.1",
  "mobile": "24.22.1-0",
  "arch": "arm64",
  "platform": "android",
  "moduleLoaded": true,
  "moduleExport": "Permission Policy"
}
```

The test imported a staged, byte-identical copy of this repository's `src/core/permission-policy.js`.

The same result was observed from:
- GitHub Actions-built APK, workflow run [47229946507](https://github.com/alisrm73/ALI-Universal-Connector/actions/runs/47229946507).
- A separate local Termux/Gradle APK build and installation on the physical ARM64 Android device.

The detailed build, runtime, native-link, and test boundaries are recorded in [android-node24-smoke-validation.md](android-node24-smoke-validation.md).

## What is confirmed

- Node.js Mobile 24.22.1-0 starts inside an Android ARM64 application through JNI.
- The runtime reports Node.js 24.22.1, mobile release 24.22.1-0, Android platform, and ARM64 architecture.
- A real connector JavaScript module can be imported and inspected.
- The runtime's major version satisfies `engines.node >=20`.

## What is not confirmed

- The complete Universal Connector runtime has not been started inside the Android application.
- MCP transports, subprocess/STDIO support, external service operations, and all runtime dependencies have not been verified together on Android.
- The experimental prerelease is not declared production-ready.
- This compatibility result does not create a standalone Android application or APK target in the production repository.

## Maintenance rule

Do not repeat the successful physical-device smoke test merely to reconfirm the same result. Revisit this decision only when the pinned runtime changes, the Android ABI changes, or a new integration failure provides a concrete reason.
