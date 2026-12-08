const CONNECTOR_ID = /^[a-z0-9][a-z0-9._-]{1,63}$/;
const OPERATION_ID = /^[a-z][a-zA-Z0-9._-]{0,63}$/;
const PARAMETER_NAME = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;

function requireTransportManager(value) {
  if (!value || typeof value.connect !== "function" || typeof value.close !== "function") {
    throw new TypeError("A transport manager with connect() and close() is required.");
  }
}

function validateServers(servers) {
  if (!Array.isArray(servers) || servers.length === 0 || servers.length > 100) {
    throw new TypeError("At least one and at most 100 HTTP API definitions are required.");
  }
  const ids = new Set();
  for (const server of servers) {
    if (!server || typeof server !== "object" || Array.isArray(server) ||
        typeof server.id !== "string" || !CONNECTOR_ID.test(server.id) ||
        typeof server.name !== "string" || !server.name.trim() ||
        typeof server.version !== "string" || !server.version.trim() ||
        !server.config || typeof server.config !== "object" || Array.isArray(server.config) ||
        !Array.isArray(server.operations) || server.operations.length === 0 ||
        ids.has(server.id)) {
      throw new TypeError("Each HTTP API definition needs a unique connector id, name, version, config, and operations.");
    }
    ids.add(server.id);
    const operationNames = new Set();
    for (const operation of server.operations) {
      if (!operation || typeof operation !== "object" || Array.isArray(operation) ||
          typeof operation.name !== "string" || !OPERATION_ID.test(operation.name) ||
          operationNames.has(operation.name) ||
          !["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"].includes(operation.method) ||
          typeof operation.path !== "string" || !operation.path.startsWith("/") ||
          operation.path.startsWith("//") || operation.path.includes("\\") ||
          operation.path.includes("#") || operation.path.includes("\0")) {
        throw new TypeError("HTTP API operations must have unique names, supported methods, and safe absolute paths.");
      }
      operationNames.add(operation.name);
      for (const field of ["pathParams", "queryParams"]) {
        if (operation[field] !== undefined &&
            (!Array.isArray(operation[field]) ||
             operation[field].some(name => typeof name !== "string" || !PARAMETER_NAME.test(name)) ||
             new Set(operation[field]).size !== operation[field].length)) {
          throw new TypeError(`HTTP API operation ${operation.name} has invalid ${field}.`);
        }
      }
      if (operation.bodyParam !== undefined &&
          (typeof operation.bodyParam !== "string" || !PARAMETER_NAME.test(operation.bodyParam) ||
           ["GET", "HEAD", "DELETE"].includes(operation.method) ||
           operation.pathParams?.includes(operation.bodyParam) ||
           operation.queryParams?.includes(operation.bodyParam) ||
           operation.inputSchema?.type !== "object" ||
           !["object", "array"].includes(operation.inputSchema.properties?.[operation.bodyParam]?.type))) {
        throw new TypeError(`HTTP API operation ${operation.name} has an invalid bodyParam; it must reference an object/array property in inputSchema.`);
      }
      if (operation.pathParams?.some(name => !operation.path.includes(`{${name}}`))) {
        throw new TypeError(`HTTP API operation ${operation.name} declares a path parameter absent from its path template.`);
      }
      if (operation.path.match(/\{[^}]+\}/g)?.some(token =>
        !operation.pathParams?.includes(token.slice(1, -1)))) {
        throw new TypeError(`HTTP API operation ${operation.name} has an undeclared path parameter.`);
      }
    }
  }
}

function scalar(value, label) {
  if (typeof value !== "string" && typeof value !== "number" && typeof value !== "boolean") {
    throw new TypeError(`${label} must be a string, number, or boolean.`);
  }
  return String(value);
}

/**
 * Builds connectors from explicit HTTP JSON API descriptions.
 * Mutating methods are always classified as write/admin and remain approval-gated.
 * The HTTP transport owns HTTPS host allowlisting and request/response limits.
 */
export class HttpApiConnectorProvider {
  #transportManager;
  #transportId;
  #apis;
  #credentialVault;
  #definitions = new Map();
  #channels = new Set();

