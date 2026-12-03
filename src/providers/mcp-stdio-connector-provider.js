const CONNECTOR_ID = /^[a-z0-9][a-z0-9._-]{1,63}$/;
const OPERATION_ID = /^[a-z][a-zA-Z0-9._-]{0,63}$/;

function requireTransportManager(value) {
  if (!value || typeof value.connect !== "function" ||
      typeof value.describe !== "function" || typeof value.close !== "function") {
    throw new TypeError("A transport manager with connect(), describe(), and close() is required.");
  }
}

function validateServers(servers, kind) {
  if (!Array.isArray(servers) || servers.length === 0 || servers.length > 100) {
    throw new TypeError(`At least one and at most 100 ${kind} server definitions are required.`);
  }
  const ids = new Set();
  for (const server of servers) {
    if (!server || typeof server !== "object" || Array.isArray(server) ||
        typeof server.id !== "string" || !CONNECTOR_ID.test(server.id) ||
        typeof server.name !== "string" || !server.name.trim() ||
        typeof server.version !== "string" || !server.version.trim() ||
        !server.config || typeof server.config !== "object" || Array.isArray(server.config) ||
        ids.has(server.id) ||
        (server.accessOverrides !== undefined &&
          (!server.accessOverrides || typeof server.accessOverrides !== "object" ||
           Array.isArray(server.accessOverrides) ||
           Object.entries(server.accessOverrides).some(([name, access]) =>
             !OPERATION_ID.test(name) || !["read", "write", "admin"].includes(access)))) ||
        (server.defaultAccessOverrides !== undefined &&
          (!server.defaultAccessOverrides || typeof server.defaultAccessOverrides !== "object" ||
           Array.isArray(server.defaultAccessOverrides) ||
           Object.entries(server.defaultAccessOverrides).some(([name, access]) =>
             !OPERATION_ID.test(name) || !["read", "write", "admin"].includes(access)))) {
      throw new TypeError(`Each ${kind} server needs a unique connector id, name, version, and transport config.`);
    }
    ids.add(server.id);
  }
}

/**
 * Discovers tools from explicitly configured, trusted MCP STDIO servers.
 * Unknown tools default to write access. Explicit per-server accessOverrides can classify
 * tools whose MCP server does not publish annotations; destructiveHint always remains admin.
 */
export class McpStdioConnectorProvider {
  #transportManager;
  #transportId;
  #servers;
  #definitions = new Map();
  #channels = new Set();

  constructor({ transportManager, transportId = "mcp.stdio", servers } = {}) {
    requireTransportManager(transportManager);
    if (typeof transportId !== "string" || !/^[a-z][a-z0-9._-]{1,63}$/.test(transportId)) {
      throw new TypeError("A valid MCP transport id is required.");
    }
    validateServers(servers, "MCP");
    this.#transportManager = transportManager;
    this.#transportId = transportId;
    this.#servers = servers.map(server => structuredClone(server));
  }

  async discover() {
    if (this.#channels.size || this.#definitions.size) {
      throw new Error("MCP provider already has an active discovery session; close it before rediscovery.");
    }
    const descriptors = [];
    try {
      for (const server of this.#servers) {
        const { channelId } = await this.#transportManager.connect(this.#transportId, server.config);
        this.#channels.add(channelId);
        const metadata = await this.#transportManager.describe(channelId);
        if (!metadata || !Array.isArray(metadata.tools) || metadata.tools.length === 0) {
          throw new TypeError(`MCP server "${server.id}" did not expose any tools.`);
        }

        const operations = {};
        const handlers = {};
        for (const tool of metadata.tools) {
          if (!tool || typeof tool.name !== "string" || !OPERATION_ID.test(tool.name) ||
              !tool.inputSchema || typeof tool.inputSchema !== "object" ||
              Array.isArray(tool.inputSchema) || Object.hasOwn(operations, tool.name)) {
            throw new TypeError(`MCP server "${server.id}" exposed an invalid or duplicate tool definition.`);
          }
          const annotations = tool.annotations ?? {};
          // Reviewed provider defaults take precedence; explicit overrides remain
          // available for tools outside that fixed ALI-QX policy.
          const override = server.defaultAccessOverrides?.[tool.name] ??
            server.accessOverrides?.[tool.name];
          const access = annotations.destructiveHint === true
            ? "admin"
            : override ?? (annotations.readOnlyHint === true ? "read" : "write");
          operations[tool.name] = {
            access,
            description: typeof tool.description === "string" ? tool.description : undefined,
            inputSchema: structuredClone(tool.inputSchema)
          };
          handlers[tool.name] = (input, context) => context.invokeTransport(channelId, {
            toolName: tool.name,
            arguments: input
          });
        }

        for (const operationName of Object.keys(server.accessOverrides ?? {})) {
          if (!Object.hasOwn(operations, operationName)) {
            throw new TypeError(`MCP server "${server.id}" configured an access override for an unknown tool: ${operationName}.`);
          }
        }

        const definition = {
          manifest: {
            id: server.id,
            name: server.name,
            version: server.version,
            operations
          },
          handlers
        };
        this.#definitions.set(server.id, definition);
        descriptors.push({ id: server.id, name: server.name, version: server.version });
      }
      return descriptors;
    } catch (error) {
      await this.close();
      throw error;
    }
  }

  async load(connectorId) {
    const definition = this.#definitions.get(connectorId);
    if (!definition) throw new Error(`Unknown discovered MCP connector: ${connectorId}`);
    return definition;
  }

  async close() {
    const channelIds = [...this.#channels];
    this.#channels.clear();
    this.#definitions.clear();
    const results = await Promise.allSettled(channelIds.map(id => this.#transportManager.close(id)));
    const failed = results.find(result => result.status === "rejected");
    if (failed) throw new Error("One or more MCP transport channels failed to close.");
  }
}
