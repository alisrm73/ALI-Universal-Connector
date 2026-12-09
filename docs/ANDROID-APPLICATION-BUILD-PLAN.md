# ALI CONNECTOR — Android Application Build Plan

- Date: 2026-12-07
- Repository: `alisrm73/ALI-Universal-Connector`
- Target branch: `main`
- Plan status: **Technical implementation plan; visual design decisions are frozen by docs/APPROVED-ANDROID-DESIGN-BASELINE.md**
- Product display name: **Ali Connector**
- Logo wordmark: **ALI CONNECTOR**
- Tagline (optional, not part of the launcher icon): **Connect • Control • Secure**

## 1. Verified starting point

The current repository contains the connector engine, Android host libraries, the optional React Native bridge library, and a standalone native Kotlin Android application module at `android-host/app`. The application shell exists, but it is not yet wired to the Node.js Mobile runtime or the React Native bridge and has not yet produced a verified APK.

Verified repository facts:
- `android-host/host` is an Android library module (`com.android.library`), not an application module.
- `android-host/react-native-bridge` is an optional React Native native bridge library. Its integration guide specifies React Native 0.76.5 or a compatible tested version and a host-provided Node.js Mobile runtime.
- The Android host library contains package discovery, integration-interface metadata discovery, Android Keystore credential storage, trust-store/session-host components, and related tests.
- The Android manifest intentionally limits package visibility to launcher applications and the declared discovery action. Do not add `QUERY_ALL_PACKAGES`.
- The initial standalone `:app` module has now been added, but no APK build or install has yet been performed.
- The existing Android baseline documented by the project is JDK 17, Android SDK platform 35, and Gradle 8.9.
- The existing Node.js Mobile compatibility note describes the tested runtime as experimental smoke compatibility, not proof of a complete Android application.

The existing engine, APIs, security boundaries, libraries, and tests must be reused. Do not replace or rewrite them as part of the app shell.

## 2. Brand and visual direction

### Confirmed identity
- App display name: **Ali Connector**
- Logo wordmark: **ALI CONNECTOR**
- Remove the old wording from the logo; retain the existing metallic AC monogram and its proportions, finish, and blue/silver identity as closely as possible.
- The source reference image currently in the repository is `assets/brand/ali-universal-connector-icon-reference.webp`. Its visible wordmark reads **AC Access Center**. The image file has not yet been changed.
- The launcher label is Android application metadata and must also read **Ali Connector**; changing the logo image alone is insufficient.

### Approved visual palette — see canonical frozen baseline
- Background: `#F7F9FC`
- Surface/cards: `#FFFFFF`
- Primary text: `#172B4D`
- Secondary text: `#65748B`
- Primary blue: `#2457D6`
- Teal accent: `#13A88A`
- Auxiliary amber: `#F2B544`
- Error: `#D94343`
- Borders: `#E5EAF2`

Design rules:
- Light, calm, uncluttered interface; generous spacing and clear hierarchy.
- Arabic-first, right-to-left layout.
- Keep the original AC symbol recognizable. Prepare separate artwork for the in-app brand header/splash and Android launcher icon; do not force a full wordmark into the small adaptive launcher icon if legibility suffers.
- Use Android adaptive icon foreground/background resources and standard density variants. Keep the launcher artwork centered and legible at small sizes.
- Use the tagline only in a suitable brand/splash/about location, not as part of the launcher label.

## 3. Application shell and integration architecture

Create a real Android application host that consumes the existing Android libraries and existing JavaScript connector engine.

Selected integration direction — 2026-12-08 (implementation in progress):
1. Keep `:app` as the existing native Kotlin Android application. Do not introduce a React Native application runtime or rewrite the approved screens.
2. Embed Node.js Mobile `24.22.1-0` through JNI behind a plain Kotlin API. This mobile build is a pre-release package based on the official Node.js `v24.22.1` security release; it is not represented as a stable mobile release.
3. Use the full-ICU ARM64 runtime flavor, pinned to archive SHA-256 `d6fd9f610fe5d81fede8f0d400c5a62723247725a19831835f15abf4f0604250`. Full ICU is selected for complete locale support, including Arabic. The upstream Node.js and mobile build recipe are MIT-licensed and free; the archive is fetched at build time and must pass SHA-256 verification.
4. Use a native Kotlin TCP host on `127.0.0.1` as the Node boundary: one authenticated local peer, a fresh 256-bit in-memory token per start, JSON-line framing, and a strict 2 MiB message limit. No remote listener or cloud relay is involved.
5. Reuse the existing Node-side `createAndroidHostNodeBridge` contract over that channel. It does not require React Native itself. Keep `:react-native-bridge` in the repository for its existing compatibility/tests, but do not package it into `:app` or add React Native to the application runtime.
6. The native dispatcher must call the existing `AndroidDiscoveryHost`, `AndroidKeystoreCredentialProvider`, `AndroidMcpServiceTrustStore`, and `AndroidMessengerMcpSessionHost`. Trust remains deny-by-default; discovery does not grant trust or connect automatically.
7. Package the existing JavaScript engine and its production dependencies into app-private storage at build time. Do not install packages at runtime or fetch executable code from a remote service. A reproducible dependency lockfile is required before this packaging step; the repository currently has no `package-lock.json`.
8. Do not add a new Maven or npm dependency for the bridge. The native Node runtime is the only selected external runtime component; NDK and CMake are build toolchains, not app services. No paid SDK, subscription, or cloud dependency is permitted.

Compatibility gate: the native runtime module currently declares minSdk 24, while the app still declares minSdk 23. Do not wire the module into the app until API 23 compatibility is proven or the app's minimum API is deliberately aligned to 24. The owner's Android 13 device is API 33.

Approved application ID: `io.ali.connector` (owner-approved on 2026-12-07; use this exact ID for the application module and do not change it without fresh approval).

## 4. Screen map — deliberately simple

Bottom navigation has four destinations only:

1. **Home**
   - Small brand mark and “Ali Connector”
   - Connector engine/runtime state
   - One primary action: Discover applications
   - Small summary of discovered apps and approved integrations
   - Recent activity preview

2. **Applications**
   - Search and list discovered applications
   - Show app name, package identifier, version, and discovery state
   - Discovery is informational; it must not launch apps or connect automatically

3. **Integrations**
   - List declared integrations and protocol
   - Show trust/verification state clearly
   - Integration details show declared operations and access tiers
   - Connect only after explicit trust and permission requirements are satisfied

4. **Settings**
   - Language and appearance
   - Security and credential-storage status
   - About, version, and license information

Supporting screens opened from the relevant destination:
- **Approval details:** package identity, signing-certificate SHA-256 fingerprint, interface/protocol, requested operations, access tier, and clear approve/reject/revoke actions.
- **Activity log:** safe operational events and sanitized errors. Never log secrets or credential payloads.

No chat assistant, AI features, social feeds, unnecessary dashboards, or extra navigation destinations are included.

## 5. Security and interaction requirements

- Default deny: discovery never grants trust or permission.
- Read operations require an explicit grant.
- Write/admin operations require an explicit grant and per-invocation user approval.
- Approval must be tied to the verified package identity, signing certificate, integration/interface, and operation scope.
- Revocation must block subsequent calls immediately.
- Show a clear distinction between discovered, verified, approved, connected, and failed states.
- Explain why an integration is blocked without exposing secret values.
- Validate all bridge messages and bound payload sizes; handle runtime crashes and lost sessions safely.
- Do not use unrestricted shell execution, arbitrary code execution, or broad filesystem access.

## 6. Implementation phases and exit gates

| Phase | Work | Exit evidence |
|---|---|---|
| 0. Plan and baseline | Preserve current main; confirm app ID, palette, logo treatment, runtime version and dependency review | Owner-approved decisions; baseline commit recorded |
| 1. Brand assets | Replace only the old logo wordmark; prepare source logo, splash artwork, adaptive icon foreground/background and launcher density resources | Image dimensions, visual review, asset inventory and checksums |
| 2. Android app shell | Add application module, launcher activity, app label, theme, splash, RTL setup and four-tab navigation | Debug APK builds and installs; launcher icon/name verified on emulator |
| 3. Runtime and bridge | Embed the pinned Node 24 runtime through JNI; connect it to a native authenticated loopback TCP dispatcher; load the existing engine from app-private storage | Native AAR build, in-app Node startup/module-load/shutdown tests, bridge contract tests, failure/restart tests |
| 4. Discovery and integrations UI | Connect package/interface discovery and render truthful states/details | Tests for visibility limits, malformed metadata, duplicates and no auto-connect |
| 5. Trust, approvals and vault | Wire trust store, certificate pinning, permission approvals, revocation and Keystore provider | Positive/negative security tests; secrets absent from logs and app data exports |
| 6. Stabilization | RTL/accessibility checks, lifecycle/network/error handling, regression suite and release configuration | Full test report, device/emulator evidence, APK artifact and release checklist |

Phases are sequential. A phase does not count as complete because its document or UI mock exists; it requires the listed evidence.

## 7. Build and verification gates

Minimum checks before calling the application build-ready:
- Existing Node test suite: `npm test`.
- Existing integration suite: `npm run test:integration`.
- Android host unit tests: `gradle :host:testDebugUnitTest`.
- Android host library compile: `gradle :host:assembleDebug`.
- React Native bridge library compile: `gradle :react-native-bridge:assembleDebug`.
- Keystore instrumentation tests on an API 35 emulator.
- New application module debug build and install.
- Verify app label, adaptive icon, splash, Arabic RTL, navigation, process recreation and runtime startup.
- Verify discovery does not grant trust, approval is required, revocation takes effect, and secrets are never logged.
- End-to-end test against a cooperating test integration on an emulator and, before release claims, a physical Android device.
- Record exact commands, versions, outcomes, failures and artifact checksums. Do not claim APK readiness or device verification before these checks actually pass.

## 8. Scope controls

Included:
- Brand wordmark replacement and Android brand asset preparation.
- Standalone Android app host and the minimum UI needed to operate existing connector capabilities.
- Wiring and testing the existing Android/Node bridge and security components.

Not included:
- Rewriting the connector engine or replacing existing libraries.
- New connector categories or unrelated features.
- Paid services, paid APIs, subscriptions, or cloud hosting requirements.
- Broad package visibility, automatic trust, or automatic connection.
- Publishing to an app store, signing/release upload, or distributing an APK without separate owner approval.

## 9. Work log

- 2026-12-07 — Reviewed current `main` at `619a8862b4ddd12601f5832bf3450916d99707e8`.
- 2026-12-07 — Confirmed the current Android modules are libraries and the existing workflow produces AARs, not an APK.
- 2026-12-07 — Confirmed the source logo reference path and observed wordmark “AC Access Center”.
- 2026-12-07 — Prepared this build plan only. No application source code, Android build configuration, logo binary, dependencies, or CI workflows have been changed by this plan.
- 2026-12-07 — Owner approved and froze the visual design, brand, palette, splash, launcher-icon direction, and screen composition. See `docs/APPROVED-ANDROID-DESIGN-BASELINE.md`.
- 2026-12-07 — Added the initial `:app` Android application module with application ID `io.ali.connector`, launcher label, RTL native Activity shell, four navigation destinations, and a dependency on the existing `:host` library. Existing library modules were retained.
- 2026-12-07 — No new external dependencies were added. The app shell is not yet connected to the Node runtime or React Native bridge; discovery and approval actions remain inactive placeholders.
- 2026-12-07 — Added the first launcher-icon resources under `android-host/app/src/main/res`: an AC-monogram crop taken from the owner-approved UI mockup, a legacy density fallback, adaptive-icon XML, and the approved light background color. The app manifest now references the launcher icon. Added Android 12+ system splash theme resources using the same AC monogram and approved light background. The original logo reference was preserved.
- 2026-12-07 — The standalone full wordmark artwork and branded splash artwork are still not committed as separate assets. The launcher icon is an extracted raster crop, not an original vector master.
- 2026-12-07 — Build-environment inspection in the available execution container found Java 21 but no `gradle` executable and no configured Android SDK path. No Gradle build, APK, emulator install, or device test was performed.


## Work log addendum

- 2026-12-07 — Owner approved the final Android application ID `io.ali.connector`; the provisional longer ID is superseded. No application source or build configuration has yet been changed.

## 10. External Android APK build provider — free-tier assessment

Owner requested a no-cost Android APK build provider other than GitHub Actions. Current public-provider research checked on 2026-12-07:

### Preferred candidate: Appcircle Starter (Always Free)
- Public pricing lists 20 builds per month, one concurrent build, and a maximum of 30 minutes per build.
- Official Appcircle documentation explicitly supports Android projects and describes APK/AAB build output and manual artifact download.
- This is a published plan allowance, not a verified balance on the owner's individual account. The actual account entitlement, remaining build count, and any onboarding restrictions must be checked in the account before the first build.
- No account has been connected, no repository access granted, and no build has been started. No quota has been consumed.
- Use manual build triggering only; do not enable push/automatic triggers. Do not configure publishing or store distribution.

### Codemagic assessment
- Its personal Free plan advertises 500 monthly minutes on macOS M2 only.
- Official pricing states Linux and Windows build minutes have no free allowance. Since Android builds are normally run on Linux, this does not establish a free Android build allowance; do not choose it for this task without a separately verified zero-cost runner.

