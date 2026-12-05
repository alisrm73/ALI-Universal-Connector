import { decodeBase64, encodeBase64 } from "../core/runtime-compat.js";

/**
 * Creates the platform-neutral CredentialVault provider backed by Android Keystore
 * operations forwarded through the React Native channel. No fallback is provided.
 */
const MAX_CREDENTIAL_BYTES = 1024 * 1024;
const MAX_BASE64_LENGTH = Math.ceil(MAX_CREDENTIAL_BYTES / 3) * 4;

export function createAndroidKeystoreCredentialProvider({ credentialBridge, nativeModule } = {}) {
  // nativeModule remains a compatibility alias for existing direct host integrations.
  const bridge = credentialBridge ?? nativeModule;
  if (!bridge || typeof bridge !== "object") {
    throw new TypeError("An Android Keystore credential bridge is required.");
  }
  for (const method of ["storeCredential", "retrieveCredential", "deleteCredential"]) {
    if (typeof bridge[method] !== "function") {
      throw new TypeError("Android Keystore credential bridge must implement " + method + "().");
    }
  }

  return Object.freeze({
    securityLevel: "os-backed",

    async store({ reference, scope, secret }) {
      if (!(secret instanceof Uint8Array) || secret.byteLength === 0 || secret.byteLength > MAX_CREDENTIAL_BYTES) {
        throw new TypeError("Credential secret must be a non-empty Uint8Array no larger than 1 MiB.");
      }
      const encoded = encodeBase64(secret);
      try {
        await bridge.storeCredential(
          reference,
          scope.principalId,
          scope.connectorId,
          encoded
        );
      } finally {
        
      }
    },

    async retrieve({ reference, scope }) {
      const encoded = await bridge.retrieveCredential(
        reference,
        scope.principalId,
        scope.connectorId
      );
      if (encoded == null) return null;
      if (typeof encoded !== "string" || encoded.length === 0 || encoded.length > MAX_BASE64_LENGTH
        || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encoded)) {
        throw new TypeError("Android Keystore returned an invalid credential payload.");
      }
      const bytes = decodeBase64(encoded);
      try {
        return new Uint8Array(bytes);
      } finally {
        bytes.fill(0);
      }
    },

    async delete({ reference, scope }) {
      await bridge.deleteCredential(reference, scope.principalId, scope.connectorId);
    }
  });
}
