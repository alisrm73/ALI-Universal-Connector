import path from "node:path";
import { spawn } from "node:child_process";

const MAX_MESSAGE_BYTES = 2 * 1024 * 1024;
const MAX_ENVELOPE_BYTES = 16 * 1024;
const TOOL_NAME = /^[a-z][a-zA-Z0-9._-]{0,119}$/;
const METHOD_NAME = /^[a-z][a-zA-Z0-9._/-]{0,119}$/;
const SERVER_INFO_META = "io.modelcontextprotocol/serverInfo";
const PROTOCOL_VERSION_META = "io.modelcontextprotocol/protocolVersion";
const CLIENT_CAPABILITIES_META = "io.modelcontextprotocol/clientCapabilities";

function isPlainObject(value) {
  return value !== null && typeof value === "object" &&
    !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype;
}

function cloneJson(value) {
  return JSON.parse(JSON.stringify(value));
}

/**
 * Generic stateless/request-once MCP STDIO adapter.
 *
 * It sends exactly one JSON-RPC request to a fresh child process, closes stdin,
 * reads the single response, and waits for process exit. A profile describes
 * the server's stateless MCP version and optional first-line process envelope.
 * No MCP client session or child process survives an adapter method.
 */
export class McpStatelessRequestOnceStdioTransportAdapter {
  constructor({
    allowedCommands = ["node"],
    allowedEnvironmentKeys = [],
    maxTools = 64,
    timeoutMs = 15000,
    maxMessageBytes = MAX_MESSAGE_BYTES
  } = {}) {
    if (!Array.isArray(allowedCommands) || allowedCommands.length === 0 ||
        allowedCommands.some(value => typeof value !== "string" || !value.trim())) {
      throw new TypeError("At least one explicit MCP process command is required.");
    }
    if (!Array.isArray(allowedEnvironmentKeys) ||
        allowedEnvironmentKeys.some(value => typeof value !== "string" || !/^[A-Z_][A-Z0-9_]*$/.test(value))) {
      throw new TypeError("Allowed MCP environment variable names are invalid.");
    }
    if (!Number.isInteger(maxTools) || maxTools < 1 || maxTools > 256) {
      throw new TypeError("maxTools must be an integer from 1 to 256.");
    }
    if (!Number.isInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 120000) {
      throw new TypeError("timeoutMs must be an integer from 100 to 120000.");
    }
    if (!Number.isInteger(maxMessageBytes) || maxMessageBytes < 1024 ||
        maxMessageBytes > MAX_MESSAGE_BYTES) {
      throw new TypeError("maxMessageBytes must be an integer from 1024 to 2 MiB.");
    }
    this.allowedCommands = new Set(allowedCommands);
    this.allowedEnvironmentKeys = new Set(allowedEnvironmentKeys);
    this.maxTools = maxTools;
    this.timeoutMs = timeoutMs;
    this.maxMessageBytes = maxMessageBytes;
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
        config.args.some(arg => typeof arg !== "string" || arg.length === 0 || arg.length > 4096 || arg.includes("\0")) ||
        !path.isAbsolute(config.args[0]) ||
        typeof config.cwd !== "string" ||
        !path.isAbsolute(config.cwd) ||
        !isPlainObject(config.profile) ||
        typeof config.profile.protocolVersion !== "string" ||
        !config.profile.protocolVersion.trim()) {
      return false;
    }

    const profile = config.profile;
    for (const method of ["discoverMethod", "listToolsMethod", "callToolMethod"]) {
      if (profile[method] !== undefined &&
          (typeof profile[method] !== "string" || !METHOD_NAME.test(profile[method]))) {
        return false;
      }
    }
    if (profile.envelope !== undefined) {
      if (!isPlainObject(profile.envelope)) return false;
      try {
        if (Buffer.byteLength(JSON.stringify(profile.envelope), "utf8") > MAX_ENVELOPE_BYTES) return false;
      } catch {
        return false;
      }
    }
    if (profile.clientCapabilities !== undefined && !isPlainObject(profile.clientCapabilities)) {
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

  #meta(profile) {
    return {
      [PROTOCOL_VERSION_META]: profile.protocolVersion,
      [CLIENT_CAPABILITIES_META]: cloneJson(profile.clientCapabilities ?? {})
    };
  }