### Cost and safety gate
- Appcircle is the preferred candidate for the first APK build because its public Starter tier explicitly includes Android builds and a fixed free monthly build allowance.
- Before connecting, inspect the account's plan and billing state. Do not enter payment details, enable billing, upgrade, start a build, create automatic triggers, or publish anything without separate owner approval.
- First build remains blocked until the app module has been built and checked with a compatible Gradle 8.9/JDK 17/SDK 35 environment, the approved binary brand assets are added, and the required app/runtime checks pass. No Gradle wrapper is currently present.


## 11. Verified current application and design status — 2026-12-07

This section supersedes any earlier snapshot wording in this document that says the standalone application module does not exist. Earlier entries remain as historical work-log records.

### Current Android structure

- `:app`: standalone native Kotlin Android application shell; application ID `io.ali.connector`; launcher label `Ali Connector`; compile/target SDK 35; min SDK 23; Java/Kotlin 17; depends on `:host`.
- `:host`: existing Android host library.
- `:react-native-bridge`: existing optional bridge library. It is not currently connected to `:app`.
- The app currently has four navigation destinations and placeholder actions. Discovery, integration execution, approvals, and runtime lifecycle are not yet wired end-to-end.
- The app manifest, adaptive launcher icon resources, fallback icon, and Android 12+ system splash theme resources exist. The launcher foreground is a raster crop of the AC mark, not the original vector master.
- The separate final full wordmark artwork and fully branded splash asset are not yet committed as repository assets.
- No Gradle wrapper is present. The previously inspected execution environment had Java 21 but no Gradle executable and no configured Android SDK. No APK build, install, emulator run, or physical-device test has been completed.

### Figma design artifact

- Editable Figma file: `Ali Connector — Approved Android UI`.
- Account: `alisrm73@gmail.com`.
- File: `https://www.figma.com/design/f4eyGugP45VfkZ21oRSKDC/Ali-Connector-Approved-Android-UI`.
- Five editable frames were created: Splash, Home, Applications, Integrations, and Settings (390 × 844 each).
- Approved palette variables and reusable interface components were added.
- The Figma file is a design artifact only; it is not a native application build and does not prove runtime integration or APK readiness.
- Visual review identified remaining refinement: the placed logo image contains extra small wording beneath the AC mark, and some icon tiles need refinement. Therefore the Figma artifact is saved and editable, but its visual polish is not marked complete.
- The Figma MCP Starter-plan call limit was reached during review. No paid upgrade, paid AI generation, or quota-consuming external build was authorized or used.

### Completion rule

The approved visual baseline remains frozen in `docs/APPROVED-ANDROID-DESIGN-BASELINE.md`. This build plan records implementation status only. Do not ask the owner to reselect the app name, logo wording, palette, splash composition, or four destinations. Continue from the recorded state and distinguish design completion from code integration, build, install, and device verification.

- 2026-12-08 — Compared the received Splash, Home, Applications, Integrations, Settings, and reusable-components reference images against the existing native shell. Updated the Home approvals card so it no longer routes to Integrations; it now reports the truthful empty state when there are no approval requests. Commit: `7920d8a047bfe54c5fb13ca0884c5a6fe5328551`. No dependencies, Android configuration, secrets, or existing assets were changed. CI workflows were triggered and were still running at the time of this log entry. The full approved brand image has not yet been added as a native binary resource; the current shell still uses the existing AC launcher foreground artwork. No new APK or install/device verification is claimed.


## 12. Logo resource binding repair — 2026-12-08

- Rechecked `main` at `c418895e61978f96bc119008211b969b02e11735` before editing.
- Replaced runtime string-based drawable lookup in the Splash and shared app header with direct compile-time references to the existing `R.drawable.ic_launcher_foreground` resource; added accessible content descriptions. This removes the silent `iconId == 0` path that could leave both logo views empty.
- Reconfirmed that the manifest points both `android:icon` and `android:roundIcon` to `@mipmap/ic_launcher`, the adaptive icon XML points to the AC foreground and approved light background, and the launcher label remains `Ali Connector`. No launcher identity or palette changes were made.
- This repair reuses the already committed AC raster crop. It does not claim that a separate original vector master or a new full-wordmark binary asset has been added; the approved `ALI CONNECTOR` wordmark and tagline remain rendered as text on the splash.
- A push to `main` will run the existing Android workflow, which compiles `:app:assembleDebug`, uploads the debug APK artifact, and runs the API 35 Keystore instrumentation job. Build and test outcomes are pending until the workflow reports them.
- No new dependencies, paid services, secrets, or Figma changes.


## 13. Native Android discovery activation — 2026-12-08

- Starting point: `main` at `019c34c2b46d165faa333aadec8042df53001344`.
- Updated `android-host/app/src/main/java/io/ali/connector/MainActivity.kt` to call the existing `AndroidDiscoveryHost` directly from a single background executor. The Home discovery action now opens Applications and starts a scan; Applications displays the Android-visible app inventory and supports local name/package filtering; Integrations displays application-declared interface metadata.
- Discovery remains metadata-only. The host manifest continues to query launcher apps and apps declaring the connector discovery action; no `QUERY_ALL_PACKAGES` permission was added. The UI explicitly reports unapproved interfaces as not connected. No app is launched, no service is bound, no connector session is opened, and no permission is granted by discovery.
- Commits on `main`: `74c9ae59401047722d53cbdf4712b8f549291f88` (discovery wiring), followed by `ef493a8a5af9c143cde68656371bf3300745dd10` (correct interface-count lookup).
- No dependencies, Android permissions, secrets, or external services were added or changed.
- Connector Tests run `47944954231` completed successfully on `ef493a8a5af9c143cde68656371bf3300745dd10`.
- Android Discovery Host run `47944954120` on the same commit: Android host unit tests, host library compilation, React Native bridge compilation, app debug APK assembly, and APK artifact upload completed successfully. API 35 Keystore instrumentation was still running when this entry was recorded.
- APK artifact `16114454653`, `app-debug.apk` size 888,039 bytes; SHA-256 `6b1d1091b16a10e0b07d82e71e37e550fbf863b79e7f068200db226e72546dae`. Artifact extracted and verified in the working container. No physical-device install or discovery scan has been performed for this build.
- The full Node.js Mobile runtime is not yet integrated. The published `nodejs-mobile-react-native` package currently reports Node.js 18.20.4, while the separately tested ARM64 runtime is 24.22.1-0; it was not added. The next runtime-bootstrap step must preserve the native UI and use a compatible, pinned route; the 24.22.1-0 runtime remains experimental.


## 12. Runtime integration work log — 2026-12-08

- Starting point: `main` at `b8c614302244be78da908b381e6c1bf531132b31`.
- Reviewed the existing Android application, host library, JavaScript runtime factory, credential provider, session host, and optional React Native bridge. The current app is Kotlin-native and is not wired to a Node runtime.
- Reviewed the isolated Node 24 foundation branch. It is 8 commits ahead and 46 behind current `main`, and its runtime and TCP modules depend on React Native. It was not merged or copied wholesale.
- Selected the direct Kotlin/JNI route to preserve the approved native app architecture and avoid adding React Native to the app.
- Added an opt-in `:node24-runtime` Android library module under `android-host/node24-runtime`: pinned Node.js Mobile 24.22.1-0 ARM64 full-ICU archive, SHA-256 verification script, CMake/JNI startup, plain Kotlin `Node24RuntimeEngine`, and a loopback TCP client asset. The module is deliberately excluded from the default app build.
- Added `test/android-node24-tcp-channel.test.js` covering loopback-only configuration, token handshake, message exchange, and frame limits. Added a dedicated Android runtime AAR workflow and path filters. These commits do not yet prove the workflow ran or that the native AAR compiled.
- No app dependency, React Native runtime, npm dependency, Android permission, minSdk change, UI change, APK build, or physical-device action has been made.
- Confirmed `package-lock.json` is absent. Reproducible packaging of the existing JavaScript engine is blocked until a lockfile is generated and reviewed.
- Added `android-host/host/src/main/kotlin/io/ali/universalconnector/androidhost/AndroidHostTcpBridgeServer.kt`. It binds only to `127.0.0.1`, authenticates a 256-bit ephemeral token, accepts one active peer at a time, bounds JSON frames to 2 MiB, and routes the existing discovery, MCP session, and Android Keystore credential operations through the existing native host classes. No Android permission was added.
- Added emulator instrumentation coverage in `android-host/host/src/androidTest/kotlin/io/ali/universalconnector/androidhost/AndroidHostTcpBridgeServerTest.kt` for authenticated discovery requests and invalid-token denial. The tests are committed but have not yet been run on an emulator.
- Expanded the dedicated runtime workflow to compile the native runtime AAR, run host unit tests, run the TCP bridge instrumentation tests on an API 35 emulator, and run the Node channel contract tests. No successful workflow run has yet been observed for these commits, so compilation and emulator test success are not claimed.
- The app still does not start the Node runtime or use the TCP server. The Node runtime module remains opt-in; no APK build or end-to-end connector operation has been performed.
- Next: resolve the app minSdk 23 versus runtime minSdk 24 boundary and generate a reviewed `package-lock.json`; then wire app lifecycle, bundle the existing JS engine, and run full app-level startup/bridge tests.


## 14. External application catalog search — 2026-12-08

- Added a read-only external catalog search in the Applications screen using the public F-Droid full-text search endpoint: `https://search.f-droid.org/api/search_apps?q=<query>`.
- The endpoint is listed in F-Droid's API documentation. A live sample response was also retrieved for the query `firefox`; it confirmed a JSON root `apps` array with `name`, `summary`, `icon`, and `url` fields. The current client consumes `name`, `summary`, and `url`; the icon field is not yet rendered.
- The Kotlin client uses HTTPS GET, 10-second connect and 12-second read timeouts, a 1 MiB response cap, a maximum of 20 displayed results, a 1–100 character query bound, and accepts only result links under `https://f-droid.org/`.
- Selecting a result opens its F-Droid information page. The feature does not download, install, launch, or trust an external application.
- Reused the existing Android `INTERNET` permission. No dependency, paid service, new permission, or credential was added.
- Commits implementing the client and Applications-screen wiring are on `main`; latest source commit: `ecda4fa6d54e4224e2398151851b1822af2735fa`.
- Verification state: the live endpoint shape is confirmed. On that commit, Android host unit tests and library compilation passed, but the workflow was cancelled at the application APK build step; artifact upload and later instrumentation steps were skipped. The separate Connector Tests workflow completed successfully. Therefore the application Kotlin source has **not yet been verified by an app-module compile or Android runtime test**, and no APK is claimed from this search change.
- Owner instruction: do not start any new APK build or CI run until the external app-search work and remaining implementation are ready and the owner explicitly approves the build.

- Follow-up source-only refinements on `main`: `d7fd107bb57ea99b5208ba2f39711875916c6031` and `54e6b7d7cb6022f0ef802cb5b514034861e8e9d0`. The online-search field now retains its text when navigating away and back, limits input to 100 characters, disables and labels the search button while a request is active, and restores the button on both success and failure. The external-search task catches expected exceptions rather than all `Throwable` values.
- Both source refinements used GitHub's documented `[skip ci]` commit instruction. The GitHub Actions API returned zero push-triggered workflow runs for the latest source commit. No APK build, app-module compile, or device test was started.


## 15. Per-operation permissions and interactive approvals — 2026-12-08

- Starting point: main at cc9d8ebaf31c0d6ee5c3ba13cf349a38b184a869. Implementation commits: 14bd1815776b9b7275de01b5437aa559f230a593, 7821860ac7c11fe9c3df9133e5f72d3583d871ca, 164d26f45d7bbd3e4ffa9004c0ce91b6e70a76bc, 5e4d5309eedf6f42cd3ba637503bcbfb1ffca0a9, and 8eec9346875d0eb8bef67ac26cdad2c630147238.
- Added AndroidOperationPermissionStore in the existing Android host library. Grants are deny-by-default and persisted per principal, connector, and operation in app-private preferences. Service identity trust remains separate and never creates operation grants.
- Added a native permission check to every Android connector operation invocation. A missing or revoked grant blocks the operation; the runtime synchronizes its in-memory policy from the native answer before proceeding.
- Added the hidden approvals subpage reachable from the Home approvals card. It lists the discovered connector operations and lets the user grant or revoke each operation separately. Read operations require an explicit grant. Write/admin operations additionally require a separate one-time approval dialog for each execution.
- One-time approval is requested through the authenticated loopback bridge, denied by default when no UI responder exists, bounded by a 60-second native wait, and re-checks the persistent permission after the user responds. The dialog displays connector and operation metadata only; operation input values and credentials are not included.
- The runtime reports a bounded tool catalog containing connector IDs/names and operation IDs/access classifications. No schemas, credentials, or invocation payloads are included in this catalog.
- Added test coverage for native permission default-deny/grant/revoke, runtime enforcement against the native permission store, and Node bridge permission/approval requests.
- Compatibility review kept the approval wait on CountDownLatch/atomic primitives rather than CompletableFuture, preserving the existing API 23 host-library boundary.
- Verification status: source changes and tests are committed, but the new tests have not been executed. No Gradle compile, APK build, emulator run, or physical-device test was performed. No CI workflow was started; the GitHub Actions API returned no push-triggered runs for the source commits marked [skip ci].
- No dependency, Android permission, package ID, app palette, navigation destination, paid service, or secret was added or changed.
- Remaining outside this completed source-wiring step: the Home activity-history card is still a static empty state; settings rows remain placeholders; full activity logging and end-to-end runtime verification are not yet implemented. Do not mark the app build-ready until the approved build/test gates in section 7 have actually passed.


