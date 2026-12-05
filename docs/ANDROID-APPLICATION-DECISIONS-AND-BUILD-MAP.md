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

These are the target template versions, not a statement that the repository has already migrated to them. Verify the official React Native 0.88.1 template and compatibility before changing project build files.

## 3. Verified baseline and outstanding work

- Existing Android library modules: `:host` and `:react-native-bridge`.
- The Android application module `:app` has not yet been created.
- The checked-in Gradle configuration is older: AGP 8.7.3, Kotlin 2.0.21, compileSdk 35, minSdk 23, and the bridge has a compileOnly React Native 0.76.5 pin.
- Focused JavaScript runtime tests passed: 7/7. This validates the tested JavaScript composition and helpers only; it is not an Android build, React Native bridge test, Hermes test, or APK verification.
- JDK 17.0.21.1 and Gradle 9.4.1 were installed and their versions were verified in the Colab environment. This verifies tool availability only, not project build compatibility.
- A local, uncommitted Kotlin edit changes package registration toward `BaseReactPackage`. Preserve this work; review and compile it against the actual React Native 0.88.1 dependencies before considering it complete.
- The NativeModule package currently has a fail-closed unavailable session-host default. The real Messenger session host and trust store must be injected by the application.
- A user-facing trust/approval flow and its binding to the trust store still need implementation and verification.
- The Android runtime ID provider must satisfy the implementation plan's platform-secure ID requirement; the current non-cryptographic fallback must not be treated as a security identifier.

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

1. Create the minimal `:app` module from the verified official React Native 0.88.1 Android template, preserving the existing library modules and local Kotlin work.
2. Register the existing Android libraries and build a debug APK; verify build, installation, and launch before adding connector UI.
3. Connect the JavaScript runtime to the real NativeModule and verify the bridge on Android/Hermes.
4. Inject the real Messenger session host and trust-store resolver; verify explicit approval, signer checks, session lifecycle, and revocation.
5. Provide only the minimal Integrations, Approval, and Tools screens required by the project.
6. Run focused tests, Android tests, and a final debug build; record exact commit SHA, test results, and working-tree status.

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