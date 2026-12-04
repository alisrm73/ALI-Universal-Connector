# Android Node.js 24 + Connector Module Validation

**Validation date:** 2026-12-04  
**Repository:** `alisrm73/ALI-Universal-Connector`  
**Status:** Successful experimental validation; not a production integration.

## Verified on the physical Android device

The user installed and ran the experimental Android application on an ARM64 Android device. The displayed result was:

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

This confirms that Node.js Mobile 24.22.1 started in-process through JNI and successfully imported the connector's `PermissionPolicy` JavaScript module from the test app's local asset copy.

The test module is an exact copy of `src/core/permission-policy.js`, staged in the experimental app as `permission-policy.mjs`. Its source and staged asset were previously checked for identical content/blob SHA.

## Android build evidence

- Experimental branch: `experiment/android-nodejs24-libnode`
- Test source commit: `8bc736ffaf63c1ca5d55800e3df44aa35b4c69ee`
- GitHub Actions workflow: [Android Node.js 24 Native Smoke Check](https://github.com/alisrm73/ALI-Universal-Connector/actions/runs/47229946507)
- Run: `#8`
- Result: `success`
- APK artifact: `node24-android-arm64-debug-apk`
- Artifact size: 36,514,173 bytes
- Artifact SHA-256 digest: `8648cf74d83d2238ca3c0b3b64fddbad98d9b42455eb0b542fca1a8f059c208f`
- Artifact expiry reported by GitHub: 2026-12-10 23:48:46 UTC.

The workflow downloaded the pinned Node.js Mobile ARM64 archive, verified its SHA-256, assembled the Android debug APK on a Linux GitHub Actions runner, and uploaded the artifact. The user then installed and ran the application on the physical device and supplied the successful runtime output above.

## What this proves

1. The pinned Node.js Mobile 24.22.1 ARM64 shared runtime can be packaged into the isolated Android test application.
2. The Android application can start Node.js in-process through JNI.
3. Node.js executes JavaScript on the Android device.
4. A real JavaScript module from this repository, `PermissionPolicy`, can be imported and its export detected successfully.

## What this does not prove

- The full Universal Connector runtime is not yet running inside Android.
- MCP transports/adapters, React Native bridge integration, provider discovery, credentials, or external service operations were not tested by this run.
- Android child-process support and MCP STDIO subprocess workflows were not established.
- The Node.js Mobile release `24.22.1-0` is a prerelease and remains evaluation-only until separately assessed for production use.
- This test does not establish that a complete APK can be built locally on the Termux device; the recorded APK build was performed on GitHub Actions.

## Source and change boundary

The reproducible test project and workflow remain isolated on `experiment/android-nodejs24-libnode`. They do not modify the existing Android host libraries, React Native bridge, or production runtime. The experiment branch had diverged from `main` at the time of this record, so the experimental application and workflow are intentionally not merged into production `main`. This validation record is committed to `main` separately to preserve the verified result without promoting prerelease test infrastructure to production.
