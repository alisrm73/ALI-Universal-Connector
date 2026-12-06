import path from "node:path";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";

const MAX_MESSAGE_BYTES = 2 * 1024 * 1024;
const TOOL_NAME = /^[a-z][a-zA-Z0-9._-]{0,119}$/;

function isPlainObject(value) {
  return value !== null && typeof value === "object" &&
    !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype;
}

export class McpStdioTransportAdapter {
  constructor({
    allowedCommands = ["node"],
    allowedEnvironmentKeys = [],
    maxTools = 64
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
    this.allowedCommands = new Set(allowedCommands);
    this.allowedEnvironmentKeys = new Set(allowedEnvironmentKeys);
    this.maxTools = maxTools;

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
        !path.isAbsolute(config.cwd)) {
      return false;
    }

    if (config.env !== undefined) {
      if (!isPlainObject(config.env)) return false;
      for (const [key, value] of Object.entries(config.env)) {
        if (!this.allowedEnvironmentKeys.has(key) ||
            typeof value !== "string" ||
            value.length > 4096 ||
            value.includes("\0")) {
          return false;
        }
      }
    }

    return true;
  }

  async connect(config) {
    if (!this.validateConfig(config)) {
      throw new TypeError("MCP stdio configuration is invalid or not allowlisted.");
    }

    const client = new Client(
      { name: "ali-universal-connector", version: "0.1.0" },
      { versionNegotiation: { mode: "auto" } }
    );
    const transport = new StdioClientTransport({
      command: config.command,
      args: [...config.args],
      cwd: config.cwd,
      env: config.env ? { ...config.env } : undefined,
      stderr: "inherit",
      maxBufferSize: MAX_MESSAGE_BYTES
    });

    try {
      await client.connect(transport);
      const { tools } = await client.listTools();
      if (!Array.isArray(tools) || tools.length > this.maxTools) {
        throw new Error("MCP server returned an invalid or oversized tool list.");
      }

      const toolMap = new Map();
      for (const tool of tools) {
        if (!isPlainObject(tool) ||
            typeof tool.name !== "string" ||
            !TOOL_NAME.test(tool.name) ||
            !isPlainObject(tool.inputSchema) ||
            toolMap.has(tool.name)) {
          throw new Error("MCP server returned an invalid or duplicate tool definition.");
        }
        toolMap.set(tool.name, Object.freeze({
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

      return Object.freeze({
        client,
        transport,
        tools: toolMap,
        serverInfo: client.getServerVersion() ?? null
      });
    } catch (error) {
      await client.close().catch(() => {});
      throw error;
    }
  }

  describe(channel) {
    if (!channel || !(channel.tools instanceof Map)) {
      throw new TypeError("A connected MCP stdio channel is required.");
    }
    return {
      serverInfo: channel.serverInfo,
      tools: [...channel.tools.values()].map(tool => structuredClone(tool))
    };
  }

  async invoke(channel, request, { signal } = {}) {
    if (!channel || !channel.client || !(channel.tools instanceof Map)) {
      throw new TypeError("A connected MCP stdio channel is required.");
    }
    if (!isPlainObject(request) ||
        typeof request.toolName !== "string" ||
        !isPlainObject(request.arguments ?? {})) {
      throw new TypeError("MCP invocation requires a tool name and JSON arguments.");
    }
    if (!channel.tools.has(request.toolName)) {
      throw new Error(`MCP tool is not declared by the connected server: ${request.toolName}`);
    }

    if (signal?.aborted) {
      const error = new Error("MCP stdio invocation was cancelled.");
      error.name = "AbortError";
      error.code = "MCP_STDIO_CANCELLED";
      throw error;
    }
    return channel.client.callTool({
      name: request.toolName,
      arguments: request.arguments ?? {}
    }, { signal });
  }

  async health(channel) {
    if (!channel || !channel.client) {
      throw new TypeError("A connected MCP stdio channel is required.");
    }
    const { tools } = await channel.client.listTools();
    return { connected: true, toolCount: tools.length };
  }

  async close(channel) {
    if (!channel || !channel.client) return;
    await channel.client.close();
  }
}
