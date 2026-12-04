/**
 * Creates the Node.js CredentialVault provider backed by the Android native
 * Keystore module. No filesystem, plaintext, or in-memory fallback is provided.
 */
export function createAndroidKeystoreCredentialProvider({ nativeModule } = {}) {
  if (!nativeModule || typeof nativeModule !== "object") {
    throw new TypeError("An Android Keystore native module is required.");
  }

  for (const method of ["storeCredential", "retrieveCredential", "deleteCredential"]) {
    if (typeof nativeModule[method] !== "function") {
      throw new TypeError("Android Keystore native module must implement " + method + "().");
    }
  }

  return Object.freeze({
    securityLevel: "os-backed",

    async store({ reference, scope, secret }) {
      if (!(secret instanceof Uint8Array) || secret.byteLength === 0) {
        throw new TypeError("Credential secret must be a non-empty Uint8Array.");
      }
      await nativeModule.storeCredential(
        reference,
        scope.principalId,
        scope.connectorId,
        Buffer.from(secret).toString("base64")
      );
    },

    async retrieve({ reference, scope }) {
      const encoded = await nativeModule.retrieveCredential(
        reference,
        scope.principalId,
        scope.connectorId
      );
      if (encoded == null) return null;
      if (typeof encoded !== "string"
        || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encoded)) {
        throw new TypeError("Android Keystore returned an invalid credential payload.");
      }
      return new Uint8Array(Buffer.from(encoded, "base64"));
    },

    async delete({ reference, scope }) {
      await nativeModule.deleteCredential(reference, scope.principalId, scope.connectorId);
    }
  });
}
