# MCP Streamable HTTP Client Transport

## Purpose

`McpStreamableHttpTransportAdapter` connects the universal connector to remote MCP servers using the official `@modelcontextprotocol/client` Streamable HTTP implementation. The existing MCP STDIO adapter remains unchanged and is intended for local processes.

## Protocol behavior

The official SDK owns MCP JSON-RPC framing, initialization, protocol-version negotiation, session management, protocol headers, server-sent event streams, reconnection, and shutdown. The connector adapter discovers the remote tool list and exposes only the tools declared by the connected server.

## Network and resource boundaries

- HTTPS is mandatory.
- The destination hostname must be explicitly listed in `allowedHosts`.
- Only the configured origin is reachable; cross-origin requests are rejected.
- Redirects are rejected.
- URL credentials, non-default ports, query strings, and fragments are rejected.
- Arbitrary per-request headers and caller-supplied authentication are not supported.
- Each request has a bounded timeout (default 15 seconds; maximum 120 seconds).
- Request and response messages are bounded (default 2 MiB; maximum 10 MiB).
- The discovered tool count is bounded (default 64; maximum 256).
- The adapter does not grant permissions. All tool calls still pass through `ConnectorManager`.

## Example

```js
import {
  TransportRegistry,
  TransportManager,
  McpStreamableHttpTransportAdapter,
  McpStreamableHttpConnectorProvider
} from "ali-universal-connector";

const transportRegistry = new TransportRegistry();
transportRegistry.register(
  "mcp.streamable-http",
  new McpStreamableHttpTransportAdapter({
    allowedHosts: ["mcp.example.com"]
  })
);

const transportManager = new TransportManager({ registry: transportRegistry });
const provider = new McpStreamableHttpConnectorProvider({
  transportManager,
  servers: [{
    id: "remote.docs",
    name: "Remote Documentation",
    version: "1.0.0",
    config: { url: "https://mcp.example.com/mcp" }
  }]
});

// Register the provider with ConnectorDiscovery, then grant only the
// operations required by the intended principal.
```

The example endpoint is illustrative; callers must supply a real trusted server URL and explicitly grant permissions. This milestone does not add OAuth, token storage, or credential acquisition.

## Android host integration status — 2026-12-08

The remote MCP transport and provider are implemented in the JavaScript core, but they are **not yet wired into the embedded Android runtime**.

Verified boundary:
- `src/runtime/android-connector-runtime.js` intentionally creates the Android runtime without Node MCP SDK packages and currently registers Android Messenger MCP and HTTPS JSON only.
- `android-host/node24-runtime/src/main/assets/node24-entry.mjs` currently passes approved Android Messenger servers and approved HTTPS JSON profiles into that runtime; it does not pass remote MCP server definitions.
- The core transport imports `@modelcontextprotocol/client` (pinned to 2.4.0 in the root package manifest). The Android Gradle asset source set stages project source and bridge JavaScript, but does not declare or package this npm dependency as an Android runtime asset.
- The core transport documentation also states that remote MCP authentication/OAuth is not implemented. The Android HTTPS JSON Bearer credential flow does not automatically make remote MCP authentication available.

Therefore remote MCP over Streamable HTTP is not advertised as active in Android. Do not register metadata declarations as trusted remote endpoints, and do not claim a remote MCP service is connected until a reviewed Android-compatible implementation, endpoint approval/configuration, credential policy, and real runtime verification are complete.

No new npm or Gradle dependency, bundler, network service, build, APK, or CI workflow is introduced by this status record. The next implementation gate is to evaluate a dependency-free Android-compatible transport or present the exact free SDK/bundling option (license, version, packaged size, and maintenance implications) for owner approval before adding it.

### Android packaging audit — 2026-12-08

A direct source inspection of `Node24RuntimeEngine.stageRuntimeAssets()` confirms the exact packaging gap:
- It copies only `node24-tcp-channel.mjs`, `node24-entry.mjs`, `ali-android-host-node-bridge.js`, and the `core`, `providers`, `runtime`, and `transports` source directories.
- It writes a private runtime `package.json` containing only `{"type":"module"}`.
- It does not stage `node_modules`, the MCP SDK package, or its dependency tree. Runtime code also explicitly states that no package installation or network code download occurs on device.

The official `@modelcontextprotocol/client@2.4.0` is published under Apache-2.0 and declares seven dependencies: `@modelcontextprotocol/core`, `cross-spawn`, `eventsource`, `eventsource-parser`, `jose`, `pkce-challenge`, and `zod`. Its published package requires Node.js >=20, compatible at the declared engine-version level with the embedded Node 24 runtime. This does **not** establish Android compatibility of the full dependency graph or its runtime import paths.

