import { spawn } from "node:child_process";
import path from "node:path";
import { createInterface } from "node:readline";

export const ALI_QX_PROTOCOL_VERSION = "2026-07-28";

const MAX_MESSAGE_BYTES = 2 * 1024 * 1024;
const TOOL_NAME = /^[a-z][a-zA-Z0-9._-]{0,119}$/;
const SERVER_INFO_META_KEY = "io.modelcontextprotocol/serverInfo";
const PROTOCOL_VERSION_META_KEY = "io.modelcontextprotocol/protocolVersion";
const CLIENT_CAPABILITIES_META_KEY = "io.modelcontextprotocol/clientCapabilities";

function isPlainObject(value) {
  return value !== null && typeof value === "object" &&
    !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype;
}

function requestMeta() {
  return {
    [PROTOCOL_VERSION_META_KEY]: ALI_QX_PROTOCOL_VERSION,
    [CLIENT_CAPABILITIES_META_KEY]: {}
  };
}

function rejectPending(channel, error) {
  for (const [id, pending] of channel.pending) {
    clearTimeout(pending.timer);
    pending.reject(error);
    channel.pending.delete(id);
  }
}

function waitForClose(child, timeoutMs) {
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve(true);
  return new Promise(resolve => {
    const onClose = () => {
      clearTimeout(timer);
      resolve(true);
    };
    const timer = setTimeout(() => {
      child.off("close", onClose);
      resolve(false);
    }, timeoutMs);
    child.once("close", onClose);
  });
}

function validateToolList(result, maxTools) {
  if (!isPlainObject(result) || result.resultType !== "complete" ||
      !Array.isArray(result.tools) || result.tools.length > maxTools) {
    throw new Error("ALI-QX returned an invalid or oversized tools/list result.");
  }

  const tools = new Map();
  for (const tool of result.tools) {
    if (!isPlainObject(tool) || typeof tool.name !== "string" ||
        !TOOL_NAME.test(tool.name) || !isPlainObject(tool.inputSchema) ||
        tools.has(tool.name)) {
      throw new Error("ALI-QX returned an invalid or duplicate tool definition.");
    }
    tools.set(tool.name, Object.freeze({
      name: tool.name,
      description: typeof tool.description === "string" ? tool.description : "",
      inputSchema: structuredClone(tool.inputSchema),
      annotations: isPlainObject(tool.annotations) ? {
        ...(typeof tool.annotations.readOnlyHint === "boolean" ? { readOnlyHint: tool.annotations.readOnlyHint } : {}),
        ...(typeof tool.annotations.destructiveHint === "boolean" ? { destructiveHint: tool.annotations.destructiveHint } : {}),
        ...(typeof tool.annotations.idempotentHint === "boolean" ? { idempotentHint: tool.annotations.idempotentHint } : {}),
        ...(typeof tool.annotations.openWorldHint === "boolean" ? { openWorldHint: tool.annotations.openWorldHint } : {})
      } : {}
    }));
  }
  return tools;
}

/**
 * Persistent STDIO adapter for ALI-QX's custom MCP 2026-07-28 dialect.
 * It deliberately uses server/discover and per-request params._meta rather
 * than the standard initialize/notifications/initialized handshake.
 */
export class AliQxStdioTransportAdapter {
  constructor({
    allowedCommands = ["node"],
    allowedEnvironmentKeys = [],
    maxTools = 64,
    requestTimeoutMs = 10000
  } = {}) {
    if (!Array.isArray(allowedCommands) || allowedCommands.length === 0 ||
        allowedCommands.some(value => typeof value !== "string" || !value.trim())) {
      throw new TypeError("At least one explicit ALI-QX process command is required.");
    }
    if (!Array.isArray(allowedEnvironmentKeys) ||
        allowedEnvironmentKeys.some(value => typeof value !== "string" || !/^[A-Z_][A-Z0-9_]*$/.test(value))) {
      throw new TypeError("Allowed ALI-QX environment variable names are invalid.");
    }
    if (!Number.isInteger(maxTools) || maxTools < 1 || maxTools > 256) {
      throw new TypeError("maxTools must be an integer from 1 to 256.");
    }
    if (!Number.isInteger(requestTimeoutMs) || requestTimeoutMs < 100 || requestTimeoutMs > 120000) {
      throw new TypeError("requestTimeoutMs must be an integer from 100 to 120000.");
    }

    this.allowedCommands = new Set(allowedCommands);
    this.allowedEnvironmentKeys = new Set(allowedEnvironmentKeys);
    this.maxTools = maxTools;
    this.requestTimeoutMs = requestTimeoutMs;

    for (const method of ["validateConfig", "connect", "describe", "invoke", "health", "close"]) {
      this[method] = this[method].bind(this);
    }
  }

