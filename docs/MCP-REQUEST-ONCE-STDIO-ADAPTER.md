# MCP Request-Once STDIO Adapter

## Purpose

`McpRequestOnceStdioTransportAdapter` supports MCP servers that accept one client session per process invocation and then exit. It is an additional transport; the existing persistent `McpStdioTransportAdapter` remains unchanged.

## Lifecycle

- Runtime construction registers the adapter and provider without starting a process.
- Explicit provider discovery starts a fresh process, negotiates MCP, reads the tool list, and closes the process before returning.
- Each tool invocation starts a new process, negotiates MCP, refreshes the tool list, calls the requested tool, and closes the process before returning.
- Health checks also use a fresh process and close it after checking the tool list.
- The transport channel retains only the validated process configuration and discovered metadata, not a live process.

## Configuration

Configure it as the separate optional `mcpStdioRequestOnce` block in `createUniversalConnectorRuntime`:

- `allowedCommands`: explicit executable allowlist.
- `allowedEnvironmentKeys`: optional environment-variable name allowlist; defaults to none.
- `maxTools`: optional tool limit.
- `servers`: explicit MCP server definitions using the same shape as the persistent STDIO provider.

The request-once transport and provider IDs are `mcp.stdio.request-once`. The persistent provider remains `mcp.stdio`.

## Security and scope

- Commands and environment keys remain allowlisted.
- The adapter does not scan arbitrary installed applications or execute discovered remote code.
- Discovery still requires a configured trusted provider/server definition. A host application may later supply definitions from its own application-discovery workflow.
- Discovery does not grant permissions. Operations continue through `ConnectorManager`, explicit principal grants, and per-invocation approval for write/admin operations.
- A fresh process is used for each discovery, health check, and tool invocation. This adds process startup overhead and does not preserve server-side in-memory state between calls.
- This adapter is protocol-generic. Compatibility with a particular server must be verified; the presence of the adapter does not imply that every MCP server implements request-once behavior.

## Verification and stable merge

- Added adapter, universal-runtime wiring, public exports, request-once runtime tests, and this lifecycle documentation.
- The test covers explicit executable/environment allowlists, no process launch during runtime construction, discovery, permission denial before a principal grant, repeated tool invocations, and channel cleanup.
- GitHub Actions run [47105907365](https://github.com/alisrm73/ALI-Universal-Connector/actions/runs/47105907365) completed successfully. Dependency installation, the full unit test suite, and the live read-only GitHub integration step all passed.
- Pull request [#24](https://github.com/alisrm73/ALI-Universal-Connector/pull/24) was squash-merged into `main`.
- Merge commit: `c9ccf2615adfbd3ba49c9786e812562f0c091d0a`.
- No ALI-QX files were changed. No APK was built, generated, or attached.
