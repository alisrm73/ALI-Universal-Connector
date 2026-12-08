import { createPinnedHttpsResponse } from "./secure-https-fetch.js";

function isPlainObject(value) {
  return value !== null && typeof value === "object" &&
    !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype;
}

const HOST_PATTERN = /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/i;
const JSON_CONTENT_TYPE = /^application\/(?:[a-z0-9.+-]+\+)?json(?:\s*;|$)/i;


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

function assertJsonBody(value, path = "$body", seen = new WeakSet()) {
  if (value === null || typeof value === "string" || typeof value === "boolean") return;
  if (typeof value === "number" && Number.isFinite(value)) return;
  if (typeof value !== "object" || seen.has(value)) {
    throw new TypeError(`HTTP JSON request body contains an unsupported value at ${path}.`);
  }
  if (!Array.isArray(value) && !isPlainObject(value)) {
    throw new TypeError(`HTTP JSON request body contains a non-JSON object at ${path}.`);
  }
  if (Object.getOwnPropertySymbols(value).length) {
    throw new TypeError(`HTTP JSON request body contains symbol keys at ${path}.`);
  }
  seen.add(value);
  for (const key of Object.keys(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !Object.hasOwn(descriptor, "value")) {
      throw new TypeError(`HTTP JSON request body contains an accessor at ${path}.`);
    }
    assertJsonBody(descriptor.value, `${path}.${key}`, seen);
  }
  seen.delete(value);
}

