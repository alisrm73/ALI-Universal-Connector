import { cloneJsonValue, utf8ByteLength } from "../core/runtime-compat.js";

const MAX_TOOLS = 256;
const MAX_MESSAGE_BYTES = 2 * 1024 * 1024;
const TOOL_NAME = /^[a-z][a-zA-Z0-9._-]{0,119}$/;
const SESSION_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/;

function isPlainObject(value) {
  return value !== null && typeof value === "object" &&
    !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype;
}

/**
 * Session-based Android-host MCP transport.
 * The native host owns application authorization and platform service binding.
 * This adapter only exchanges JSON-RPC with a session explicitly opened by that host.
 */
export class AndroidHostMcpTransportAdapter {
  constructor({ openSession, exchange, closeSession, maxTools = 64, requestTimeoutMs = 15000 } = {}) {
    if (typeof openSession !== "function" || typeof exchange !== "function" ||
        typeof closeSession !== "function") {
      throw new TypeError("Android host openSession(), exchange(), and closeSession() callbacks are required.");
    }
    if (!Number.isInteger(maxTools) || maxTools < 1 || maxTools > MAX_TOOLS) {
      throw new TypeError("maxTools must be an integer from 1 to 256.");
    }
    if (!Number.isInteger(requestTimeoutMs) || requestTimeoutMs < 100 || requestTimeoutMs > 120000) {
      throw new TypeError("requestTimeoutMs must be an integer from 100 to 120000.");
    }
    this.openSession = openSession;
    this.exchange = exchange;
    this.closeSession = closeSession;
    this.maxTools = maxTools;
    this.requestTimeoutMs = requestTimeoutMs;
    for (const method of ["validateConfig", "connect", "describe", "invoke", "health", "close"]) {
      this[method] = this[method].bind(this);
    }
  }

  validateConfig(config) {
    return isPlainObject(config) &&
      typeof config.serverId === "string" &&
      /^[a-z0-9][a-z0-9._-]{1,127}$/.test(config.serverId) &&
      (config.protocol === undefined || ["mcp", "ali-qx"].includes(config.protocol));
  }

