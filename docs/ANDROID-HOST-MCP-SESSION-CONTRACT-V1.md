# Android Host MCP Session Contract V1

## Scope

This change defines and wires the first session-based contract between the universal connector runtime and a future Android native host. It is an injected-host prototype, not a live Android application connection.

## Contract

The runtime accepts an `androidHostMcp` provider configuration:

- `host.openSession({ serverId, protocol, signal })` returns `{ sessionId }`.
- `host.exchange({ serverId, sessionId, request, signal })` exchanges one JSON-RPC request and response.
- `host.closeSession({ serverId, sessionId })` releases the native session.

A session identifier is validated before any MCP request. Every exchange is scoped to the same server and session. The adapter supports standard MCP and the ALI-QX custom protocol dialect. Existing STDIO, HTTP JSON, and MCP Streamable HTTP providers remain separate and unchanged.

## Permission behavior

The Android provider reuses the existing MCP provider and ConnectorManager permission policy. Tool discovery does not call tools. Unknown tools default to write. A write operation denied by approval is stopped before the host exchange callback is invoked. Admin and destructive-operation handling remains under the existing policy.

## Limits

- Host callbacks are injected by the future Android application; this change does not implement Android service binding or app-to-app IPC.
- The existing Kotlin/React Native module still performs discovery metadata only.
- No APK, host app, device scan, or real Android integration session is created.
- No child process or shell command is used by this transport.
- No changes are made to ALI-QX.
- The callback contract is exercised with deterministic in-memory test doubles only.

## Verification

The new tests cover session open/exchange/close, standard MCP initialization and tool discovery, runtime provider registration, permission denial before a write reaches the host, and invalid session identity rejection.
