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
      const bytes = Buffer.from(secret);
      try {
        await nativeModule.storeCredential(
          reference,
          scope.principalId,
          scope.connectorId,
          bytes.toString("base64")
        );
      } finally {
        bytes.fill(0);
      }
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
      const bytes = Buffer.from(encoded, "base64");
      try {
        if (bytes.toString("base64") !== encoded) {
          throw new TypeError("Android Keystore returned a non-canonical credential payload.");
        }
        return new Uint8Array(bytes);
      } finally {
        bytes.fill(0);
      }
    },

    async delete({ reference, scope }) {
      await nativeModule.deleteCredential(reference, scope.principalId, scope.connectorId);
    }
  });
}
