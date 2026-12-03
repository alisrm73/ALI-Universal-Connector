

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

**Important device boundary:** this source is an adapter contract and metadata normalizer, not a native Android implementation. A real Android host must still implement the callback using `PackageManager` and declare the appropriate package visibility in its Android manifest. Until that host exists and is exercised on-device, automatic scanning of installed Android packages is not considered operational.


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

**Host boundary:** this source is a protocol-evidence adapter, not an Android implementation. A native host must implement the callback by inspecting trustworthy application-declared metadata or explicitly configured local interfaces. Until that host is implemented and exercised on-device, it does not activate automatic protocol scanning on Android.
