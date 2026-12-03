const SERVER_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{1,63}$/;
const ENV_KEY_PATTERN = /^[A-Z_][A-Z0-9_]{0,127}$/;
const MAX_SERVERS = 100;
const MAX_ARGS = 64;
const MAX_ENV_KEYS = 32;

function isPlainObject(value) {
  return value !== null && typeof value === "object"
    && !Array.isArray(value)
    && Object.getPrototypeOf(value) === Object.prototype;
}

function requireString(value, label, maxLength) {
  if (typeof value !== "string" || !value.trim() || value.length > maxLength) {
    throw new TypeError(`${label} must be a non-empty string of at most ${maxLength} characters.`);
  }
}

function cloneConfig(config, id) {
  if (!isPlainObject(config)) throw new TypeError(`MCP server "${id}" config must be a plain object.`);
  const allowed = new Set(["command", "args", "cwd", "env"]);
  if (Object.keys(config).some(key => !allowed.has(key))) {
    throw new TypeError(`MCP server "${id}" config contains unsupported fields.`);
  }

  requireString(config.command, `MCP server "${id}" command`, 512);
  const args = config.args ?? [];
  if (!Array.isArray(args) || args.length > MAX_ARGS
    || args.some(arg => typeof arg !== "string" || arg.length > 2048)) {
    throw new TypeError(`MCP server "${id}" args must contain at most ${MAX_ARGS} bounded strings.`);
  }
  if (config.cwd !== undefined) requireString(config.cwd, `MCP server "${id}" cwd`, 1024);

  const env = config.env ?? {};
  if (!isPlainObject(env) || Object.keys(env).length > MAX_ENV_KEYS) {
    throw new TypeError(`MCP server "${id}" env must be an object with at most ${MAX_ENV_KEYS} entries.`);
  }
  for (const [key, value] of Object.entries(env)) {
    if (!ENV_KEY_PATTERN.test(key) || typeof value !== "string" || value.length > 4096) {
      throw new TypeError(`MCP server "${id}" env contains an invalid key or value.`);
    }
  }

  return structuredClone({ command: config.command, args, ...(config.cwd === undefined ? {} : { cwd: config.cwd }), env });
}

/**
 * Describes only explicitly supplied and approved local MCP STDIO configurations.
 * It never spawns the configured command or attempts MCP protocol discovery.
 */
export class LocalMcpConfigDiscoverySource {
  #servers = new Map();

  constructor({ servers } = {}) {
    if (!Array.isArray(servers) || servers.length === 0 || servers.length > MAX_SERVERS) {
      throw new TypeError(`Between 1 and ${MAX_SERVERS} approved MCP server configurations are required.`);
    }

    for (const server of servers) {
      if (!isPlainObject(server)
        || typeof server.id !== "string"
        || !SERVER_ID_PATTERN.test(server.id)
        || typeof server.name !== "string"
        || !server.name.trim()
        || server.name.length > 256
        || typeof server.version !== "string"
        || !server.version.trim()
        || server.version.length > 128
        || server.approved !== true) {
        throw new TypeError("Each local MCP server must have a valid id, name, version, and explicit approved: true.");
      }
      if (this.#servers.has(server.id)) {
        throw new Error(`Duplicate local MCP server id "${server.id}".`);
      }
      this.#servers.set(server.id, Object.freeze({
        id: server.id,
        name: server.name,
        version: server.version,
        config: cloneConfig(server.config, server.id),
        ...(server.platform === undefined ? {} : { platform: server.platform }),
        ...(server.applicationId === undefined ? {} : { applicationId: server.applicationId })
      }));
    }
  }

  async discover({ signal } = {}) {
    if (signal?.aborted) throw new Error("Local MCP configuration discovery was aborted.");
    return [...this.#servers.values()].map(server => ({
      id: server.id,
      name: server.name,
      version: server.version,
      sourceType: "local-mcp-config",
      ...(server.platform === undefined ? {} : { platform: server.platform }),
      ...(server.applicationId === undefined ? {} : { applicationId: server.applicationId }),
      evidence: [{
        kind: "explicit-approved-mcp-config",
        observed: true,
        detail: "The host supplied an explicitly approved local MCP STDIO configuration."
      }],
      capabilities: [{ protocol: "mcp-stdio", evidenceIndex: 0 }]
    }));
  }

  getServerConfiguration(serverId) {
    const server = this.#servers.get(serverId);
    if (!server) throw new Error(`Unknown approved local MCP server: ${serverId}`);
    return {
      id: server.id,
      name: server.name,
      version: server.version,
      config: structuredClone(server.config)
    };
  }

  async close() {
    this.#servers.clear();
  }
}
