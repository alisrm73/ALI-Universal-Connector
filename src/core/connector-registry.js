import { assertValidSchema } from "./schema-validator.js";
import { cloneJsonValue } from "./runtime-compat.js";

const ID_PATTERN = /^[a-z0-9][a-z0-9._-]{1,63}$/;

export class ConnectorRegistry {
  #connectors = new Map();

  #prepare(manifest, handlers, reservedIds) {
    if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) throw new TypeError("A connector manifest is required.");
    const { id, name, version, operations } = manifest;
    if (typeof id !== "string" || !ID_PATTERN.test(id)) throw new TypeError("Connector id must be 2-64 lowercase letters, digits, dots, underscores or hyphens.");
    if (this.#connectors.has(id) || reservedIds.has(id)) throw new Error(`Connector "${id}" is already registered.`);
    if (typeof name !== "string" || !name.trim()) throw new TypeError("Connector name is required.");
    if (typeof version !== "string" || !version.trim()) throw new TypeError("Connector version is required.");
    if (!operations || typeof operations !== "object" || Array.isArray(operations)) throw new TypeError("Connector operations must be an object.");
    if (!handlers || typeof handlers !== "object" || Array.isArray(handlers)) throw new TypeError("Connector handlers are required.");

    const operationNames = Object.keys(operations);
    if (operationNames.length === 0) throw new TypeError("A connector must declare at least one operation.");

    for (const [operation, definition] of Object.entries(operations)) {
      if (!/^[a-z][a-zA-Z0-9._-]{0,63}$/.test(operation)) throw new TypeError(`Invalid operation name: ${operation}`);
      if (!definition || !["read", "write", "admin"].includes(definition.access)) throw new TypeError(`Operation "${operation}" must declare access as "read", "write", or "admin".`);
      if (definition.approval !== undefined && !["never", "required", "policy"].includes(definition.approval)) throw new TypeError(`Operation "${operation}" has an invalid approval policy.`);
      assertValidSchema(definition.inputSchema, `operations.${operation}.inputSchema`);
      assertValidSchema(definition.outputSchema, `operations.${operation}.outputSchema`);
      if (typeof handlers[operation] !== "function") throw new TypeError(`Missing handler for operation "${operation}".`);
    }

    const prepared = {
      manifest: cloneJsonValue({ id, name, version, operations }),
      handlers: { ...handlers }
    };
    reservedIds.add(id);
    return prepared;
  }

  register(manifest, handlers) {
    return this.registerMany([{ manifest, handlers }])[0];
  }

  registerMany(definitions) {
    if (!Array.isArray(definitions) || definitions.length === 0) {
      throw new TypeError("A non-empty connector definitions array is required.");
    }

    const reservedIds = new Set();
    const prepared = definitions.map(({ manifest, handlers }) =>
      this.#prepare(manifest, handlers, reservedIds)
    );

    // All definitions are validated and copied before the registry is mutated.
    for (const entry of prepared) {
      this.#connectors.set(entry.manifest.id, entry);
    }
    return prepared.map(({ manifest }) => this.get(manifest.id));
  }

  get(id) {
    const entry = this.#connectors.get(id);
    return entry ? cloneJsonValue(entry.manifest) : null;
  }

  getHandler(id, operation) {
    return this.#connectors.get(id)?.handlers[operation] ?? null;
  }

  list() {
    return [...this.#connectors.values()].map(({ manifest }) => structuredClone(manifest));
  }
}
