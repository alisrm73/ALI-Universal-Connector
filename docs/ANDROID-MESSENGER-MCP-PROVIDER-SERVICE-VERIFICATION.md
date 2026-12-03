# Android Messenger MCP Provider Service Verification

## Pull request and merge

- PR: #42 — Add reusable Android Messenger MCP provider service
- PR URL: https://github.com/alisrm73/ALI-Universal-Connector/pull/42
- Verified PR head: `7234d4643054ede004b02820cfcf6ea5e6b14e11`
- Squash merge commit: `c0328c58a127854fd2842508c3383db5ff2abbac`
- Repository: `alisrm73/ALI-Universal-Connector`

## CI results

Both required workflows completed successfully for the verified PR head:

- Connector Tests: 166 unit tests passed, 0 failed; 5 live read-only integration tests passed, 0 failed.
- Android Discovery Host: Android host unit tests passed; Android host library `assembleDebug` succeeded; React Native Android bridge library `assembleDebug` succeeded.

Workflow runs:
- Connector Tests: https://github.com/alisrm73/ALI-Universal-Connector/actions/runs/47164060697
- Android Discovery Host: https://github.com/alisrm73/ALI-Universal-Connector/actions/runs/47164060492

A Kotlin deprecation warning was emitted for the existing host-side `PackageInfo.signatures` usage in `AndroidMessengerMcpSessionHost.kt`; it did not fail compilation or tests and is outside this PR's provider-service change.

## Implemented

- Added `AliUniversalConnectorMcpService`, an abstract provider-side Android `Service` implementing the Messenger request/reply envelope.
- Requires a target-app callback to verify the real Messenger sender UID and connector signing certificate.
- Requires a target-app callback to enforce user consent and operation-level authorization for open, exchange, and close.
- Validates supported protocol/action values, request identifiers, JSON-RPC 2.0 exchange requests and matching response IDs, and a 2 MiB JSON payload limit.
- Added a session registry that binds every session to the actual sender UID and connector integration ID.
- Documents target-app subclassing, manifest declaration, mutual trust, consent, and operation policy.

## Boundaries and limitations

- The service is opt-in. A cooperating app must embed the library, implement its trust/consent/policy callbacks and MCP handlers, and declare its bound service.
- It does not add MCP support to arbitrary installed apps.
- No physical-device inter-app connection test was performed.
- No standalone host application or APK was built.
- No changes were made to the ALI-QX repository.
- Provider sessions are in-memory and must be reopened after provider process death.
