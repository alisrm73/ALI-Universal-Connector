# Android Node.js 24 + Connector Module Validation

> **Historical archive — not the Android application architecture.** This file preserves results from the isolated Node.js Mobile/JNI experiment. That experiment is superseded for the Android application by [Android Application Implementation Plan](ANDROID-APPLICATION-IMPLEMENTATION-PLAN.md), which selects React Native 0.88.1 with Hermes V1 and direct React Native NativeModule access. The recorded experiment results remain historical evidence only; they do not establish production application integration or Hermes compatibility.


**Validation date:** 2026-12-04  
**Repository:** `alisrm73/ALI-Universal-Connector`  
**Status:** Successful experimental validation; not a production integration.

## 1. Node.js runtime and connector module on the physical Android device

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

The test module is an exact copy of `src/core/permission-policy.js`, staged in the experimental app as `permission-policy.mjs`. Its source and staged asset were checked for identical content/blob SHA.

## 2. Android build evidence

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

## 3. Additional native compile, link, and dynamic-load tests in Termux

A separate scratch directory was used:

```text
$HOME/node24-cmake-test
```

The test used copies of the existing JNI source, Node.js headers, and ARM64 `libnode.so`. It did not edit the original Android test project or production connector source.

### 3.1 C++ syntax check

Command used Clang with C++20 and the Termux and Node.js include directories:

```bash
clang++ -std=c++20 -fsyntax-only \
  -I"$PREFIX/include" \
  -I"$HOME/node24-cmake-test/libnode/include/node" \
  "$HOME/node24-cmake-test/node24smoke.cpp"
```

Observed result: `EXIT CODE: 0`.

### 3.2 Shared-library link

The JNI source was compiled as a shared library and linked against the copied ARM64 Node.js library, Termux C++ runtime, and Android system libraries.

Observed result: `LINK EXIT CODE: 0`.

Output:

- File: `libnode24smoke.so`
- Size: 108 KB
- ELF class: ELF64
- Byte order: little-endian
- ELF type: shared object (DYN)
- Machine: AArch64

The output's recorded dynamic dependencies were:

```text
libnode.so
liblog.so
libandroid.so
libc++_shared.so
libdl.so
libm.so
libc.so
```

### 3.3 Dynamic loading of libnode.so

A small standalone C loader called `dlopen("./libnode/arm64-v8a/libnode.so", RTLD_NOW | RTLD_LOCAL)`.

- Initial attempt without an explicit library search path failed because the dynamic loader could not find `libc++_shared.so`.
- The C++ runtime was confirmed to exist at `$PREFIX/lib/libc++_shared.so`.
- Retest with `LD_LIBRARY_PATH="$PREFIX/lib"` succeeded:

```text
DLOPEN SUCCESS: libnode.so loaded
LOAD EXIT CODE: 0
```

This proves that the ARM64 Node.js shared library was dynamically loaded successfully in the Termux process when its C++ runtime dependency was made discoverable. The loader then called `dlclose`.

### 3.4 Dynamic loading of the custom JNI shared library

A second standalone C loader called `dlopen("./libnode24smoke.so", RTLD_NOW | RTLD_LOCAL)`. The test set both the Termux library directory and the copied Node.js ARM64 library directory in `LD_LIBRARY_PATH`:

```bash
LD_LIBRARY_PATH="$PREFIX/lib:$PWD/libnode/arm64-v8a" ./loader-smoke
```

Observed result:

```text
JNI LIBRARY LOAD SUCCESS
JNI LOAD EXIT CODE: 0
```

This confirms that the Termux process dynamically loaded the custom AArch64 JNI shared object, and its dependencies were resolved in that Termux process. The loader then called `dlclose`.

**Boundary:** this was a Termux-process `dlopen` test of both `libnode.so` and the custom `libnode24smoke.so`. It did not execute JNI entry points or `node::Start()` through the newly built shared object, and it did not load that custom library inside an Android application's process.

## 4. What this proves

