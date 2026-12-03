# MCP Stateless Request-Once STDIO Adapter

## Purpose

`McpStatelessRequestOnceStdioTransportAdapter` supports stateless MCP-style servers that process one JSON-RPC request per process invocation, read all input through EOF, emit one JSON-RPC response, and exit. It is a separate optional transport. The persistent STDIO adapter and the standard MCP request-once adapter remain unchanged.

## Profile and configuration

Configure `mcpStatelessRequestOnce` in `createUniversalConnectorRuntime`. Each server uses the regular MCP server definition shape, with a `config` containing:

- `command`, `args`, and absolute `cwd`, constrained by the explicit executable allowlist.
- `profile.protocolVersion`: required protocol version string.
- `profile.envelope`: optional JSON object sent as the first input line. It supports wrappers that require a private request envelope before the JSON-RPC message.
- `profile.clientCapabilities`: optional JSON object, defaulting to `{}`.
- `profile.discoverMethod`: optional discovery method name; defaults to `server/discover`. Set to `null` when the server has no separate discovery method.
- `profile.listToolsMethod` and `profile.callToolMethod`: optional method names, defaulting to `tools/list` and `tools/call`.
- `env`: optional environment overrides whose keys must be allowlisted.

Example profile for a server that expects a first-line wrapper envelope and stateless protocol metadata:

```js
{
  command: process.execPath,
  args: ["/absolute/path/to/mobile-stdio.js"],
  cwd: "/absolute/path/to/server",
  profile: {
    protocolVersion: "2026-07-28",
    envelope: { workspaceBridge: null },
    clientCapabilities: {}
  }
}
```

The envelope is configuration supplied by the trusted host. Do not place secrets in it unless the host has an explicit, secure reason to do so.

## Lifecycle

- Runtime construction registers the optional adapter without starting a process.
- Discovery invokes `server/discover` (unless disabled) and `tools/list` in separate fresh child processes.
- Each tool invocation refreshes discovery, then invokes `tools/call` in another fresh child process.
- Health checks use fresh process invocations.
- Every process receives a complete input envelope and one JSON-RPC request, then stdin is closed. The adapter requires exactly one JSON-RPC response and a successful process exit.
- No child process or live protocol session survives an adapter method. The channel retains validated configuration and discovered tool metadata only.

## Safety and compatibility

- Executable commands and environment keys remain allowlisted.
- Arguments and working directory are explicit; no shell is invoked.
- Process timeouts, response size limits, and envelope size limits are enforced.
- The adapter does not scan installed applications, discover arbitrary executables, or grant permissions.
- Connector operations still pass through the existing permission policy and connector manager.
- The profile generalizes the stateless request/response pattern; it does not claim compatibility with every MCP server. A server must implement the configured methods, metadata contract, envelope, and one-response process lifecycle.
- The existing `McpRequestOnceStdioTransportAdapter` and persistent `McpStdioTransportAdapter` are unchanged.

## ALI-QX compatibility target

The ALI-QX mobile bridge reads a two-line input: a JSON envelope followed by a JSON-RPC request. It requires `io.modelcontextprotocol/protocolVersion` and `io.modelcontextprotocol/clientCapabilities` inside `params._meta` on every request. It exposes `server/discover`, `tools/list`, and `tools/call` without an `initialize` handshake. This profile is designed to represent that contract with:

- `protocolVersion: "2026-07-28"`
- `envelope: { workspaceBridge: null }` for the Termux-only path
- default methods `server/discover`, `tools/list`, and `tools/call`

This documents the matching wire contract; actual ALI-QX execution remains a separate integration test and has not yet been claimed.

## Verification

The fixture tests exercise envelope parsing, stateless protocol metadata, discovery, tool listing, tool invocation, read-only classification, permission policy integration, health checks, and the optional discovery-method setting. No ALI-QX files are modified by this adapter work.

## CI verification and stable merge

- GitHub Actions run [47107371582](https://github.com/alisrm73/ALI-Universal-Connector/actions/runs/47107371582) completed successfully.
- Unit tests: **110 passed, 0 failed**.
- Live integration tests: **5 passed, 0 failed**.
- Pull request [#25](https://github.com/alisrm73/ALI-Universal-Connector/pull/25) was squash-merged into `main`.
- Merge commit: `a6d6018216c8ccae13b059d85db36bf01e30035e`.
- The CI tests validate the generic stateless request-once fixture. They do not yet constitute a live execution test against the ALI-QX mobile bridge.
- No ALI-QX files were modified, and no APK was built or installed.
