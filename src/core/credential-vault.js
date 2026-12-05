import { createRuntimeId } from "./runtime-compat.js";

const SECURITY_LEVELS = new Set(["os-backed", "encrypted"]);

function requiredText(value, label) {
  if (typeof value !== "string" || !value.trim()) {
    throw new TypeError(`${label} is required.`);
  }
  return value;
}

function validateScope({ principalId, connectorId, name }) {
  return {
    principalId: requiredText(principalId, "A principal id"),
    connectorId: requiredText(connectorId, "A connector id"),
    name: requiredText(name, "A credential name")
  };
}

function validateReference(reference) {
  return requiredText(reference, "A credential reference");
}

/**
 * Coordinates credentials with an explicitly configured secure provider.
 * This class deliberately has no filesystem, plaintext, or environment fallback.
 * Providers are trusted security boundaries and must protect data at rest.
 */
export class CredentialVault {
  constructor({ provider, createId = createRuntimeId } = {}) {
    if (typeof createId !== "function") throw new TypeError("An ID provider is required.");
    if (!provider || typeof provider !== "object") {
      throw new TypeError("An explicitly configured secure credential provider is required.");
    }
    if (!SECURITY_LEVELS.has(provider.securityLevel)) {
      throw new TypeError('Credential provider securityLevel must be "os-backed" or "encrypted".');
    }
    for (const method of ["store", "retrieve", "delete"]) {
      if (typeof provider[method] !== "function") {
        throw new TypeError(`Credential provider must implement ${method}().`);
      }
    }
    this.provider = provider;
    this.createId = createId;
  }

  async store({ principalId, connectorId, name, secret } = {}) {
    const scope = validateScope({ principalId, connectorId, name });
    if (!(secret instanceof Uint8Array) || secret.byteLength === 0) {
      throw new TypeError("Credential secret must be a non-empty Uint8Array.");
    }

    const reference = `credential:v1:${this.createId()}`;
    const protectedCopy = new Uint8Array(secret);
    try {
      await this.provider.store({ reference, scope, secret: protectedCopy });
    } catch {
      throw Object.assign(new Error("Secure credential storage failed."), {
        code: "CREDENTIAL_STORE_FAILED"
      });
    } finally {
      protectedCopy.fill(0);
    }
    return Object.freeze({ reference, scope: Object.freeze({ ...scope }) });
  }

  /**
   * Makes secret bytes available only for the duration of callback execution.
   * The returned byte array is zeroed after the callback settles.
   */
  async withCredential({ reference, principalId, connectorId } = {}, callback) {
    validateReference(reference);
    requiredText(principalId, "A principal id");
    requiredText(connectorId, "A connector id");
    if (typeof callback !== "function") throw new TypeError("A credential callback is required.");

    let secret;
    try {
      secret = await this.provider.retrieve({
        reference,
        scope: { principalId, connectorId }
      });
    } catch {
      throw Object.assign(new Error("Secure credential retrieval failed."), {
        code: "CREDENTIAL_RETRIEVE_FAILED"
      });
    }
    if (!(secret instanceof Uint8Array) || secret.byteLength === 0) {
      throw Object.assign(new Error("Credential is unavailable."), {
        code: "CREDENTIAL_NOT_FOUND"
      });
    }

    try {
      return await callback(secret);
    } finally {
      secret.fill(0);
    }
  }

  async delete({ reference, principalId, connectorId } = {}) {
    validateReference(reference);
    requiredText(principalId, "A principal id");
    requiredText(connectorId, "A connector id");
    try {
      await this.provider.delete({
        reference,
        scope: { principalId, connectorId }
      });
    } catch {
      throw Object.assign(new Error("Secure credential deletion failed."), {
        code: "CREDENTIAL_DELETE_FAILED"
      });
    }
  }
}
