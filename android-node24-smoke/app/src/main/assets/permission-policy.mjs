const DEFAULT_PRINCIPAL = "user:default";

function validateScope(scope) {
  if (scope === undefined) return null;
  if (!scope || typeof scope !== "object" || Array.isArray(scope)) throw new TypeError("Resource scope must be a flat object.");
  for (const [key, value] of Object.entries(scope)) {
    if (!key || !["string", "number", "boolean"].includes(typeof value)) throw new TypeError("Resource scope values must be strings, numbers, or booleans.");
  }
  return JSON.stringify(Object.entries(scope).sort(([a], [b]) => a.localeCompare(b)));
}

function permissionKey(principalId, connectorId, operation) {
  return JSON.stringify([principalId, connectorId, operation]);
}

export class PermissionPolicy {
  #grants = new Map();

  grant(input, operations) {
    const options = typeof input === "string" ? { principalId: DEFAULT_PRINCIPAL, connectorId: input, operations } : input;
    const { principalId = DEFAULT_PRINCIPAL, connectorId, resourceScope } = options ?? {};
    const names = options?.operations;
    if (typeof principalId !== "string" || !principalId.trim()) throw new TypeError("Principal id is required.");
    if (typeof connectorId !== "string" || !connectorId.trim()) throw new TypeError("Connector id is required.");
    if (!Array.isArray(names) || names.length === 0) throw new TypeError("At least one operation must be granted.");
    const scopeKey = validateScope(resourceScope) ?? "*";
    for (const operation of names) {
      if (typeof operation !== "string" || !operation.trim()) throw new TypeError("Granted operation names must be non-empty strings.");
      const key = permissionKey(principalId, connectorId, operation);
      const scopes = this.#grants.get(key) ?? new Set();
      scopes.add(scopeKey);
      this.#grants.set(key, scopes);
    }
  }

  revoke(input, operations) {
    const options = typeof input === "string" ? { principalId: DEFAULT_PRINCIPAL, connectorId: input, operations } : input;
    const { principalId = DEFAULT_PRINCIPAL, connectorId, resourceScope } = options ?? {};
    const names = options?.operations;
    if (typeof principalId !== "string" || !principalId.trim()) throw new TypeError("Principal id is required.");
    if (typeof connectorId !== "string" || !connectorId.trim()) throw new TypeError("Connector id is required.");
    if (names !== undefined && (!Array.isArray(names) || names.length === 0)) throw new TypeError("Operations to revoke must be a non-empty array.");

    const targets = names ?? [...this.#grants.keys()]
      .filter(key => { const [principal, connector] = JSON.parse(key); return principal === principalId && connector === connectorId; })
      .map(key => JSON.parse(key)[2]);
    const scopeKey = validateScope(resourceScope);
    for (const operation of targets) {
      const key = permissionKey(principalId, connectorId, operation);
      const scopes = this.#grants.get(key);
      if (!scopes) continue;
      if (resourceScope === undefined) this.#grants.delete(key);
      else {
        scopes.delete(scopeKey);
        if (scopes.size === 0) this.#grants.delete(key);
      }
    }
  }

  allows(connectorId, operation, context = {}) {
    const principalId = context.principalId ?? DEFAULT_PRINCIPAL;
    if (typeof principalId !== "string" || !principalId.trim()) return false;
    const scopes = this.#grants.get(permissionKey(principalId, connectorId, operation));
    if (!scopes) return false;
    if (scopes.has("*")) return true;
    const requestedScope = validateScope(context.resourceScope);
    return requestedScope !== null && scopes.has(requestedScope);
  }
}
