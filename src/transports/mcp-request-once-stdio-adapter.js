import path from "node:path";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";

const MAX_MESSAGE_BYTES = 2 * 1024 * 1024;
const TOOL_NAME = /^[a-z][a-zA-Z0-9._-]{0,119}$/;

function cancellationError() {
  const error = new Error("MCP request-once invocation was cancelled.");
  error.name = "AbortError";
  error.code = "MCP_REQUEST_ONCE_CANCELLED";
  return error;
}

function throwIfAborted(signal) {
  if (signal?.aborted) throw cancellationError();
}

function waitForAbort(promise, signal) {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(cancellationError());
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      cleanup();
      reject(cancellationError());
    };
    const cleanup = () => signal.removeEventListener("abort", onAbort);
    signal.addEventListener("abort", onAbort, { once: true });
    Promise.resolve(promise).then(
      value => {
        cleanup();
        resolve(value);
      },
      error => {
        cleanup();
        reject(error);
      }
    );
  });
}

function isPlainObject(value) {
  return value !== null && typeof value === "object" &&
    !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype;
}

/**
 * MCP STDIO adapter for request-once hosts.
 *
 * Discovery, health checks, and every tool invocation use a fresh child
 * process. The process is closed before the adapter method resolves. The
 * connected channel stores only validated configuration and discovered
 * metadata; it never retains a live child process.
 */
export class McpRequestOnceStdioTransportAdapter {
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
            typeof value !== "string" || value.length > 4096 || value.includes("\0")) {
          return false;
        }
      }
    }
    return true;
  }

  async #open(config, { signal } = {}) {
    throwIfAborted(signal);
    const client = new Client(
      { name: "ali-universal-connector-request-once", version: "0.1.0" },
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
    let closePromise;
    let connectPromise;
    const closeClient = () => {
      closePromise ??= client.close().catch(() => {});
      return closePromise;
    };
    // During negotiated connect the SDK probes on a disposable sibling before
    // the session transport is attached to Client. Closing only the Client at
    // this point is a no-op, so close the session transport to abort the probe.
    const onAbort = () => { void transport.close().catch(() => {}); };
    if (signal) signal.addEventListener("abort", onAbort, { once: true });
    const dispose = () => signal?.removeEventListener("abort", onAbort);
    try {
      throwIfAborted(signal);
      connectPromise = client.connect(transport);
      await waitForAbort(connectPromise, signal);
      throwIfAborted(signal);
      return { client, transport, dispose, close: closeClient };
    } catch (error) {
      dispose();
      if (signal?.aborted) {
        // Let the SDK's connect/negotiation finally block reap its probe sibling
        // before this request-once invocation returns.
        await transport.close().catch(() => {});
        await connectPromise?.catch(() => {});
      }
      await closeClient();
      if (signal?.aborted) throw cancellationError();
      throw error;
    }
  }

  async #listTools(client, { signal } = {}) {
    throwIfAborted(signal);
    const { tools } = await waitForAbort(client.listTools(), signal);
    throwIfAborted(signal);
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
        inputSchema: structuredClone(tool.inputSchema),
        annotations: isPlainObject(tool.annotations) ? {
          ...(typeof tool.annotations.readOnlyHint === "boolean" ? { readOnlyHint: tool.annotations.readOnlyHint } : {}),
          ...(typeof tool.annotations.destructiveHint === "boolean" ? { destructiveHint: tool.annotations.destructiveHint } : {}),
          ...(typeof tool.annotations.idempotentHint === "boolean" ? { idempotentHint: tool.annotations.idempotentHint } : {}),
          ...(typeof tool.annotations.openWorldHint === "boolean" ? { openWorldHint: tool.annotations.openWorldHint } : {})
        } : {}
      }));
    }
    return { toolMap, serverInfo: client.getServerVersion() ?? null };
  }

  async connect(config) {
    if (!this.validateConfig(config)) {
      throw new TypeError("MCP request-once stdio configuration is invalid or not allowlisted.");
    }
    const session = await this.#open(config);
    try {
      const { toolMap, serverInfo } = await this.#listTools(session.client);
      return Object.freeze({
        config: structuredClone(config),
        tools: toolMap,
        serverInfo
      });
    } finally {
      session.dispose();
      await session.client.close();
    }
  }

  describe(channel) {
    if (!channel || !isPlainObject(channel.config) || !(channel.tools instanceof Map)) {
      throw new TypeError("A discovered MCP request-once channel is required.");
    }
    return {
      serverInfo: channel.serverInfo,
      tools: [...channel.tools.values()].map(tool => structuredClone(tool))
    };
  }

  async invoke(channel, request, { signal } = {}) {
    if (!channel || !isPlainObject(channel.config) || !(channel.tools instanceof Map)) {
      throw new TypeError("A discovered MCP request-once channel is required.");
    }
    if (!isPlainObject(request) || typeof request.toolName !== "string" ||
        !isPlainObject(request.arguments ?? {})) {
      throw new TypeError("MCP invocation requires a tool name and JSON arguments.");
    }
    if (!channel.tools.has(request.toolName)) {
      throw new Error(`MCP tool is not declared by the discovered server: ${request.toolName}`);
    }

    if (signal !== undefined && !(signal instanceof AbortSignal)) {
      throw new TypeError("signal must be an AbortSignal.");
    }
    throwIfAborted(signal);
    const session = await this.#open(channel.config, { signal });
    try {
      const { toolMap } = await this.#listTools(session.client, { signal });
      throwIfAborted(signal);
      if (!toolMap.has(request.toolName)) {
        throw new Error(`MCP tool is no longer available: ${request.toolName}`);
      }
      return await session.client.callTool({
        name: request.toolName,
        arguments: request.arguments ?? {}
      }, { signal });
    } catch (error) {
      if (signal?.aborted) throw cancellationError();
      throw error;
    } finally {
      session.dispose();
      await session.close();
    }
  }

  async health(channel) {
    if (!channel || !isPlainObject(channel.config)) {
      throw new TypeError("A discovered MCP request-once channel is required.");
    }
    const session = await this.#open(channel.config);
    try {
      const { toolMap } = await this.#listTools(session.client);
      return { connected: true, toolCount: toolMap.size };
    } finally {
      session.dispose();
      await session.client.close();
    }
  }

  async close() {
    // No child process survives a method call; the channel contains metadata only.
    return true;
  }
}
