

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

**Current device boundary:** the native `PackageManager` implementation is exposed by the React Native NativeModule in `android-host/react-native-bridge/`, and the Android app module exists under `android-host/app/`. The current app screen has not yet been connected to these discovery methods or verified on-device; end-to-end scanning is therefore not yet operational.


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
- The host returns application metadata and interface declarations. Supported identifiers include `mcp-stdio`, `mcp-streamable-http`, `https-json`, and the Android-specific `android-messenger-mcp` transport declaration. The Android-specific declaration also carries its exact `serviceClass` identity.
- A protocol capability is emitted only when the host marks that specific interface as verified. Unverified declarations remain evidence with `observed: false` and never become capabilities.
- Application and interface identifiers must be unique; records and interface counts are bounded; unknown fields and unsupported protocols are rejected.
- The source does not probe arbitrary network ports, launch applications, execute commands, connect to endpoints, register connectors, or grant permissions.
- A verified protocol is discovery evidence only. A separate approved provider configuration and host permission are still required before connection.

The focused tests are in
`test/declared-integration-interface-discovery-source.test.js`.

**Host boundary:** the native library under `android-host/` reads application-declared interface metadata and exposes it through the React Native NativeModule. Its trust policy defaults to denying every declaration; only an explicit host policy can mark an interface verified. The app UI still needs to call the native methods and the flow must be exercised on-device before end-to-end protocol discovery is considered operational.


## Step 7 implementation — native Android discovery host library

A standalone Android library project is now provided under `android-host/`.

- `AndroidDiscoveryHost.listInstalledApplications()` uses Android `PackageManager` to return package name, label, version, enabled state, launchability, and the declared discovery-service action where present.
- `AndroidDiscoveryHost.inspectIntegrationInterfaces()` reads the application metadata key `io.ali.universalconnector.interfaces` and normalizes supported protocol declarations for the existing Node.js discovery source.
- Package visibility is deliberately limited to launcher applications and packages declaring `io.ali.universalconnector.action.DISCOVER_INTEGRATION`. The library does not request `QUERY_ALL_PACKAGES`; Android may hide other installed packages.
- The library does not launch or bind to applications/services, execute commands, probe arbitrary endpoints, connect, register connectors, or grant permissions.
- App-provided interface metadata is untrusted. The trust policy defaults to false and must explicitly approve a package/interface/protocol tuple before `verified=true` is emitted.
- The repository workflow files were removed from this app branch to prevent automatic GitHub Actions runs; verification must be performed locally without Actions.

**Remaining host integration boundary:** the Android app and direct NativeModule bridge now exist, but `App.js` still uses placeholder discovery states and does not call `listInstalledApplications()` or `inspectIntegrationInterfaces()`. Live scanning, trust approval, Messenger connection, and on-device behavior remain unimplemented or unverified.
