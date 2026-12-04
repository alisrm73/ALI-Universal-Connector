/**
 * Adapts the Android host's native Keystore methods to CredentialVault's
 * provider contract. The host app must explicitly pass its native module.
 */
export class AndroidKeystoreCredentialProvider {
  constructor({ nativeModule } = {}) {
    if (!nativeModule || typeof nativeModule !== "object") {
      throw new TypeError("An Android credential native module is required.");
    }
    for (const method of ["storeCredential", "retrieveCredential", "deleteCredential"]) {
      if (typeof nativeModule[method] !== "function") {
        throw new TypeError(`Android credential native module must implement ${method}().`);
      }
    }
    this.nativeModule = nativeModule;
    this.securityLevel = "os-backed";
  }

  async store({ reference, scope, secret } = {}) {
    validateReference(reference);
    validateScope(scope, true);
    if (!(secret instanceof Uint8Array) || secret.byteLength === 0) {
      throw new TypeError("Credential secret must be a non-empty Uint8Array.");
    }
    await this.nativeModule.storeCredential(
      reference,
      scope.principalId,
      scope.connectorId,
      scope.name,
      Buffer.from(secret).toString("base64")
    );
  }

  async retrieve({ reference, scope } = {}) {
    validateReference(reference);
    validateScope(scope, false);
    const encoded = await this.nativeModule.retrieveCredential(
      reference,
      scope.principalId,
      scope.connectorId
    );
    if (encoded == null) return null;
    if (typeof encoded !== "string" || !encoded) {
      throw new TypeError("Android credential native module returned an invalid secret.");
    }
    return new Uint8Array(Buffer.from(encoded, "base64"));
  }

  async delete({ reference, scope } = {}) {
    validateReference(reference);
    validateScope(scope, false);
    await this.nativeModule.deleteCredential(
      reference,
      scope.principalId,
      scope.connectorId
    );
  }
}

function validateReference(reference) {
  if (typeof reference !== "string" || !reference.trim()) {
    throw new TypeError("A credential reference is required.");
  }
}

function validateScope(scope, includeName) {
  if (!scope || typeof scope !== "object") {
    throw new TypeError("A credential scope is required.");
  }
  for (const key of includeName ? ["principalId", "connectorId", "name"] : ["principalId", "connectorId"]) {
    if (typeof scope[key] !== "string" || !scope[key].trim()) {
      throw new TypeError(`A credential ${key} is required.`);
    }
  }
}
