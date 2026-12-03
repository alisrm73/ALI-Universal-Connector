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
- A constrained read-only ALI-QX connector is implemented; other application connectors are not included yet.
- Durable audit logging, request body limits, rate limits, cancellation, and bounded concurrency remain outstanding.
- Remote ChatGPT account connectivity has not been tested.

## Verification
The GitHub Actions run [47060318732](https://github.com/alisrm73/ALI-Universal-Connector/actions/runs/47060318732) passed on Node.js 20 with 41 tests, including a real MCP client connecting over Streamable HTTP, listing a declared tool, and invoking it through the connector manager.


## ALI-QX stdio client connector

The ALI-QX repository already contains its own MCP server over STDIO and uses the modern MCP protocol revision `2026-07-28`. The universal connector acts as its MCP client; ALI-QX remains unchanged.

### Connection path
`McpStdioTransportAdapter` uses the official MCP TypeScript client SDK with automatic protocol-version negotiation. It launches the configured process with an explicit executable and argument list; the SDK uses `shell: false`. Configuration requires:
- An executable listed in the adapter's `allowedCommands`.
- An absolute script path as the first argument and an absolute working directory.
- Only environment variables listed in `allowedEnvironmentKeys`; by default the ALI-QX registry path variable is the only additional variable allowed.
- A bounded MCP message buffer and bounded discovered-tool count.

After connection, `TransportManager.describe(channelId)` returns a cloned metadata object declared by the adapter. The MCP stdio adapter exposes only the server identity and discovered tool definitions; it does not expose the child process, raw channel, command configuration, or invocation capability.

### ALI-QX tool allowlist
`createAliQxConnector({ channelId, tools })` exposes only these discovered tools when their input schemas fit the connector's supported JSON Schema subset:
- `qx_environment_list`
- `qx_project_list`
- `qx_project_select`
- `qx_project_manifest_validate`
- `qx_project_diagnose`
- `qx_repair_propose`
- `qx_workspace_project_list`
- `qx_workspace_entries`
- `qx_workspace_read`
- `qx_workspace_analyze`

Every exposed operation is classified as `read` and still requires an explicit connector permission grant. Unsupported schemas and tools outside the allowlist are skipped and reported in `skippedTools`.

The connector does not expose project draft creation, project review submission, project approval, smart-test execution, repair execution, or QX language code execution. It does not grant filesystem access, shell access, write access, or permission to bypass QX's own approval controls.

### Composition example

```js
const adapter = new McpStdioTransportAdapter({
  allowedCommands: [process.execPath]
});
transportRegistry.register("mcp-stdio", adapter);

const { channelId } = await transportManager.connect("mcp-stdio", {
  command: process.execPath,
  args: [absolutePathToAliQxMcpStdioScript],
  cwd: absolutePathToAliQxRepository,
  env: {
    ALI_QX_MCP_REGISTRY_DIR: absolutePathToApprovedProjectRegistry
  }
});

const metadata = await transportManager.describe(channelId);
const aliQx = createAliQxConnector({ channelId, tools: metadata.tools });
connectorRegistry.register(aliQx.manifest, aliQx.handlers);

permissionPolicy.grant({
  principalId: "user:owner",
  connectorId: "ali-qx",
  operations: ["qx_environment_list"]
});
```

The sample paths are configuration inputs supplied by the trusted local host; they are not hard-coded into the connector. Register only permissions the user explicitly intends to grant.

## Updated verification
The final ALI-QX connector verification run [47061341167](https://github.com/alisrm73/ALI-Universal-Connector/actions/runs/47061341167) passed with 47 tests. The channel metadata and single-connection composition run [47061545657](https://github.com/alisrm73/ALI-Universal-Connector/actions/runs/47061545657) passed with 49 tests. The final regression run [47061706947](https://github.com/alisrm73/ALI-Universal-Connector/actions/runs/47061706947) passed with 50 tests, including nested MCP error forwarding.

Remote ChatGPT connectivity remains untested. The MCP client connector only establishes the local ALI-QX side of the bridge; a reachable HTTPS endpoint, a supported ChatGPT plan, and a production authentication callback are still required for the ChatGPT side.