Decision:
1. Do not write a second hand-rolled Streamable HTTP/SSE MCP client; the protocol implementation includes initialization, negotiated headers, session lifecycle, SSE, and reconnection behavior.
2. Do not copy all of the repository's `node_modules` into Android assets.
3. The next viable evaluation is a minimal, reproducible production bundle containing only the SDK client entry points and transitive dependencies actually required by this transport. It must be built and verified offline from pinned inputs, with license notices and a measured compressed/uncompressed size, and must not download code at app runtime.
4. No bundler is currently approved or present in the Android Gradle asset staging path. Introducing one or changing dependency declarations/lockfiles requires a separate compatibility, license, size, free-cost, and owner-approval review.
5. Remote MCP authentication remains a separate unresolved requirement. Do not claim Bearer/OAuth support merely because HTTPS JSON has a Keystore-backed Bearer credential path.

### Owner-approved Android bundle implementation — 2026-12-08

The owner approved using esbuild solely as a free build-time development dependency. The implementation is now staged in source:
- Root `package.json` pins `esbuild@0.28.2` under `devDependencies`; the package declares MIT and publishes an Android ARM64 binary package. No runtime dependency or paid service was added.
- `scripts/build-android-runtime.mjs` bundles the Android Node entry point and local runtime graph, asserts that the official MCP transport and SDK are included, collects license/notice texts for bundled packages, and reports output sizes.
- `src/runtime/android-connector-runtime.js` can now register the official Streamable HTTP adapter/provider when given an explicit `mcpStreamableHttp` configuration. The provider remains inactive unless a host-approved configuration is passed.
- The Android Gradle module invokes the bundle script before `preBuild` and includes only the generated runtime bundle and third-party notices as generated assets. The runtime stages those files in app-private storage and starts the bundled entry point; no on-device package installation or code download is introduced.
- Added a unit test for remote MCP provider registration and rejection of an invalid uppercase hostname.
- Added narrowly scoped ignores for local `node_modules` and generated runtime build output.

**Verification state:** source edits are committed, but the bundler has not yet been executed, the npm lockfile has not yet been generated, and the new test has not run. No Gradle task, CI workflow, APK build, install, or real remote MCP connection has been run as part of this implementation.

**Still required before activation:** host-owned persistent MCP endpoint configuration and approval/revocation UI, a clear authentication policy (the current remote MCP adapter has no OAuth/Bearer credential integration), host allowlist enforcement at configuration time, offline/reproducible dependency installation from a committed lockfile, successful bundle and unit-test results, and a real Android ARM64 runtime smoke test. Do not mark remote MCP connected before these gates pass.

### Native Android endpoint configuration and activation — 2026-12-08

- The Android host now persists explicitly approved remote MCP endpoint definitions in app-private preferences and exposes list/approve/revoke through the authenticated loopback bridge.
- The Arabic Integrations screen can add, display, and revoke remote MCP endpoint definitions. Runtime synchronization passes only the host-approved server list and exact host allowlist to the existing official MCP adapter/provider.
- Only unauthenticated remote MCP endpoints are supported at this stage. OAuth, Bearer tokens, and custom headers are explicitly rejected by the host configuration store and are not implemented in the adapter.
- The user must verify the server owner, official endpoint, and expected operations before approval. The example endpoint in the UI is documentation-only.
- Security limitation: exact hostname allowlisting and HTTPS are implemented, but DNS resolution/address pinning for this remote MCP transport still requires review and hardening. Do not treat arbitrary endpoint entry as production-safe until that gate is closed.
- Android instrumentation tests for approval, invalid endpoint rejection, and revocation have been added but not run. No Android compile, instrumentation run, CI, APK build/install, or real remote endpoint connection has yet verified this milestone.
- The remote MCP provider is now wired in source, but it is not considered operationally connected until a real approved endpoint completes initialization, tool discovery, and a permitted read operation.
### Remote MCP DNS validation and socket pinning — 2026-12-08