1. The pinned Node.js Mobile 24.22.1 ARM64 shared runtime can be packaged into the isolated Android test application.
2. The Android application can start Node.js in-process through JNI.
3. Node.js executes JavaScript on the Android device.
4. A real JavaScript module from this repository, `PermissionPolicy`, can be imported and its export detected successfully.
5. On the Termux device, Clang can syntax-check the JNI source using C++20 and the available headers.
6. On the Termux device, Clang can link that JNI source against the ARM64 `libnode.so` and produce an AArch64 shared object.
7. The Termux process can dynamically load the ARM64 `libnode.so` with `dlopen` when `$PREFIX/lib` is supplied through `LD_LIBRARY_PATH`.
8. The Termux process can dynamically load the newly built `libnode24smoke.so` when both the Termux C++ runtime and copied Node.js library directories are discoverable.

## 5. What this does not prove

- The full Universal Connector runtime is not yet running inside Android.
- MCP transports/adapters, React Native bridge integration, provider discovery, credentials, or external service operations were not tested by these runs.
- Android child-process support and MCP STDIO subprocess workflows were not established.
- The custom JNI library has not yet been loaded and exercised inside an Android application process.
- A full local Gradle/Android APK build on Termux has not been demonstrated. The recorded APK build was performed on GitHub Actions.
- The Node.js Mobile release `24.22.1-0` is a prerelease and remains evaluation-only until separately assessed for production use.
- The Termux `dlopen` result does not by itself establish that Android's application linker namespace will resolve the same dependencies in an APK. Android app packaging and in-app loading still require a separate test.

## 6. Source and change boundary

The reproducible test project and workflow remain isolated on `experiment/android-nodejs24-libnode`. They do not modify the existing Android host libraries, React Native bridge, or production runtime. The experiment branch had diverged from `main` at the time of this record, so the experimental application and workflow are intentionally not merged into production `main`. This validation record is committed to `main` separately to preserve verified results without promoting prerelease test infrastructure to production.

The Termux scratch directory `$HOME/node24-cmake-test` is separate from the source project. No cleanup or deletion of that directory is included in this validation record.

## 7. Local Android APK build and on-device runtime validation in Termux

**Validation date:** 2026-12-04

After the GitHub Actions APK validation, the user completed a separate local build on the physical ARM64 Android device from the isolated working copy:

```text
$HOME/ALI-Universal-Connector-node24-smoke/android-node24-smoke
```

The local build environment and compatibility adjustments were limited to this isolated smoke-test copy:

- Termux native ARM64 environment.
- Gradle 8.9, kept separate from the already installed Gradle 9.9.2.
- Java and Kotlin compilation targets aligned to JVM 17.
- The ARM64 AAPT2 executable supplied through `android.aapt2FromMavenOverride`, with `LD_PRELOAD` removed for the Gradle process.
- The prebuilt ARM64 JNI library and its packaged native dependencies were used; this local build configuration did not run CMake or rebuild the JNI library.

The successful command was:

```bash
env -u LD_PRELOAD "$HOME/tools/gradle-8.9/bin/gradle" \
  --no-daemon --stacktrace \
  -Pandroid.aapt2FromMavenOverride="$AAPT" \
  :app:assembleDebug
```

Observed build result:

```text
> Task :app:processDebugResources UP-TO-DATE
> Task :app:compileDebugKotlin
> Task :app:compileDebugJavaWithJavac NO-SOURCE
> Task :app:mergeDebugNativeLibs UP-TO-DATE
> Task :app:packageDebug
> Task :app:assembleDebug

BUILD SUCCESSFUL in 1m 1s
35 actionable tasks: 9 executed, 26 up-to-date
```

The resulting APK was verified at:

```text
$HOME/ALI-Universal-Connector-node24-smoke/android-node24-smoke/app/build/outputs/apk/debug/app-debug.apk
Size: 115 MB
```

The user opened the APK with `termux-open`, completed installation through Android's installer, launched the app, and supplied this on-device result from the locally built APK:

```text
RUN NODE.JS 24 + CONNECTOR MODULE TEST

node::Start exit code: 0

{"version":"v24.22.1","mobile":"24.22.1-0","arch":"arm64","platform":"android","moduleLoaded":true,"moduleExport":"Permission Policy"}
```

This is a second, independent APK build-and-run path: the earlier APK was built by GitHub Actions, while this APK was assembled locally on the Android device in Termux. The local APK's runtime result confirms that Node.js Mobile 24.22.1 started through JNI on ARM64 Android and that the test app imported the staged `PermissionPolicy` module successfully.

