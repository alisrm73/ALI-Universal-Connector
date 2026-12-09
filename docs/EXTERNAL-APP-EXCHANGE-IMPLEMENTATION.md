# External Android app exchange — implementation record

## Current status — retired by owner approval (2026-12-09)

The external plain-text Android Sharesheet exchange was removed from the active application. The implementation details below are retained as a historical record only. The Activity source and its manifest intent filter are no longer part of the current app. This removal does not change Android Messenger MCP, HTTPS/MCP transports, discovery, trust, permissions, or credential storage.


- Date: 2026-12-08
- Repository: `alisrm73/ALI-Universal-Connector`
- Branch: `main`
- Scope: zero-cost, explicit Android Sharesheet exchange for plain text.
- APK/build state: no owner-approved APK build or installation. A later accidental automatic GitHub Actions run assembled and uploaded a debug APK; see docs/ANDROID-APPLICATION-BUILD-PLAN.md section 21.

## Implemented

- Added `ExternalAppExchangeActivity.kt`.
- Registered the Activity in `android-host/app/src/main/AndroidManifest.xml` for Android `ACTION_SEND` with MIME type `text/plain`.
- Another Android app can explicitly share selected text to Ali Connector. Ali Connector displays the received text for review.
- The user can explicitly copy the received text or forward it through Android's Sharesheet to another installed app.
- Incoming text is bounded to 64 KiB. No background reading, app scraping, automatic forwarding, or execution of received text is performed.
- Existing Android `INTERNET` permission is reused. No new permission, library, dependency, API key, account, paid service, or cloud component was added.

## Exact source commits

- `f07aff4b9cf0276e88120ffd0825d96e3d7ad17e` — add external text exchange Activity.
- `3d9aa344414b6a20c1b5d478e5cd58e93aff6278` — register inbound Android Sharesheet intent.

## Capability boundary

This implements a real, user-initiated content exchange supported by Android. It does **not** grant Ali Connector permission to read or modify another app's private database, messages, files, or account state. Direct read/write operations inside another app still require that app to expose a supported API or an explicitly exported integration service (the existing Android Messenger MCP contract is one such option). Internet permission permits network access but does not itself provide credentials or authorize third-party APIs.

## Verification

- Source files were committed to `main`.
- No build, Gradle task, test suite, APK, emulator, or physical-device test was run as part of this change.
- Kotlin/manifest compilation and actual Sharesheet round-trip remain pending non-APK validation and device testing.
- No CI workflow was started.


## Universal app-integration scope — owner clarification (2026-12-08)

The required product scope is **all external applications that provide a legitimate, technically supported integration path**, not a one-app-only connector. The app must not claim universal private-data access or silently bypass another application's security model.

### Supported paths and current activation state

| Integration path | What it can support | Current Ali Connector app state |
|---|---|---|
| Android Messenger MCP | Direct app-to-app tools exposed by an installed app's exported, authenticated Messenger service | Implemented and activated after explicit trust and signing-certificate verification |
| HTTPS JSON API | Read/write operations described by an app's documented HTTPS API and an explicit operation schema | Core transport/provider exists in JavaScript; Android app configuration and runtime activation are not wired |
| MCP Streamable HTTP over HTTPS | Remote services that expose the MCP Streamable HTTP protocol | Core transport/provider exists in JavaScript; Android app configuration and runtime activation are not wired |
| Android Sharesheet | User-selected text or supported content shared into/out of Ali Connector | Plain-text exchange implemented; this is not private app-data access |
| Apps with no API, exported integration service, or share/export interface | No legitimate direct data access path is available | Cannot be connected for private read/write until the app vendor exposes one |

### Discovery and trust rules

- Android package visibility remains limited to launcher applications and packages declaring the connector discovery action. No broad QUERY_ALL_PACKAGES permission is added. Therefore the discovered list is not a guarantee that every installed app is visible.
- An app's metadata is untrusted discovery information. It cannot provide its own proof of identity, grant permissions, or make a protocol active.
- Remote HTTPS connections require an explicit user-approved endpoint and exact hostname allowlist. HTTPS alone is not proof that the endpoint belongs to the intended app.
- A generic HTTPS JSON integration also requires an official API contract or a user-reviewed operation definition. The connector must not guess endpoint paths, methods, schemas, or authentication behavior.
- Credentials must be scoped to the connector and principal and stored only through the Android Keystore-backed vault. No secret may be placed in app metadata, logs, source, assets, or backups.
- Read operations require their own explicit grant. Write and administrative operations require their own grant plus a one-time approval for every invocation. Revocation must block subsequent invocations.
- If an app exposes no supported integration, Ali Connector may offer only the safe Android share/open flow where available; it must not claim full read/write integration.

### Implementation sequence

1. Add host-owned, persistent configuration and explicit approval for remote MCP and HTTPS JSON endpoints, including exact host allowlists. Do not trust endpoint data supplied only by another app's metadata.
2. Wire those configurations into the embedded Android Node runtime without weakening the existing permission manager or approval callbacks.
3. Connect the Android Keystore credential vault to authenticated provider requests, with a user-facing credential-management flow and redacted metadata-only activity history.
4. Expose discovered operations in the existing approvals screen with distinct read/write/admin classifications.
5. Verify provider unit/contract tests, Android host tests and physical ARM64 runtime behavior. Do not build or install an APK until the owner separately approves that stage.

### Completion rule

An integration is marked **connected** only after its approved endpoint/service has been contacted, its capabilities have been discovered, and a real permitted operation has completed successfully. Discovery, metadata, a green status label, a successful compile, or a passing emulator smoke test alone do not count as a completed third-party integration.