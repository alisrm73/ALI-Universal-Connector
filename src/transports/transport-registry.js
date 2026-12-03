const TRANSPORT_ID = /^[a-z][a-z0-9._-]{1,63}$/;
const REQUIRED_METHODS = ["validateConfig", "connect", "invoke", "health", "close"];

export class TransportRegistry {
  #adapters = new Map();

  register(id, adapter) {
    if (typeof id !== "string" || !TRANSPORT_ID.test(id)) {
      throw new TypeError("Transport id must be 2-64 lowercase letters, digits, dots, underscores or hyphens.");
    }
    if (this.#adapters.has(id)) throw new Error(`Transport "${id}" is already registered.`);
    if (!adapter || typeof adapter !== "object") throw new TypeError("A transport adapter is required.");
    for (const method of REQUIRED_METHODS) {
      if (typeof adapter[method] !== "function") {
        throw new TypeError(`Transport adapter must implement ${method}().`);
      }
    }
    this.#adapters.set(id, Object.freeze({ ...adapter }));
    return id;
  }

  get(id) {
    return this.#adapters.get(id) ?? null;
  }

  list() {
    return [...this.#adapters.keys()];
  }
}
