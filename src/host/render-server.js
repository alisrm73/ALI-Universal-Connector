import { pathToFileURL } from "node:url";
import { createUniversalConnectorRuntime } from "../runtime/universal-connector-runtime.js";
import {
  createBearerTokenAuthenticator,
  startHttpMcpServer
} from "../mcp/http-server.js";
import { createSingleUserPasswordAuth } from "../auth/single-user-password-auth.js";

const DEFAULT_HTTP_APIS = [{
  id: "github.public-api",
  name: "GitHub Public API",
  version: "1.0.0",
  config: { baseUrl: "https://api.github.com" },
  operations: [{
    name: "getRepository",
    method: "GET",
    path: "/repos/{owner}/{repo}",
    pathParams: ["owner", "repo"],
    inputSchema: {
      type: "object",
      properties: {
        owner: { type: "string", minLength: 1, maxLength: 39 },
        repo: { type: "string", minLength: 1, maxLength: 100 }
      },
      required: ["owner", "repo"],
      additionalProperties: false
    }
  }]
}];

const DEFAULT_HTTP_HOSTS = ["api.github.com"];
const SUPPORTED_HTTP_METHODS = new Set(["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"]);

function requiredString(env, name) {
  const value = env[name];
  if (typeof value !== "string" || !value.trim() || value !== value.trim()) {
    throw new TypeError(`${name} must be configured.`);
  }
  return value;
}

function parsePort(value) {
  if (typeof value !== "string" || !/^(0|[1-9]\d{0,4})$/.test(value)) {
    throw new TypeError("PORT must be an integer from 0 to 65535.");
  }
  const port = Number(value);
  if (!Number.isSafeInteger(port) || port > 65535) {
    throw new TypeError("PORT must be an integer from 0 to 65535.");
  }
  return port;
}

