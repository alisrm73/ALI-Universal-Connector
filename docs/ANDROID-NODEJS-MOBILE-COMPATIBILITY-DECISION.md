# Android Node.js Mobile Compatibility Decision

**Repository:** \`alisrm73/ALI-Universal-Connector\`  
**Decision date:** 2026-12-04  
**Status:** Device-verified compatibility baseline; prerelease runtime, not a production release approval.

## Decision

Use the pinned Node.js Mobile \`24.22.1-0\` ARM64 runtime as the verified Android compatibility baseline for the current native integration work. The repository declares \`engines.node >=20\`; Node.js Mobile 24.22.1 satisfies that major-version floor and has already been executed on the user's physical ARM64 Android device through JNI.

Do not repeat the successful device smoke test unless a concrete runtime, packaging, ABI, or integration regression is reported. The existing evidence is recorded in [android-node24-smoke-validation.md](./android-node24-smoke-validation.md).

## Evidence already recorded

- Node.js Mobile runtime: \`24.22.1-0\`, reporting Node.js \`v24.22.1\`.
- Device architecture/platform: ARM64 / Android.
- JNI startup result: \`node::Start exit code: 0\`.
- The Android test app imported the repository's staged \`PermissionPolicy\` module successfully.
- Both a GitHub Actions APK and a separate local Termux APK were installed and run successfully.
- The local APK build and runtime output are recorded in the existing validation report.

## Compatibility boundary

This establishes that the pinned Node.js Mobile build can start inside the tested Android application process and execute a repository JavaScript module. It does not establish:
- that every supported Android device or ABI is compatible;
- that every Node.js native dependency or MCP transport works on Android;
- child-process/STDIO support;
- that the complete Universal Connector runtime is integrated into a production Android app; or
- that the prerelease build is suitable for production distribution.

The pinned Node.js Mobile build is a prerelease (\`24.22.1-0\`). Keep that distinction visible. Before a production release, replace it only with a stable Node.js Mobile release after verifying the same packaged JNI startup and module-import path once for that new runtime. Do not rerun the already-passed test for the existing pinned build.

## Repository policy

Keep the existing \`engines.node >=20\` requirement unchanged. Do not promote the isolated smoke-test app or experiment branch into the production application as part of this compatibility decision. The validation report remains the source of detailed test output and boundaries.
