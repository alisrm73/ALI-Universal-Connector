# Secure Credential Vault Contract

## Purpose
The credential vault boundary stores and uses connector credentials without placing secret values in manifests, ordinary settings, source control, audit records, or error messages.

## Security model
- A secure provider is mandatory. There is no plaintext, filesystem, environment-variable, or in-memory production fallback.
- Providers must declare `securityLevel` as `os-backed` or `encrypted` and implement `store`, `retrieve`, and `delete`.
- The provider is a trusted security boundary. Its declaration is a configuration assertion, not cryptographic proof; production hosts must select and review a platform-native or independently encrypted provider.
- An encrypted provider must keep its encryption key outside the vault data store, using an operating-system-protected key or an equivalent protected key-management facility.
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

## Platform support status
This milestone defines and tests the platform-neutral vault boundary only. It does not claim that an OS-native keychain, Android Keystore, Windows credential store, macOS Keychain, Linux Secret Service, or encrypted-file provider has been implemented. Those providers require separate platform-specific implementations and security tests. No provider is bundled until its key protection, lifecycle, backup, deletion, and failure behavior can be verified.

## Verification scope
Tests use an isolated in-memory provider as a test double only. It is not a production provider and must never be selected by an application runtime.