- The remote MCP adapter now uses the shared `createPinnedHttpsResponse` implementation by default instead of Node's global fetch.
- Every request resolves all DNS answers, rejects the request if any answer is invalid or non-public, and pins the socket lookup to one validated address. TLS certificate verification remains enabled and SNI/server identity uses the original hostname.
- The same validation is repeated for each HTTP request, including SDK reconnection and follow-up requests. Redirects remain rejected and the adapter still restricts requests to the configured HTTPS origin.
- The Android bundle build now fails if the pinned public-DNS HTTPS transport is missing from the generated bundle.
- Added adapter tests for rejecting mixed public/private DNS answers before opening a socket and for verifying the pinned lookup plus original TLS hostname.
- Commits: 6013d81 (MCP adapter pinned-fetch integration), 3e0f99b (default transport selection), ce1878a (DNS/pinning tests), and 7d83653 (bundle inclusion assertion).
- Verification remains pending: no tests or Android bundle build have been run after these changes. The shared secure HTTPS helper already has unit tests for public/private IPv4/IPv6 classification, mixed DNS answers, socket pinning, and TLS hostname preservation; the new adapter-level tests still need execution.
- Custom `fetchImpl` injection remains available for controlled tests/embedding and intentionally replaces the default pinned transport; the Android runtime does not supply such an override.

#### Verification update — 2026-12-08

- After the DNS-pinning integration and adapter test correction, the owner ran `npm test`: **229 passed, 0 failed**.
- The owner ran `npm run build:android-runtime`: successful; bundle **1,038,281 bytes**, 7 third-party packages, 30,701 bytes of license notices, 177 input modules.
- The private/mixed DNS adapter test now asserts the security invariant that no socket is opened; the MCP SDK wraps the low-level DNS rejection in a generic network error, so the test intentionally does not assert the internal error text.
- This verifies Node tests and bundle generation only. No Gradle task, Android instrumentation, physical-device runtime test, external MCP connection, APK build, install, or release was performed as part of this verification.


#### Android compilation verification — 2026-12-08

- `:host:compileDebugKotlin`, `:host:compileDebugAndroidTestKotlin`, and `:app:compileDebugKotlin` completed successfully on the owner's Termux environment.
- The first compile exposed an out-of-class Bearer-auth test; the test was moved into `AndroidHttpApiConfigStoreTest` in commit `1d10c18b1008abb36bb2a29d124115bda71c353d`.
- Second run result: **BUILD SUCCESSFUL**, 47 actionable tasks (1 executed, 46 up-to-date).
- This confirms compilation only, not execution of Android tests or real-device connectivity. No APK was built or installed.


#### Optional Bearer authentication — 2026-12-08

- Remote MCP profiles may opt into Bearer authentication after endpoint approval. The bearer secret is entered separately in the Arabic Integrations screen and stored through the existing Android Keystore credential provider; it is never accepted in the JSON definition.
- The host profile stores only `{type: "bearer", credentialReference: "mcp-http:<profile-id>"}`. The embedded runtime resolves the secret through the OS-backed CredentialVault using principal `user:default` and the matching MCP connector ID.
- The MCP HTTPS transport adds the Authorization header only after validating that the request remains on the exact approved HTTPS origin. Existing HTTPS DNS pinning, TLS validation, redirect rejection, timeout, and bounded request/response protections remain in force.
- UI supports replacing and removing the token. Removing the token disables Bearer auth; revoking the MCP profile deletes the scoped credential before removing the profile.
- OAuth, arbitrary headers, URL-embedded credentials, query-string tokens, and cross-origin authorization forwarding remain unsupported.
- Node regression tests and Android config-store instrumentation coverage were added. They have not yet been executed after this change; no Android compile, instrumentation run, live endpoint connection, APK build, install, or CI workflow has been started.


## Current implementation status — 2026-12-09

This section supersedes earlier status warnings in this document that were written before the Android endpoint configuration, optional Bearer credential flow, and pinned HTTPS DNS validation were implemented. Those earlier entries remain as historical development records.

- Android now stores explicitly approved remote MCP endpoint definitions and exact host allowlists, with explicit approve/revoke controls in the Integrations screen.
- Optional Bearer authentication is supported after endpoint approval. The secret is entered separately and stored through Android Keystore; only a scoped credential reference is persisted in the endpoint definition.
- OAuth, URL-embedded credentials, query-string tokens, arbitrary/custom headers, and cross-origin authorization forwarding remain unsupported.
- The transport rejects redirects, restricts requests to the exact approved HTTPS origin, enforces timeouts and bounded request/response messages, and uses the shared pinned HTTPS helper to reject non-public DNS answers and pin the validated socket address while preserving TLS hostname verification.
- These are source-level capabilities, not proof of a real owner-controlled endpoint connection. No private endpoint/credential test, Android runtime test after the latest changes, or physical-device validation is claimed. Android build and instrumentation workflows remain paused during the current no-APK repair window.
