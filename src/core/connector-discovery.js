const PROVIDER_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{1,63}$/;
const CONNECTOR_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{1,63}$/;
const MAX_DISCOVERED_CONNECTORS = 100;

function isPlainObject(value) {
  return value !== null && typeof value === "object"
    && !Array.isArray(value)
    && Object.getPrototypeOf(value) === Object.prototype;
}

function requireNonEmptyString(value, label, maxLength = 128) {
  if (typeof value !== "string" || !value.trim() || value.length > maxLength) {
    throw new TypeError(`${label} must be a non-empty string of at most ${maxLength} characters.`);
  }
}

/**
 * Discovers connector definitions from explicitly registered, trusted providers.
 * Provider code is executable and must therefore be installed/trusted out of band.
 * Discovery never imports code or grants permissions based on remote metadata.
 */
export class ConnectorDiscovery {
  #registry;
  #providers = new Map();
  #inFlight = new Map();

  constructor({ registry } = {}) {
    if (!registry || typeof registry.registerMany !== "function" || typeof registry.get !== "function") {
      throw new TypeError("A connector registry with atomic registerMany support is required.");
    }
    this.#registry = registry;
  }

  registerProvider(providerId, provider) {
    if (typeof providerId !== "string" || !PROVIDER_ID_PATTERN.test(providerId)) {
      throw new TypeError("Provider id must be 2-64 lowercase letters, digits, dots, underscores or hyphens.");
    }
    if (provider === null || typeof provider !== "object" || Array.isArray(provider)
      || typeof provider.discover !== "function"
      || typeof provider.load !== "function") {
      throw new TypeError("A provider must implement discover() and load(connectorId).");
    }
    if (this.#providers.has(providerId)) {
      throw new Error(`Provider "${providerId}" is already registered.`);
    }
    // Preserve class-instance providers and their method receiver without exposing
    // mutable provider registration state to callers.
    this.#providers.set(providerId, Object.freeze({
      discover: (...args) => provider.discover(...args),
      load: (...args) => provider.load(...args)
    }));
    return providerId;
  }

  listProviders() {
    return [...this.#providers.keys()];
  }

  discover(providerId) {
    const provider = this.#providers.get(providerId);
    if (!provider) return Promise.reject(new Error(`Unknown connector provider: ${providerId}`));
    if (this.#inFlight.has(providerId)) {
      return Promise.reject(new Error(`Discovery is already running for provider "${providerId}".`));
    }

    const task = Promise.resolve().then(() => this.#discoverFrom(providerId, provider));
    this.#inFlight.set(providerId, task);
    return task.finally(() => {
      if (this.#inFlight.get(providerId) === task) this.#inFlight.delete(providerId);
    });
  }

  async #discoverFrom(providerId, provider) {
    const descriptors = await provider.discover();
    if (!Array.isArray(descriptors)) {
      throw new TypeError(`Provider "${providerId}" must return an array of connector descriptors.`);
    }
    if (descriptors.length > MAX_DISCOVERED_CONNECTORS) {
      throw new RangeError(`A provider may discover at most ${MAX_DISCOVERED_CONNECTORS} connectors per run.`);
    }

    const seen = new Set();
    const definitions = [];

    for (const descriptor of descriptors) {
      if (!isPlainObject(descriptor)) {
        throw new TypeError("Each connector descriptor must be a plain object.");
      }
      const { id, name, version } = descriptor;
      if (typeof id !== "string" || !CONNECTOR_ID_PATTERN.test(id)) {
        throw new TypeError("Discovered connector id is invalid.");
      }
      requireNonEmptyString(name, `Connector "${id}" name`);
      requireNonEmptyString(version, `Connector "${id}" version`);
      if (seen.has(id)) throw new Error(`Provider "${providerId}" discovered duplicate connector id "${id}".`);
      seen.add(id);
      if (this.#registry.get(id)) throw new Error(`Connector "${id}" is already registered.`);
    }

    // Load and validate the entire batch before making any registry changes.
    for (const descriptor of descriptors) {
      const loaded = await provider.load(descriptor.id);
      if (!isPlainObject(loaded) || !isPlainObject(loaded.manifest) || !isPlainObject(loaded.handlers)) {
        throw new TypeError(`Provider "${providerId}" returned an invalid definition for "${descriptor.id}".`);
      }
      const { id, name, version } = loaded.manifest;
      if (id !== descriptor.id || name !== descriptor.name || version !== descriptor.version) {
        throw new Error(`Discovered metadata does not match loaded manifest for "${descriptor.id}".`);
      }
      definitions.push({ manifest: loaded.manifest, handlers: loaded.handlers });
    }

    const registered = definitions.length === 0
      ? []
      : this.#registry.registerMany(definitions);
    return {
      providerId,
      discovered: descriptors.length,
      registered
    };
  }
}
