# Android Application Architecture and Minimal Implementation Plan

**Status:** Authoritative application decision for the Android connector.
**Target branch:** `feat/android-node24-universal-host-app`
**Scope:** One small Android application whose purpose is to discover, inspect, approve, and securely connect to cooperating Android applications through the existing connector contracts.

## 1. Product boundary

This application is a connector host. It is not a general automation tool and must not attempt to control arbitrary applications.

The first version has one primary job:

1. Discover other installed applications that explicitly declare a supported integration.
2. Let the user inspect the exact application, exported service, protocol, and signing-certificate fingerprint.
3. Require explicit approval for that exact integration.
4. Open an authenticated Messenger session and exchange MCP requests.
5. Apply the existing read/write/admin permission policy and allow the user to revoke access.

A discovered application is not automatically trusted. Discovery must never open a session, invoke a tool, or grant permission.

## 2. Android runtime decision

Use **React Native 0.88.1 with its bundled Hermes V1 runtime** for the Android application.

Use the matching upstream baseline:

| Component | Selected version |
|---|---:|
| React Native | 0.88.1 |
| React | 19.3.0 |
| JavaScript engine | Hermes V1, supplied by React Native |
| Android Gradle Plugin | 9.2.1 |
| Gradle | 9.4.1 |
| Kotlin | 2.2.0 |
| JDK | 17 |
| compileSdk | 37 |
| targetSdk | 36 |
| minSdk | 24 |
| Build Tools | 37.0.0 |
| NDK | 27.1.12297006, only where the selected RN build requires it |

These versions form one coordinated baseline. Do not mix them piecemeal with the repository's older Android build versions.

React Native/Hermes contains its own native implementation. The decision is to remove this project's custom Node.js Mobile, libnode, JNI startup, and Node-to-React-Native TCP integration—not to claim that React Native itself has no native code.

Node.js remains the runtime for the existing Node.js package, CLI, and Node test suite. It is not embedded in the Android APK.

## 3. Existing repository components to preserve

Reuse these existing components; do not duplicate or replace them without a demonstrated defect:

- `:host`: Android package discovery, integration declaration parsing, Messenger service trust and binding, session handling, and Android Keystore credential storage.
- `:react-native-bridge`: Kotlin `AliUniversalConnectorAndroidHostPackage` and its native methods.
- `src/core`: connector registry, discovery, permission policy, connector manager, and credential-vault contracts.
- `src/transports/android-host-mcp-transport-adapter.js`: Android Messenger MCP transport adapter.
- `src/providers/mcp-stdio-connector-provider.js`: reusable provider orchestration when configured with the Android transport. Its historical name does not enable STDIO.
- `src/providers/android-keystore-provider.js`: existing JavaScript credential-provider contract, after its Android binding is adapted to direct React Native NativeModule calls.

The current branch contains the Android application module `:app` under `android-host/app/`, alongside the reusable `:host` and `:react-native-bridge` library modules. The app module exists, but its complete build, installation, launch, native trust flow, and end-to-end operation are not yet verified.

## 4. Remove the obsolete Android runtime path

The following are not part of the selected Android application architecture:

- Node.js Mobile runtime and `rn-bridge`.
- `ali-android-host-node-bridge.js` and `ali-android-host-react-native.js` as the Android app's communication path.
- Custom `libnode`, custom JNI startup, Node TCP channel, and Node child-process execution inside the APK.

The Kotlin React Native module is called directly through React Native's `NativeModules` API. A small direct JavaScript adapter may map its methods to the existing host callback contract; it must not recreate a Node runtime or a message-channel layer.

The legacy files `ali-android-host-node-bridge.js`, `ali-android-host-react-native.js`, and `test/android-host-node-bridge.test.js` were removed from this app branch in commit `686e04fad223daac35858d14a3a5d9cb3b3ef84` after the direct NativeModule path and its runtime tests were present. Historical validation documents remain as archive records and are not evidence of Hermes/device verification.

Do not remove Node.js transports, Node dependencies, or Node tests from the general connector package merely because they are excluded from the APK. They remain part of the separate Node.js product surface.

## 5. Minimal Android feature scope

Keep the first application to three main areas:

1. **Integrations:** discover and list compatible applications; show discovery and connection status.
2. **Integration details:** show package, service, protocol, and signer fingerprint; approve or revoke the exact integration.
3. **Tools and permissions:** list available tools, classify access, and request confirmation for write/admin operations.

Do not add dashboards, accounts, cloud services, analytics, workflow builders, arbitrary app launching, or unrelated settings.

## 6. Android JavaScript boundary

Do not bundle the root `src/index.js` as the Android entry point. It exports Node-specific transports and modules, including implementations that use Node built-ins such as `node:child_process`, `node:path`, and `node:readline`.

Create a dedicated Android entry point that imports only modules verified to run under the selected Hermes version. Register only the Android Messenger MCP transport in the first APK.

The general `createUniversalConnectorRuntime` currently imports Node-only adapters statically. Do not import it into the Android bundle until those dependencies have been separated. Prefer a small Android-specific composition over bundler aliases or fake Node built-ins.

The portable core currently uses Node crypto APIs for identifiers. Replace direct Node-only ID generation in portable core code with an injected secure ID provider: Node supplies its existing Node implementation; Android supplies a platform-backed implementation through the native module. Do not use `Math.random()`.

Audit the actual Android dependency graph for unsupported runtime APIs before bundling. Do not add broad polyfills or dependencies without a specific compatibility failure and separate review.

## 7. Initial Android transport support

