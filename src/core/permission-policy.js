export class PermissionPolicy {
  #grants = new Map();

  grant(connectorId, operations) {
    if (typeof connectorId !== "string" || !connectorId) throw new TypeError("Connector id is required.");
    if (!Array.isArray(operations) || operations.length === 0) throw new TypeError("At least one operation must be granted.");
    const current = this.#grants.get(connectorId) ?? new Set();
    for (const operation of operations) {
      if (typeof operation !== "string" || !operation) throw new TypeError("Granted operation names must be non-empty strings.");
      current.add(operation);
    }
    this.#grants.set(connectorId, current);
  }

  revoke(connectorId, operations) {
    const current = this.#grants.get(connectorId);
    if (!current) return;
    if (operations === undefined) {
      this.#grants.delete(connectorId);
      return;
    }
    if (!Array.isArray(operations)) throw new TypeError("Operations to revoke must be an array.");
    for (const operation of operations) current.delete(operation);
    if (current.size === 0) this.#grants.delete(connectorId);
  }

  allows(connectorId, operation) {
    return this.#grants.get(connectorId)?.has(operation) === true;
  }
}
