function isPlainObject(value) {
  return value !== null && typeof value === "object" &&
    !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype;
}

const CONNECTOR_ID = /^[a-z0-9][a-z0-9._-]{1,63}$/;
const OPERATION_ID = /^[a-z][a-zA-Z0-9._-]{0,63}$/;

/**
 * Creates a transport- and application-neutral connector definition.
 *
 * The returned definition is intended for ConnectorRegistry.register().
 * Authorization, schema enforcement, approval, and dispatch remain owned
 * by ConnectorManager and the registered transport adapters.
 */
export function createConnector({ id, name, version, description, operations, handlers } = {}) {
  if (typeof id !== "string" || !CONNECTOR_ID.test(id)) {
    throw new TypeError("Connector id must be 2-64 lowercase letters, digits, dots, underscores or hyphens.");
  }
  if (typeof name !== "string" || !name.trim()) {
    throw new TypeError("Connector name is required.");
  }
  if (typeof version !== "string" || !version.trim()) {
    throw new TypeError("Connector version is required.");
  }
  if (description !== undefined && typeof description !== "string") {
    throw new TypeError("Connector description must be a string.");
  }
  if (!isPlainObject(operations) || Object.keys(operations).length === 0) {
    throw new TypeError("Connector operations must be a non-empty plain object.");
  }
  if (!isPlainObject(handlers)) {
    throw new TypeError("Connector handlers must be a plain object.");
  }

  const operationNames = Object.keys(operations);
  for (const operation of operationNames) {
    if (!OPERATION_ID.test(operation)) {
      throw new TypeError(`Invalid operation name: ${operation}`);
    }
    if (typeof handlers[operation] !== "function") {
      throw new TypeError(`Missing handler for operation "${operation}".`);
    }
  }

  for (const handlerName of Object.keys(handlers)) {
    if (!operationNames.includes(handlerName)) {
      throw new TypeError(`Handler "${handlerName}" has no matching operation definition.`);
    }
  }

  const manifest = {
    id,
    name,
    version,
    ...(description === undefined ? {} : { description }),
    operations: structuredClone(operations)
  };

  return Object.freeze({
    manifest: Object.freeze(manifest),
    handlers: Object.freeze({ ...handlers })
  });
}
