# Android Host MCP Session Contract V1

## Scope

This document records the original injected-host runtime contract. The current Android app branch now contains a real Kotlin Messenger session host, a trust-store-backed NativeModule, and UI actions to approve, open, and close a session. Device-to-device behavior remains unverified.

## Contract

The runtime accepts an `androidHostMcp` provider configuration:

- `host.openSession({ serverId, protocol, signal })` returns `{ sessionId }`.
- `host.exchange({ serverId, sessionId, request, signal })` exchanges one JSON-RPC request and response.
- `host.closeSession({ serverId, sessionId })` releases the native session.

A session identifier is validated before any MCP request. Every exchange is scoped to the same server and session. The adapter supports standard MCP and the ALI-QX custom protocol dialect. Existing STDIO, HTTP JSON, and MCP Streamable HTTP providers remain separate and unchanged.

## Permission behavior

The Android provider reuses the existing MCP provider and ConnectorManager permission policy. Tool discovery does not call tools. Unknown tools default to write. A write operation denied by approval is stopped before the host exchange callback is invoked. Admin and destructive-operation handling remains under the existing policy.

## Limits

- The Node.js runtime contract is exercised with deterministic in-memory test doubles; the Android app separately calls the NativeModule directly.
- Android service binding and explicit trust are implemented in `android-host/host/` and injected by `MainApplication`, but have not yet been verified on a physical device.
- The Android app module exists, but no APK has been built, installed, or launched in this phase.
- No child process or shell command is used by this transport.
- No changes are made to ALI-QX.
- The callback contract is exercised with deterministic in-memory test doubles only.

## Verification

The new tests cover session open/exchange/close, standard MCP initialization and tool discovery, runtime provider registration, permission denial before a write reaches the host, and invalid session identity rejection.