**Scope and limits:** the local build used a prebuilt JNI shared library; it does not prove that the local Gradle build compiled the JNI C++ source. The result still validates only the isolated Node.js + PermissionPolicy smoke test. It does not establish that the full Universal Connector runtime, MCP, React Native bridge, provider discovery, credentials, external service operations, or child-process workflows run inside Android. The experimental app, local build configuration, and workflow remain outside production integration; no experimental project files or workflows were merged into `main`.


## 8. Isolated Android Host MCP discovery and permission-gated tool invocation

**Validation date:** 2026-12-04  
**Source:** a scratch copy of the selected modules extracted from `main` into `$HOME/ALI-Universal-Connector-node24-import-test`. No source files in the repository or original working copy were changed by this test.

The test instantiated the real repository implementations of:

- `AndroidHostMcpTransportAdapter`
- `TransportRegistry` and `TransportManager`
- `ConnectorRegistry` and `ConnectorDiscovery`
- `McpStdioConnectorProvider`
- `PermissionPolicy` and `ConnectorManager`

A mock Android host supplied deterministic JSON-RPC responses. It returned a successful MCP `initialize` response, then exposed one read-only tool named `mock_read` through `tools/list`. The mock tool returned the text `MOCK TOOL EXECUTED` when called.

### 8.1 Discovery and registration

Observed user-run output:

```text
DISCOVERY RESULT: {"providerId":"android.host.mcp","discovered":1,"registered":[{"id":"android.sample","name":"Android sample","version":"1.0.0","operations":{"mock_read":{"access":"read","description":"Mock read-only tool","inputSchema":{"type":"object","properties":{},"additionalProperties":false}}}}]}
REGISTERED CONNECTORS: [{"id":"android.sample","name":"Android sample","version":"1.0.0","operations":{"mock_read":{"access":"read","description":"Mock read-only tool","inputSchema":{"type":"object","properties":{},"additionalProperties":false}}}}]
HOST CALLS: ["openSession:sample.app","exchange:initialize","exchange:tools/list"]
DISCOVERY TEST SUCCESS
```

This confirms that the adapter opened a mock session, completed MCP initialization, listed the tool, and that the provider/discovery path registered connector `android.sample` with operation `mock_read`.

### 8.2 Permission denial and approved read invocation

A second user-run test routed the tool invocation through the actual `ConnectorManager` and `PermissionPolicy`.

First, it attempted the read operation without a grant. The manager rejected it with `Permission denied`, and an assertion confirmed that no `tools/call` request reached the mock host.

Then the test granted only the `mock_read` operation for connector `android.sample`, invoked it again, and checked the returned mock text and exactly one host `tools/call`.

Observed output:

```text
DISCOVERY OK
DENIED WITHOUT GRANT: OK
ALLOWED AFTER GRANT: OK
TOOL RESULT: {"content":[{"type":"text","text":"MOCK TOOL EXECUTED"}],"isError":false}
HOST CALLS: ["openSession:sample.app","exchange:initialize","exchange:tools/list","exchange:tools/call"]
CONNECTOR MANAGER TEST SUCCESS
```

The provider was closed in the test's `finally` block.

### 8.3 What this additional test proves

1. The selected Android Host MCP and connector modules can be imported and instantiated by the tested Node.js environment.
2. The real adapter/provider/discovery code can complete a mock MCP initialization and tool-list exchange.
3. The discovered mock tool can be registered as a connector operation.
4. `ConnectorManager` rejects invocation when `PermissionPolicy` has no matching grant; the mock host receives no tool-call request in that case.
5. After an explicit read grant, `ConnectorManager` routes the invocation through the transport manager and adapter to the mock host, and receives the mock result.

### 8.4 Explicit limits

- The Android host in these two tests was a JavaScript mock, not a real Android application/service or cross-app IPC endpoint.
- No real third-party application was discovered or contacted.
- The mock tool did not read or modify external data.
- No write/admin operation was granted or tested.
- This does not establish that the full Universal Connector runtime, all providers, React Native bridge, credentials, subprocess-based MCP STDIO, or external integrations run on Android.
- The tested modules were copied from `main` into a separate scratch directory. This validation adds evidence only; it does not itself require merging application code or the isolated Node.js experiment branch into `main`.

