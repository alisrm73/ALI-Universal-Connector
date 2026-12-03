

## Step 4 implementation — Android PackageManager discovery source

`AndroidPackageDiscoverySource` is implemented in `src/sources/android-package-discovery-source.js`.

- It accepts an explicit `listInstalledApplications({ signal })` callback supplied by a native Android host adapter.
- The callback is the integration boundary for Android `PackageManager` queries and Android package-visibility rules. The Node.js core does not invoke shell commands or query Android APIs directly.
- It validates package identifiers, labels, optional version names, enabled/launchable flags, declared intent actions, duplicate package records, and a maximum of 500 records.
- It emits bounded metadata and evidence for package installation, launchability, and declared intent actions.
- It deliberately reports no MCP/HTTP capabilities based solely on installation or intent actions. Protocol capability must be verified separately.
- Disabled applications and packages without declared integration intents remain visible as candidates with explicit setup requirements.
- It does not launch applications, connect to endpoints, register connectors, or grant permissions.
- Cancellation is passed to the host callback and checked before processing results.

The focused tests are in `test/android-package-discovery-source.test.js`.

**Important device boundary:** this source is an adapter contract and metadata normalizer, not a native Android implementation. The native library implementation is now available under `android-host/`. It implements the callback using `PackageManager` and declares restricted package visibility in its manifest. The library still needs to be embedded in a host Android application and connected to the Node.js callbacks; until that bridge is added and the behavior is exercised on-device, end-to-end automatic scanning is not considered operational.


## Step 5 implementation — approved local MCP auto-connection

`discoverAndConnectLocalMcp()` in `src/runtime/discovered-local-mcp-runtime.js`
connects the discovery and connector-registration stages for explicitly approved
local MCP STDIO configurations.

- It consumes candidates from the registered `ApplicationDiscovery` source and
  requires the candidate to identify as `local-mcp-config` with observed
  `mcp-stdio` capability.
- It retrieves the matching approved configuration from
  `LocalMcpConfigDiscoverySource`; candidate identity metadata must match.
- The host must provide an explicit executable allowlist and environment-key
  allowlist. The transport performs its existing absolute-path and configuration
  validation before spawning a process.
- It then connects to each discovered MCP server and registers the advertised
  tool definitions in the connector registry.
- Connection discovery performs protocol negotiation and `tools/list` only. It
  does not invoke `tools/call`, grant connector permissions, or approve writes.
- On failure, the runtime and discovery source are closed. The returned
  `close()` method closes both after successful setup.

This automatic path is limited to explicitly approved local MCP configurations.
Android package metadata alone still cannot trigger a connection, and this
workflow does not scan installed Android packages. The native Android host
boundary described in Step 4 remains required for on-device package discovery.


## Step 6 implementation — declared integration-interface discovery

`DeclaredIntegrationInterfaceDiscoverySource` is implemented in
`src/sources/declared-integration-interface-discovery-source.js`.

- It accepts an explicit trusted host callback, `inspectIntegrationInterfaces({ signal })`.
- The host returns application metadata and interface declarations. Each interface is limited to the currently implemented protocol identifiers: `mcp-stdio`, `mcp-streamable-http`, or `https-json`.
- A protocol capability is emitted only when the host marks that specific interface as verified. Unverified declarations remain evidence with `observed: false` and never become capabilities.
- Application and interface identifiers must be unique; records and interface counts are bounded; unknown fields and unsupported protocols are rejected.
- The source does not probe arbitrary network ports, launch applications, execute commands, connect to endpoints, register connectors, or grant permissions.
- A verified protocol is discovery evidence only. A separate approved provider configuration and host permission are still required before connection.

The focused tests are in
`test/declared-integration-interface-discovery-source.test.js`.

**Host boundary:** this source is a protocol-evidence adapter, not an Android implementation. The native library under `android-host/` reads application-declared interface metadata. Its trust policy defaults to denying every declaration; only an explicit host policy can mark an interface verified. The library must still be embedded in a host Android application and bridged to the Node.js callback, then exercised on-device, before end-to-end protocol discovery is considered operational.


## Step 7 implementation — native Android discovery host library

A standalone Android library project is now provided under `android-host/`.

- `AndroidDiscoveryHost.listInstalledApplications()` uses Android `PackageManager` to return package name, label, version, enabled state, launchability, and the declared discovery-service action where present.
- `AndroidDiscoveryHost.inspectIntegrationInterfaces()` reads the application metadata key `io.ali.universalconnector.interfaces` and normalizes supported protocol declarations for the existing Node.js discovery source.
- Package visibility is deliberately limited to launcher applications and packages declaring `io.ali.universalconnector.action.DISCOVER_INTEGRATION`. The library does not request `QUERY_ALL_PACKAGES`; Android may hide other installed packages.
- The library does not launch or bind to applications/services, execute commands, probe arbitrary endpoints, connect, register connectors, or grant permissions.
- App-provided interface metadata is untrusted. The trust policy defaults to false and must explicitly approve a package/interface/protocol tuple before `verified=true` is emitted.
- A separate Android CI workflow runs the Kotlin unit tests and compiles the library AAR. It does not build an APK.

**Remaining host integration boundary:** the repository still has no Android application/bootstrap or JavaScript bridge. A future host app must embed this library and pass its two methods into the existing Node.js discovery callbacks. The library implementation is present, but live scanning on the user's device is not yet activated or verified.
