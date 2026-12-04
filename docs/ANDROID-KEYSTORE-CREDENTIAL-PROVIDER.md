# Android Keystore Credential Provider

**Implementation:** Android host library  
**Security level exposed to JavaScript:** `os-backed`

## Components

- `AndroidKeystoreCredentialProvider` in `android-host/host`.
- React Native methods on `AliUniversalConnectorAndroidHost`:
  - `storeCredential(reference, principalId, connectorId, secretBase64)`
  - `retrieveCredential(reference, principalId, connectorId)`
  - `deleteCredential(reference, principalId, connectorId)`
- `createAndroidKeystoreCredentialProvider({ credentialBridge })` in `src/providers/android-keystore-provider.js`.
- Exported from `src/index.js` and accepted by the existing `CredentialVault`.

## Cryptographic and storage design

- Generates an AES-256 key in Android Keystore for each opaque credential reference.
- Uses AES/GCM/NoPadding with a fresh randomized 96-bit IV and a 128-bit authentication tag.
- Binds ciphertext authentication to the namespace, reference, principal ID, and connector ID using length-prefixed associated data.
- Writes versioned encrypted records atomically under the application's `noBackupFilesDir`; plaintext secrets are never written to ordinary files or preferences.
- Uses SHA-256 digests for record filenames and Keystore aliases; raw references are not used as filesystem paths or key aliases.
- Deletes both the encrypted record and its Keystore key.
- Returns no credential for missing records or a mismatched principal/connector scope.
- The React Native module zeroes temporary decoded/retrieved byte arrays after use. The JavaScript `CredentialVault` also zeroes its callback buffer.

## Host setup

Register `AliUniversalConnectorAndroidHostPackage` and install `installAndroidHostNodeBridge` with the Node.js Mobile React Native channel and `NativeModules.AliUniversalConnectorAndroidHost`. In the Node.js runtime, create the Node bridge and pass it to the vault:

```js
import {
  CredentialVault,
  createAndroidKeystoreCredentialProvider
} from "ali-universal-connector";
import { createAndroidHostNodeBridge } from "../android-host/react-native-bridge/src/main/js/ali-android-host-node-bridge.js";

const androidHostBridge = createAndroidHostNodeBridge({ channel: require("rn-bridge").channel });
const provider = createAndroidKeystoreCredentialProvider({ credentialBridge: androidHostBridge });
const credentialVault = new CredentialVault({ provider });
```

The host must not replace the provider with an in-memory or plaintext fallback if the native module or bridge is unavailable. Construction fails when the credential bridge methods are absent. Credential bytes cross the Node/React Native boundary as canonical Base64 and are limited to 1 MiB.

## Test coverage

The Node.js adapter tests exercise the provider contract and its interaction with `CredentialVault` using a mock credential bridge. Node bridge tests also verify forwarding of all three operations and the message-size limit. Android instrumentation tests exercise the actual Android Keystore implementation on an emulator: encryption/persistence, fresh-provider retrieval, scope rejection, deletion, and invalid input.

The emulator test validates the Android Keystore API and encrypted record lifecycle on that emulator. Hardware-backed StrongBox availability is not assumed or claimed; Android Keystore may use a device's available secure implementation.

## Operational boundaries

- Credentials are scoped to principal and connector. The credential name remains descriptive metadata in the vault reference returned to the caller; the current provider contract does not pass the name to retrieval.
- App data stored under `noBackupFilesDir` is excluded from Android Auto Backup. Reinstalling the app or clearing app data removes records; loss or invalidation of the Keystore key makes ciphertext unavailable.
- The Android host remains a library, not a standalone application or APK.
- A host application must register the React Native package and supply its own approved runtime bootstrap.
