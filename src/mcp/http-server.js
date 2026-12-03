import { createServer } from "node:http";
import { McpServer } from "@modelcontextprotocol/server";
import { NodeStreamableHTTPServerTransport, hostHeaderValidation, originValidation } from "@modelcontextprotocol/node";
import { registerConnectorTools } from "./register-connector-tools.js";

function sendJson(res, statusCode, message) {
  res.writeHead(statusCode, { "content-type": "application/json" });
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
  allowedOriginHostnames = allowedHostnames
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

  const validateHost = hostHeaderValidation(allowedHostnames);
  const validateOrigin = originValidation(allowedOriginHostnames);

  const httpServer = createServer(async (req, res) => {
    let requestPath;
    try {
      requestPath = new URL(req.url || "/", "http://localhost").pathname;
    } catch {
      sendJson(res, 400, "Invalid request URL.");
      return;
    }

    if (requestPath !== path) {
      sendJson(res, 404, "Not found.");
      return;
    }
    if (!validateHost(req, res) || !validateOrigin(req, res)) return;
    if (req.method !== "POST") {
      res.writeHead(405, { allow: "POST" });
      res.end();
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
  });

  await new Promise((resolve, reject) => {
    httpServer.once("error", reject);
    httpServer.listen(port, host, resolve);
  });

  return {
    server: httpServer,
    address: httpServer.address(),
    close: () => new Promise((resolve, reject) => {
      httpServer.close(error => error ? reject(error) : resolve());
    })
  };
}
