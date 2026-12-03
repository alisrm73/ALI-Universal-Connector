# Android Messenger MCP Provider Service Contract V1

## Purpose

This contract lets an Android application intentionally expose an MCP endpoint to the ALI Universal Connector over an explicit Android bound Service using Messenger IPC.

## Provider SDK base class

The Android host library includes `AliUniversalConnectorMcpService`, an abstract Android `Service` that implements the Messenger request/reply envelope, message validation, caller-bound session ownership, and bounded JSON-RPC exchange.

A cooperating application subclasses it and must implement:

- `isTrustedConnector(callingUid)`: verify the actual sender UID and the connector signing certificate using the app's own pinned trust policy.
- `isOperationAuthorized(callingUid, serverId, action, payload)`: enforce current user consent and read/write/admin policy for every open, exchange, and close request.
- `onOpenMcpSession`, `onExchangeMcpSession`, and `onCloseMcpSession`: delegate to the application's own MCP implementation.

The base class does not grant consent, trust callers, or execute application operations by itself. The target app owns the trust store, consent UI/state, access policy, and MCP engine.

## Target application declaration

Application-level metadata uses key `io.ali.universalconnector.interfaces`:

```xml
<application>
    <meta-data
        android:name="io.ali.universalconnector.interfaces"
        android:value='[{"id":"my-mcp","protocol":"android-messenger-mcp","serviceClass":"com.example.app.McpService"}]' />
    <service
        android:name=".McpService"
        android:exported="true">
        <intent-filter>
            <action android:name="io.ali.universalconnector.action.DISCOVER_INTEGRATION" />
        </intent-filter>
    </service>
</application>
```

The service class is a discovery hint only. The host must use its own allowlist to decide whether it may bind. The target app should add a signature-level manifest permission when both apps share a signing certificate.

## Trust boundaries

Both applications authenticate the other side independently:

1. Connector host validates the target package, exact service component, enabled/exported state, and pinned target signing certificate before explicit binding.
2. Target service validates `Message.sendingUid`, resolves package identity from that OS-provided UID, verifies the connector signing certificate against its own pin, and checks current user consent and operation-level permissions for every request.
3. Neither side trusts a package name sent inside the request Bundle.
4. The service must not expose sensitive operations until its app's user has explicitly approved the connector. Revocation must take effect on subsequent requests.

## Messenger wire protocol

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

- `open`: request payload contains the selected `protocol`; successful response contains a valid opaque `sessionId`.
- `exchange`: request payload is a JSON-RPC 2.0 request with an ID; response payload is a JSON-RPC 2.0 response with the matching ID.
- `close`: ends the named session; response payload is an empty JSON object.

Maximum request and response JSON size is 2 MiB. Default client timeout is 15 seconds, configurable up to 120 seconds. The provider base class binds each session to the actual Messenger sender UID and `serverId`; another caller or integration cannot reuse it. Provider sessions are in-memory and must be reopened after process death.

## Provider implementation obligations

- Authenticate the caller from `Message.sendingUid` on every message. The base class rejects missing sender UIDs and calls the app's trust callback.
- Resolve package identity from the OS UID, then verify the connector signing certificate. Never trust a package name supplied in a Bundle.
- Require explicit user consent and retain revocation capability.
- Enforce read/write/admin permissions inside the target app, not only in the connector.
- Validate every requested operation and its data before touching app state.
- Handle process death by invalidating sessions and requiring a fresh open.
- Prefer signature-level manifest permissions for apps signed by the same certificate; for independently signed apps use mutual certificate pinning plus target-app consent.

## Non-goals

- No arbitrary service scanning or implicit binding.
- No permission granting or user-consent bypass.
- No tool invocation during discovery.
- No shell, `child_process`, or local network socket.
- The provider base class is optional; third-party apps must opt in and implement their own MCP handlers and authorization callbacks.
- No APK or standalone host application is built by this contract.
