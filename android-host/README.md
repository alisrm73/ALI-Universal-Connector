# ALI Universal Connector — Android Discovery Host

This directory contains a standalone Android **library** project. It is not an
Android application and does not create an APK.

## What it provides

- AndroidDiscoveryHost.listInstalledApplications() returns bounded package
  metadata compatible with the callback consumed by
  AndroidPackageDiscoverySource.
- AndroidDiscoveryHost.inspectIntegrationInterfaces() returns declared
  interface metadata compatible with
  DeclaredIntegrationInterfaceDiscoverySource.
- AndroidKeystoreCredentialProvider stores encrypted credential records using
  an AES-256-GCM key held by Android Keystore. Only ciphertext and non-secret
  scope metadata are persisted in app-private SharedPreferences.
- The React Native bridge exposes the Keystore provider's store, retrieve, and
  delete operations. The JavaScript adapter is
  src/platform/android-keystore-credential-provider.js.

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

\`\`\`xml
<meta-data
    android:name="io.ali.universalconnector.interfaces"
    android:value='[{"id":"reader-api","protocol":"https-json","detail":"Read-only API"}]' />
\`\`\`

Supported protocol identifiers are mcp-stdio, mcp-streamable-http, and
https-json. Unknown fields, unsupported protocols, duplicate IDs, and
oversized declarations are rejected.

**Trust boundary:** metadata supplied by another application is untrusted.
The host's trustedInterfacePolicy defaults to denying every declaration.
Only an explicit host policy can set verified=true; merely declaring a
protocol never grants a capability. A production policy should bind approval
to the package identity and interface, and should separately validate the
actual endpoint/configuration before connection.

## Android Keystore credentials

Construct the native provider with the host application's Context:

\`\`\`kotlin
val provider = AndroidKeystoreCredentialProvider(applicationContext)
provider.store(reference, principalId, connectorId, name, secretBytes)
val secret = provider.retrieve(reference, principalId, connectorId)
provider.delete(reference, principalId, connectorId)
\`\`\`

The provider uses Android Keystore AES-256-GCM and app-private SharedPreferences.
The reference and scope are authenticated as additional authenticated data.
The provider does not write plaintext credentials to preferences or files.

The React Native native module exposes:
- storeCredential(reference, principalId, connectorId, name, secretBase64)
- retrieveCredential(reference, principalId, connectorId)
- deleteCredential(reference, principalId, connectorId)

The JavaScript host must explicitly adapt the native module:

\`\`\`js
const provider = new AndroidKeystoreCredentialProvider({
  nativeModule: NativeModules.AliUniversalConnectorAndroidHost
});
const vault = new CredentialVault({ provider });
\`\`\`

No automatic provider selection or insecure fallback is performed. Android Keystore
may be hardware-backed where the device supports it; hardware backing is not
guaranteed by this library on every Android device.

## Connecting this library to the Node.js engine

The future Android application host must expose these two methods as callbacks
to the existing Node.js adapters:

- listInstalledApplications →
  AndroidPackageDiscoverySource({ listInstalledApplications })
- inspectIntegrationInterfaces →
  DeclaredIntegrationInterfaceDiscoverySource({ inspectIntegrationInterfaces })

The host app must also pass its registered native module to the JavaScript
Android Keystore provider adapter. This repository still contains Android
libraries rather than a standalone production application/bootstrap.

## Build and tests

From this directory, with JDK 17, Android SDK platform 35, and Gradle 8.9:

\`\`\`bash
gradle :host:testDebugUnitTest :host:assembleDebug :react-native-bridge:assembleDebug
\`\`\`

The build produces Android library artifacts (AARs), not an APK. The
Android Keystore instrumentation test runs on an Android device or emulator:

\`\`\`bash
gradle :host:connectedDebugAndroidTest
\`\`\`
