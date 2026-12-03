# MCP Server Adapter

## Purpose
The MCP adapter exposes operations already declared by registered application connectors as tools for MCP-compatible clients. It does not add application-specific functionality and does not connect to ALI-QX by itself.

## Tool exposure
- Each declared operation is exposed as `<connector-id>.<operation>`.
- The operation input schema is converted from the connector's supported JSON Schema subset to a Zod 4 schema.
- Undeclared operations are never exposed.
- Tool metadata describes the operation's access level, but metadata is not an authorization boundary.

## Permission enforcement
Every tool handler calls `ConnectorManager.invoke(connectorId, operation, input, { principalId })`. It does not call application handlers or `TransportManager` directly.

The existing core remains responsible for:
- Permission grants and default-deny behavior.
- Principal and resource-scope matching.
- Input and output schema validation.
- Per-invocation approval for write/admin operations.
- Blocking the operation when permission or approval is missing.

The HTTP server requires an explicit `authenticateRequest(request)` callback. It must return `{ principalId: "..." }` for an authenticated request, or a false/null value to reject it. Callback errors fail closed. The resulting principal is passed to the connector manager for that request.

## Streamable HTTP endpoint
`startHttpMcpServer(options)` starts a stateless Streamable HTTP server:
- Default bind address: `127.0.0.1`.
- Default endpoint: `/mcp`.
- Default port: ephemeral (port `0`); supply a port for a fixed local endpoint.
- POST requests only, using JSON responses.
- Host and Origin headers are checked against explicit hostname allowlists.
- Authentication is mandatory, including for loopback use.
- Each request receives a fresh stateless MCP server instance.

Example integration:

```js
import {
  ConnectorRegistry,
  ConnectorManager,
  PermissionPolicy,
  startHttpMcpServer
} from "ali-universal-connector";

const registry = new ConnectorRegistry();
// Register application connector manifests and handlers before starting.

const policy = new PermissionPolicy();
// Grant only the intended principal, connector, operation, and resource scope.

const connectorManager = new ConnectorManager({
  registry,
  policy,
  requestApproval: async approvalRequest => {
    // Connect this to a real user approval interface.
    // Fail closed until an approval interface is implemented.
    return false;
  }
});

const runtime = await startHttpMcpServer({
  registry,
  connectorManager,
  authenticateRequest: async request => {
    // Verify the request with the deployment's chosen authentication system.
    // Return a principal only after successful verification.
    return null;
  },
  host: "127.0.0.1",
  port: 3000,
  allowedHostnames: ["127.0.0.1", "localhost"]
});

console.log(runtime.address);
// Close cleanly when the host application shuts down:
// await runtime.close();
```

The example intentionally rejects requests until authentication and approval are connected to real user-controlled mechanisms. Do not replace these callbacks with unconditional approval or unauthenticated public access.

## Remote connection requirements
The MCP server itself listens on local HTTP by default. A remote MCP host such as ChatGPT requires a reachable HTTPS endpoint or a supported secure MCP tunnel. Do not expose the endpoint directly to the public internet without a trusted HTTPS front end, strict host/origin configuration, and a real authentication callback.

OpenAI's current ChatGPT documentation states that custom MCP connections are configured on ChatGPT web, not mobile. Availability and allowed tool classes depend on the ChatGPT plan and workspace permissions. The current documentation lists full MCP support for Business and Enterprise/Edu, and read/fetch-only custom MCP access for Pro; it does not list Free plan support. See [OpenAI: Connecting custom MCP servers in ChatGPT](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt).

## Current limitations
- No built-in OAuth provider or token issuer.
- No public hosted endpoint or tunnel configuration is included.
- No application connector for ALI-QX or other user applications is included yet.
- Durable audit logging, request body limits, rate limits, cancellation, and bounded concurrency remain outstanding.
- Remote ChatGPT account connectivity has not been tested.

## Verification
The GitHub Actions run [47060318732](https://github.com/alisrm73/ALI-Universal-Connector/actions/runs/47060318732) passed on Node.js 20 with 41 tests, including a real MCP client connecting over Streamable HTTP, listing a declared tool, and invoking it through the connector manager.
