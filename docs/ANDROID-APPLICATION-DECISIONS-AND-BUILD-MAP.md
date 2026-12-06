# Android Application Decisions and Build Map

Status: agreed implementation baseline; not a claim that the Android application or APK is complete.

## 1. Locked project decisions

- Build the Android application shell first, then integrate the existing connector components in small, verifiable steps.
- Keep the scope limited to the project's stated purpose: discover Android integrations, inspect their identity, request explicit user trust, connect through the approved Messenger MCP path, and manage/revoke access.
- Use React Native 0.88.1 with Hermes V1 as the intended application runtime.
- Reuse the existing `:host` and `:react-native-bridge` modules; do not introduce Node.js Mobile, embedded libnode, or a custom Node TCP bridge.
- Keep Node.js-specific transports and Node-only entry points outside the Android/Hermes bundle.
- Initial Android scope: declared-app discovery, package/service/signer inspection, explicit trust approval, Messenger MCP sessions, and Android Keystore credentials.
- Do not add `QUERY_ALL_PACKAGES`, automatic trust, plaintext credential fallback, unrelated features, paid services, or new dependencies without a separately reviewed need.
- Work on `feat/android-node24-universal-host-app` only. Do not modify `main`, create/merge a pull request, or enable/use GitHub Actions.

## 2. Intended toolchain baseline

| Component | Intended version |
|---|---:|
| React Native | 0.88.1 |
| React | 19.3.0 |
| JavaScript engine | Hermes V1 |
| Android Gradle Plugin | 9.2.1 |
| Gradle | 9.4.1 |
| Kotlin Gradle Plugin | 2.2.0 |
| JDK | 17 |
| compileSdk | 37 |
| targetSdk | 36 |
| minSdk | 24 |
| Android Build Tools | 37.0.0 |
| NDK | 27.1.12297006, only if required by the selected template/build |

The checked-in Android build files and root package manifest now match these selected versions. This is configuration alignment only; compilation and runtime compatibility still require a real build and device verification.

## 3. Verified baseline and outstanding work

- Existing Android library modules: `:host` and `:react-native-bridge`.
- The Android application module `:app` has been created in `android-host/app/` (commit `442ead5c8f1c40ef58876b69b886d9b06e59095f`); its Android build and device launch are not yet verified.
- The current branch configures AGP 9.2.1, Kotlin 2.2.0, compileSdk 37, targetSdk 36, minSdk 24, and a React Native 0.88.1 bridge compile-time pin. React is pinned to 19.3.0 to match React Native 0.88.1. Gradle 9.4.1 wrapper files are not checked in, and no successful build has yet verified the configured toolchain.
- Focused JavaScript runtime tests passed: 7/7. This validates the tested JavaScript composition and helpers only; it is not an Android build, React Native bridge test, Hermes test, or APK verification.
- JDK 17.0.21.1 and Gradle 9.4.1 were installed and their versions were verified in the Colab environment. This verifies tool availability only, not project build compatibility.
- The checked-in Kotlin bridge currently uses `ReactPackage` and `ReactContextBaseJavaModule`. Verify this implementation by compiling it against the actual React Native 0.88.1 Android artifacts and the enabled New Architecture; do not assume source-level compatibility proves compilation.
- The app injects `AndroidMessengerMcpSessionHost` backed by `AndroidMcpServiceTrustStore`; the NativeModule requires both. The deny-all unavailable host remains only as an explicit fail-closed implementation.
- The Arabic app UI now calls native discovery, displays the exact service identity and SHA-256 signer fingerprint, and exposes explicit approval/revocation plus Messenger session open/close. Compilation and device verification remain outstanding.
- `createRuntimeId()` now fails closed when Web Crypto UUID generation is unavailable. The Android runtime still needs a platform-secure ID provider before its general connector runtime is activated on Hermes.

## 4. Application flow

```mermaid
flowchart TD
 A[ALI Universal Connector Android App] --> B[Integrations]
 B --> C[Discover declared integrations]
 C --> D[Inspect package, service and signer]
 D --> E{User explicitly approves?}
 E -->|No| F[Keep integration untrusted]
 E -->|Yes| G[Persist exact trust decision]
 G --> H[Open Messenger MCP session]
 H --> I[Show available tools]
 I --> J{Permission policy}
 J -->|Read| K[Apply read policy]
 J -->|Write or Admin| L[Ask for explicit confirmation]
 L --> M[Execute only after approval]
 K --> N[Display result]
 M --> N
 N --> O[Allow revocation]
```

## 5. Minimal application structure

The intended Android structure is:

- `android-host/app/`: React Native Android application, app entry point, navigation, and the minimum screens needed for the defined scope.
- `android-host/host/`: existing Android host, Messenger session, discovery, and trust-store implementation.
- `android-host/react-native-bridge/`: existing NativeModule bridge, updated and verified against the selected React Native version.
- `src/runtime/android-connector-runtime.js`: Android-specific JavaScript runtime entry point; do not import the Node-oriented root runtime into Hermes.