- Follow-up hardening on main: commit ecfff0d25746517620aba722acdab6bfd627da45 adds an explicit expiry timestamp to each approval request; the UI auto-denies expired requests and clears its timeout when the user responds. The same change clears all operation grants for the connector whenever its service trust is approved or revoked, so an identity re-approval cannot silently reactivate old grants. The Android instrumentation test now also covers connector-wide grant revocation.
- These follow-up changes also use [skip ci]. Their tests remain unexecuted; no build or CI run was started.


## 16. Real activity history — 2026-12-08

- Added `ActivityLogStore` in the Android app. It persists only approved event types and bounded metadata in app-private SharedPreferences; history is capped at 50 entries and the Home card displays the latest five with local time.
- The Home activity card now refreshes when a new event is stored. The event list covers per-operation permission grants/revocations, service trust approval/revocation, one-time approval decisions (including native timeout/denial), and actual MCP tool execution success/failure.
- Native bridge operation logging is limited to JSON-RPC `tools/call` names and outcome. It deliberately does not store request arguments, resource contents, credentials, response bodies, or exception messages.
- Approval decisions are recorded by the native bridge after the bounded wait and final permission re-check, avoiding duplicate events and ensuring a timed-out request is recorded as denied.
- Activity history write failures are isolated from connector operation results and security actions.
- Added Android instrumentation coverage for activity-history ordering, event-type allowlisting, 50-entry retention, and native approval-outcome reporting.
- Commits: `c5590aaf5f06055d113f20951bde0c4c861bd0d4` and `5a4236740e39dca0c40b6699153c946695d678bd`.
- Verification status: source and tests committed; tests not executed. No Gradle compile, APK build, emulator run, or device test was performed. No CI workflow was started; both source commits are marked `[skip ci]`.
- No dependency, permission, paid service, UI palette, navigation destination, or secret handling policy was changed.


## 17. Existing settings activation — 2026-12-08

- Starting point: `main` at `5096917954b141b5f1de507542867c7199e7b83a`.
- Replaced the four generic placeholder toasts in Settings with truthful, read-only information dialogs while preserving the approved four-row layout and palette.
- Language reports Arabic RTL as the only currently active language; no unsupported language switch is presented.
- Appearance reports the approved light theme; no unimplemented dark-theme switch is presented.
- Security displays the current runtime status, persisted operation-grant count, bounded activity-history count, default-deny rule, per-call approval rule for write/admin operations, and the metadata-only activity-log policy. It does not expose credentials or grant/revoke permissions.
- About displays the installed app version, package identifier, and Android API level. The repository root currently has no standalone LICENSE file, so the UI explicitly avoids claiming an unverified license.
- No new preference keys, dependencies, permissions, services, colors, navigation destinations, or external integrations were added. Existing settings rows remain visually unchanged.
- Verification: source review only. No Kotlin compile, Gradle task, instrumentation test, APK build, emulator/device test, or CI run was started. These remain pending explicit build approval.


## 18. Native UI-to-runtime tool execution bridge — 2026-12-08

- Added a bounded (32 pending requests), request-correlated queue to the authenticated loopback Android host bridge. The native UI submits connector ID, operation ID, principal ID and JSON arguments; the embedded Node runtime polls commands and executes them through the existing ConnectorManager.invoke path.
- The existing authorization path remains authoritative: persisted per-operation grant is checked by the runtime's native authorization callback, and write/admin calls still invoke the existing one-time native approval dialog before transport execution.
- Tool results and bounded error messages return to the waiting native request through request IDs. Pending requests are failed when the bridge closes and time out after 120 seconds.
- The runtime catalog now includes each tool's description and input schema, with a 64 KiB per-schema bound. The native approval screen exposes an execution action and JSON argument editor, then displays the returned result or error.
- Added a Node bridge test for command polling/result reporting and an Android instrumentation test for the native queue round trip; both tests are committed but not executed. This is source implementation only: no Kotlin compilation, Node test run, instrumentation test run, Gradle task, APK build, emulator/device test, or CI run was performed. End-to-end operation remains unverified until non-APK validation is authorized.


### 18.1 Change record and verification boundary

- Source commits: `63a6cfc3842a387a5f9e556d7178fdbef90aef17` (native queue), `53f5e850f4c9b400ed0d239ad17d2dfd1f84bdf3` (Node bridge calls), `669bc5b413f88fc7607ffb48a5a8727cdacea47c` (runtime polling/execution), `faa680f9f0d6ffb6750418e0471cc8d6ba95fad5` (Application entry point), `827283c063dad2077655b81208d4930474fed2cd` (tool schema transfer), `769b2f35debf936f27bdbf1369e5432508a27d9b` (native execution UI), `757f5ad01e9d2ea4f482fc4890b765a2e934180b` (bounded queue), `1649dae0e83da7c3e9cda5e4d43adb90bf6e641d` (safe bridge publication), `81b7423a13ebbb97e240ca2d08ad7d118859d38d` (poll interval), `db6555646b066bd246281065131cfd93b2e8035e`, `4a14da831a3cdd7520296d098d798db012064705`, and `92f4dc23e19d11b466f4a4078367652ef2605f8f` (bridge and queue tests).
- Files changed: `AndroidHostTcpBridgeServer.kt`, `ali-android-host-node-bridge.js`, `node24-entry.mjs`, `AliConnectorApplication.kt`, `MainActivity.kt`, `test/android-host-node-bridge.test.js`, and `AndroidHostTcpBridgeServerTest.kt`.
- Documentation commits: `5c5e179f4fc62ae61e0586a4f7410ba2f0896a6f`, `af9882e342547878d9f9e150e76191ab8363e0c2`, and `dc1b9df26d2f97c15e6f49047efe651129cdcb2e`.
- Current main revision at this record: `dc1b9df26d2f97c15e6f49047efe651129cdcb2e`.
- Test coverage added: Node bridge command polling/result forwarding; Android authenticated loopback queue round trip; runtime catalog test now includes the required input schema. Tests are committed but not executed.
- Errors observed in this phase: none from a build/test run because no build or test command was run. Therefore compile/runtime errors remain unknown, not cleared.
- Install/build state: no APK build, install, emulator run, Gradle execution, Node test execution, instrumentation test execution, or CI run. Push workflow query returned no runs for the latest revision.
- Next: perform permitted non-APK validation of Node syntax and unit tests, then Android compile/instrumentation validation only after explicit approval. Do not build APK until all integration groups are validated.


## 19. Integration audit and non-APK validation — 2026-12-08

- Starting revision: `main` at `7aabe050794e180e84e21d60dac14f115d8e906d`.
- User-provided Node validation command completed through both `node --check` commands and `npm test`: 218 tests passed, 0 failed, 0 cancelled, 0 skipped. Because the command was chained with `&&`, the preceding fast-forward pull and both syntax checks also exited successfully.
- User-provided Gradle command completed with `BUILD SUCCESSFUL` for:
  - `:app:compileDebugKotlin`
  - `:app:compileDebugAndroidTestKotlin`
  - `:host:compileDebugKotlin`
  - `:host:compileDebugAndroidTestKotlin`
  - `:node24-runtime:compileDebugKotlin`
- The first compile attempt exposed two source errors: app code accessed the application-owned activity log as a static property, and the host instrumentation test had an unclosed JSON expression. Both were corrected in commits `9d4db19dab5f9942be221e0c028b567b66a6bef6` and `7aabe050794e180e84e21d60dac14f115d8e906d`. The next compile passed. Remaining output consisted of deprecation and unchecked-cast warnings.
- No APK assembly, installation, Android instrumentation execution, emulator/device runtime test, or CI run was performed. Compilation of instrumentation sources is not the same as running those tests.

### Current wiring audit

| Capability | Current source state | Verification boundary |
|---|---|---|
| Local Android app discovery | Wired to Applications and Integrations screens; metadata only | Kotlin compilation passed; no device scan |
| Integration trust | Explicit review of package, exported service and signing-certificate SHA-256; deny-by-default | Source compiled; trust instrumentation not run |
| Per-operation permissions | Persistent grants/revocation per principal, connector and operation | Source compiled; runtime behavior not device-tested |
| Write/admin approvals | One-time UI approval with timeout and permission re-check | Source compiled; instrumentation not run |
| Tool catalog and execution | UI queue -> authenticated loopback bridge -> Node `ConnectorManager.invoke` -> MCP transport | 218 Node tests and Kotlin compilation passed; end-to-end Android execution remains unverified |
| Activity history | Bounded metadata-only event history and Home preview | Source compiled; instrumentation not run |
| External app search | F-Droid metadata search and external page opening only | Node/Gradle compile does not validate live Android network UI; no install/download behavior |
| Android Keystore | AES-GCM provider and native bridge store/retrieve/delete methods exist; Node runtime constructs a `CredentialVault` | **Not fully activated:** no credential-management UI, and the vault is not currently connected to tool handlers or a user workflow |
| Settings | Language/theme rows report current Arabic RTL and light appearance; Security/About show information | These are read-only information views, not language/theme switches |
| Additional connector transports | The Android app runtime currently activates only approved `android-messenger-mcp` declarations | Other transport/provider types are not exposed by the Android app configuration path |

### Remaining completion gates

1. Decide and implement the safe credential workflow before marking the vault feature active. Do not expose secret values in activity history, ordinary preferences, logs, or tool catalog.
2. Keep the Android app's current explicit transport scope unless a specific additional transport and its configuration/security requirements are approved. Do not infer that every provider in the general JavaScript engine is already available in the Android UI.
3. Run Android instrumentation and a physical ARM64 runtime smoke test only within the owner's APK/build restrictions. No release APK is authorized yet.
4. Keep the approved visual baseline frozen. No UI redesign, new paid dependency, cloud service, broad package visibility permission, or automatic trust was introduced by this audit.

- Current decision: source implementation is not yet build/release-ready. Kotlin compilation and Node tests are green, but credential workflow and end-to-end Android runtime evidence remain open.


## 20. External app exchange and transport-trust correction — 2026-12-08

- Added `ExternalAppExchangeActivity` and an Android `ACTION_SEND` / `text/plain` intent filter. This enables user-initiated text receipt, review, copy, and forwarding through the Android Sharesheet. Incoming text is bounded to 64 KiB.
- Source commits: `f07aff4b9cf0276e88120ffd0825d96e3d7ad17e` and `3d9aa344414b6a20c1b5d478e5cd58e93aff6278`. Capability and limits are recorded in `docs/EXTERNAL-APP-EXCHANGE-IMPLEMENTATION.md`.
- Audited integration declaration handling and found that the parser accepted `https-json`, `mcp-streamable-http`, and `mcp-stdio` metadata even though the Android host only has a concrete `android-messenger-mcp` session adapter. A permissive trust callback could therefore mark an unsupported declaration verified, although the Node runtime would not activate it.
- Corrected the parser: a declaration is now marked `supported` only when `trustStoreProtocolForDeclaration` maps it to an implemented Android transport, and it can be marked `verified` only when both transport support and host trust policy are true.
- Added unit coverage for unsupported HTTPS declarations remaining unverified even when a test trust callback returns true, and for a supported Messenger declaration passing the host trust policy.
- Source commits: `98eab17f3d0a5dafdd0648c3501f3f22ced9f2bb` and `742f6c977958310280dac075b7407ada0a56a239`.
- Verification: code and test sources are committed; the newly added/updated unit tests have not yet been run locally. No APK, Gradle task, or emulator/device test was run. The test-source commit did automatically trigger three push workflows (Android Node.js 24 Runtime Foundation, Connector Tests, and Android Discovery Host); this was not manually initiated. Their completion/results have not yet been verified.
- Remaining: add a separately configured HTTPS JSON/MCP transport workflow with explicit host allowlisting, secure credential handling, read grants, and per-call write/admin approval. Do not treat general INTERNET permission or an app's metadata declaration as authorization to access its API. Arbitrary private app data remains inaccessible unless the app exposes a supported interface.


## 21. Verification follow-up and accidental automatic APK workflow — 2026-12-08

