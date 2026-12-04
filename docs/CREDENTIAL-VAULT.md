# Secure Credential Vault Contract

## Purpose
The credential vault boundary stores and uses connector credentials without placing secret values in manifests, ordinary settings, source control, audit records, or error messages.

## Security model
- A secure provider is mandatory. There is no plaintext, filesystem, environment-variable, or in-memory production fallback.
- Providers must declare \`securityLevel\` as \`os-backed\` or \`encrypted\` and implement \`store\`, \`retrieve\`, and \`delete\`.
- The provider is a trusted security boundary. Its declaration is a configuration assertion, not cryptographic proof; production hosts must select and review a platform-native or independently encrypted provider.
- An encrypted provider must keep its encryption key outside the vault data store, using an operating-system-protected key or an equivalent protected key-management facility.
- If no suitable provider is available, credential operations fail closed. The application must not silently downgrade storage security.
- Secret material is accepted as non-empty \`Uint8Array\` bytes. The vault creates a temporary copy for storage and zeroes that copy after the provider call.
- Credentials are retrieved only through \`withCredential\`, scoped to the principal and connector. The temporary byte array is zeroed after the callback settles.
- Provider errors are replaced with generic vault errors so provider messages cannot accidentally disclose secret values.
- Credential references are opaque random identifiers. A reference is not itself a credential and does not grant permission to use it.
- Permission grants and approval requirements remain enforced by the connector manager; possession of a credential reference does not grant connector access.

## Provider interface

A provider declares:
- \`securityLevel\`: \`os-backed\` or \`encrypted\`.
- \`store({ reference, scope, secret })\`: durably store secret bytes under the supplied scope.
- \`retrieve({ reference, scope })\`: return a fresh \`Uint8Array\` copy, or null when absent or out of scope.
- \`delete({ reference, scope })\`: delete only the matching scoped credential.

The provider must enforce scope checks itself, protect data at rest, avoid logging secret values, and zero temporary buffers where possible. It must not return shared mutable internal buffers.

## API
- \`new CredentialVault({ provider })\`: requires an explicitly configured secure provider.
- \`store({ principalId, connectorId, name, secret })\`: stores bytes and returns only a credential reference and non-secret scope metadata.
- \`withCredential({ reference, principalId, connectorId }, callback)\`: invokes the callback with temporary secret bytes and zeroes those bytes afterwards.
- \`delete({ reference, principalId, connectorId })\`: requests scoped deletion.

The callback is trusted code and can copy or retain secret material. Callers must keep it narrow and must never log or persist the bytes.

## Android Keystore provider

The Android host now includes \`AndroidKeystoreCredentialProvider\`:
- AES-256-GCM encryption/decryption uses a key generated and retained by Android Keystore.
- Ciphertext and non-secret scope metadata are stored in application-private SharedPreferences; plaintext secrets are never persisted.
- The credential reference, principal ID, connector ID, and credential name are authenticated as AES-GCM additional authenticated data.
- Retrieval and deletion are limited to the matching principal and connector scope.
- Missing records return null. Invalid or undecryptable records fail closed.
- The React Native module exposes \`storeCredential\`, \`retrieveCredential\`, and \`deleteCredential\`.
- \`AndroidKeystoreCredentialProvider\` in the JavaScript platform adapter implements the existing vault provider contract and must be explicitly constructed with the host's \`AliUniversalConnectorAndroidHost\` native module.

The provider reports \`securityLevel: "os-backed"\`. Android Keystore may use hardware-backed key storage when the device supports it; this implementation does not claim that every device provides hardware-backed storage. The encrypted preference records are not portable to a different device or restored installation without the original Keystore key. Hosts should exclude this private preference file from backup/restore if their backup policy would otherwise copy it.

## Verification status

- JavaScript adapter contract tests cover byte round-trip, principal/connector scope isolation, scoped deletion, and required native bridge methods.
- Android instrumentation tests exercise the real Android Keystore implementation on an Android runtime, including encryption/decryption, scope rejection, and deletion.
- The Android instrumentation result is accepted only after the repository's Android Host workflow completes successfully.
- Existing in-memory provider tests remain test doubles only; they are not production providers.

## Platform support status

Android Keystore provider implementation and React Native native methods are now present in this repository. Do not treat the provider as active in an application until the host explicitly passes the native module to the JavaScript adapter and supplies that adapter to \`CredentialVault\`. Other operating-system providers are not implemented.
