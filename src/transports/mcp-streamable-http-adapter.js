import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { createPinnedHttpsResponse } from "./secure-https-fetch.js";

const MAX_MESSAGE_BYTES = 2 * 1024 * 1024;
const TOOL_NAME = /^[a-z][a-zA-Z0-9._-]{0,119}$/;

function isPlainObject(value) {
  return value !== null && typeof value === "object" &&
    !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype;
}

function combineSignals(first, second) {
  if (!first) return { signal: second, dispose() {} };
  if (typeof AbortSignal.any === "function") {
    return { signal: AbortSignal.any([first, second]), dispose() {} };
  }
  const controller = new AbortController();
  const abort = signal => controller.abort(signal.reason);
  const onFirstAbort = () => abort(first);
  const onSecondAbort = () => abort(second);
  if (first.aborted) abort(first);
  else if (second.aborted) abort(second);
  else {
    first.addEventListener("abort", onFirstAbort, { once: true });
    second.addEventListener("abort", onSecondAbort, { once: true });
  }
  return {
    signal: controller.signal,
    dispose() {
      first.removeEventListener("abort", onFirstAbort);
      second.removeEventListener("abort", onSecondAbort);
    }
  };
}

function boundedResponse(response, maxBytes, onDone = () => {}) {
  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    onDone();
  };
  if (!response.body || [204, 205, 304].includes(response.status)) {
    finish();
    return response;
  }
  const declaredLength = Number(response.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    void response.body.cancel().catch(() => {});
    finish();
    const error = new Error("MCP HTTP response exceeded the configured message-size limit.");
    error.code = "MCP_HTTP_RESPONSE_TOO_LARGE";
    throw error;
  }

  const reader = response.body.getReader();
  let total = 0;
  const body = new ReadableStream({
    async pull(controller) {
      try {
        const { done, value } = await reader.read();
        if (done) {
          controller.close();
          reader.releaseLock();
          finish();
          return;
        }
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel().catch(() => {});
          reader.releaseLock();
          const error = new Error("MCP HTTP response exceeded the configured message-size limit.");
          error.code = "MCP_HTTP_RESPONSE_TOO_LARGE";
          controller.error(error);
          finish();
          return;
        }
        controller.enqueue(value);
      } catch (error) {
        controller.error(error);
        finish();
      }
    },
    async cancel(reason) {
      try {
        await reader.cancel(reason).catch(() => {});
      } finally {
        finish();
      }
    }
  });
  return new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers
  });
}

/**
 * MCP Streamable HTTP client transport.
 * The official MCP SDK owns JSON-RPC, initialization, version negotiation,
 * session headers, SSE streams, reconnection, and session shutdown.
 */
export class McpStreamableHttpTransportAdapter {
  constructor({
    allowedHosts = [],
    timeoutMs = 15000,
    maxMessageBytes = MAX_MESSAGE_BYTES,
    maxTools = 64,
    fetchImpl,
    lookupImpl,
    requestImpl,
    credentialVault
  } = {}) {
    if (!Array.isArray(allowedHosts) || allowedHosts.length === 0 ||
        allowedHosts.some(host => typeof host !== "string" ||
          !/^(?=.{1,253}$)[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/i.test(host) ||
          host !== host.toLowerCase())) {
      throw new TypeError("At least one lowercase MCP HTTPS host must be explicitly allowlisted.");
    }
    if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 120000) {
      throw new TypeError("timeoutMs must be an integer from 1 to 120000.");
    }
    if (!Number.isInteger(maxMessageBytes) || maxMessageBytes < 1024 ||
        maxMessageBytes > 10 * 1024 * 1024) {
      throw new TypeError("maxMessageBytes must be an integer from 1024 to 10485760.");
    }
    if (!Number.isInteger(maxTools) || maxTools < 1 || maxTools > 256) {
      throw new TypeError("maxTools must be an integer from 1 to 256.");
    }
    if (fetchImpl !== undefined && typeof fetchImpl !== "function") {
      throw new TypeError("A Fetch-compatible implementation must be a function when supplied.");
    }

    this.allowedHosts = new Set(allowedHosts);
    this.timeoutMs = timeoutMs;
    this.maxMessageBytes = maxMessageBytes;
    this.maxTools = maxTools;
    this.fetchImpl = fetchImpl;
    this.lookupImpl = lookupImpl;
    this.requestImpl = requestImpl;
    if (credentialVault !== undefined &&
        (!credentialVault || typeof credentialVault.withCredential !== "function")) {
      throw new TypeError("MCP bearer authentication requires a secure credential vault.");
    }
    this.credentialVault = credentialVault;

    for (const method of ["validateConfig", "connect", "describe", "invoke", "health", "close"]) {
      this[method] = this[method].bind(this);
    }
  }

  validateConfig(config) {
    if (!isPlainObject(config) || typeof config.url !== "string" ||
        Object.keys(config).some(key => !["url", "auth"].includes(key))) return false;
    if (config.auth !== undefined &&
        (!isPlainObject(config.auth) || config.auth.type !== "bearer" ||
         Object.keys(config.auth).some(key => !["type", "credentialReference"].includes(key)) ||
         typeof config.auth.credentialReference !== "string" ||
         !/^mcp-http:[a-z0-9][a-z0-9._-]{1,63}$/.test(config.auth.credentialReference) ||
         !this.credentialVault)) return false;
    try {
      const url = new URL(config.url);
      return url.protocol === "https:" &&
        this.allowedHosts.has(url.hostname) &&
        !url.username && !url.password && !url.port &&
        !url.search && !url.hash &&
        url.pathname.startsWith("/") &&
        !url.pathname.includes("\\") &&
        !url.pathname.includes("\0");
    } catch {
      return false;
    }
  }

