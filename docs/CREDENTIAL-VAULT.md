# Secure Credential Vault Contract

## Purpose
The credential vault stores and uses connector credentials without placing secret values in manifests, ordinary settings, source control, audit records, or error messages.

## Security model
- A secure provider is mandatory. There is no plaintext, filesystem, environment-variable, or in-memory production fallback.
- Providers declare `securityLevel` as `os-backed` or `encrypted` and implement `store`, `retrieve`, and `delete`.
- The provider is a trusted security boundary. Its declaration is a configuration assertion, not cryptographic proof.
- If no suitable provider is available, credential operations fail closed. The application must not silently downgrade storage security.
- Secret material is accepted as non-empty `Uint8Array` bytes. The vault creates a temporary copy for storage and zeroes that copy after the provider call.
- Credentials are retrieved only through `withCredential`, scoped to the principal and connector. The temporary byte array is zeroed after the callback settles.
- Provider errors are replaced with generic vault errors so provider messages cannot accidentally disclose secret values.
- Credential references are opaque random identifiers. A reference is not itself a credential and does not grant permission to use it.
- Permission grants and approval requirements remain enforced by the connector manager; possession of a credential reference does not grant connector access.

## Provider interface

A provider declares:
- `securityLevel`: `os-backed` or `encrypted`.
- `store({ reference, scope, secret })`: durably store secret bytes under the supplied scope.
- `retrieve({ reference, scope })`: return a fresh `Uint8Array` copy, or null when absent or out of scope.
- `delete({ reference, scope })`: delete only the matching scoped credential.

The provider must enforce scope checks itself, protect data at rest, avoid logging secret values, and zero temporary buffers where possible. It must not return shared mutable internal buffers.

## API
- `new CredentialVault({ provider })`: requires an explicitly configured secure provider.
- `store({ principalId, connectorId, name, secret })`: stores bytes and returns only a credential reference and non-secret scope metadata.
- `withCredential({ reference, principalId, connectorId }, callback)`: invokes the callback with temporary secret bytes and zeroes those bytes afterwards.
- `delete({ reference, principalId, connectorId })`: requests scoped deletion.

The callback is trusted code and can copy or retain secret material. Callers must keep it narrow and must never log or persist the bytes.

## Platform support

### Android
An Android Keystore provider is now implemented in `android-host/host` and exposed through the React Native Native Module. The JavaScript adapter `createAndroidKeystoreCredentialProvider` is exported from the package entry point and can be passed directly to `CredentialVault`.

The provider:
- Generates AES-256 keys inside Android Keystore.
- Encrypts records with AES-GCM and scope-bound associated data.
- Stores ciphertext atomically in the app's `noBackupFilesDir`.
- Returns null for missing or out-of-scope credentials.
- Deletes both the ciphertext record and the associated Keystore key.

See [Android Keystore Credential Provider](ANDROID-KEYSTORE-CREDENTIAL-PROVIDER.md) for the complete implementation and host setup.

### Other platforms
No Windows credential store, macOS Keychain, Linux Secret Service, or generic encrypted-file provider is bundled. Those providers require separate platform-specific implementations and security tests.

## Verification scope
Node.js adapter tests use a mock native module and verify the provider contract integration. Android instrumentation tests exercise the actual Android Keystore API and encrypted record lifecycle on an emulator. These tests do not claim StrongBox hardware backing on every device.
