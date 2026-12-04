# Android Messenger MCP Service Binding Verification

## Change

- Pull request: #41 — Add explicit Android Messenger MCP service binding
- Merged to `main` using squash merge.
- Merge commit: `cec510d6d9727abe01ec9e959b24e37cf0440a86`
- Feature branch: `feat/android-messenger-service-binding`

## CI results

Verified against final PR head `6e6d4f228d2fa89dbb94ca44e7a03fe717a73e86`.

### Connector Tests

- Node.js unit tests: 166 passed, 0 failed.
- Live read-only integration tests: 5 passed, 0 failed.

### Android Discovery Host

All workflow steps passed:

- Android host unit tests.
- Android host library compilation.
- React Native Android bridge library compilation.

## Implemented

- `AndroidMessengerMcpSessionHost` provides explicit Android bound-service IPC using `ComponentName` and `Messenger`.
- Host-controlled resolver/allowlist supplies exact package, service class, and pinned SHA-256 signing-certificate digest.
- The host validates target service existence, enabled/exported state, package identity, and signing certificate before binding.
- Session open/exchange/close is correlated by request ID; session IDs are bound to their originating connector integration.
- JSON payloads are limited to 2 MiB; operation timeout defaults to 15 seconds and is configurable up to 120 seconds.
- Declared interface discovery recognizes `android-messenger-mcp` and requires a fully qualified service class. A declaration remains untrusted evidence unless host policy verifies it.
- Messenger wire contract and target-provider security obligations are documented in `docs/ANDROID-MESSENGER-MCP-SERVICE-CONTRACT-V1.md`.

## Security and scope boundaries

- Target applications must implement the documented Messenger service contract and authenticate the connector caller on every incoming request. This repository does not inject a service implementation into third-party apps.
- The host application must explicitly inject `AndroidMessengerMcpSessionHost` and a trusted resolver. The default session host remains deny-by-default.
- Discovery does not open a session or invoke tools.
- No implicit service binding, arbitrary service scanning, shell, or child-process execution.
- No APK, standalone host app, or physical-device end-to-end test was built or performed.
- No changes were made to the ALI-QX repository.
- Runtime compatibility status was subsequently updated: Node.js Mobile 24.22.1-0 passed the isolated Android ARM64 JNI smoke test and satisfies `engines.node >=20`. This is experimental smoke compatibility only; see [Android Node.js Mobile Compatibility Decision](ANDROID-NODEJS-MOBILE-COMPATIBILITY.md).

## Result

The connector-side Android Messenger transport is implemented and CI-verified. Actual app-to-app interoperability still requires a cooperating target application that implements this service contract and a host application that supplies the approved target resolver.