- Trigger source: commit `742f6c977958310280dac075b7407ada0a56a239` was pushed without the `[skip ci]` marker. The three resulting push workflows were automatic; they were not manually started by the owner or by this assistant.
- Connector Tests run `48083969160` (#562): **completed successfully**. Its job steps, including the Node.js unit suite and read-only GitHub integration, all report success.
- Android Node.js 24 Runtime Foundation run `48083969218` (#20): **completed successfully**. The pinned ARM64 runtime verification, native AAR compilation, Android host unit tests/compile, native TCP bridge instrumentation tests, Node 24 loopback channel contract test, and AAR artifact upload all report success.
- Android Discovery Host run `48083969081` (#285): all substantive validation steps now report **success**, including Android host unit tests, host and React Native bridge compilation, pinned runtime verification, application debug APK assembly, APK artifact upload, Android Keystore instrumentation tests, and the embedded ARM64 Node 24 runtime smoke test. At the latest read, the job was completing post-job cleanup, so the overall workflow conclusion had not yet been published.
- The automatic Android Discovery Host workflow created an installable debug artifact named `ali-connector-debug-apk`, size 36,739,082 bytes (about 35.0 MiB), created 2026-12-08 14:41:05 UTC. This occurred contrary to the owner's standing instruction not to build an APK before integration completion and separate approval. It was an unintended workflow side effect, not an owner-approved release/build action. No one manually downloaded, installed, or distributed the artifact in this work session.
- The available GitHub connector exposes no workflow-cancel or artifact-delete action. Therefore this assistant could not stop the running job or remove the uploaded artifact and has not claimed otherwise. Do not start another build or delete the artifact without the owner's explicit decision.
- Important boundary: the successful workflow checks establish CI compilation, host unit tests, Keystore instrumentation, native TCP bridge instrumentation, and the Node 24 loopback contract. They do **not** establish a successful final ARM64 runtime smoke test until the still-running step completes, nor do they prove that a real third-party app integration has been connected and exercised.
- Next: read-only check the final Android Discovery Host conclusion. Continue source-only integration work without launching workflows or assembling another APK. The current Android app runtime activates only trusted Android Messenger MCP declarations. The generic HTTPS JSON and remote MCP providers in the JavaScript engine are not wired into the Android app configuration flow. The Android Keystore vault is constructed in the runtime but has no user-facing credential-management workflow and is not yet consumed by app-specific API handlers. A real external integration still needs a cooperating app/service or a concrete API contract and endpoint; app metadata or INTERNET permission alone cannot supply either.


## 22. Android runtime HTTPS JSON provider foundation — 2026-12-08

- Scope: source-only runtime composition change; no APK, Gradle task, device install, or CI workflow was started.
- Updated `src/runtime/android-connector-runtime.js` to optionally register the existing `HttpJsonTransportAdapter` and `HttpApiConnectorProvider` alongside approved Android Messenger MCP providers.
- Android runtime can now be created with an explicit HTTPS JSON API definition and a lowercase host allowlist. HTTPS JSON methods default to GET/HEAD; write/admin methods are not enabled unless explicitly listed in the reviewed runtime configuration.
- All remote operations continue through the existing `ConnectorManager`. The native host permission store is rechecked for each operation; read requires a stored grant, and write/admin still pass through the existing one-time approval callback.
- Runtime provider discovery and shutdown now handle one or more registered providers while preserving the previous single-provider discovery result shape.
- Added two Node tests in `test/android-connector-runtime.test.js`: explicit HTTPS JSON provider discovery plus read-grant/write-approval enforcement; and default read-only HTTP methods.
- Verification status: source and test files were fetched back from GitHub and inspected after commit. The tests have **not** been executed in this session because no local checkout/test runner is available through the connected repository tools, and no CI was started. Do not report them as passing.
- Commits:
  - `947646b215d2ffe892f18cc1279d06341ca03416` — add optional HTTPS JSON provider to Android runtime.
  - `6b9d727816bfce0208b0a6e5ac2bffb785922522` — remove duplicate provider registration discovered during source review.
  - `308192b6d059dda6843154208f3b5ebe75bece4d` — add runtime permission/transport tests.
- Important remaining boundary: `node24-entry.mjs` still constructs runtime only from approved Android Messenger declarations. There is not yet a native, user-approved remote API configuration store or UI, so the new HTTPS provider is a reusable runtime capability and is **not yet activated by the Android app**. Credential vault integration with per-request HTTP authentication is also not implemented. No third-party HTTPS API is considered connected.
- Next: add a host-owned, persistent remote API configuration/approval flow, then pass only approved definitions into the Node runtime. Keep unauthenticated public API support distinct from authenticated APIs; do not invent or store secrets in endpoint definitions.


## 23. Host-owned HTTPS API approval and runtime activation — 2026-12-08

- Scope: source-only implementation; no Gradle task, instrumentation run, CI workflow, APK build, install, or distribution was started.
- Added `AndroidHttpApiConfigStore` under the native host. It persists only explicitly approved API definitions in app-private preferences; it does not store tokens, passwords, authorization headers, or other secrets.
- Validation is deny-by-default: HTTPS only; standard HTTPS port; root-only base URL; exact lowercase DNS host allowlist; local names and numeric IP literals rejected; embedded credentials, query/fragment, custom headers, unknown config fields, unsafe paths, unsupported methods, duplicate operations, oversized definitions/schemas, and invalid path/body parameter declarations rejected.
- Runtime configuration derives its exact allowed host set and HTTP method set from approved definitions. The existing pinned HTTPS transport still validates public DNS answers, pins the selected address, rejects redirects, and enforces response/request bounds.
- Added native bridge operations to list/approve/revoke API profiles. The Node runtime now refreshes host-approved definitions, creates the HTTPS provider alongside approved Android Messenger integrations, and replaces a live runtime only after the replacement configuration successfully discovers. A bad new definition therefore does not immediately tear down the previously active runtime.
- Added an Arabic-first Integrations screen entry to paste an API definition from its official documentation, explicitly approve it, list approved profiles, and revoke them. The editor warns that the sample is a template, not a working endpoint.
- Bearer authentication is now wired without putting secrets in endpoint definitions: the Integrations screen stores/replaces/removes the token through the native Android Keystore provider; the profile stores only the opaque reference `http-api:<profile-id>`; the Node HTTP provider retrieves it through the scoped `CredentialVault` only during invocation; and the transport accepts only a bounded internally generated `Authorization` header when a bearer-enabled profile exists. The token buffer is zeroed after use, and removal/revocation deletes the scoped Keystore record. No custom headers or arbitrary auth schemes are accepted. MCP Streamable HTTP is not yet activated in the Android app.
- Tests added but not executed:
  - Node bridge test for listing, approving, and revoking profiles.
  - Android instrumentation tests for host persistence, exact host/method derivation, revocation, bearer-reference handling, and rejection of cleartext, embedded credentials, custom headers, numeric IPs, and unsupported methods.
  - Node provider tests for scoped Keystore bearer retrieval, buffer zeroing, and invalid auth configuration.
  - Transport tests for explicitly enabled Authorization headers, default denial, and CR/LF injection rejection.
  - Earlier Android runtime tests cover the HTTPS provider's read-grant and per-write approval behavior.
- Verification performed: relevant source files were fetched back from GitHub after changes and inspected for bridge, runtime synchronization, UI, and host-store wiring. No test result is claimed.
- Source commits:
  - `f8eb3c3475589300344da1ee34e386ad1482e9a7` — add host-owned HTTPS API approval store.
  - `e976b18a3d557294da125c5db416807b9258f6f1`, `3d4850da9fe96c59b6edd6a6b69e2431bca7af3f`, `e14ec056c9b7d99b5378f449564c59e886ac732e` — tighten endpoint and operation validation.
  - `9d44a34dac10a54831a48d91df379cd95461a6c8`, `6549794f97273104642c5d1c6703b92f25c4d775` — expose host-owned profile operations through the bridge.
  - `04ea60831a48cae2a5d96578a6c069da93881f52`, `ad3c813887f22c8c4bac3651b7c432832a9dd6c0`, `9edaff97e5aba8030c3c7d41b85bc2b9cf8332b8` — synchronize approved profiles into the Node runtime and preserve the active runtime during replacement.
  - `137d577d2b3a61d5a349b76b064e914dbb9ff626`, `1bdd3d4ff856e0a827626d6f328e6fa1072d8705` — add the manual approval/revocation UI and keep validation errors editable.
  - `52771e893224f0e21311b496963527abadcab581`, `c6f3e0c44f107be3f317f81f71dc0a7de6e1cc30`, `cb35f872aac166def6a21f58e70a074f684a6ce6` — add Node bridge and Android host-store test coverage.
- Bearer authentication commits: `e4b2eae83cb8f139f5e958e801046557a3a83dbd`, `4c63e6bc46d937f934ebc28cf2c49bfa71a9eda2`, `2f737b83b103b5a3474303ca97b6babb2dc55bfd`, `e080f2817a0ed6a307438990ddede2dcda7bffe0`, `c2bca32dbcf3cec2f22a5a7fb484a56eeb2a4801`, `e98f7ff9519e9dce15c42bd418c30a32bf7d883a`, `9aa5abe80df686c77b086c7db00891a6848e5107`, `950d22697ac84dc24f5b87ec9243c92be5503fd7`, `7ad3956c992f0c2ca6d1a41acca43aff7e260d9f`, `d7a57ea0002337e8dfc8838fe9dd7e36bf46563a`, `165fc74adb8016b2ec3bedf9ff39ccb21f88bea2`, `aa9bf4138fb3e37b4f9bccd64c28fc32b7c24cf9`, `8883a33364b520a1949544722e13ce69c62f9c05`, `f9f60b7a479b4e01517dc749bc4b2b968d9b6844`.
- Next: implement the Android Streamable HTTP session path and then review per-app official API contracts before enabling any additional services. Continue to prohibit APK builds until all integrations are completed and the owner explicitly approves a build.
## 24. Local Android build hygiene and Gradle Configuration Cache — 2026-12-08

- A guarded local preparation command stopped before git pull, npm installation, runtime bundling, or tests because the checkout contained untracked local outputs: Android .gradle, module build directories, .cxx, local.properties, downloaded node24-runtime/libnode, and root node_modules.
- These files/directories were preserved; no cleanup or deletion was performed.
- Root .gitignore now excludes only those local/generated paths so they do not block normal source synchronization or appear as accidental source changes. The ignore rules do not delete or alter their contents.
- android-host/gradle.properties now enables org.gradle.configuration-cache=true. Gradle documents that this cache reuses the configured task graph on later builds; compatibility problems fail by default rather than being silently downgraded to warnings.
- Current Android Gradle Plugin is pinned at 8.7.3; its documented baseline is Gradle 8.9 and JDK 17. Gradle 9.9.2 is not being installed or selected by this change. Do not upgrade the wrapper or Android Gradle Plugin as part of this optimization.
- Verification pending: local sync, npm lockfile/install, Android runtime bundle, Node test suite, and a no-APK Gradle configuration-cache compatibility check. No Gradle task, CI, APK build, install, or cleanup has been run as part of this section.

## 25. Remote MCP Streamable HTTP host configuration — 2026-12-08

- Implemented a native host-owned AndroidMcpHttpConfigStore. It stores only an explicitly approved endpoint ID, display name, version, HTTPS URL, and derived exact hostname allowlist. It rejects HTTP, embedded credentials, non-standard ports, query/fragment, IP literals, local hostnames, unknown fields, and authentication/custom-header fields.
- Added authenticated local bridge operations to list, approve, and revoke remote MCP endpoint definitions. The Node runtime now reads only host-approved definitions and passes them to the existing official MCP Streamable HTTP adapter/provider alongside approved Android Messenger and HTTPS JSON providers.
- Added Arabic Integrations-screen controls to add, list, and revoke remote MCP endpoints. The screen explicitly warns that remote MCP authentication (OAuth/Bearer/custom headers) is not currently supported. The example endpoint is illustrative only.
- Added Android instrumentation coverage for HTTPS-only approval, rejected unsafe endpoint definitions, and revocation. These tests are committed but have not been executed.
- Source commits: c647071b2d1ca8c40b5de00673e639a454b21eba (approval store), 4e4a886ddfeba69319724831f36227ee2723a6d9 (native bridge), 07cf6feeafe69f49c58b18300bd993f0a67c51e9 (Node bridge), 9aed663a02c41877dc4037a4807b216f62939274 (runtime activation), 26dac8176d43f69a30912b1656617cc32f28e1c4 (Arabic UI), and 7ae1729cd87f64defc8788f2eb78bdc054fc6fc3 (instrumentation tests).
- Verification status: source changes only. No Gradle task, instrumentation test, CI workflow, APK build, install, or real remote MCP connection has been run for this milestone. The previously completed Node suite (226/226) and Android runtime bundle (1,037,140 bytes with 7 third-party packages and 30,701 license-notice bytes) predate these host/UI changes.
- Remaining security gate: review and harden DNS resolution/address pinning for the remote MCP transport before treating arbitrary user-entered public hostnames as production-safe. Endpoint approval and exact hostname allowlisting are present, but they are not a substitute for safe DNS resolution. Remote MCP authentication remains unsupported.
- A server is not considered connected until the bundled runtime successfully connects to an explicitly approved real endpoint, completes MCP initialization, discovers tools, and passes a permitted read operation. Write/admin operations remain subject to the existing per-operation grant and per-call approval.
- APK remains blocked pending source tests, Android compile/instrumentation, DNS hardening, and real-device runtime verification, followed by separate owner approval for APK build.
## 26. Remote MCP DNS rebinding protection — 2026-12-08

- Replaced the remote MCP adapter's default use of global fetch with the shared pinned HTTPS transport in src/transports/secure-https-fetch.js.
- For every MCP HTTP request, the helper resolves all DNS answers and rejects the request if any answer is invalid or non-public. It pins the socket lookup to one validated address while preserving the original hostname for TLS SNI and certificate verification. Each request/reconnection repeats the resolution and validation; redirects remain rejected.
- Added adapter-level tests for mixed public/private DNS rejection before socket creation and for the pinned lookup/TLS hostname behavior. Existing shared-helper tests cover public/private IPv4 and IPv6 classification, DNS answer validation, and socket pinning.
- Android bundle script now asserts that secure-https-fetch.js is included.
- Commits: 6013d81e60fd853319d0c520d0c238696ca1f3aa, 3e0f99bfa7dee41e2f580eea45f298b66a1eabb5, ce1878ae511243acda7f20772d5f43ed9711b15f, 7d83653dd7b3bb1517b95fec6b214e2796961960, and docs f248f98fe270693b6d8d7ab97cc477d662042cd5.
- Verification is pending: no npm tests or Android runtime bundle build have been run after these source changes. The previous 227/227 test and 1,037,877-byte bundle results predate this DNS change.
- Production Android runtime uses the pinned default. Explicit fetchImpl injection remains for controlled tests/embedding and bypasses the default pinned transport by design.
- APK remains blocked. After the owner pulls the source, run Node tests and bundle generation only; no Gradle, CI, or APK.

### 27. DNS protection verification results — 2026-12-08

- Owner ran `npm test` after the remote MCP DNS-pinning changes: **229 passed, 0 failed**.
- Owner ran `npm run build:android-runtime`: success; bundle 1,038,281 bytes; 7 third-party packages; 30,701 bytes of license notices; 177 input modules.
- The adapter-level mixed public/private DNS test validates that the socket factory is never called. MCP SDK wraps the underlying network error, so the test checks rejection plus zero socket attempts rather than an internal error string.
- This is Node test and bundle evidence only. Android Gradle/instrumentation, physical-device runtime, real external MCP connectivity, APK build/install/release remain unverified or blocked pending explicit approval.


### 28. Android Kotlin compilation verification — 2026-12-08

- After fixing hostname numeric-pattern validation in `AndroidHttpApiConfigStore.kt` and `AndroidMcpHttpConfigStore.kt`, the owner ran `:host:compileDebugKotlin`, `:host:compileDebugAndroidTestKotlin`, and `:app:compileDebugKotlin`.
- First attempt compiled main host/app Kotlin but failed Android test compilation because the Bearer-auth test was outside `AndroidHttpApiConfigStoreTest` class scope (`store` and `hasBearerAuth` unresolved).
- Corrected test placement in commit `1d10c18b1008abb36bb2a29d124115bda71c353d`.
- Second attempt: **BUILD SUCCESSFUL**; 47 actionable tasks, 1 executed, 46 up-to-date. All three requested Kotlin compilation tasks passed.
- Gradle deprecation and Termux daemon environment warnings remain; they did not fail compilation.
- No Android instrumentation tests were executed. No APK task, install, physical-device runtime test, or external provider connection was performed in this verification.


### 29. JVM unit tests and app instrumentation-test compilation — 2026-12-08

- Owner ran `gradle :host:testDebugUnitTest :app:compileDebugAndroidTestKotlin` from `android-host`.
- Result: **BUILD SUCCESSFUL** (56 actionable tasks: 9 executed, 47 up-to-date).
- `:host:testDebugUnitTest` executed successfully. The pasted Gradle output did not include a test count, so no count is asserted here.
- `:app:compileDebugAndroidTestKotlin` completed successfully, compiling the app's Android instrumentation-test sources without executing them.
- Gradle/Termux environment and deprecation warnings remained non-fatal.
- No instrumentation tests were run on a device/emulator; no APK was assembled, installed, or distributed. No live external integration was exercised.


### 30. Integration-screen authentication guidance correction — 2026-12-08

- Source review found the HTTPS API screen still claimed that API connections did not support authentication, although the implementation includes optional Bearer credentials stored through the Android Keystore-backed provider.
- Updated the Arabic guidance in `MainActivity.kt` to accurately state that public HTTPS APIs and optional Bearer Token are supported, while custom headers are not.
- Remote MCP Streamable HTTP remains unauthenticated in the current UI/runtime; OAuth, Bearer and custom headers are not supported for that protocol.
- This is a UI/documentation accuracy correction only; no new protocol or authentication behavior was added.


### 31. Independent provider discovery and partial availability — 2026-12-08

- Source audit confirmed that Android runtime discovery previously awaited providers in sequence without isolating failures. A single provider rejection stopped discovery of all providers; the Android Node entry then discarded the candidate runtime and reported zero connectors/tools.
- Updated `src/runtime/android-connector-runtime.js` so aggregate discovery catches and records each provider failure independently, then continues to the next provider. Explicit single-provider discovery retains its existing behavior.
- Updated `android-host/node24-runtime/src/main/assets/node24-entry.mjs` to activate a candidate runtime when at least one provider is healthy, preserve the successful connectors/tools, and report runtime state as `degraded` when one or more providers failed. The degraded state persists across refreshes until a later configuration/discovery cycle succeeds.
- Added a Node regression test combining a healthy Android Messenger fixture with an unavailable remote MCP endpoint; it asserts that the healthy connector remains registered while the remote provider failure is captured.
- Source commits: `9a23ed2b912c772ed49a13e59251df41c428446a`, `419ad2aefefa50fe9c5f0219f21fae4b54775a74`, `2d22d50c56f8bfac2bab972502c920bb6e0e1809`, `6694be2c3fa57733c34ddaafad7904620714e153`, and `bf5c52ae08820a9628a3398a5ac277a760b9dfaa`.
- Verification status: source edits and the regression test are committed on `main`; the test has **not yet been executed**. No CI, Gradle task, Android instrumentation, APK build, install, or real external connection was started.
- Next: owner pulls the source and runs the Node test suite. If it passes, continue auditing remote MCP authentication and the real Android provider lifecycle without starting APK/CI workflows.


#### Verification addendum — 2026-12-08

- Owner pulled the provider-isolation changes and ran `npm test`.
- Result: **230 tests passed, 0 failed, 0 skipped, 0 cancelled** (12,681.513798 ms).
- The new regression test for a failed remote MCP provider alongside a healthy Android Messenger provider passed as part of this suite.
- This verifies Node-level discovery isolation and registry retention in the test fixture only. It does not verify Android runtime startup, a real Android Messenger service, a live remote endpoint, credentials, or device execution.
- No APK build, install, Android instrumentation, Gradle task, or CI workflow was started for this verification.


### 32. Optional remote MCP Bearer authentication — 2026-12-08

- Implemented an optional Bearer credential flow for approved MCP Streamable HTTP profiles, reusing the existing Android Keystore credential provider and CredentialVault. No new dependency or external service was added.
- Android profile metadata now persists only the opaque reference `mcp-http:<profile-id>`; the token is not accepted in the endpoint definition and is not included in runtime configuration.
- Runtime configuration passes the credential reference only. The MCP transport retrieves the token for principal `user:default` and connector ID matching the profile, validates printable ASCII and an 8,192-character maximum, and adds Authorization only to requests whose origin matches the approved endpoint. The token byte array is cleared by CredentialVault after the request callback settles.
- Arabic Integrations UI provides optional token setup/replacement/removal. Revoking a profile deletes its scoped Keystore credential first.
- Added Node adapter tests for Bearer header injection and fail-closed behavior without a secure vault, plus Android instrumentation coverage for opaque reference persistence, profile re-approval preservation, and clearing.
- Commits: `912e84075e09a4c406b336d995894990a0159a0e`, `885ecef7aada4d39d1b47e4b82a6ec6731b8c60c`, `40f54346decc308a25fba1fff4869a26cb4e0c4e`, `425aad745bc70bea09ee2b6991291cce6781a8c3`, `2e5d4a9b069b3a1b87015f2804199ab0064178de`, `e21b9bb82d194efe446fbf13ff646bda3f08663d`, `a779c932564e63b022df34f0e912d4a8f35f39ad`, `7d6a817589755f8578101d7f19456261ec27eaed`, and `b4c061f8c8f082eacfb0ed7a49c2d0cb2ba622ca`.
- Verification pending: Node tests, Kotlin compilation, Android instrumentation, and a real authenticated MCP endpoint have not yet been run after these edits. No CI, APK build, install, or external connection was started.

- Additional security hardening after the 232-test run: re-approving an existing MCP profile ID with a different HTTPS endpoint is now rejected while the old profile may have a stored Bearer credential. The owner must revoke the old profile (which removes its credential) before approving a different endpoint. Android instrumentation coverage was extended for this case. This Kotlin-only hardening has not yet been compiled or run on Android.


#### Verification addendum — 2026-12-08 (Kotlin compilation and JVM tests)

- Owner ran all four compile-only tasks: `:host:compileDebugKotlin`, `:host:compileDebugAndroidTestKotlin`, `:app:compileDebugKotlin`, and `:app:compileDebugAndroidTestKotlin`.
- Result: **BUILD SUCCESSFUL** (57 actionable tasks: 7 executed, 50 up-to-date). Main Kotlin sources and Android instrumentation-test sources compiled.
- Owner then ran `:host:testDebugUnitTest` and `:app:testDebugUnitTest`.
- Result: **BUILD SUCCESSFUL** (53 actionable tasks: 7 executed, 46 up-to-date). The host JVM unit-test task completed successfully; Gradle reported `:app:testDebugUnitTest` as `NO-SOURCE`, so no app JVM unit tests exist in that source set and no app test coverage is claimed.
- Non-fatal warnings remain for deprecated Android system-bar APIs, the experimental Termux AAPT2 override, Gradle daemon environment integration, and Gradle features deprecated ahead of Gradle 10.
- These results do not execute Android instrumentation tests, validate Android Keystore behavior on a device, or prove a live authenticated MCP connection.
- No APK assemble/build, install, CI workflow, or external provider connection was performed. APK remains blocked pending full integration verification and separate owner approval.


### 33. Remote MCP authentication guidance consistency — 2026-12-08

- A source audit after the Bearer-authentication implementation found one stale Arabic helper sentence on the Integrations screen that still claimed MCP authentication was disabled.
- Corrected the sentence to describe the actual supported behavior: public endpoints or optional Bearer Token stored in Android Keystore and sent only to the approved HTTPS endpoint; OAuth and custom headers remain unsupported.
- Source commit: `73ce4dee0fdfb028e7e4a945114153466798d4f3`.
- This was a text-only UI correction. No runtime/authentication code, dependency, Android setting, CI workflow, or APK task was changed or run.


### 34. Retry recovery for degraded provider discovery — 2026-12-08

- Follow-up source audit found that the Node entry refreshed provider discovery only when the approved-configuration fingerprint changed. A transient provider failure therefore remained degraded indefinitely if the same approved configuration stayed in place.
- Added a bounded retry policy: configuration changes trigger immediate refresh; degraded provider discovery retries after 15 seconds; healthy runtimes are not periodically rebuilt.
- Added focused Node unit tests for changed configuration, retry deadline, healthy no-rebuild behavior, and retry scheduling.
- Files: `src/runtime/android-runtime-discovery-policy.js`, `android-host/node24-runtime/src/main/assets/node24-entry.mjs`, and `test/android-runtime-discovery-policy.test.js`.
- Commits: `b51c30071b6f6e5387d4926dcbcc87d5d4324661`, `c49747c965ecfeaec19ee5e6fe2a94a9732aa689`, `43dd3aa921c0b59a5b5c44d225cb9d9aab720cd1`.
- Verification pending: Node tests and Android runtime bundle generation must be run after pulling these commits. No CI, Gradle task, APK build, install, or live external connection was started.


### 35. Accurate partial-availability status in the home screen — 2026-12-08

- Source review found the native home status mapped every `degraded` runtime to a generic total-failure label, even when provider isolation had preserved healthy connectors and tools.
- Updated the status label to show partial availability and the surviving connector/tool counts when the runtime is degraded but usable. Full failure continues to show the failure label.
- File: `android-host/app/src/main/java/io/ali/connector/AliConnectorApplication.kt`.
- Source commit: `c8357ccbe49937879ecfd06fc091694e84cfe78c`.
- Verification pending: Kotlin compilation after pull. No Gradle task, instrumentation, CI, APK build, or install was run for this text/status mapping change.



### 36. Latest Node, runtime-bundle and Android app compilation results — 2026-12-08

- Owner synchronized the current `main` source and ran `npm test`: **236 passed, 0 failed, 0 cancelled, 0 skipped** (13,038.750721 ms).
- The same command sequence regenerated the Android Node runtime bundle successfully: **1,042,016 bytes**, 7 bundled third-party packages, 30,701 bytes of third-party license notices, and 178 input modules.
- Owner then ran `gradle :app:compileDebugKotlin`: **BUILD SUCCESSFUL** (39 actionable tasks: 2 executed, 37 up-to-date). This confirms the current app Kotlin main source compiles against the already compiled host/runtime modules.
- Non-fatal warnings: unchecked cast in `AliConnectorApplication.kt`; deprecated system-bar APIs in `MainActivity.kt`; Termux Gradle daemon environment integration warning; experimental Termux AAPT2 override; Gradle features deprecated ahead of Gradle 10.
- Previously completed host JVM unit-test task passed; `:app:testDebugUnitTest` was `NO-SOURCE`, so no app JVM unit-test coverage is claimed.
- These results do not execute Android instrumentation tests, validate Android Keystore behavior on-device, prove live Android runtime startup, or confirm a real remote MCP/HTTPS API connection.
- No APK assemble/build, installation, CI workflow, or external provider connection was performed. APK remains blocked until all remaining integration checks are completed and the owner separately approves an APK build.


### 37. Source-level closure of Android integration wiring audit — 2026-12-08

- Scope: read-only audit of the current Android UI, native bridge dispatcher, embedded Node entry point, runtime composition, HTTP/MCP transports, and application lifecycle. This entry records source evidence only; it does not claim a live device or external-service test.
- Closed at source level:
  - Android Messenger MCP declarations are filtered to the supported protocol and must be verified by the native trust store before being passed to the runtime. Discovery alone does not grant trust.
  - The Integrations screen exposes explicit approve/revoke flows for HTTPS JSON API and remote MCP profiles. Profile definitions are host-owned; runtime configuration is read from the native bridge rather than accepted from arbitrary app metadata.
  - Optional Bearer credentials for both HTTPS JSON and remote MCP are entered through the Integrations screen, stored/retrieved/deleted through the Android Keystore bridge, and represented in saved profile/runtime configuration only by opaque credential references. No custom headers or OAuth flow is supported.
  - The embedded Node entry point synchronizes approved profiles, creates the corresponding providers, performs independent provider discovery, retains healthy providers if another fails, reports partial availability, and retries degraded discovery after the bounded retry interval.
  - Tool execution follows the native UI queue, authenticated loopback bridge, Node ConnectorManager, per-operation permission check, and one-time write/admin approval callback. The native host records bounded, sanitized operation events.
  - The Applications/Integrations discovery screens, approvals and tool execution screen, F-Droid metadata search/open flow, text-only Android Sharesheet exchange, activity history, and informational Settings/About screens are present in the current app source.
  - Runtime startup is intentionally gated to API 24+ ARM64. API 23 and non-ARM64 devices retain the native UI/discovery shell but do not load the embedded Node runtime. The manifest's library override does not remove this runtime guard.
- Source paths inspected: `MainActivity.kt`, `AliConnectorApplication.kt`, `AndroidHostTcpBridgeServer.kt`, `AndroidHttpApiConfigStore.kt`, `AndroidMcpHttpConfigStore.kt`, `AndroidOperationPermissionStore.kt`, `node24-entry.mjs`, `android-connector-runtime.js`, `http-json-adapter.js`, `mcp-streamable-http-adapter.js`, and `android-connector-runtime.test.js`.
- Verification evidence available at this point: owner-reported 236/236 Node tests passed; Android runtime bundle generated at 1,042,016 bytes; `:app:compileDebugKotlin` succeeded; earlier host JVM unit-test task succeeded; app JVM unit-test source set is NO-SOURCE; Android instrumentation-test sources compiled in earlier compile-only validation.
- Not closed / requires real-world evidence:
  - Android instrumentation tests have not been executed against a device/emulator after the latest Bearer-auth and retry/status changes. Executing them requires an instrumentation APK and install, which remains outside the current no-APK authorization.
  - Embedded Node runtime startup and native Keystore behavior have not been revalidated on the physical Android device after the latest changes.
  - No owner-supplied real MCP or HTTPS API endpoint/contract and credentials were available for a live connection, tool discovery, permitted read, and denied/approved write test. A sample/example endpoint is not a real integration.
  - No Telegram connector implementation was found in the inspected current Android integration path; do not claim Telegram is integrated or active.
  - F-Droid remains search/open only; Sharesheet exchange remains text-only. Neither capability installs applications or accesses arbitrary private app data.
- Decision: the source-level wiring audit is closed. Device/instrumentation and real external integration validation remain open and are hard gates before APK authorization. Do not start CI, assemble/install APKs, change Android settings, add paid services, or add dependencies as part of this audit.



### 38. Android emulator verification completion — 2026-12-09

- Evidence source: GitHub Actions workflow run **48180313390** (run number **293**), job **147881198463**, job name `Test Android discovery, Keystore, and React Native bridge`.
- Final workflow job status: **completed / success**. Every numbered job step completed successfully, including:
  1. Android host unit tests.
  2. Android host library compilation.
  3. React Native Android bridge library compilation.
  4. Node.js 24 setup and installation of the repository's existing runtime-bundle dependencies (no new package dependency was introduced by this workflow change).
  5. Download and verification of the pinned Node.js Mobile **24.22.1-0 ARM64** runtime.
  6. Android application debug build.
  7. Upload of the installable debug APK artifact.
  8. Android Keystore instrumentation tests on the API 35 emulator.
  9. Embedded ARM64 Node 24 runtime smoke test using API 35 ARM translation.
- The earlier runtime-bundle failure caused by declaring a nonexistent root `package-lock.json` as a Gradle input was addressed by removing that nonexistent input. CI now sets up Node.js 24 and installs the already-declared runtime bundle dependencies with `npm install --ignore-scripts --no-audit --no-fund --package-lock=false` before bundling. This does not add or approve a new application dependency and does not create a lockfile.
- The Android endpoint-template regex compilation/runtime defect found by the preceding instrumentation attempt was corrected by escaping the closing brace in `AndroidHttpApiConfigStore.kt`. Workflow 293 subsequently completed the Keystore instrumentation step successfully.
- Debug artifact evidence: artifact name `ali-connector-debug-apk`; artifact ID **16224958934**; uploaded ZIP size **36,964,400 bytes**; SHA-256 of the uploaded artifact ZIP **5798f8dfad0713c08ece1bebfb0b6d4d7a95047b454e42dc03043315df73a368**. This digest identifies the uploaded ZIP artifact, not the extracted APK file.
- Authorization boundary: this was the owner-approved **temporary debug/instrumentation build** needed for emulator verification. It is not a release APK, was not approved for distribution, and does not constitute approval to build a final APK.
- What this run proves: successful CI build of the Android app, successful Keystore instrumentation job, and successful embedded ARM64 Node runtime smoke-test step on the API 35 emulator.
- What this run does not prove: physical-device installation/operation; visual confirmation of the launcher icon or in-app logo; connection from the Android app to an owner-controlled live MCP/HTTPS endpoint; real third-party credentials; successful end-to-end remote tool invocation; or integration of Telegram.
- Non-fatal emulator/ADB console warnings appeared in the job log. They did not prevent the listed build and test steps from completing successfully.
- No paid service, new application dependency, Android permission, account setting, or final-release action was introduced as part of this verification.


### 39. Consolidated protocol and integration test evidence — 2026-12-09

- Previously recorded Node test-suite result: **237 passed, 0 failed, 0 skipped/cancelled**. This is a Node test-suite result for the source state at that time; it must not be presented as an Android device test.
- Previously recorded integration-test result: **5 passed, 0 failed, 0 skipped/cancelled**. The integration checks exercised:
  - permission-gated retrieval of Node.js GitHub metadata over HTTP;
  - denial before an explicit grant;
  - connection to a stateless MCP test service;
  - connection to a Streamable HTTP MCP test service;
  - HTTPS JSON API access after an explicit grant.
- These tests demonstrate the tested Node transport/provider behavior against their test services. They do not prove that the Android UI has connected to a user-owned remote service or that every provider is live and configured in the app.
- A public/sample MCP service used by an integration test is not the same as a local in-process MCP fixture. The current evidence reviewed for this update does not establish a dedicated local MCP server fixture being run end-to-end through the Android application. Do not describe the public MCP test as a local-server test.
- The Android source has host-owned approval/configuration paths for HTTPS JSON API and remote MCP Streamable HTTP, optional Bearer credentials scoped through Android Keystore, and provider activation through the embedded Node runtime. Source presence and emulator smoke success do not replace a real remote endpoint test.
- No owner-controlled endpoint or credentials were supplied for a full live test of endpoint approval, connection initialization, tool discovery, permitted read, denied write, and one-time approved write. That end-to-end remote-service verification remains open.
- Remote MCP OAuth and custom headers remain unsupported. Optional Bearer credentials are supported as documented in the implementation sections above. HTTPS JSON API custom headers/arbitrary authentication schemes are not supported.
- No Telegram connector implementation was found in the Android integration path inspected for the source-level audit. Telegram is therefore **not verified as integrated or active**.
- F-Droid support remains metadata search and opening the official result link; it does not install or manage applications. Android Sharesheet support remains text-only.
- The app's language/appearance/settings and About screens should be described according to their implemented current behavior, not as full preference controls where no actual switch exists.
- Current verification boundary: source-level wiring audit closed; Node/provider tests recorded; Android emulator build, Keystore instrumentation and embedded Node runtime smoke test now successful in workflow 293; physical-device visual/runtime validation and a real owner-controlled remote MCP/HTTPS end-to-end test remain open. The final APK remains blocked until the remaining integration checks are reviewed and the owner separately approves that final build.


### 40. Correction to earlier verification status

- Sections 37 and earlier entries describe the evidence available when those entries were written. Their statements that Android instrumentation or the embedded Node runtime had not yet been executed are historical and are superseded for the tested commit by the successful workflow 293 evidence in section 38.
- The successful workflow 293 does not retroactively validate source changes made after that workflow's checked-out commit. Re-run only the relevant tests if later source changes affect the tested paths.
- The temporary debug APK artifact exists as a CI artifact (ID **16224958934**). Its existence is not permission to distribute it or to proceed with a final APK.



### 41. Android live-provider instrumentation verification — 2026-12-09

- Tested source commit: `c712ad5fa6ddedf7d3f5c0fe69fb8d23e29d64e4`.
- Android workflow: **Android Discovery Host**, run **295**, ID **48182860445**; final conclusion **success**.
- Android job: **Test Android discovery, Keystore, and React Native bridge**, job ID **147890214270**; final conclusion **success**. All workflow steps completed successfully.
- Android host instrumentation: ` :host:connectedDebugAndroidTest ` completed successfully; emulator output reported **22 tests finished**.
- App instrumentation: ` :app:connectedDebugAndroidTest ` completed successfully; emulator output reported **6 tests finished**, with **0 skipped** and **0 failed**. The six-test run includes the three methods in `EmbeddedNodeRuntimeSmokeTest`: native-bridge startup, approved remote MCP discover/deny/grant/invoke/revoke, and approved HTTPS JSON API discover/deny/grant/read/revoke. The new MCP and HTTPS tests therefore executed on the API 35 emulator, not merely compiled.
- The two new end-to-end instrumentation checks used the configured public read-only MCP echo fixture and JSONPlaceholder HTTPS GET fixture. They exercised the Android-owned config store, embedded Node runtime discovery, native permission enforcement, invocation result, and permission revocation. They did not use an owner-controlled private endpoint or credentials, and did not perform a remote write.
- Embedded ARM64 Node 24 runtime smoke-test workflow step: **completed / success**.
- Android debug artifact: `ali-connector-debug-apk`, artifact ID **16226633268**, uploaded size **36,964,401 bytes**; uploaded archive SHA-256 `d6fd9f610fe5d81fede8f0d400c5a62723247725a19831835f15abf4f0604250`. The digest is for the uploaded archive, not the extracted APK.
- Parallel Connector Tests workflow: run **572**, ID **48182860774**, conclusion **success**.
- Result: Android build, host instrumentation, app instrumentation (including live MCP/HTTPS read-only flows), Android Keystore coverage, and embedded ARM64 Node runtime smoke test are verified for the tested commit on the API 35 emulator.
- Remaining limitations: no physical-device validation; no owner-controlled private MCP/HTTPS endpoint or credentials test; no remote write test; Telegram is not verified as integrated; launcher/in-app branding has not been visually confirmed on a physical device.
- This remains an owner-approved temporary debug/instrumentation artifact only. It is not a release build, does not authorize distribution, and does not change the separate approval requirement for any final APK.
- This run supersedes the earlier open status for Android emulator MCP/HTTPS read-only integration tests recorded in sections 38–40. It does not supersede the outstanding physical-device and owner-controlled endpoint limitations.


### 42. Android emulator verification retry — 2026-12-09

- Tested source commit: `c416671589ae455856ca0838ea5e42f395ed1c61` on `main`.
- Android workflow: **Android Discovery Host**, run **298**, ID **48184999715**; final conclusion **success** after rerunning the previously failed Android job.
- Android job: **Test Android discovery, Keystore, and React Native bridge**, job ID **147903232141**; final conclusion **success**. All workflow steps completed successfully, including Android host unit tests, host and React Native bridge library compilation, pinned Node.js Mobile ARM64 runtime verification, Android application debug build, debug artifact upload, Android Keystore instrumentation tests, and embedded ARM64 Node 24 runtime smoke test on the API 35 emulator.
- The first attempt in this workflow had completed the build and uploaded a debug artifact but failed at the final embedded ARM64 Node runtime smoke-test step. The job-only retry completed successfully. This is consistent with a transient test-environment/network issue, but no underlying network cause was proven and no source-code transport fix is claimed.
- Latest successful-attempt debug artifact: `ali-connector-debug-apk`, artifact ID **16229802075**, uploaded ZIP size **36,965,427 bytes**, archive SHA-256 `939c6a87a1460ca582349f38756ac51e3f8e68b1ddcd2251dc9cab5f83facb0a`. This digest is for the uploaded ZIP archive, not the extracted APK. Artifact expires **2026-12-15 23:27:47 UTC**. The earlier artifact ID **16229077117** belongs to the failed first attempt and is not the preferred artifact.
- Parallel Connector Tests workflow run **575**, ID **48184999858**, completed successfully.
- This confirms successful CI debug build, Android Keystore instrumentation, and embedded ARM64 Node runtime smoke test for commit `c416671...` on the API 35 emulator.
- Remaining limitations are unchanged: no physical-device installation/visual validation; no owner-controlled private MCP/HTTPS endpoint and credentials test; no remote-write test; Telegram is not verified as integrated; branding has not been visually confirmed on the physical device.
- Authorization boundary: this is the owner-approved temporary debug/instrumentation build only. It is not a release APK, does not authorize distribution, and does not authorize the final APK build.


### 43. Safe Android runtime failure diagnostics — 2026-12-09

- Owner approved a narrowly scoped repair after the physical-device home screen showed **"تعذر تحديث الأدوات"** despite successful emulator CI.
- Root cause in source: the embedded Node synchronization loop swallowed all exceptions and reported only a generic degraded state. Per-provider discovery errors were retained internally but not summarized for the native UI.
- Added an allowlisted diagnostic classifier for network, HTTP, MCP protocol, invalid configuration, native bridge/config reads, provider discovery, and generic synchronization failures. Only fixed diagnostic codes cross the authenticated bridge; raw exception messages, endpoint URLs, headers, and credentials are never forwarded to the UI.
- The Android home status now appends a short Arabic explanation for a degraded runtime. Healthy/partial connector counts and existing status behavior remain intact.
- Files: `src/runtime/android-runtime-diagnostic.js`, `test/android-runtime-diagnostic.test.js`, `android-host/node24-runtime/src/main/assets/node24-entry.mjs`, `android-host/host/src/main/kotlin/io/ali/universalconnector/androidhost/AndroidHostTcpBridgeServer.kt`, and `android-host/app/src/main/java/io/ali/connector/AliConnectorApplication.kt`.
- Tests added: five focused Node unit tests covering safe classification and stage fallbacks.
- Commits: `40bf961950930f1e31e7d869afb5efc75c62e0eb` and `8ed7acaac51342d9e7411dd24e0387e21edafed8` on `main`. The five focused diagnostic unit tests were run from an isolated temporary copy of the committed helper/test contents with Node v22.16.0: **5 passed, 0 failed**. This is not a full repository test run. Runtime bundle generation, Kotlin compilation, Android instrumentation, physical-device validation, and APK build have not yet been run. No APK was built or installed.
- Scope: diagnostic visibility only. No new integration, permission, dependency, external service, UI destination, or design change.

### 44. Immediate completion for oversized Android tool results — 2026-12-09

- Owner instruction for this work session: repair existing integration defects while **not building, launching, installing, or running any APK**.
- Source review found that `reportToolResult` rejected a result above the safe response-size limit by throwing before completing its pending invocation. The UI caller therefore remained blocked until the 120-second invocation timeout instead of receiving the size-limit error promptly.
- Fixed the bridge to complete the pending invocation with a bounded error immediately when a tool result exceeds the safe 2 MiB response limit. The bridge acknowledges receipt of the report while the waiting UI invocation receives the explicit failure; accepted-size results and permission/approval behavior are unchanged.
- Added Android instrumentation coverage `oversizedToolResultFailsTheWaitingInvocationImmediately` to `AndroidHostTcpBridgeServerTest.kt`.
- Files changed: `android-host/host/src/main/kotlin/io/ali/universalconnector/androidhost/AndroidHostTcpBridgeServer.kt` and `android-host/host/src/androidTest/kotlin/io/ali/universalconnector/androidhost/AndroidHostTcpBridgeServerTest.kt`.
- Commits on `main`: `fb1246c313310dfdfc160ddd10d69c59c687aa54` (bridge fix) and `6f66d72b8238eac02da6ce93efd8c54d6263f612` (instrumentation test).
- Verification status: source contents and the new test are present on `main`; the relevant code path was reviewed. The new Android instrumentation test has **not** been run, and no Kotlin compilation, Android build, emulator, APK launch, installation, or APK generation was performed for these commits, in accordance with the owner's current restriction.
- Next: continue source-level inspection of the remaining integration/UI flows. Any Android compilation or instrumentation run remains blocked until separately authorized.

### 45. Safe repair window and Android bridge/runtime CI corrections — 2026-12-09

- Owner confirmed approval to temporarily pause automatic Android build workflows so repairs can proceed without producing or running APKs.
- Temporarily disabled job execution (without deleting workflow definitions or steps) in:
  - `.github/workflows/android-host.yml` — commit `975b1e39a9ce1ef821174fe83d3e11de8bd1c783`.
  - `.github/workflows/android-node24-runtime.yml` — commit `6c5c9507706a4fcbd6df4265cd21f46a539ce538`.
- Android workflows remain present and are paused by an explicit job-level false condition. Re-enabling them requires a separate owner decision. No Android build, emulator, instrumentation, APK generation, launch, or installation is authorized in this repair window.
- Oversized-result test diagnosis: the test exchanges a near-2 MiB line-framed JSON request. The server previously read the frame one byte at a time directly from the socket stream, causing excessive per-byte socket reads. The test log showed a client-side read timeout while awaiting the bridge response; it did not establish that the result-size rejection logic itself was wrong.
- Corrected the bridge input to use a 16 KiB `BufferedInputStream`, preserving newline framing and the existing 2 MiB bound while buffering socket reads. Commit: `924c4d9fb0d999c96e835eb8f4c6e25b4f740533`.
- Increased only the oversized-result instrumentation test's socket read timeout from 5 to 15 seconds to reduce false failures under emulator scheduling. The test's size-limit assertion remains unchanged. Commit: `8259ca7eb0daabffda8cd34d504f50d2384fc847`.
- Confirmed the Node 24 runtime workflow failed because `scripts/build-android-runtime.mjs` imports `esbuild`, which is already declared in the root `package.json` devDependencies, but the workflow did not install root npm dependencies before Gradle's `preBuild` invokes the bundler.
- Added Node.js 24 setup and installation of the already-declared root dependencies (`npm install --ignore-scripts --no-audit --no-fund --package-lock=false`) before the runtime AAR Gradle task. No package/dependency version was added or changed. Commit: `487a1c0b7579eb7708e512606b3d91c5d75ecdbb`.
- Verification status at documentation time: source/workflow contents were read back from `main`; no Android workflow steps were intentionally run after the pause. The buffered-read fix, adjusted instrumentation timeout, and npm workflow correction have **not** yet been executed by tests or builds. Connector Node test workflow status for these commits has not yet been confirmed.
- Next: verify the non-Android Node test workflow result; continue read-only review and visual inspection of existing launcher branding assets. Do not re-enable Android workflows or build/run/install any APK without a new explicit owner approval.

### 46. Source-only verification and launcher branding inspection — 2026-12-09

- Connector Tests workflow run **589**, ID **48280549953**, completed successfully on commit `083d5c49614d4dc19a49296dc6026765e80efc5e`.
- Job **Run Node.js tests**, ID **148221677109**: unit suite **242 passed, 0 failed, 0 skipped**; read-only integration suite **5 passed, 0 failed, 0 skipped**.
- Android Discovery Host workflow run **312**, ID **48280550052**, conclusion **skipped**. Android Node.js 24 Runtime Foundation run **30**, ID **48280498098**, conclusion **skipped**. No Android build, emulator, instrumentation, APK generation, launch, or install occurred in these runs.
- Read-only visual inspection of the repository PNG assets found:
  - The launcher manifest uses `@mipmap/ic_launcher` for both icon and roundIcon.
  - Android API 26+ resolves the adaptive icon using `ic_launcher_foreground.png`; the visible foreground artwork is a very small metallic AC mark on a transparent canvas.
  - The legacy `mipmap-mdpi/ic_launcher.png` visibly still includes the old wording **“AC Access Center”**, while the current application label is **“Ali Connector”**.
- This is a confirmed launcher-branding inconsistency. No binary image was replaced: the available GitHub file update action accepts UTF-8 text only, and the repository has no separate current standalone icon source beyond the old reference artwork. Do not invent or redraw a replacement without an owner-approved visual source and a reliable binary asset upload path.
- Remaining: resolve the launcher icon artwork consistently across adaptive and legacy resources; continue source-only review of existing integration paths. The two Android workflows remain paused. No APK work is authorized.


### 47. Android UI integration audit and approved launcher artwork repair — 2026-12-09

- Continued the source-only review of `MainActivity.kt`, `AliConnectorApplication.kt`, `AndroidOperationPermissionStore.kt`, `AndroidHttpApiConfigStore.kt`, `AndroidMcpHttpConfigStore.kt`, `ExternalAppExchangeActivity.kt`, `FdroidSearchClient.kt`, and the Android manifests.
- Confirmed the approved four-item bottom navigation remains unchanged. Approvals and operation execution are contextual screens reached from the Home card, not extra navigation destinations.
- Confirmed application discovery is informational only; F-Droid is a bounded read-only search that returns links and does not download/install apps; Sharesheet exchange accepts reviewed plain text only.
- Confirmed the current Android UI exposes manually approved HTTPS JSON APIs and MCP Streamable HTTP profiles, optional Bearer credentials stored through the Android Keystore provider, explicit trust/revocation, per-operation permission grants, and one-time write/admin approval. No OAuth or custom-header support is implemented. Language and appearance rows accurately describe the current fixed Arabic/light configuration rather than pretending to be active switches.
- No Telegram connector implementation was found in the inspected Android path; do not claim Telegram is integrated. No additional confirmed functional defect was identified in this source-only pass.
- Launcher asset defect confirmed: the original `drawable-nodpi/ic_launcher_foreground.png` had a corrupt IDAT CRC and no valid PNG end marker; the original `mipmap-mdpi/ic_launcher.png` was valid but visibly retained the obsolete “AC Access Center” wording.
- Repaired both resources using the AC monogram cropped from the owner-approved Library splash reference `01 • Splash Screen(1).png`; no new symbol or alternative brand was introduced. Current assets:
  - `drawable-nodpi/ic_launcher_foreground.png`: 192 × 192, valid PNG, AC monogram only, background matching `#F7F9FC`; blob SHA `6bf2902ebd14608fded1c7af52b0a11bc406336b`.
  - `mipmap-mdpi/ic_launcher.png`: 48 × 48, valid PNG, same AC monogram; blob SHA `14ca91ac987b0e432c0781a20e595c770a2f8e24`.
  - Existing adaptive icon XML continues to reference the foreground and approved background color. App label remains “Ali Connector”; splash/header wordmark remains “ALI CONNECTOR”.
- Commits: `d5e99deaf787e7278691b1631809d43b3698b1e7` added the icon resources; its first foreground transfer was found not byte-identical and was immediately corrected by `b0932cc9d3cf27fea22b3f5a14e98dd3acfeaeaa`. The current foreground Git blob SHA was compared against the locally generated file's Git blob SHA before the corrective commit, and the corrected PNG rendered successfully when fetched back from `main`.
- Connector Tests workflow run **592**, ID **48281718326**, completed successfully on commit `b0932cc9d3cf27fea22b3f5a14e98dd3acfeaeaa`. Android Discovery Host run **315**, ID **48281718393**, was **skipped** by the temporary pause. No Android build, emulator, instrumentation, APK generation, launch, or installation occurred.
- Remaining verification: Android launcher appearance and splash/header sizing have not been checked on a device because APK execution remains prohibited. The logo source used here is the approved splash raster, not a separate vector/master logo file.
- Next: continue source-only review of the remaining host/runtime failure and lifecycle paths. Keep both Android workflows paused; no APK work is authorized.


### 48. Bound Android tool invocation and poll response payloads — 2026-12-09

- Source review found a bridge framing boundary defect: `invokeTool` allowed an input JSON object up to the full 2 MiB frame limit, although `pollToolCommands` adds request identifiers and envelope fields before writing the response frame. Multiple queued commands could also exceed the frame limit when combined into one poll batch.
- Updated `AndroidHostTcpBridgeServer.kt`:
  - Individual tool input JSON is limited to 2 MiB minus a 4 KiB envelope reserve.
  - Poll batches are measured as their serialized JSON array and must leave a further 1 KiB for the outer bridge response envelope.
  - The queue is inspected before removal. If the next command does not fit after already selected commands, it remains queued for the next poll. If a single command cannot fit, its pending invocation is completed immediately with a bounded size error rather than hanging until the 120-second timeout.
  - Existing 2 MiB maximum frame size, operation authorization, per-call approval, and tool execution behavior remain unchanged.
- Added instrumentation test `toolInputAndCommandBatchesReserveBridgeEnvelopeHeadroom` for the individual input boundary and combined batch boundary.
- Files: `android-host/host/src/main/kotlin/io/ali/universalconnector/androidhost/AndroidHostTcpBridgeServer.kt` and `android-host/host/src/androidTest/kotlin/io/ali/universalconnector/androidhost/AndroidHostTcpBridgeServerTest.kt`.
- Commits: `95228a9c1b764e92a19d4dcda70541d781180dbd` (bridge implementation) and `a50fb3fc5c465f6aca044df604e7c5dd1ece75cb` (instrumentation coverage).
- Connector Tests workflow run **595**, ID **48282072506**, completed successfully on the tested source commit. This Node.js workflow does not compile or execute the Kotlin bridge.
- Android Discovery Host runs **317** and **318**, IDs **48282062874** and **48282072226**, were **skipped**. Android Node.js 24 Runtime Foundation runs **31** and **32**, IDs **48282062778** and **48282072148**, were **skipped**. No Android build, emulator, instrumentation, APK generation, launch, or installation occurred.
- Verification boundary: the new Kotlin instrumentation test is present but unexecuted; Kotlin compilation and Android runtime behavior remain unverified for these changes. Do not treat the passing Node test workflow as evidence of Android/Kotlin verification.
- Next: continue read-only review of the Android remote transport and lifecycle/error handling. Keep both Android workflows paused; no APK work is authorized.


### 49. Remote HTTPS transport security source audit — 2026-12-09

- Reviewed `src/transports/http-json-adapter.js`, `src/transports/mcp-streamable-http-adapter.js`, `src/transports/secure-https-fetch.js`, and the Android HTTP/MCP configuration stores and providers.
- Confirmed the HTTPS JSON adapter enforces exact approved-host allowlisting, same-origin paths, explicitly allowed methods, rejected redirects, JSON content-type validation, request/response byte limits, timeouts, and only internally generated Authorization headers when the credential vault is enabled.
- Confirmed the MCP Streamable HTTP adapter restricts requests to the configured HTTPS origin, rejects redirects, bounds request and streamed response messages, limits the discovered tool catalogue, and uses the secure credential vault for the optional Bearer token.
- Confirmed the shared pinned HTTPS helper resolves every DNS answer, rejects any invalid or non-public IPv4/IPv6 result, pins the socket lookup to a validated address, and retains TLS certificate verification and the original hostname for SNI. The same validation occurs for each request/reconnection.
- No additional transport security defect was identified in this source-only review. Existing tests and documentation already cover redirect rejection, response limits, mixed public/private DNS rejection, and pinned lookup behavior.
- Documentation note: older status paragraphs in `docs/MCP-STREAMABLE-HTTP-CLIENT.md` predate the later DNS-pinning and optional Bearer-auth implementation sections. A current-state clarification is being appended; the earlier entries remain as historical records.
- Verification boundary: this was a source/configuration review only. No private owner-controlled MCP/HTTPS endpoint, credentials, or remote write operation was tested. No APK, emulator, or Android runtime was used.
- Next: continue source-only review of runtime asset staging, lifecycle shutdown, and restart/error recovery. Keep Android workflows paused.


### 50. Runtime shutdown cleanup and startup status ordering — 2026-12-09

- Source review found two lifecycle defects in `AliConnectorApplication.kt`:
  - If the embedded Node runtime exited or failed, the application retained a reference to the closed host bridge and kept the previous tool catalogue visible.
  - The “connecting” status was published after starting the native Node thread, allowing a very fast exit callback to publish “stopped” first and then be overwritten by the stale “connecting” status.
- Added `markRuntimeUnavailable` and routed runtime exit, runtime failure, start refusal, and bootstrap exceptions through it. It clears the matching bridge reference and tool catalogue, notifies the tool-list UI, rejects any pending operation approval through the existing resolver, publishes the final failure/stop status, and closes the bridge.
- Moved “جاري توصيل المحرك” publication before the native thread starts, so a fast exit cannot be overwritten by a late startup status.
- File: `android-host/app/src/main/java/io/ali/connector/AliConnectorApplication.kt`.
- Commits: `ba4da7a177924cb06b859ddac1cac944af79eebc` (initial cleanup), `a933d47a8221de68226a448c336dc338fccec386` (use the existing public approval resolver), and `e9b725f52bc30996ea6e6d375be74412c97c154d` (startup status ordering).
- Connector Tests workflow run **601**, ID **48282547329**, completed successfully on the latest source commit. This workflow does not compile Kotlin or execute Android lifecycle code.
- Android Discovery Host run **324**, ID **48282547270**, was **skipped**. No Android build, emulator, instrumentation, APK generation, launch, or installation occurred.
- Verification boundary: the Kotlin lifecycle change has not been compiled or run on Android because Android workflows remain paused. No automatic runtime restart was added; after a runtime process exit, the app now clears stale tools and reports the stopped state rather than leaving unusable tools visible. A new app process will initialize the runtime again.
- Next: continue source-only review of remaining Android runtime and host lifecycle paths. Keep Android workflows paused; no APK work is authorized.


### 51. Exact bridge batch serialization and native runtime packaging audit — 2026-12-09

- Follow-up review found that the first batch-size helper used `JSONObject(Map)`, which can omit null-valued map entries. The actual bridge serializer preserves nulls as JSON `null`, so the size calculation needed to use the same conversion path as the transmitted response.
- Moved `isToolCommandBatchWithinSafeLimit` to the bridge instance and now measures each candidate batch through the exact `toJsonValue` conversion used by `writeFrame`. The queue remains bounded and preserves commands that do not fit in the current batch.
- Extended `toolInputAndCommandBatchesReserveBridgeEnvelopeHeadroom` to exercise a nullable input field as well as single-command and multi-command size boundaries.
- Files: `android-host/host/src/main/kotlin/io/ali/universalconnector/androidhost/AndroidHostTcpBridgeServer.kt` and `android-host/host/src/androidTest/kotlin/io/ali/universalconnector/androidhost/AndroidHostTcpBridgeServerTest.kt`.
- Commits: `9fd7f7f381f37361d44bf3bd730b7036e23a83ef` and `2c36d945917eebcf9b7fa23a182c623f0220781d`.
- Connector Tests workflow run **604**, ID **48282806973**, completed successfully on the latest bridge source commit. Android Discovery Host run **327**, ID **48282807018**, and Android Node.js 24 Runtime Foundation run **34**, ID **48282806981**, were both **skipped**. No Kotlin compilation, Android instrumentation, emulator, APK build, launch, or install occurred.
- Native runtime packaging review confirmed that `Node24RuntimeEngine` stages the generated `node24-entry.bundle.mjs`, TCP channel, native bridge, and third-party notices into app-private storage. The Gradle task invokes the bundle script, which asserts inclusion of the official MCP client SDK and pinned public-DNS HTTPS helper. Runtime code performs no package installation or network code download on the device.
- Build reproducibility remains an open item: repository root has no `package-lock.json` or `npm-shrinkwrap.json`; the paused Android workflows currently use `npm install --package-lock=false`. The declared `zod` dependency uses the range `^4.0.0`. No dependency was added or changed in this review. Before Android workflows are re-enabled, review and approve a lockfile strategy so transitive build inputs are reproducible.
- The native Node entry is one-shot per app process. The application now clears stale state on exit, but does not attempt an in-process restart; reopening the app process initializes a new runtime.
- Next: complete the remaining source-only app integration audit, then review the lockfile/reproducibility decision separately. Keep Android workflows paused; no APK work is authorized.


### 48. Owner-approved removal of non-core discovery/share features — 2026-12-09

- Removed the optional F-Droid online catalog search UI and its HTTP client from the active Android app. The Applications screen retains local Android application discovery and declared integration-interface inspection.
- Removed the standalone plain-text Sharesheet Activity and its exported ACTION_SEND manifest registration.
- Historical implementation notes and source commit references in this document remain intact; they describe past work, not current app capabilities. The dedicated exchange record is marked retired.
- No changes were made to Android Discovery Host, Messenger MCP, remote HTTPS/MCP transports, trust verification, approvals, permission policy, Android Keystore, Node 24, the local TCP bridge, launcher icon, or approved visual identity.
- Validation scope: source/reference checks only. No APK build, install, emulator, instrumentation test, or Android workflow was run. Connector Node test workflow may run automatically on this main commit; it is a public-repository workflow using GitHub-hosted runners.
- Files changed: MainActivity.kt, AndroidManifest.xml, deletion of FdroidSearchClient.kt and ExternalAppExchangeActivity.kt, and the two documentation records.
- Status: source edits prepared; not yet committed.


### 52. Isolated engine process and QX Messenger IPC — 2026-12-09

- Added a bound service in the dedicated :engine process. Node 24 starts only in that process; the UI process binds to it and receives status, tool catalogue, activity notifications, and approval requests over Messenger.
- Routed UI tool execution and approval decisions through Messenger. The engine process retains ownership of the authenticated loopback TCP bridge.
- Added a versioned Messenger protocol for QX, and routed configuration, trust, permission, activity-history, and credential mutations through the engine process so SharedPreferences and credential storage have one process owner. Activity history is owned and written by the engine process; the UI reads and records through the owner-only storage IPC, avoiding cross-process SharedPreferences caches. The service validates the Binder sender UID, exact package com.qxstudio.qx_studio, and the SHA-256 signer digest extracted from the inspected QX release APK. Tool calls use user:default and remain subject to the existing permission and one-time approval policies. Approval decisions are owner-only.
- Service contract: docs/ANDROID-QX-ENGINE-IPC-V1.md.
- No dependencies, cloud services, paid services, or foreground-service permissions were added. Android workflows remain paused; no APK, emulator, install, or instrumentation run was performed.
- Android compilation and cross-process/device validation remain pending and are mandatory before APK work.
- Status: committed to main; Node test workflow passed; Android compilation, device validation, and QX-side client binding remain pending.


### 53. Implementation and verification record — 2026-12-09

- Main commits: 6cf112b7 (isolated engine service and Messenger endpoint), 666f7bab (single-process ownership for configuration, trust, permissions, activity history, and credentials), 0f9cee3e (combined IPC payload bounds and request-ID limits).
- Files changed: AndroidManifest.xml, AliConnectorApplication.kt, AliConnectorEngineService.kt, MainActivity.kt, EngineStorageProxy.kt, EmbeddedNodeRuntimeSmokeTest.kt, and the two Android integration documents.
- Node verification: Connector Tests run 48297970059 completed successfully, including the Node unit suite and live GitHub read-only integration.
- Android workflow: Android Discovery Host run 48297970046 was skipped by its existing owner-controlled false job condition. No Android compilation, APK build, emulator, installation, or instrumentation execution occurred.
- QX integration: the Ali Connector service endpoint and protocol are implemented in this repository; the QX-side Messenger client has not yet been added or device-tested.
- Dependencies/cost: no new package dependency, paid service, or cloud service was added.
- Install state: no APK built or installed.
- Decision: keep Android build workflows paused and do not build an APK until QX binds to this service and Android compilation plus process-isolation, permission, approval, and tool-call checks are verified.


### 54. Trusted QX approval handoff — 2026-12-09

- Source review confirmed that QX could register, receive engine events, and request tool execution, but the approval response branch still rejected every caller outside the Ali Connector UID. This prevented QX from completing the intended in-app approval experience.
- Updated `AliConnectorEngineService.kt`: after the existing per-message Binder UID/package/signing-certificate trust check, a registered trusted QX client may resolve the currently pending approval using its request ID. Invalid, blank, oversized, or unregistered approval responses are rejected. Configuration, permission, trust-store, activity-history, and credential mutations remain restricted to the Ali Connector UID.
- Updated `docs/ANDROID-QX-ENGINE-IPC-V1.md` to match the source contract.
- Commits: `875c5d78` (remove duplicate principal key declaration) and `ab210c3c` (trusted QX approval response).
- Verification: re-read the committed Kotlin source and IPC contract from GitHub; confirmed one `KEY_PRINCIPAL_ID` declaration, one use site, QX signer validation, and owner-only storage restriction. No Kotlin compilation or Android runtime test was run.
- APK state: no APK build, launch, or installation. Android workflows remain paused.
- Next: implement the QX-side Messenger client and approval UI handoff, then perform source/static compilation and device validation only after preserving existing local work.


### 55. QX signing identity stability gate — 2026-12-09

- Reviewed the current QX Android workflow. It generates the Android platform project during each manual workflow run and does not configure a persistent release keystore or load signing material from repository Actions secrets.
- The certificate SHA-256 currently pinned in the engine contract was extracted from a previously inspected release APK. Until the QX release build is configured to use a persistent, owner-controlled keystore, that digest is provisional and must not be treated as a stable release identity.
- Decision: retain strict package and signer verification; do not accept arbitrary signatures, weaken UID checks, or rotate the pin to a newly observed certificate as a workaround.
- Required before production binding: establish a persistent QX signing keystore, store the keystore and passwords only in protected GitHub Actions secrets, configure release signing to use it, produce a new signed release artifact only after the user authorizes the build, inspect its signer certificate, then update the engine pin to that verified digest. No secret values belong in Git, source, logs, or artifacts.
- Current blocker: the available GitHub connection can read/update repository files but does not expose an Actions-secrets write operation. No repository secrets or settings were changed. No signing key was generated. No workflow was run and no APK was built.
- Next: set up the persistent signing key and protected Actions secrets through an authorized secure path; then implement QX Messenger client against IPC v1.