  async connect(config) {
    if (!this.validateConfig(config)) {
      throw new TypeError("MCP Streamable HTTP URL is invalid or its HTTPS host is not allowlisted.");
    }

    const endpoint = new URL(config.url);
    const guardedFetch = async (input, init = {}) => {
      const target = new URL(input instanceof Request ? input.url : input);
      if (target.protocol !== "https:" || target.origin !== endpoint.origin ||
          !this.allowedHosts.has(target.hostname) || target.username || target.password) {
        throw new Error("MCP HTTP request escaped the configured HTTPS origin.");
      }
      if (init.body !== undefined && init.body !== null) {
        let bytes;
        if (typeof init.body === "string") bytes = new TextEncoder().encode(init.body).byteLength;
        else if (init.body instanceof Uint8Array) bytes = init.body.byteLength;
        else if (init.body instanceof ArrayBuffer) bytes = init.body.byteLength;
        else throw new TypeError("MCP HTTP request body must be a bounded JSON string or byte array.");
        if (bytes > this.maxMessageBytes) {
          const error = new Error("MCP HTTP request exceeded the configured message-size limit.");
          error.code = "MCP_HTTP_REQUEST_TOO_LARGE";
          throw error;
        }
      }

      const timeoutSignal = AbortSignal.timeout(this.timeoutMs);
      const combined = combineSignals(init.signal, timeoutSignal);
      let response;
      try {
        const requestOptions = {
          ...init,
          redirect: "error",
          signal: combined.signal
        };
        if (requestOptions.body !== undefined && requestOptions.body !== null) {
          const headers = new Headers(requestOptions.headers);
          headers.set("Content-Type", "application/json");
          requestOptions.headers = headers;
        }
        const performRequest = async options => this.fetchImpl
          ? this.fetchImpl(target, options)
          : createPinnedHttpsResponse(target, options, {
              ...(this.lookupImpl ? { lookupImpl: this.lookupImpl } : {}),
              ...(this.requestImpl ? { requestImpl: this.requestImpl } : {})
            });
        if (config.auth?.type === "bearer") {
          const connectorId = config.auth.credentialReference.slice("mcp-http:".length);
          response = await this.credentialVault.withCredential({
            reference: config.auth.credentialReference,
            principalId: "user:default",
            connectorId
          }, async secret => {
            let token;
            try {
              token = new TextDecoder("utf-8", { fatal: true }).decode(secret);
            } catch {
              throw new Error("Stored MCP bearer credential is not valid UTF-8.");
            }
            if (token.length < 1 || token.length > 8192 ||
                [...token].some(character => {
                  const code = character.charCodeAt(0);
                  return code < 33 || code > 126;
                })) {
              throw new Error("Stored MCP bearer credential has an invalid format.");
            }
            const headers = new Headers(requestOptions.headers);
            headers.set("Authorization", "Bearer " + token);
            return performRequest({ ...requestOptions, headers });
          });
        } else {
          response = await performRequest(requestOptions);
        }
      } catch (cause) {
        combined.dispose();
        const error = new Error(cause?.name === "TimeoutError" || cause?.name === "AbortError"
          ? "MCP HTTP request timed out."
          : "MCP HTTP request failed.");
        error.code = cause?.name === "TimeoutError" || cause?.name === "AbortError"
          ? "MCP_HTTP_TIMEOUT"
          : "MCP_HTTP_TRANSPORT_ERROR";
        throw error;
      }
      try {
        return boundedResponse(response, this.maxMessageBytes, combined.dispose);
      } catch (error) {
        combined.dispose();
        throw error;
      }
    };

    const client = new Client(
      { name: "ali-universal-connector", version: "0.1.0" },
      { versionNegotiation: { mode: "auto", probe: { timeoutMs: this.timeoutMs, maxRetries: 0 } } }
    );
    const transport = new StreamableHTTPClientTransport(endpoint, {
      fetch: guardedFetch,
      redirectPolicy: "same-origin",
      reconnectionOptions: {
        initialReconnectionDelay: 250,
        maxReconnectionDelay: 2000,
        reconnectionDelayGrowFactor: 2,
        maxRetries: 1
      }
    });

    try {
      await client.connect(transport, { timeout: this.timeoutMs });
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
      throw new TypeError("A connected MCP Streamable HTTP channel is required.");
    }
    return {
      serverInfo: channel.serverInfo,
      tools: [...channel.tools.values()].map(tool => structuredClone(tool))
    };
  }

  async invoke(channel, request, { signal } = {}) {
    if (!channel || !channel.client || !(channel.tools instanceof Map)) {
      throw new TypeError("A connected MCP Streamable HTTP channel is required.");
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
      const error = new Error("MCP tool invocation was cancelled.");
      error.name = "AbortError";
      error.code = "MCP_HTTP_CANCELLED";
      throw error;
    }
    try {
      return await channel.client.callTool({
        name: request.toolName,
        arguments: request.arguments ?? {}
      }, { signal });
    } catch (cause) {
      if (signal?.aborted) {
        const error = new Error("MCP tool invocation was cancelled.");
        error.name = "AbortError";
        error.code = "MCP_HTTP_CANCELLED";
        throw error;
      }
      throw cause;
    }
  }

  async health(channel) {
    if (!channel || !channel.client) {
      throw new TypeError("A connected MCP Streamable HTTP channel is required.");
    }
    const { tools } = await channel.client.listTools();
    if (!Array.isArray(tools) || tools.length > this.maxTools) {
      throw new Error("MCP server returned an invalid or oversized tool list.");
    }
    return { connected: true, toolCount: tools.length };
  }

  async close(channel) {
    if (!channel || !channel.client) return;
    await channel.client.close();
  }
}
