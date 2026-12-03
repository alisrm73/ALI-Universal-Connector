# Android Messenger MCP Service Contract V1

## Purpose

Define a bounded cross-application IPC contract for an Android application that intentionally exposes an MCP endpoint to the ALI Universal Connector.

## Discovery declaration

Application-level metadata uses key `io.ali.universalconnector.interfaces` and may declare:

```json
[
  {
    "id": "my-mcp",
    "protocol": "android-messenger-mcp",
    "serviceClass": "com.example.app.McpService"
  }
]
```

The parser validates the fully qualified service class. This metadata is untrusted discovery evidence only. It never authenticates the package or grants a capability.

## Trust and binding

The connector host must maintain an explicit allowlist/resolver mapping an approved integration ID and protocol to:

- Exact package name.
- Exact fully qualified service class.
- Pinned SHA-256 signing-certificate digest.

Before binding, the host verifies that the exact service exists, is enabled, is exported, belongs to the expected package, and that the installed package's signing certificate matches the configured pin. It then binds with an explicit `ComponentName` intent. Implicit service binding is prohibited.

The host's `AndroidMcpServiceTargetResolver` is the trust gate. It must not blindly convert application metadata into an approved target.

## Message protocol

All messages use Android `Messenger` over a bound `Service`.

### Request

- `Message.what = 1`
- `Message.replyTo = client Messenger`
- Bundle:
  - `requestId`: unique UUID string, echoed unchanged in the response.
  - `action`: `open`, `exchange`, or `close`.
  - `serverId`: connector integration identifier.
  - `protocol`: `mcp` or `ali-qx` for `open`.
  - `sessionId`: required for `exchange` and `close`.
  - `payloadJson`: JSON object encoded as UTF-8.

### Response

- `Message.what = 2`
- Send through the request's `replyTo` Messenger.
- Bundle:
  - `requestId`: exact request correlation ID.
  - `ok`: boolean.
  - `payloadJson`: JSON object on success.
  - `error`: bounded human-readable error on failure.

### Operation payloads

- `open`: request payload contains the selected `protocol`; successful response must contain a valid `sessionId`.
- `exchange`: request payload is a JSON-RPC 2.0 request; response payload must be a JSON-RPC 2.0 response.
- `close`: ends the named session; response payload may be an empty JSON object.

Maximum request and response JSON size is 2 MiB. Default bind and exchange timeout is 15 seconds, configurable up to 120 seconds. Session IDs are validated and bound to the integration that opened them.

## Provider-side security obligations

The target application owns the exported service and must:

1. Verify the actual caller UID for every incoming IPC request using the framework-provided Messenger sender identity; never trust a package name supplied in the Bundle.
2. Verify the caller's signing certificate against its own trust policy.
3. Require explicit user consent before granting connector access and retain revocation capability.
4. Enforce operation-level read/write/admin permissions inside the target service.
5. Validate every Bundle field, request ID, JSON size, action, JSON-RPC message, and session ownership.
6. Prefer a signature-level manifest permission for apps signed by the same certificate. Independently signed apps require mutual certificate pinning plus target-app consent.

The connector's verification of the target certificate does not replace the target service's verification of the connector caller.

## Non-goals

- No arbitrary service scanning or implicit binding.
- No permission granting or user-consent bypass.
- No tool invocation during discovery.
- No shell, `child_process`, or local network socket.
- No target-app service implementation is bundled into this connector library.
- No APK or standalone application is built by this contract.