  async #withTimeout(callback) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.requestTimeoutMs);
    try {
      return await callback(controller.signal);
    } finally {
      clearTimeout(timer);
    }
  }

  async #request(channel, method, params = {}) {
    if (channel.closed) throw new Error("Android MCP channel is closed.");
    const id = channel.nextId++;
    const request = { jsonrpc: "2.0", id, method, params };
    if (utf8ByteLength(JSON.stringify(request)) > MAX_MESSAGE_BYTES) {
      throw new Error("Android MCP request exceeds the 2 MiB limit.");
    }
    const response = await this.#withTimeout(signal => this.exchange({
      serverId: channel.serverId,
      sessionId: channel.sessionId,
      request,
      signal
    }));
    if (!isPlainObject(response) || response.jsonrpc !== "2.0" || response.id !== id) {
      throw new Error("Android host returned an invalid JSON-RPC response.");
    }
    if (isPlainObject(response.error)) {
      throw new Error(typeof response.error.message === "string"
        ? response.error.message : "Android MCP request failed.");
    }
    if (!isPlainObject(response.result)) {
      throw new Error("Android MCP response is missing a valid result.");
    }
    if (utf8ByteLength(JSON.stringify(response)) > MAX_MESSAGE_BYTES) {
      throw new Error("Android MCP response exceeds the 2 MiB limit.");
    }
    return response.result;
  }

  async connect(config) {
    if (!this.validateConfig(config)) {
      throw new TypeError("Android MCP configuration requires a valid, pre-authorized serverId.");
    }
    const protocol = config.protocol ?? "mcp";
    const opened = await this.#withTimeout(signal =>
      this.openSession({ serverId: config.serverId, protocol, signal }));
    if (!isPlainObject(opened) || typeof opened.sessionId !== "string" ||
        !SESSION_ID.test(opened.sessionId)) {
      throw new Error("Android host did not return a valid session identity.");
    }
    const channel = {
      serverId: config.serverId,
      sessionId: opened.sessionId,
      protocol,
      nextId: 1,
      closed: false,
      tools: new Map(),
      serverInfo: null
    };

    try {
      if (protocol === "ali-qx") {
        const meta = {
          "io.modelcontextprotocol/protocolVersion": "2026-07-28",
          "io.modelcontextprotocol/clientCapabilities": {}
        };
        const discovery = await this.#request(channel, "server/discover", { _meta: meta });
        if (discovery.resultType !== "complete" ||
            !Array.isArray(discovery.supportedVersions) ||
            !discovery.supportedVersions.includes("2026-07-28")) {
          throw new Error("Android ALI-QX endpoint does not support protocol 2026-07-28.");
        }
        channel.serverInfo = discovery._meta?.["io.modelcontextprotocol/serverInfo"] ?? null;
        const listed = await this.#request(channel, "tools/list", { _meta: meta });
        this.#setTools(channel, listed.tools);
      } else {
        const initialized = await this.#request(channel, "initialize", {
          protocolVersion: "2025-11-25",
          capabilities: {},
          clientInfo: { name: "ali-universal-connector-android-host", version: "0.1.0" }
        });
        if (typeof initialized.protocolVersion !== "string" || !isPlainObject(initialized.capabilities)) {
          throw new Error("Android MCP endpoint returned an invalid initialize result.");
        }
        channel.protocolVersion = initialized.protocolVersion;
        channel.serverInfo = initialized.serverInfo ?? null;
        const listed = await this.#request(channel, "tools/list");
        this.#setTools(channel, listed.tools);
      }
      return channel;
    } catch (error) {
      channel.closed = true;
      await this.closeSession({ serverId: channel.serverId, sessionId: channel.sessionId })
        .catch(() => {});
      throw error;
    }
  }

  #setTools(channel, tools) {
    if (!Array.isArray(tools) || tools.length === 0 || tools.length > this.maxTools) {
      throw new Error("Android MCP endpoint returned an invalid, empty, or oversized tools list.");
    }
    for (const tool of tools) {
      if (!isPlainObject(tool) || typeof tool.name !== "string" ||
          !TOOL_NAME.test(tool.name) || !isPlainObject(tool.inputSchema) ||
          channel.tools.has(tool.name)) {
        throw new Error("Android MCP endpoint returned an invalid or duplicate tool.");
      }
      channel.tools.set(tool.name, Object.freeze({
        name: tool.name,
        description: typeof tool.description === "string" ? tool.description : "",
        inputSchema: cloneJsonValue(tool.inputSchema),
        annotations: isPlainObject(tool.annotations) ? cloneJsonValue(tool.annotations) : {}
      }));
    }
  }

  describe(channel) {
    if (!channel || channel.closed || !(channel.tools instanceof Map)) {
      throw new TypeError("An active Android MCP channel is required.");
    }
    return {
      serverInfo: channel.serverInfo,
      tools: [...channel.tools.values()].map(tool => cloneJsonValue(tool))
    };
  }

  async invoke(channel, request) {
    if (!channel || channel.closed || !(channel.tools instanceof Map) ||
        !isPlainObject(request) || typeof request.toolName !== "string" ||
        !channel.tools.has(request.toolName) || !isPlainObject(request.arguments ?? {})) {
      throw new TypeError("A valid declared Android MCP tool invocation is required.");
    }
    const params = { name: request.toolName, arguments: request.arguments ?? {} };
    if (channel.protocol === "ali-qx") {
      params._meta = {
        "io.modelcontextprotocol/protocolVersion": "2026-07-28",
        "io.modelcontextprotocol/clientCapabilities": {}
      };
    }
    return this.#request(channel, "tools/call", params);
  }

  async health(channel) {
    if (!channel || channel.closed) throw new TypeError("An active Android MCP channel is required.");
    const listed = await this.#request(channel, "tools/list",
      channel.protocol === "ali-qx" ? { _meta: {
        "io.modelcontextprotocol/protocolVersion": "2026-07-28",
        "io.modelcontextprotocol/clientCapabilities": {}
      } } : {});
    return { connected: true, toolCount: Array.isArray(listed.tools) ? listed.tools.length : 0 };
  }

  async close(channel) {
    if (!channel || channel.closed) return;
    channel.closed = true;
    await this.closeSession({ serverId: channel.serverId, sessionId: channel.sessionId });
  }
}
