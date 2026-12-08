# Native Node.js Mobile 24 runtime module

This module embeds the pinned Node.js Mobile runtime through JNI and exposes a plain Kotlin API. It deliberately has **no React Native dependency** and is not included in the default Android build until explicitly enabled. The app currently declares minSdk 23 while this runtime module declares minSdk 24; that compatibility boundary must be resolved explicitly before the app depends on this module.

## Pinned runtime

- Mobile runtime: `24.22.1-0` (pre-release mobile build)
- Upstream Node.js: `24.22.1` (official security release)
- Flavor: full ICU build, selected for complete locale support including Arabic
- Android ABI: `arm64-v8a`
- Minimum Android API for this native runtime module: 24
- Archive SHA-256: `d6fd9f610fe5d81fede8f0d400c5a62723247725a19831835f15abf4f0604250`
- License: MIT (upstream Node.js and mobile build recipe)

The mobile packaging is still pre-release even though it is based on an official upstream security release. It must pass the app-level startup and bridge checks before release use.

## Prepare and compile

From the repository root:

```bash
bash android-host/node24-runtime/scripts/fetch-libnode-arm64.sh
cd android-host
gradle -PincludeNode24Runtime=true :node24-runtime:assembleDebug
```

The runtime archive and extracted native library are downloaded only during the build and are not committed.

## Kotlin API

`Node24RuntimeEngine(context)` provides:
- `stageRuntimeAssets()`: copies the authenticated loopback channel client into app-private storage.
- `start(entryScriptRelativePath, extraArguments, onExit, onFailure)`: starts one Node.js instance on a dedicated background thread.
- Entry scripts must be existing files inside the app's private `filesDir`; paths outside it are rejected.
- Startup arguments are bounded and string-only.

Node.js runs in-process. The app must own the entry script, its ESM files and its npm runtime dependencies. The engine does not install packages, fetch remote code, or start a connector automatically.

## Current boundary

This commit adds and compiles the native runtime foundation only. It does not yet connect the runtime to the Android host TCP dispatcher, package the complete connector engine, configure trusted integrations, or prove end-to-end MCP operation. The app's default-deny trust and approval rules remain unchanged.
