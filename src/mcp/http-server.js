import { createServer } from "node:http";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { McpServer } from "@modelcontextprotocol/server";
import { NodeStreamableHTTPServerTransport, hostHeaderValidation, originValidation } from "@modelcontextprotocol/node";
import { registerConnectorTools } from "./register-connector-tools.js";


const BEARER_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43,512}$/;
const MAX_BEARER_TOKEN_LIFETIME_SECONDS = 30 * 24 * 60 * 60;
const MAX_REQUEST_BODY_BYTES = 1024 * 1024;
const MAX_REQUESTS_PER_MINUTE = 120;
const MAX_CONCURRENT_REQUESTS = 32;
const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const HTTP_REQUEST_TIMEOUT_MS = 30 * 1000;
const HTTP_HEADERS_TIMEOUT_MS = 10 * 1000;
const HTTP_KEEP_ALIVE_TIMEOUT_MS = 5 * 1000;

function validatePrincipalId(principalId) {
  if (typeof principalId !== "string" || !principalId.trim() ||
      principalId.length > 128 || principalId !== principalId.trim()) {
    throw new TypeError("A valid principal id is required.");
  }
  return principalId;
}

/**
 * Generates a cryptographically random opaque bearer token.
 * The caller is responsible for storing the returned token securely and
 * supplying the record to createBearerTokenAuthenticator.
 */
export function createBearerToken({ principalId, expiresAt } = {}) {
  validatePrincipalId(principalId);
  const now = Math.floor(Date.now() / 1000);
  if (!Number.isSafeInteger(expiresAt) || expiresAt <= now ||
      expiresAt > now + MAX_BEARER_TOKEN_LIFETIME_SECONDS) {
    throw new TypeError("Bearer token expiry must be within the next 30 days.");
  }
  return Object.freeze({
    token: randomBytes(32).toString("base64url"),
    principalId,
    expiresAt
  });
}

/**
 * Creates a fail-closed authenticator for explicitly provisioned bearer
 * tokens. Tokens are compared by fixed-length SHA-256 digests using
 * timingSafeEqual; expired tokens never authenticate.
 */
export function createBearerTokenAuthenticator({ tokens } = {}) {
  if (!Array.isArray(tokens) || tokens.length === 0 || tokens.length > 1000) {
    throw new TypeError("Between 1 and 1000 bearer token records are required.");
  }
  const now = Math.floor(Date.now() / 1000);
  const records = [];
  const seen = new Set();

  for (const entry of tokens) {
    if (!entry || typeof entry !== "object" ||
        typeof entry.token !== "string" ||
        !BEARER_TOKEN_PATTERN.test(entry.token)) {
      throw new TypeError("Each bearer token must be a valid generated token.");
    }
    const principalId = validatePrincipalId(entry.principalId);
    if (!Number.isSafeInteger(entry.expiresAt) ||
        entry.expiresAt > now + MAX_BEARER_TOKEN_LIFETIME_SECONDS) {
      throw new TypeError("Each bearer token must have a Unix expiry timestamp within the next 30 days.");
    }
    const digest = createHash("sha256").update(entry.token, "utf8").digest();
    const fingerprint = digest.toString("hex");
    if (seen.has(fingerprint)) throw new TypeError("Duplicate bearer tokens are not allowed.");
    seen.add(fingerprint);
    records.push(Object.freeze({
      digest,
      principalId,
      expiresAt: entry.expiresAt
    }));
  }

  return async request => {
    const distinct = request?.headersDistinct?.authorization;
    if (Array.isArray(distinct) && distinct.length !== 1) return null;
    const authorization = Array.isArray(distinct)
      ? distinct[0]
      : request?.headers?.authorization;
    if (typeof authorization !== "string") return null;
    const match = /^Bearer ([A-Za-z0-9_-]{43,512})$/i.exec(authorization);
    if (!match) return null;

    const candidate = createHash("sha256").update(match[1], "utf8").digest();
    const currentTime = Math.floor(Date.now() / 1000);
    let identity = null;
    for (const record of records) {
      const equal = timingSafeEqual(candidate, record.digest);
      if (equal && record.expiresAt > currentTime) {
        identity = { principalId: record.principalId };
      }
    }
    return identity;
  };
}

