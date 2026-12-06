# ALI Universal Connector — Android Host Library

This directory contains the React Native Android application module `:app` and the reusable Android library modules `:host` and `:react-native-bridge`. The `:app` module is the APK target; the two libraries remain reusable components. The standalone application architecture and runtime decision are documented in [Android Application Implementation Plan](../docs/ANDROID-APPLICATION-IMPLEMENTATION-PLAN.md).

## What the host library provides

- `AndroidDiscoveryHost.listInstalledApplications()` returns bounded package metadata for the connector discovery layer.
- `AndroidDiscoveryHost.inspectIntegrationInterfaces()` returns declared integration metadata.
- `AndroidMessengerMcpSessionHost` binds to an explicitly selected, inspected Messenger service and enforces the host trust-store decision.
- `AndroidMcpServiceTrustStore` stores explicit approvals for the inspected package/service/protocol identity.
- `AndroidKeystoreCredentialProvider` encrypts scoped credentials using AES-GCM with keys protected by Android Keystore.

Discovery does not launch applications, bind to services, register connectors, grant permissions, or invoke tools.

## Package visibility

The library deliberately does not request `QUERY_ALL_PACKAGES`. Its manifest queries only:
- applications exposing a launcher activity; and
- applications declaring the connector discovery service action `io.ali.universalconnector.action.DISCOVER_INTEGRATION`.

Android package visibility still applies. Applications outside those visible sets are not returned. This is not a claim that every installed package can be enumerated.

## Integration declaration

A cooperating application may expose the discovery action `io.ali.universalconnector.action.DISCOVER_INTEGRATION`. This action is a discovery marker only; discovery does not start or bind to the service.

It may also declare this application metadata entry (JSON string):

```xml
<meta-data
    android:name="io.ali.universalconnector.interfaces"
    android:value='[{"id":"reader-api","protocol":"https-json","detail":"Read-only API"}]' />
```

Supported protocol identifiers are `mcp-stdio`, `mcp-streamable-http`, `https-json`, and `android-messenger-mcp`. The Android Messenger declaration must include its fully qualified `serviceClass`; its `serverId` is derived from the package and interface ID. Unknown fields, unsupported protocols, duplicate IDs, and oversized declarations are rejected.

**Trust boundary:** metadata from another application is untrusted. The default trust policy denies declarations. A declaration never grants a capability. Approval must be bound to the exact package, service, protocol, and signing identity, with endpoint/configuration validation performed separately where applicable.

## React Native application integration

The Android application uses React Native 0.88.1 with its matching Hermes V1 runtime, as specified in the application plan. The Kotlin package is registered directly with React Native and called through its native-module API; the application does not use Node.js Mobile, `rn-bridge`, a Node TCP channel, or custom `libnode`/JNI startup.

The native module is `AliUniversalConnectorAndroidHost`. It exposes:
- `listInstalledApplications` and `inspectIntegrationInterfaces`
- `inspectMcpService`, `approveMcpService`, `isMcpServiceApproved`, and `revokeMcpService`
- `openSession`, `exchange`, and `closeSession`
- `storeCredential`, `retrieveCredential`, and `deleteCredential`

`MainApplication` injects `AndroidMessengerMcpSessionHost` backed by `AndroidMcpServiceTrustStore`. The deny-all `UnavailableAndroidMcpSessionHost` remains available only as an explicit fail-closed implementation. Discovery alone never approves or connects an integration.

## Android Keystore credentials

Credentials are encrypted with AES-256-GCM. Encryption keys are held by Android Keystore, and ciphertext is stored under the host application's `noBackupFilesDir`. Store, retrieve, and delete enforce the matching reference, principal, and connector scope. The native bridge accepts canonical Base64 payloads up to 1 MiB and clears temporary secret byte arrays after use.

See [Android Keystore Credential Provider](../docs/ANDROID-KEYSTORE-CREDENTIAL-PROVIDER.md).

## Build and tests

The checked-in Android modules now target JDK 17, Android SDK platform 37, minSdk 24, AGP 9.2.1, Kotlin 2.2.0, and the React Native 0.88.1 application baseline. Gradle 9.4.1 wrapper files are not currently checked in. These are configured values only; compilation and APK production remain unverified.

Use an installed Gradle 9.4.1 distribution from this directory (the Gradle wrapper is not checked in yet):

```bash
# Host and NativeModule library unit/build checks
gradle :host:testDebugUnitTest :host:assembleDebug :react-native-bridge:assembleDebug
# Android Keystore instrumentation tests (API 35 emulator)
gradle :host:connectedDebugAndroidTest
# Standalone Android application debug APK
gradle :app:assembleDebug
```

`:app:assembleDebug` is the APK build target; library-only tasks produce AARs. No APK has yet been built, installed, or launched in this branch. Do not run GitHub Actions for this work.