  validateConfig(config) {
    if (!isPlainObject(config) ||
        typeof config.command !== "string" ||
        !this.allowedCommands.has(config.command) ||
        !Array.isArray(config.args) ||
        config.args.length < 1 ||
        config.args.length > 32 ||
        config.args.some(arg => typeof arg !== "string" || arg.length === 0 ||
          arg.length > 4096 || arg.includes("\0")) ||
        !path.isAbsolute(config.args[0]) ||
        typeof config.cwd !== "string" ||
        !path.isAbsolute(config.cwd)) {
      return false;
    }

    if (config.env !== undefined) {
      if (!isPlainObject(config.env)) return false;
      for (const [key, value] of Object.entries(config.env)) {
        if (!this.allowedEnvironmentKeys.has(key) ||
            typeof value !== "string" || value.length > 4096 || value.includes("\0")) {
          return false;
        }
      }
    }
    return true;
  }

  async connect(config) {
    if (!this.validateConfig(config)) {
      throw new TypeError("ALI-QX STDIO configuration is invalid or not allowlisted.");
    }

    const child = spawn(config.command, [...config.args], {
      cwd: config.cwd,
      env: config.env ? { ...process.env, ...config.env } : process.env,
      shell: false,
      windowsHide: true,
      stdio: ["pipe", "pipe", "inherit"]
    });

    const channel = {
      child,
      readline: createInterface({ input: child.stdout, crlfDelay: Infinity }),
      pending: new Map(),
      nextId: 1,
      closed: false,
      exited: false,
      tools: new Map(),
      serverInfo: null
    };

    child.once("error", error => rejectPending(channel, error));
    child.once("close", (code, signal) => {
      channel.exited = true;
      rejectPending(channel, new Error(
        `ALI-QX MCP process exited (code=${code}, signal=${signal ?? "none"}).`
      ));
    });

    channel.readline.on("line", line => {
      if (Buffer.byteLength(line, "utf8") > MAX_MESSAGE_BYTES) {
        const error = new Error("ALI-QX MCP response exceeded the 2 MiB limit.");
        rejectPending(channel, error);
        child.kill("SIGTERM");
        return;
      }

      let message;
      try {
        message = JSON.parse(line);
      } catch {
        const error = new Error("ALI-QX MCP process emitted invalid JSON on stdout.");
        rejectPending(channel, error);
        child.kill("SIGTERM");
        return;
      }

      if (!isPlainObject(message) || message.jsonrpc !== "2.0" ||
          !Number.isSafeInteger(message.id)) return;
      const pending = channel.pending.get(message.id);
      if (!pending) return;
      channel.pending.delete(message.id);
      clearTimeout(pending.timer);

      if (isPlainObject(message.error)) {
        const error = new Error(
          typeof message.error.message === "string" ? message.error.message : "ALI-QX MCP request failed."
        );
        if (Number.isInteger(message.error.code)) error.code = message.error.code;
        if (message.error.data !== undefined) error.data = message.error.data;
        pending.reject(error);
      } else if (isPlainObject(message.result)) {
        pending.resolve(message.result);
      } else {
        pending.reject(new Error("ALI-QX MCP response has neither a result nor a valid error."));
      }
    });

    try {
      await new Promise((resolve, reject) => {
        child.once("spawn", resolve);
        child.once("error", reject);
      });

      const discovery = await this.#request(channel, "server/discover", {
        _meta: requestMeta()
      });
      if (discovery.resultType !== "complete" ||
          !Array.isArray(discovery.supportedVersions) ||
          !discovery.supportedVersions.includes(ALI_QX_PROTOCOL_VERSION)) {
        throw new Error("ALI-QX does not advertise the required custom MCP protocol version.");
      }
      const serverInfo = discovery._meta?.[SERVER_INFO_META_KEY];
      if (!isPlainObject(serverInfo) ||
          typeof serverInfo.name !== "string" ||
          typeof serverInfo.version !== "string") {
        throw new Error("ALI-QX server/discover returned invalid server information.");
      }