## 6. Implementation order

1. Preserve the existing `:app`, `:host`, and `:react-native-bridge` modules.
2. Verify the aligned React Native 0.88.1 build toolchain; Gradle wrapper files are still absent.
3. Compile and test the injected trust-store-backed NativeModule and its discovery/approval UI on Android/Hermes.
4. Complete MCP initialization, real tool discovery, permission enforcement, and result/state handling; tool execution remains disabled in the current UI.
5. Run focused tests and a real cross-app Messenger test manually without GitHub Actions.
6. Build, install, launch, and inspect the debug APK; record exact commit SHA, test results, and working-tree status.

Each step is a separate review gate. Do not advance to the next step when the current step has an unresolved failure.

## 7. First APK acceptance criteria

The first APK is considered successful only when it:
- builds from the project branch using the documented toolchain;
- installs and launches on an Android device/emulator;
- shows the minimal application shell;
- does not request broad package visibility;
- does not grant integration trust automatically; and
- does not claim that Messenger integration is operational until the real host, trust UI, and NativeModule path have been verified.

An APK that only displays a placeholder screen is not completion of the connector application.

## 8. Real tool operation and UI status contract

This is a required product behavior for the Android application, not merely a visual design preference.

### 8.1 A displayed tool must be executable

- Show only tools that were actually discovered from a connected, trusted integration and whose execution route is implemented and available.
- Every enabled action button must invoke its corresponding real operation through the approved Messenger MCP/native-host path. A decorative button, simulated response, hard-coded success, or placeholder handler does not count as an implemented tool.
- Do not present planned, unavailable, or unverified capabilities as working tools. If useful, show them as unavailable with a clear explanation, not as executable actions.
- Display the actual result returned by the host. A successful screen render or button press is not proof that the operation succeeded.
- Keep tool identity, originating integration, required permission, and execution result associated with the operation so that the UI cannot confuse one tool's status with another's.

### 8.2 Required operation states

Each operation must expose a real state derived from its execution lifecycle:

- `ready`: discovered and available to run.
- `awaiting_approval`: waiting for an explicit user decision; no protected operation has run yet.
- `running`: the host has accepted the request and execution is in progress.
- `succeeded`: the host returned a successful result.
- `failed`: execution returned an error or failed validation; show a useful, sanitized reason.
- `cancelled`: the operation was cancelled and cancellation was confirmed by the execution layer.
- `unavailable`: no valid execution route or required trusted connection exists.

Do not infer these states from elapsed time, button taps, or presentation-only flags. State changes must come from the real discovery, approval, and execution outcomes.

### 8.3 Semantic color mapping

Use the approved palette consistently:

| UI meaning | Color | Token |
|---|---|---|
| Primary user action | Blue `#2563EB` | `primary` |
| Successful connection or operation | Green `#16A34A` | `success` |
| Running, pending, or awaiting approval | Yellow `#EAB308` | `warning` |
| Failed operation or error | Red `#DC2626` | `danger` |
| Unavailable or neutral information | Muted/neutral | `muted` |

- Apply the same semantic meaning to status labels, badges, and relevant controls throughout the application.
- Color must not be the only status signal: include readable text and, where appropriate, an icon so that status remains understandable without color.
- Do not show green until the operation has actually succeeded. Do not show red for a merely pending operation. Do not use yellow to imply that execution has started when it is only waiting for approval.
- The app background, card surface, and text colors continue to use the approved palette already recorded in the app.

### 8.4 Security, failure handling, and evidence

- Enforce integration trust and the permission policy before invoking a tool. Any write/admin or otherwise protected action must obtain the required explicit approval; no automatic approval.
- Fail closed if the integration is untrusted, the host is unavailable, the tool is not discovered, or the permission check fails.
- Handle timeout, cancellation, malformed responses, connection loss, and host errors as explicit outcomes. Never convert an unknown outcome into success.
- Prevent duplicate submissions while an operation is running unless the tool contract explicitly permits concurrency or retry.
- Do not automatically retry operations that may have side effects. Any retry must respect the tool's idempotency and approval requirements.
- Keep diagnostic records useful for troubleshooting while excluding credentials, tokens, and other secrets.
- Verify each supported tool path with tests covering success, denial, unavailable host, malformed/error response, and relevant cancellation/timeout behavior before marking it operational.
- Record which capabilities were actually tested on Android/Hermes. JavaScript unit tests alone do not prove that the native Android tool path works.

### 8.5 Completion rule

The application is not considered functionally complete merely because it builds, launches, displays the palette, or lists tools. A capability is complete only when its discovery, trust/permission checks, real execution, result handling, visible state, and tests are all verified.