function validateExternalHostname(value) {
  if (typeof value !== "string" || value.length > 253 ||
      !/^(?=.{1,253}$)[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/.test(value)) {
    throw new TypeError("RENDER_EXTERNAL_HOSTNAME must be a hostname without a scheme, port, or path.");
  }
  const parsed = new URL(`https://${value}`);
  if (parsed.hostname !== value || parsed.port || parsed.pathname !== "/" ||
      parsed.search || parsed.hash) {
    throw new TypeError("RENDER_EXTERNAL_HOSTNAME is invalid.");
  }
  return value;
}

function parseHttpApis(env) {
  const configured = env.MCP_HTTP_APIS;
  if (configured === undefined || configured === "") return DEFAULT_HTTP_APIS;
  if (typeof configured !== "string" || configured.length > 64 * 1024) {
    throw new TypeError("MCP_HTTP_APIS must be JSON no larger than 65536 characters.");
  }
  let apis;
  try {
    apis = JSON.parse(configured);
  } catch {
    throw new TypeError("MCP_HTTP_APIS must contain valid JSON.");
  }
  if (!Array.isArray(apis) || apis.length === 0 || apis.length > 100) {
    throw new TypeError("MCP_HTTP_APIS must define between 1 and 100 API connectors.");
  }
  return apis;
}

function parseAllowedHosts(env, usesCustomApis) {
  const configured = env.MCP_HTTP_ALLOWED_HOSTS;
  if (configured === undefined || configured === "") {
    if (usesCustomApis) {
      throw new TypeError("MCP_HTTP_ALLOWED_HOSTS is required when MCP_HTTP_APIS is configured.");
    }
    return DEFAULT_HTTP_HOSTS;
  }
  if (typeof configured !== "string") {
    throw new TypeError("MCP_HTTP_ALLOWED_HOSTS must be a comma-separated hostname list.");
  }
  const hosts = configured.split(",").map(host => host.trim());
  if (hosts.length === 0 || hosts.length > 100 ||
      hosts.some(host => !/^(?=.{1,253}$)[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/.test(host)) ||
      new Set(hosts).size !== hosts.length) {
    throw new TypeError("MCP_HTTP_ALLOWED_HOSTS contains an invalid or duplicate hostname.");
  }
  return hosts;
}

function parseAllowedMethods(env) {
  const configured = env.MCP_HTTP_ALLOWED_METHODS;
  if (configured === undefined || configured === "") return ["GET", "HEAD"];
  if (typeof configured !== "string") {
    throw new TypeError("MCP_HTTP_ALLOWED_METHODS must be a comma-separated method list.");
  }
  const methods = configured.split(",").map(method => method.trim());
  if (methods.length === 0 || methods.some(method => !SUPPORTED_HTTP_METHODS.has(method)) ||
      new Set(methods).size !== methods.length) {
    throw new TypeError("MCP_HTTP_ALLOWED_METHODS contains an unsupported or duplicate method.");
  }
  return methods;
}

/**
 * Starts a configurable, authenticated MCP host for explicitly trusted HTTPS
 * JSON APIs. GitHub remains the backwards-compatible default only; operators
 * can supply multiple API definitions and an explicit hostname allowlist.
 */
export async function startRenderMcpServer({
  env = process.env,
  listenHost = "0.0.0.0",
  fetchImpl
} = {}) {
  const hostname = validateExternalHostname(
    requiredString(env, "RENDER_EXTERNAL_HOSTNAME")
  );
  const principalId = requiredString(env, "MCP_PRINCIPAL_ID");
  const token = requiredString(env, "MCP_BEARER_TOKEN");
  const expiresAtValue = requiredString(env, "MCP_TOKEN_EXPIRES_AT");
  if (!/^\d+$/.test(expiresAtValue)) {
    throw new TypeError("MCP_TOKEN_EXPIRES_AT must be a Unix timestamp in seconds.");
  }
  const expiresAt = Number(expiresAtValue);
  if (!Number.isSafeInteger(expiresAt)) {
    throw new TypeError("MCP_TOKEN_EXPIRES_AT must be a safe Unix timestamp in seconds.");
  }
  const port = parsePort(requiredString(env, "PORT"));
  const apis = parseHttpApis(env);
  const usesCustomApis = env.MCP_HTTP_APIS !== undefined && env.MCP_HTTP_APIS !== "";
  const allowedHosts = parseAllowedHosts(env, usesCustomApis);
  const allowedMethods = parseAllowedMethods(env);

  for (const api of apis) {
    if (!api || typeof api !== "object" || !api.config ||
        typeof api.config.baseUrl !== "string") {
      throw new TypeError("Each MCP_HTTP_APIS entry must define config.baseUrl.");
    }
    let apiUrl;
    try {
      apiUrl = new URL(api.config.baseUrl);
    } catch {
      throw new TypeError("Each configured API must use a valid HTTPS base URL.");
    }
    if (apiUrl.protocol !== "https:" || !allowedHosts.includes(apiUrl.hostname) ||
        apiUrl.username || apiUrl.password || apiUrl.search || apiUrl.hash ||
        (apiUrl.pathname !== "/" && apiUrl.pathname !== "")) {
      throw new TypeError("Each configured API must use an HTTPS base URL on MCP_HTTP_ALLOWED_HOSTS.");
    }
  }

  const legacyAuthenticator = createBearerTokenAuthenticator({
    tokens: [{ token, principalId, expiresAt }]
  });
  const loginEmail = env.MCP_LOGIN_EMAIL;
  const loginPasswordHash = env.MCP_LOGIN_PASSWORD_HASH;
  if ((loginEmail === undefined) !== (loginPasswordHash === undefined)) {
    throw new TypeError("MCP_LOGIN_EMAIL and MCP_LOGIN_PASSWORD_HASH must be configured together.");
  }
  if (loginEmail !== undefined && loginEmail !== "alisrm73@gmail.com") {
    throw new TypeError("MCP_LOGIN_EMAIL must match the configured single owner account.");
  }
  const passwordAuth = loginEmail === undefined
    ? null
    : createSingleUserPasswordAuth({
      email: loginEmail,
      passwordHash: loginPasswordHash,
      principalId
    });
  const authenticateRequest = async request => {
    const sessionIdentity = await passwordAuth?.authenticateRequest(request);
    return sessionIdentity ?? legacyAuthenticator(request);
  };

  const runtime = createUniversalConnectorRuntime({
    httpJson: {
      allowedHosts,
      allowedMethods,
      timeoutMs: 15000,
      maxResponseBytes: 1024 * 1024,
      maxRequestBytes: 1024 * 1024,
      fetchImpl,
      apis
    }
  });

  let http;
  try {
    await runtime.discover();
    for (const connector of runtime.connectorRegistry.list()) {
      const readOperations = Object.entries(connector.operations)
        .filter(([, operation]) => operation.access === "read")
        .map(([name]) => name);
      if (readOperations.length > 0) {
        runtime.policy.grant({
          principalId,
          connectorId: connector.id,
          operations: readOperations
        });
      }
    }

    http = await startHttpMcpServer({
      registry: runtime.connectorRegistry,
      connectorManager: runtime.connectorManager,
      authenticateRequest,
      host: listenHost,
      port,
      path: "/mcp",
      allowedHostnames: [hostname],
      allowedOriginHostnames: [hostname],
      ...(passwordAuth ? {
        loginHandler: (request, credentials) => passwordAuth.login(request, credentials),
        loginPath: "/auth/login"
      } : {})
    });
  } catch (error) {
    await runtime.close().catch(() => {});
    throw error;
  }

  let closed = false;
  return Object.freeze({
    address: http.address,
    close: async () => {
      if (closed) return false;
      closed = true;
      try {
        await http.close();
      } finally {
        await runtime.close();
      }
      return true;
    }
  });
}

async function run() {
  const app = await startRenderMcpServer();
  const shutdown = () => {
    app.close().then(
      () => { process.exitCode = 0; },
      () => { process.exitCode = 1; }
    );
  };
  process.once("SIGTERM", shutdown);
  process.once("SIGINT", shutdown);
}

if (process.argv[1] &&
    pathToFileURL(process.argv[1]).href === import.meta.url) {
  run().catch(() => {
    console.error("ALI Universal Connector MCP server failed to start.");
    process.exitCode = 1;
  });
}
