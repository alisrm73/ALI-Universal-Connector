import { pathToFileURL } from "node:url";
import { createUniversalConnectorRuntime } from "../runtime/universal-connector-runtime.js";
import {
  createBearerTokenAuthenticator,
  startHttpMcpServer
} from "../mcp/http-server.js";

const GITHUB_API_HOST = "api.github.com";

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

/**
 * Starts the Render-hosted, read-only GitHub public API MCP endpoint.
 * The bearer token is provisioned out-of-band and is never generated or logged here.
 */
export async function startRenderMcpServer({
  env = process.env,
  listenHost = "0.0.0.0",
  fetchImpl = globalThis.fetch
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
  const authenticateRequest = createBearerTokenAuthenticator({
    tokens: [{ token, principalId, expiresAt }]
  });

  const runtime = createUniversalConnectorRuntime({
    httpJson: {
      allowedHosts: [GITHUB_API_HOST],
      allowedMethods: ["GET"],
      timeoutMs: 15000,
      maxResponseBytes: 1024 * 1024,
      fetchImpl,
      apis: [{
        id: "github.public-api",
        name: "GitHub Public API",
        version: "1.0.0",
        config: { baseUrl: `https://${GITHUB_API_HOST}` },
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
      }]
    }
  });

  let http;
  try {
    await runtime.discover();
    const manifest = runtime.connectorRegistry.list().find(
      connector => connector.id === "github.public-api"
    );
    if (!manifest || !Object.hasOwn(manifest.operations, "getRepository") ||
        manifest.operations.getRepository.access !== "read") {
      throw new Error("The read-only GitHub connector was not discovered as expected.");
    }
    runtime.policy.grant({
      principalId,
      connectorId: "github.public-api",
      operations: ["getRepository"]
    });

    http = await startHttpMcpServer({
      registry: runtime.connectorRegistry,
      connectorManager: runtime.connectorManager,
      authenticateRequest,
      host: listenHost,
      port,
      path: "/mcp",
      allowedHostnames: [hostname],
      allowedOriginHostnames: [hostname]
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
