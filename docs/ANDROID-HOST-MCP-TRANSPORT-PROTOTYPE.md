# Android Host MCP Transport Prototype

## Purpose

This prototype adds an MCP transport boundary for a future Android native host.
It avoids Node.js `child_process` entirely. The host injects an `exchange`
callback that routes a JSON-RPC request to an already-authorized integration
endpoint identified by an opaque `serverId`.

## Supported protocol profiles

- Standard MCP: `initialize`, `tools/list`, and `tools/call`.
- ALI-QX custom dialect: `server/discover`, `tools/list`, and `tools/call`
  using protocol version `2026-07-28` and the required request metadata.

## Security and scope boundaries

- No shell, executable, command, arbitrary URL, or filesystem path is accepted.
- The adapter does not enumerate packages, bind Android services, or grant access.
- The native Android host must resolve `serverId` only from previously inspected
  and user-authorized declarations.
- The callback is a transport seam, not proof of a real Android service connection.
- No ALI-QX repository files are changed.
- No APK, application UI, or Android bootstrap is built by this prototype.

## Current limitations

This is an in-process JavaScript prototype tested with a simulated host callback.
A Kotlin/JS bridge and a real Android service-binding implementation remain
separate integration work. Long-lived bidirectional notifications and Android
process lifecycle handling are not implemented here.