async function readBoundedBody(response, maxBytes) {
  if (!response.body) return "";
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        const error = new Error("HTTP response exceeded the configured size limit.");
        error.code = "HTTP_RESPONSE_TOO_LARGE";
        throw error;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

/**
 * Generic HTTPS JSON transport. Destinations and HTTP methods are explicitly
 * allowlisted; redirects, cross-origin paths, oversized bodies and non-JSON
 * responses fail closed.
 */
export class HttpJsonTransportAdapter {
  constructor({
    allowedHosts = [],
    allowedMethods = ["GET"],
    timeoutMs = 10000,
    maxResponseBytes = 1024 * 1024,
    maxRequestBytes = 1024 * 1024,
    allowAuthorizationHeader = false,
    fetchImpl
  } = {}) {
    if (!Array.isArray(allowedHosts) || allowedHosts.length === 0 ||
        allowedHosts.some(host => typeof host !== "string" ||
          !HOST_PATTERN.test(host) || host !== host.toLowerCase())) {
      throw new TypeError("At least one lowercase HTTP host must be explicitly allowlisted.");
    }
    if (!Array.isArray(allowedMethods) || allowedMethods.length === 0 ||
        allowedMethods.some(method => typeof method !== "string" ||
          !/^(GET|HEAD|POST|PUT|PATCH|DELETE)$/.test(method))) {
      throw new TypeError("Allowed HTTP methods are invalid.");
    }
    if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 120000) {
      throw new TypeError("timeoutMs must be an integer from 1 to 120000.");
    }
    if (!Number.isInteger(maxResponseBytes) || maxResponseBytes < 1 ||
        maxResponseBytes > 10 * 1024 * 1024) {
      throw new TypeError("maxResponseBytes must be an integer from 1 to 10485760.");
    }
    if (!Number.isInteger(maxRequestBytes) || maxRequestBytes < 1 ||
        maxRequestBytes > 10 * 1024 * 1024) {
      throw new TypeError("maxRequestBytes must be an integer from 1 to 10485760.");
    }
    if (typeof allowAuthorizationHeader !== "boolean") {
      throw new TypeError("allowAuthorizationHeader must be a boolean.");
    }
    if (fetchImpl !== undefined && typeof fetchImpl !== "function") {
      throw new TypeError("A Fetch-compatible implementation must be provided when fetchImpl is explicitly set.");
    }

    this.allowAuthorizationHeader = allowAuthorizationHeader;
    this.allowedHosts = new Set(allowedHosts);
    this.allowedMethods = new Set(allowedMethods);
    this.timeoutMs = timeoutMs;
    this.maxResponseBytes = maxResponseBytes;
    this.maxRequestBytes = maxRequestBytes;
    this.fetchImpl = fetchImpl;

    for (const method of ["validateConfig", "connect", "invoke", "health", "close"]) {
      this[method] = this[method].bind(this);
    }
  }

  validateConfig(config) {
    if (!isPlainObject(config) || typeof config.baseUrl !== "string") return false;
    try {
      const url = new URL(config.baseUrl);
      return url.protocol === "https:" &&
        this.allowedHosts.has(url.hostname) &&
        !url.port &&
        !url.username && !url.password &&
        !url.search && !url.hash &&
        (url.pathname === "/" || url.pathname === "");
    } catch {
      return false;
    }
  }

  async connect(config) {
    if (!this.validateConfig(config)) {
      throw new TypeError("HTTP transport configuration is invalid or its host is not allowlisted.");
    }
    const baseUrl = new URL(config.baseUrl);
    baseUrl.pathname = "/";
    return Object.freeze({ baseUrl: baseUrl.toString() });
  }

  async invoke(channel, request, { signal } = {}) {
    if (!channel || typeof channel.baseUrl !== "string" ||
        !isPlainObject(request) ||
        typeof request.method !== "string" ||
        typeof request.path !== "string") {
      throw new TypeError("A connected HTTP channel and normalized request are required.");
    }

    let baseUrl;
    try {
      baseUrl = new URL(channel.baseUrl);
    } catch {
      throw new TypeError("Connected HTTP channel URL is invalid.");
    }
    if (baseUrl.protocol !== "https:" || !this.allowedHosts.has(baseUrl.hostname) ||
        baseUrl.port || baseUrl.username || baseUrl.password || baseUrl.search ||
        baseUrl.hash || (baseUrl.pathname !== "/" && baseUrl.pathname !== "")) {
      throw new TypeError("Connected HTTP channel is outside the configured HTTPS host allowlist.");
    }

    const method = request.method.toUpperCase();
    if (!this.allowedMethods.has(method)) {
      throw new Error(`HTTP method is not allowlisted: ${method}`);
    }
    if (!request.path.startsWith("/") || request.path.startsWith("//") ||
        request.path.includes("\\") || request.path.includes("\0") ||
        request.path.includes("#")) {
      throw new TypeError("HTTP request path must be a same-origin absolute path.");
    }
    let authorizationHeader;
    if (request.headers !== undefined) {
      const headerKeys = isPlainObject(request.headers) ? Object.keys(request.headers) : [];
      const value = request.headers?.Authorization;
      if (!this.allowAuthorizationHeader || headerKeys.length !== 1 ||
          headerKeys[0] !== "Authorization" || typeof value !== "string" ||
          value.length < 1 || value.length > 8192 ||
          [...value].some(character => {
            const code = character.charCodeAt(0);
            return code < 32 || code > 126;
          })) {
        throw new TypeError("Per-request headers must be a bounded, internally generated Authorization header.");
      }
      authorizationHeader = value;
    }
    const bodyAllowed = ["POST", "PUT", "PATCH"].includes(method);
    if (request.body !== undefined && !bodyAllowed) {
      throw new TypeError("JSON request bodies are supported only for POST, PUT, and PATCH.");
    }
    let serializedBody;
    if (request.body !== undefined) {
      if (!isPlainObject(request.body) && !Array.isArray(request.body)) {
        throw new TypeError("HTTP JSON request body must be an object or array.");
      }
      assertJsonBody(request.body);
      serializedBody = JSON.stringify(request.body);
      if (new TextEncoder().encode(serializedBody).byteLength > this.maxRequestBytes) {
        const error = new Error("HTTP request body exceeded the configured size limit.");
        error.code = "HTTP_REQUEST_TOO_LARGE";
        throw error;
      }
    }

    const target = new URL(request.path, baseUrl);
    if (target.origin !== baseUrl.origin || target.username || target.password) {
      throw new Error("HTTP request target escaped the configured origin.");
    }

    const combined = combineSignals(signal, AbortSignal.timeout(this.timeoutMs));
    try {
      let response;
      try {
        const headers = {
          accept: "application/json",
          "user-agent": "ALI-Universal-Connector/0.1.0",
          ...(authorizationHeader !== undefined ? { authorization: authorizationHeader } : {})
        };
        if (serializedBody !== undefined) headers["content-type"] = "application/json";
        const fetchOptions = {
          method,
          headers,
          ...(serializedBody !== undefined ? { body: serializedBody } : {}),
          redirect: "manual",
          signal: combined.signal
        };
        response = this.fetchImpl
          ? await this.fetchImpl(target, fetchOptions)
          : await createPinnedHttpsResponse(target, fetchOptions);
      } catch (cause) {
        if (signal?.aborted) {
          const error = new Error("HTTP request was cancelled.");
          error.name = "AbortError";
          error.code = "HTTP_CANCELLED";
          throw error;
        }
        const error = new Error(cause?.name === "TimeoutError" || cause?.name === "AbortError"
          ? "HTTP request timed out."
          : "HTTP request failed.");
        error.code = cause?.name === "TimeoutError" || cause?.name === "AbortError"
          ? "HTTP_TIMEOUT"
          : "HTTP_TRANSPORT_ERROR";
        throw error;
      }

    if (response.status >= 300 && response.status < 400) {
      const error = new Error("HTTP redirects are not followed.");
      error.code = "HTTP_REDIRECT_REJECTED";
      throw error;
    }
    if (!response.ok) {
      const diagnosticNames = [
        "x-github-request-id",
        "x-ratelimit-remaining",
        "x-ratelimit-reset",
        "x-github-media-type",
        "retry-after",
        "server"
      ];
      const diagnostics = diagnosticNames.flatMap(name => {
        const value = response.headers.get(name);
        return value && value.length <= 120 && /^[ -~]+$/.test(value)
          ? [`${name}=${value}`]
          : [];
      });
      const suffix = diagnostics.length ? ` [${diagnostics.join("; ")}]` : "";
      const error = new Error(`HTTP request failed with status ${response.status}.${suffix}`);
      error.code = "HTTP_STATUS_ERROR";
      error.status = response.status;
      error.rateLimited = response.status === 403 &&
        response.headers.get("x-ratelimit-remaining") === "0";
      throw error;
    }
    if (response.status === 204 || method === "HEAD") return null;

    const contentType = response.headers.get("content-type") ?? "";
    if (!JSON_CONTENT_TYPE.test(contentType)) {
      const error = new Error("HTTP response content type is not JSON.");
      error.code = "HTTP_CONTENT_TYPE_INVALID";
      throw error;
    }

    const text = await readBoundedBody(response, this.maxResponseBytes);
    try {
      return JSON.parse(text);
    } catch {
      const error = new Error("HTTP response contains invalid JSON.");
      error.code = "HTTP_JSON_INVALID";
      throw error;
    }
    } finally {
      combined.dispose();
    }
  }

  async health(channel) {
    if (!channel || typeof channel.baseUrl !== "string") {
      throw new TypeError("A connected HTTP channel is required.");
    }
    await this.invoke(channel, { method: "GET", path: "/" });
    return { connected: true };
  }

  async close() {}
}
