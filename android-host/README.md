# ALI Universal Connector — Android Host Library

This directory contains Android **libraries**, not a standalone Android application. Building these modules produces AAR artifacts, not an APK.

## Discovery

- `AndroidDiscoveryHost.listInstalledApplications()` returns bounded package metadata compatible with `AndroidPackageDiscoverySource`.
- `AndroidDiscoveryHost.inspectIntegrationInterfaces()` returns declared interface metadata compatible with `DeclaredIntegrationInterfaceDiscoverySource`.
- Both methods use Android PackageManager; they do not launch applications, invoke external commands, connect to services, register connectors, or grant permissions.

## Android Keystore credential provider

`AndroidKeystoreCredentialProvider` implements the native storage boundary used by the JavaScript `CredentialVault` adapter.

- Generates AES-256 keys in Android Keystore.
- Encrypts credential bytes with AES-GCM and associated data bound to the opaque reference, namespace, principal, and connector.
- Stores only ciphertext atomically in the application's `noBackupFilesDir`.
- Enforces principal/connector scope on retrieval and deletion.
- Deletes the ciphertext and associated Keystore key together.
- Does not use plaintext files, preferences, environment variables, or an in-memory fallback.

The React Native bridge exposes `storeCredential`, `retrieveCredential`, and `deleteCredential`. The JavaScript adapter is `createAndroidKeystoreCredentialProvider({ nativeModule })`; pass it to `new CredentialVault({ provider })`. See [Android Keystore Credential Provider](../docs/ANDROID-KEYSTORE-CREDENTIAL-PROVIDER.md).

## Package visibility

The library deliberately does not request `QUERY_ALL_PACKAGES`. Its manifest queries only:
- applications exposing a launcher activity; and
- applications declaring the connector discovery service action `io.ali.universalconnector.action.DISCOVER_INTEGRATION`.

Android package visibility still applies. Applications outside those visible sets are not returned. This is not a claim that every installed package can be enumerated.

## Application integration declaration

An application may expose a discovery service with the action `io.ali.universalconnector.action.DISCOVER_INTEGRATION`. This action is only a discovery marker; the host does not start or bind to that service.

An application may additionally declare the following application metadata entry. The value is a JSON string:

```xml
<meta-data
    android:name="io.ali.universalconnector.interfaces"
    android:value='[{"id":"reader-api","protocol":"https-json","detail":"Read-only API"}]' />
```

Supported protocol identifiers are mcp-stdio, mcp-streamable-http, and https-json. Unknown fields, unsupported protocols, duplicate IDs, and oversized declarations are rejected.

**Trust boundary:** metadata supplied by another application is untrusted. The host's `trustedInterfacePolicy` defaults to denying every declaration. Only an explicit host policy can set `verified=true`; merely declaring a protocol never grants a capability.

## Build and verification

With JDK 17, Android SDK platform 35, and Gradle 8.9:

```bash
gradle :host:testDebugUnitTest :host:assembleDebug
gradle :react-native-bridge:assembleDebug
```

The Android Keystore instrumentation tests run on an API 35 emulator:

```bash
gradle :host:connectedDebugAndroidTest
```

The project remains a library-only deliverable. A consuming Android application must register the React Native package and provide its own app bootstrap.