  constructor({ transportManager, transportId = "http.json", apis, credentialVault } = {}) {
    requireTransportManager(transportManager);
    if (typeof transportId !== "string" || !/^[a-z][a-z0-9._-]{1,63}$/.test(transportId)) {
      throw new TypeError("A valid HTTP transport id is required.");
    }
    validateServers(apis);
    const usesBearerAuth = apis.some(api => api.config.auth !== undefined);
    if (usesBearerAuth && (!credentialVault || typeof credentialVault.withCredential !== "function")) {
      throw new TypeError("An Android-backed credential vault is required for authenticated HTTP APIs.");
    }
    for (const api of apis) {
      if (api.config.auth !== undefined) {
        const auth = api.config.auth;
        if (!auth || typeof auth !== "object" || Array.isArray(auth) ||
            auth.type !== "bearer" ||
            typeof auth.credentialReference !== "string" ||
            !/^http-api:[a-z0-9][a-z0-9._-]{1,63}$/.test(auth.credentialReference) ||
            auth.credentialReference !== "http-api:" + api.id) {
          throw new TypeError("HTTP API bearer credential configuration is invalid.");
        }
      }
    }
    this.#transportManager = transportManager;
    this.#transportId = transportId;
    this.#apis = apis.map(api => structuredClone(api));
    this.#credentialVault = credentialVault;
  }

  async discover() {
    if (this.#channels.size || this.#definitions.size) {
      throw new Error("HTTP API provider already has an active discovery session; close it before rediscovery.");
    }
    const descriptors = [];
    try {
      for (const api of this.#apis) {
        const { channelId } = await this.#transportManager.connect(this.#transportId, api.config);
        this.#channels.add(channelId);
        const operations = {};
        const handlers = {};

        for (const operation of api.operations) {
          const access = ["GET", "HEAD"].includes(operation.method)
            ? "read"
            : operation.method === "DELETE" ? "admin" : "write";
          operations[operation.name] = {
            access,
            inputSchema: operation.inputSchema ?? { type: "object", additionalProperties: false },
            ...(operation.outputSchema ? { outputSchema: operation.outputSchema } : {}),
            ...(operation.description ? { description: operation.description } : {})
          };
          handlers[operation.name] = async (input, context) => {
            let path = operation.path;
            for (const name of operation.pathParams ?? []) {
              if (!Object.hasOwn(input, name)) throw new TypeError(`Missing HTTP path parameter: ${name}`);
              path = path.replaceAll(`{${name}}`, encodeURIComponent(scalar(input[name], name)));
            }
            const query = new URLSearchParams();
            for (const name of operation.queryParams ?? []) {
              if (!Object.hasOwn(input, name)) continue;
              query.set(name, scalar(input[name], name));
            }
            const suffix = query.toString();
            if (suffix) path += (path.includes("?") ? "&" : "?") + suffix;
            let body;
            if (operation.bodyParam !== undefined && Object.hasOwn(input, operation.bodyParam)) {
              body = input[operation.bodyParam];
              if ((body === null || typeof body !== "object") ||
                  (!Array.isArray(body) && Object.getPrototypeOf(body) !== Object.prototype)) {
                throw new TypeError(`HTTP API body parameter ${operation.bodyParam} must be an object or array.`);
              }
            }
            const request = {
              method: operation.method,
              path,
              ...(body !== undefined ? { body } : {})
            };
            const auth = api.config.auth;
            if (auth?.type === "bearer") {
              return this.#credentialVault.withCredential({
                reference: auth.credentialReference,
                principalId: context.principalId,
                connectorId: api.id
              }, async secret => {
                let token;
                try {
                  token = new TextDecoder("utf-8", { fatal: true }).decode(secret);
                } catch {
                  throw new Error("Stored API credential is not valid UTF-8.");
                }
                if (token.length < 1 || token.length > 8192 ||
                    [...token].some(character => {
                      const code = character.charCodeAt(0);
                      return code < 33 || code > 126;
                    })) {
                  throw new Error("Stored API bearer credential has an invalid format.");
                }
                return context.invokeTransport(channelId, {
                  ...request,
                  headers: { Authorization: "Bearer " + token }
                });
              });
            }
            return context.invokeTransport(channelId, request);
          };
        }

        this.#definitions.set(api.id, {
          manifest: {
            id: api.id,
            name: api.name,
            version: api.version,
            operations
          },
          handlers
        });
        descriptors.push({ id: api.id, name: api.name, version: api.version });
      }
      return descriptors;
    } catch (error) {
      await this.close();
      throw error;
    }
  }

  async load(connectorId) {
    const definition = this.#definitions.get(connectorId);
    if (!definition) throw new Error(`Unknown discovered HTTP API connector: ${connectorId}`);
    return definition;
  }

  async close() {
    const channelIds = [...this.#channels];
    this.#channels.clear();
    this.#definitions.clear();
    const results = await Promise.allSettled(channelIds.map(id => this.#transportManager.close(id)));
    const failed = results.find(result => result.status === "rejected");
    if (failed) throw new Error("One or more HTTP transport channels failed to close.");
  }
}