| Capability | First APK |
|---|---|
| Android package discovery | Included |
| Declared integration discovery | Included |
| Trust inspection and explicit approval | Included |
| Android Messenger MCP sessions | Included; primary transport |
| Android Keystore credentials | Included |
| HTTPS JSON | Deferred until tested on Hermes |
| MCP Streamable HTTP | Deferred until SDK and Web Streams compatibility are proven |
| STDIO and all STDIO variants | Excluded from APK; remain available to Node.js |
| Local Node HTTP/MCP server | Excluded from APK |

Do not claim that every Node.js transport is available on Android.

## 8. Security requirements

- Do not request `QUERY_ALL_PACKAGES`; retain narrow package visibility.
- Treat third-party metadata as untrusted discovery data.
- Inspect the exact package, service class, enabled/exported state, and current signing-certificate SHA-256.
- Persist approval only after a deliberate user action.
- Re-resolve and re-check the signer before every service bind.
- Bind only with an explicit component; never use implicit service binding.
- Keep the existing permission policy. Unknown operations must not be treated as reads.
- Require explicit approval for write/admin operations and provide revocation.
- Store secrets only through Android Keystore-backed storage; do not add plaintext fallbacks.
- The remote application must independently authenticate the connector caller and enforce its own consent and operation policy.

The existing Messenger service contract and Keystore contract remain authoritative for their detailed message and storage rules.

## 9. Build migration gate

The current branch has already moved its Android build files to AGP 9.2.1, Kotlin 2.2.0, compileSdk 37, targetSdk 36, and minSdk 24; the app enables Hermes and the New Architecture. The bridge compile-time dependency is React Native 0.88.1. The root package manifest now pins React 19.3.0 to match React Native 0.88.1. No Gradle wrapper files are currently checked in, so Gradle 9.4.1 availability and the complete toolchain still require verification. These facts describe checked-in configuration only, not a successful build.

For the existing application module:

1. Keep the React, React Native, Gradle plugin, Kotlin, SDK, Hermes, and bridge versions aligned with the official React Native 0.88.1 template.
2. Verify the actual Gradle 9.4.1 wrapper/tool availability and add only the standard wrapper files if needed.
3. Verify that the existing `ReactPackage` and `ReactContextBaseJavaModule` implementation compiles against React Native 0.88.1 and the enabled architecture.
4. Keep `:host` and `:react-native-bridge` as libraries and retain exactly one `:app` module.
5. Confirm library unit/instrumentation tests and the application build manually.

Do not assume that changing version numbers alone is sufficient. If the selected upstream template requires a build-script or native-module compatibility change, make that change explicitly and test it.

## 10. Ordered implementation sequence

نفّذ الخطوات التالية بالترتيب، خطوة واحدة في كل مرة، ولا تنتقل قبل نجاح فحص الخطوة الحالية:

1. **تثبيت القرارات والتوثيق:** مطابقة وثائق التطبيق والجسر مع الملفات الموجودة فعلياً في هذا الفرع.
2. **تجهيز Android وHermes:** فحص اعتماديات JavaScript والتأكد من أن مدخل Android لا يسحب مكتبات Node.js غير المدعومة.
3. **تشغيل الجسر الأصلي:** إكمال اتصال React Native المباشر مع Kotlin NativeModule واختباره؛ لا تحذف مساراً قديماً قبل إثبات البديل.
4. **تأكيد أدوات البناء:** التحقق من توافق React Native 0.88.1 وGradle وKotlin وAndroid SDK والجسر، ثم إجراء البناء الفعلي.
5. **إكمال وظائف التطبيق الأساسية فقط:** اكتشاف التكاملات المعلنة، عرض هويتها، الموافقة والإلغاء، فتح جلسة Messenger، اكتشاف الأدوات الحقيقية، تطبيق الصلاحيات، وتنفيذ الأدوات وعرض نتائجها وحالاتها.
6. **اختبار الوظائف:** تشغيل الاختبارات المركزة واختبار Messenger الحقيقي بين تطبيقين، والتحقق من النجاح والرفض والفشل وانقطاع الاتصال.
7. **التحقق من APK:** بناء نسخة Debug، تثبيتها وتشغيلها وفحصها على Android، ثم تسجيل النتيجة والأخطاء.

لا نضيف وظائف خارج هذا النطاق، ولا نثبت اعتماديات أو أدوات جديدة دون مراجعة وموافقة، ولا نعتبر أي خطوة منجزة قبل وجود نتيجة اختبار فعلية.
## 11. Explicit constraints

- No changes to `main`, no merge, and no pull request.
- No GitHub Actions creation or execution.
- No Termux use in this phase.
- No paid service, hosted runtime, or mandatory external server.
- No changes to ALI-QX or unrelated project functionality.
- No custom Node.js Mobile/libnode/JNI runtime in the APK.
- No unrelated features or broad project expansion.
- No APK build or release signing until the implementation gates are passed and separately reviewed.

## 12. Document precedence

This file is the authoritative decision for the Android application runtime, scope, and implementation sequence.

The following files remain authoritative for their narrower contracts:

- `android-host/README.md`: Android library behavior and package visibility.
- `docs/ANDROID-HOST-MCP-SESSION-CONTRACT-V1.md`: host session callback contract.
- `docs/ANDROID-MESSENGER-MCP-SERVICE-CONTRACT-V1.md`: cross-application Messenger IPC and security.
- `docs/ANDROID-KEYSTORE-CREDENTIAL-PROVIDER.md`: credential encryption and storage.
- `docs/ARCHITECTURE.md` and `docs/UNIVERSAL-CONNECTOR-CONTRACT-V1.md`: platform-neutral connector and permission model.

Older Node.js Mobile/JNI documents are historical experiment records only. Their runtime instructions are superseded for the Android APK by this plan; their recorded test results must not be represented as proof of the Hermes application.
