# ALI Universal Connector — Android Discovery Host

This directory contains the Android host libraries and the new standalone `:app`
application module. The app module is an initial native Android shell; it is not
yet a complete or release-ready connector application.

## What it provides

- AndroidDiscoveryHost.listInstalledApplications() returns bounded package
  metadata compatible with the callback consumed by
  AndroidPackageDiscoverySource.
- AndroidDiscoveryHost.inspectIntegrationInterfaces() returns declared
  interface metadata compatible with
  DeclaredIntegrationInterfaceDiscoverySource.
- Both methods use Android PackageManager; they do not launch applications,
  invoke external commands, connect to services, register connectors, or grant
  permissions.

## Package visibility

The library deliberately does not request QUERY_ALL_PACKAGES. Its manifest
queries only:
- applications exposing a launcher activity; and
- applications declaring the connector discovery service action
  io.ali.universalconnector.action.DISCOVER_INTEGRATION.

Android package visibility still applies. Applications outside those visible
sets are not returned. This is not a claim that every installed package can be
enumerated.

## Application integration declaration

An application may expose a discovery service with the action
io.ali.universalconnector.action.DISCOVER_INTEGRATION. This action is only a
discovery marker; the host does not start or bind to that service.

An application may additionally declare the following application metadata
entry. The value is a JSON string:

```xml
<meta-data
    android:name="io.ali.universalconnector.interfaces"
    android:value='[{"id":"reader-api","protocol":"https-json","detail":"Read-only API"}]' />
```

Supported protocol identifiers are mcp-stdio, mcp-streamable-http, and
https-json. Unknown fields, unsupported protocols, duplicate IDs, and
oversized declarations are rejected.

**Trust boundary:** metadata supplied by another application is untrusted.
The host's trustedInterfacePolicy defaults to denying every declaration.
Only an explicit host policy can set verified=true; merely declaring a
protocol never grants a capability. A production policy should bind approval
to the package identity and interface, and should separately validate the
actual endpoint/configuration before connection.

## Connecting this library to the Node.js engine

The future Android application host must expose these two methods as callbacks
to the existing Node.js adapters:

- listInstalledApplications →
  AndroidPackageDiscoverySource({ listInstalledApplications })
- inspectIntegrationInterfaces →
  DeclaredIntegrationInterfaceDiscoverySource({ inspectIntegrationInterfaces })

This repository currently has no standalone Android application or app
bootstrap. The optional React Native bridge is provided in
`android-host/react-native-bridge`, but a consuming application must register
it and supply the runtime bootstrap. The library modules do not activate a
running device integration by themselves.

## Android Keystore credential provider

The library includes `AndroidKeystoreCredentialProvider`. It generates AES-256
keys in Android Keystore, encrypts records with AES-GCM, binds authentication
to the opaque reference/principal/connector scope, and stores ciphertext
atomically under the host application's `noBackupFilesDir`. Retrieval and
deletion both enforce the matching principal and connector. The React Native
bridge exposes the operations to the JavaScript
`createAndroidKeystoreCredentialProvider` adapter. See
[Android Keystore Credential Provider](../docs/ANDROID-KEYSTORE-CREDENTIAL-PROVIDER.md).

## Build and tests

From this directory, with JDK 17, Android SDK platform 35, and Gradle 8.9:

```bash
gradle :host:testDebugUnitTest :host:assembleDebug
# Android Keystore instrumentation tests (API 35 emulator)
gradle :host:connectedDebugAndroidTest
```

The build produces an Android library artifact (AAR), not an APK.


## Standalone application shell

The `:app` module uses application ID `io.ali.connector`, launcher label
`Ali Connector`, Java/Kotlin 17, compile/target SDK 35, and min SDK 23. It
currently depends only on the existing `:host` library. The initial Arabic RTL
screens are intentionally honest placeholders: discovery, runtime startup,
integration approval, and credential operations are not active until their
existing engine and bridge contracts are wired and tested.

The approved logo artwork, adaptive launcher icon, and branded splash resources
are not yet included as binary assets. Do not treat the current text-only shell
as the final visual implementation or claim that an APK has been built.
