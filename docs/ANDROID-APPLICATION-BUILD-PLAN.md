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

Preferred integration direction:
1. Add a dedicated Android application module with `com.android.application`; keep the current `:host` and `:react-native-bridge` modules as libraries.
2. Use the existing React Native bridge as the Kotlin-to-JavaScript boundary. The host app must register the existing native package and install the Node bridge exactly as documented in `android-host/react-native-bridge/README.md`.
3. Package and initialize the existing Node.js Mobile runtime through an explicitly pinned, compatibility-tested version. The current experimental smoke result is not sufficient by itself; prove startup, module loading, shutdown, and error handling inside the actual host app before relying on it.
4. Inject a configured `AndroidMessengerMcpSessionHost` and host-owned trust resolver. Never trust discovered package metadata as approval.
5. Connect the existing discovery adapters, connector manager, permission policy, transport lifecycle, and credential-vault provider through explicit host interfaces. Do not duplicate their policy in the UI.
6. Keep credential material in Android Keystore-backed storage. Never place tokens, passwords, private keys, or credentials in source code, assets, logs, ordinary preferences, or backups.
7. Keep package visibility scoped to the existing manifest queries. Do not request broad package visibility.

Before adding or changing any dependency, record its purpose, exact version, license, compatibility, free/open-source status, and impact. No paid SDK, subscription, cloud dependency, or new dependency is approved by this plan alone.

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
| 3. Runtime and bridge | Register current native bridge; package Node runtime; initialize/shutdown safely; connect existing engine | In-app runtime smoke tests, bridge contract tests, failure/restart tests |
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