  async #request(config, method, params = {}) {
    const profile = config.profile;
    const message = {
      jsonrpc: "2.0",
      id: "ali-universal-connector",
      method,
      params: { ...params, _meta: this.#meta(profile) }
    };
    const envelope = profile.envelope ?? {};
    const input = JSON.stringify(envelope) + "\n" + JSON.stringify(message) + "\n";
    if (Buffer.byteLength(input, "utf8") > this.maxMessageBytes) {
      throw new Error("MCP request exceeds the configured message limit.");
    }

    return await new Promise((resolve, reject) => {
      let stdout = "";
      let stderr = "";
      let settled = false;
      const child = spawn(config.command, [...config.args], {
        cwd: config.cwd,
        env: { ...process.env, ...(config.env ?? {}) },
        stdio: ["pipe", "pipe", "pipe"],
        windowsHide: true
      });

      const finish = (error, value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (error) reject(error);
        else resolve(value);
      };

      const timer = setTimeout(() => {
        child.kill("SIGKILL");
        finish(new Error("MCP request-once process timed out."));
      }, this.timeoutMs);

      child.once("error", error => finish(error));
      child.stdout.on("data", chunk => {
        stdout += chunk.toString("utf8");
        if (Buffer.byteLength(stdout, "utf8") > this.maxMessageBytes) {
          child.kill("SIGKILL");
          finish(new Error("MCP response exceeds the configured message limit."));
        }
      });
      child.stderr.on("data", chunk => {
        stderr += chunk.toString("utf8");
        if (Buffer.byteLength(stderr, "utf8") > 64 * 1024) stderr = stderr.slice(-64 * 1024);
      });
      child.once("close", code => {
        if (settled) return;
        if (code !== 0) {
          finish(new Error(`MCP request-once process exited with code ${code}: ${stderr.trim().slice(0, 1000)}`));
          return;
        }
        const lines = stdout.trim().split(/\r?\n/).filter(Boolean);
        if (lines.length !== 1) {
          finish(new Error("MCP request-once process must return exactly one JSON-RPC response."));
          return;
        }
        let response;
        try {
          response = JSON.parse(lines[0]);
        } catch {
          finish(new Error("MCP request-once process returned invalid JSON."));
          return;
        }
        if (!isPlainObject(response) || response.jsonrpc !== "2.0" ||
            response.id !== message.id ||
            (!isPlainObject(response.result) && !isPlainObject(response.error))) {
          finish(new Error("MCP request-once process returned an invalid JSON-RPC response."));
          return;
        }
        if (response.error) {
          finish(new Error(`MCP request failed (${response.error.code ?? "unknown"}): ${String(response.error.message ?? "Unknown error").slice(0, 1000)}`));
          return;
        }
        finish(null, response.result);
      });

      child.stdin.once("error", error => {
        if (error.code !== "EPIPE") finish(error);
      });
      child.stdin.end(input);
    });
  }

  async #discoverTools(config) {
    const profile = config.profile;
    let serverInfo = null;
    if (profile.discoverMethod !== null) {
      const discovery = await this.#request(
        config,
        profile.discoverMethod ?? "server/discover"
      );
      if (discovery.resultType !== "complete") {
        throw new Error("Stateless MCP discovery did not return a complete result.");
      }
      serverInfo = discovery._meta?.[SERVER_INFO_META] ?? discovery.serverInfo ?? null;
    }

    const listed = await this.#request(
      config,
      profile.listToolsMethod ?? "tools/list"
    );
    const tools = listed.tools;
    if (!Array.isArray(tools) || tools.length === 0 || tools.length > this.maxTools) {
      throw new Error("MCP server returned an invalid, empty, or oversized tool list.");
    }
    const toolMap = new Map();
    for (const tool of tools) {
      if (!isPlainObject(tool) || typeof tool.name !== "string" ||
          !TOOL_NAME.test(tool.name) || !isPlainObject(tool.inputSchema) ||
          toolMap.has(tool.name)) {
        throw new Error("MCP server returned an invalid or duplicate tool definition.");
      }
      toolMap.set(tool.name, Object.freeze({
        name: tool.name,
        description: typeof tool.description === "string" ? tool.description : "",
        inputSchema: cloneJson(tool.inputSchema),
        annotations: isPlainObject(tool.annotations) ? {
          ...(typeof tool.annotations.readOnlyHint === "boolean" ? { readOnlyHint: tool.annotations.readOnlyHint } : {}),
          ...(typeof tool.annotations.destructiveHint === "boolean" ? { destructiveHint: tool.annotations.destructiveHint } : {}),
          ...(typeof tool.annotations.idempotentHint === "boolean" ? { idempotentHint: tool.annotations.idempotentHint } : {}),
          ...(typeof tool.annotations.openWorldHint === "boolean" ? { openWorldHint: tool.annotations.openWorldHint } : {})
        } : {}
      }));
    }
    return { toolMap, serverInfo };
  }

  async connect(config) {
    if (!this.validateConfig(config)) {
      throw new TypeError("Stateless MCP request-once configuration is invalid or not allowlisted.");
    }
    const { toolMap, serverInfo } = await this.#discoverTools(config);
    return Object.freeze({
      config: cloneJson(config),
      tools: toolMap,
      serverInfo
    });
  }

  describe(channel) {
    if (!channel || !isPlainObject(channel.config) || !(channel.tools instanceof Map)) {
      throw new TypeError("A discovered stateless MCP channel is required.");
    }
    return {
      serverInfo: channel.serverInfo,
      tools: [...channel.tools.values()].map(tool => cloneJson(tool))
    };
  }

  async invoke(channel, request) {
    if (!channel || !isPlainObject(channel.config) || !(channel.tools instanceof Map)) {
      throw new TypeError("A discovered stateless MCP channel is required.");
    }
    if (!isPlainObject(request) || typeof request.toolName !== "string" ||
        !isPlainObject(request.arguments ?? {})) {
      throw new TypeError("MCP invocation requires a tool name and JSON arguments.");
    }
    if (!channel.tools.has(request.toolName)) {
      throw new Error(`MCP tool is not declared by the discovered server: ${request.toolName}`);
    }

    const { toolMap } = await this.#discoverTools(channel.config);
    if (!toolMap.has(request.toolName)) {
      throw new Error(`MCP tool is no longer available: ${request.toolName}`);
    }
    return await this.#request(
      channel.config,
      channel.config.profile.callToolMethod ?? "tools/call",
      { name: request.toolName, arguments: request.arguments ?? {} }
    );
  }

  async health(channel) {
    if (!channel || !isPlainObject(channel.config)) {
      throw new TypeError("A discovered stateless MCP channel is required.");
    }
    const { toolMap } = await this.#discoverTools(channel.config);
    return { connected: true, toolCount: toolMap.size };
  }

  async close() {
    return true;
  }
}