      const toolsResult = await this.#request(channel, "tools/list", {
        _meta: requestMeta()
      });
      channel.tools = validateToolList(toolsResult, this.maxTools);
      channel.serverInfo = structuredClone(serverInfo);
      return channel;
    } catch (error) {
      await this.close(channel).catch(() => {});
      throw error;
    }
  }

  #request(channel, method, params) {
    if (!channel || channel.closed || channel.exited || !channel.child.stdin.writable) {
      return Promise.reject(new Error("ALI-QX MCP channel is not available."));
    }
    const id = channel.nextId++;
    const message = { jsonrpc: "2.0", id, method, params };
    const encoded = JSON.stringify(message) + "\n";
    if (Buffer.byteLength(encoded, "utf8") > MAX_MESSAGE_BYTES) {
      return Promise.reject(new Error("ALI-QX MCP request exceeded the 2 MiB limit."));
    }

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        channel.pending.delete(id);
        reject(new Error(`ALI-QX MCP request timed out: ${method}`));
      }, this.requestTimeoutMs);
      channel.pending.set(id, { resolve, reject, timer });
      channel.child.stdin.write(encoded, error => {
        if (!error) return;
        const pending = channel.pending.get(id);
        if (!pending) return;
        channel.pending.delete(id);
        clearTimeout(pending.timer);
        pending.reject(error);
      });
    });
  }

  describe(channel) {
    if (!channel || channel.closed || !(channel.tools instanceof Map)) {
      throw new TypeError("A connected ALI-QX STDIO channel is required.");
    }
    return {
      serverInfo: structuredClone(channel.serverInfo),
      tools: [...channel.tools.values()].map(tool => structuredClone(tool))
    };
  }

  async invoke(channel, request) {
    if (!channel || channel.closed || !(channel.tools instanceof Map)) {
      throw new TypeError("A connected ALI-QX STDIO channel is required.");
    }
    if (!isPlainObject(request) || typeof request.toolName !== "string" ||
        !isPlainObject(request.arguments ?? {})) {
      throw new TypeError("ALI-QX MCP invocation requires a tool name and JSON arguments.");
    }
    if (!channel.tools.has(request.toolName)) {
      throw new Error(`ALI-QX MCP tool is not declared by the connected server: ${request.toolName}`);
    }

    return this.#request(channel, "tools/call", {
      name: request.toolName,
      arguments: request.arguments ?? {},
      _meta: requestMeta()
    });
  }

  async health(channel) {
    if (!channel || channel.closed) {
      throw new TypeError("A connected ALI-QX STDIO channel is required.");
    }
    const result = await this.#request(channel, "tools/list", {
      _meta: requestMeta()
    });
    const tools = validateToolList(result, this.maxTools);
    return { connected: true, toolCount: tools.size };
  }

  async close(channel) {
    if (!channel || channel.closed) return;
    channel.closed = true;
    rejectPending(channel, new Error("ALI-QX MCP channel is closing."));
    channel.readline.close();

    if (channel.child.exitCode !== null || channel.child.signalCode !== null) return;
    channel.child.kill("SIGTERM");
    if (await waitForClose(channel.child, 1000)) return;
    channel.child.kill("SIGKILL");
    await waitForClose(channel.child, 1000);
  }
}