function sendJson(res, statusCode, message, headers = {}) {
  res.writeHead(statusCode, {
    "content-type": "application/json",
    "cache-control": "no-store",
    ...headers
  });
  res.end(JSON.stringify({ error: message }));
}

export async function startHttpMcpServer({
  registry,
  connectorManager,
  authenticateRequest,
  host = "127.0.0.1",
  port = 0,
  path = "/mcp",
  allowedHostnames = ["localhost", "127.0.0.1", "[::1]"],
  allowedOriginHostnames = allowedHostnames,
  loginHandler,
  loginPath = "/auth/login"
} = {}) {
  if (!registry || !connectorManager) {
    throw new TypeError("A connector registry and manager are required.");
  }
  if (typeof authenticateRequest !== "function") {
    throw new TypeError("An explicit HTTP authentication callback is required.");
  }
  if (typeof path !== "string" || !path.startsWith("/") || path.includes("?") || path.includes("#")) {
    throw new TypeError("The MCP endpoint path must be an absolute URL path.");
  }
  if (!Array.isArray(allowedHostnames) || allowedHostnames.length === 0) {
    throw new TypeError("At least one allowed host name is required.");
  }
  if (!Array.isArray(allowedOriginHostnames)) {
    throw new TypeError("Allowed origin host names must be an array.");
  }
  if (loginHandler !== undefined && typeof loginHandler !== "function") {
    throw new TypeError("The optional login handler must be a function.");
  }
  if (typeof loginPath !== "string" || !loginPath.startsWith("/") ||
      loginPath.includes("?") || loginPath.includes("#") || loginPath === path) {
    throw new TypeError("The login endpoint path must be a distinct absolute URL path.");
  }

  const validateHost = hostHeaderValidation(allowedHostnames);
  const validateOrigin = originValidation(allowedOriginHostnames);
  let activeRequests = 0;
  let rateWindowStartedAt = Date.now();
  let requestsInWindow = 0;

  const httpServer = createServer({ maxHeaderSize: 16 * 1024 }, async (req, res) => {
    let requestPath;
    try {
      requestPath = new URL(req.url || "/", "http://localhost").pathname;
    } catch {
      sendJson(res, 400, "Invalid request URL.");
      return;
    }

    const isLoginRequest = Boolean(loginHandler) && requestPath === loginPath;
    if (requestPath !== path && !isLoginRequest) {
      sendJson(res, 404, "Not found.");
      return;
    }
    if (!validateHost(req, res) || !validateOrigin(req, res)) return;
    if (req.method !== "POST") {
      res.writeHead(405, { allow: "POST" });
      res.end();
      return;
    }

    const now = Date.now();
    if (now - rateWindowStartedAt >= RATE_LIMIT_WINDOW_MS) {
      rateWindowStartedAt = now;
      requestsInWindow = 0;
    }
    if (requestsInWindow >= MAX_REQUESTS_PER_MINUTE) {
      const retryAfter = Math.max(1, Math.ceil(
        (RATE_LIMIT_WINDOW_MS - (now - rateWindowStartedAt)) / 1000
      ));
      sendJson(res, 429, "Request rate limit exceeded.", { "retry-after": String(retryAfter) });
      return;
    }
    requestsInWindow += 1;

    if (activeRequests >= MAX_CONCURRENT_REQUESTS) {
      sendJson(res, 503, "Server is busy. Try again shortly.", {
        "retry-after": "1"
      });
      return;
    }
    activeRequests += 1;

    try {
      // Require a known, bounded body length. Chunked/unknown-length bodies are
      // rejected so the MCP parser never receives an unbounded request stream.
      const transferEncoding = req.headers["transfer-encoding"];
      const contentLength = req.headers["content-length"];
      if (transferEncoding || typeof contentLength !== "string" || !/^\d+$/.test(contentLength)) {
        sendJson(res, 411, "A valid Content-Length header is required.", {
          connection: "close"
        });
        return;
      }
      const maximumBodyBytes = isLoginRequest ? 4096 : MAX_REQUEST_BODY_BYTES;
      if (Number(contentLength) > maximumBodyBytes) {
        sendJson(res, 413, "Request body is too large.", {
          connection: "close"
        });
        return;
      }

      if (isLoginRequest) {
        if (!/^application\\/json(?:\\s*;|$)/i.test(req.headers["content-type"] ?? "")) {
          sendJson(res, 415, "Content-Type must be application/json.");
          return;
        }
        let rawBody = "";
        try {
          const chunks = [];
          let receivedBytes = 0;
          for await (const chunk of req) {
            receivedBytes += chunk.length;
            if (receivedBytes > maximumBodyBytes) {
              sendJson(res, 413, "Request body is too large.", { connection: "close" });
              return;
            }
            chunks.push(chunk);
          }
          rawBody = Buffer.concat(chunks).toString("utf8");
          const credentials = JSON.parse(rawBody);
          const result = await loginHandler(req, credentials);
          if (!result || !Number.isInteger(result.statusCode)) {
            sendJson(res, 500, "Login failed.");
          } else if (result.statusCode === 200) {
            res.writeHead(200, {
              "content-type": "application/json",
              "cache-control": "no-store",
              pragma: "no-cache"
            });
            res.end(JSON.stringify({
              access_token: result.token,
              token_type: result.tokenType,
              expires_at: result.expiresAt
            }));
          } else if (result.statusCode === 429) {
            sendJson(res, 429, "Too many login attempts.", {
              "retry-after": String(Math.max(1, result.retryAfter || 60))
            });
          } else if (result.statusCode === 503) {
            sendJson(res, 503, "Login service is temporarily unavailable.");
          } else {
            sendJson(res, 401, "Invalid email or password.");
          }
        } catch {
          sendJson(res, 400, "Invalid login request.");
        }
        return;
      }

      let identity;
      try {
        identity = await authenticateRequest(req);
      } catch {
        sendJson(res, 401, "Authentication failed.");
        return;
      }
      if (!identity || typeof identity.principalId !== "string" || !identity.principalId.trim()) {
        sendJson(res, 401, "Authentication required.");
        return;
      }

      const mcpServer = new McpServer({ name: "ali-universal-connector", version: "0.1.0" });
      registerConnectorTools({
        server: mcpServer,
        registry,
        connectorManager,
        principalId: identity.principalId
      });

      const transport = new NodeStreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true
      });

      try {
        await mcpServer.connect(transport);
        await transport.handleRequest(req, res);
      } catch {
        if (!res.headersSent) sendJson(res, 500, "MCP request failed.");
        else if (!res.writableEnded) res.end();
      } finally {
        await mcpServer.close().catch(() => {});
      }
    } finally {
      activeRequests -= 1;
    }
  });

  httpServer.requestTimeout = HTTP_REQUEST_TIMEOUT_MS;
  httpServer.headersTimeout = HTTP_HEADERS_TIMEOUT_MS;
  httpServer.keepAliveTimeout = HTTP_KEEP_ALIVE_TIMEOUT_MS;
  httpServer.setTimeout(HTTP_REQUEST_TIMEOUT_MS, socket => socket.destroy());
  httpServer.maxHeadersCount = 100;

  await new Promise((resolve, reject) => {
    httpServer.once("error", reject);
    httpServer.listen(port, host, resolve);
  });

  return {
    server: httpServer,
    address: httpServer.address(),
    close: () => new Promise((resolve, reject) => {
      httpServer.close(error => error ? reject(error) : resolve());
      httpServer.closeIdleConnections?.();
    })
  };
}
